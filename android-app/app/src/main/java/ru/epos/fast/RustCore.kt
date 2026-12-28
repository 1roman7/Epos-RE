package ru.epos.fast

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

object RustCore {
    const val CURRENT_SESSION_VERSION = 4

    init {
        System.loadLibrary("epos_core")
    }

    @JvmStatic
    external fun nativeVersion(): String

    @JvmStatic
    external fun nativeCalcWeightedAvg(values: DoubleArray, weights: DoubleArray): Double

    @JvmStatic
    external fun nativeHowManyFivesNeeded(values: DoubleArray, weights: DoubleArray, target: Double): Int

    @JvmStatic
    external fun nativeReadFile(path: String): String

    @JvmStatic
    external fun nativeWriteFile(path: String, content: String): Boolean

    private const val PREFS_FILE = "epos_prefs.json"
    private const val CACHE_FILE = "epos_live_cache.json"
    private const val WEEKS_CACHE_FILE = "epos_weeks_cache.json"
    private const val LEGACY_BACKUP_SP_NAME = "epos_session_backup"
    private const val LEGACY_BACKUP_SP_KEY = "session_json"

    private const val ENC_SESSION_SP_NAME = "epos_session_enc"
    private const val ENC_SESSION_KEY = "session_enc_v1"
    private const val ENC_FALLBACK_KEY = "session_fb_v1"
    private const val KEYSTORE_ALIAS = "EposSessionAesKey"

    private val prefsLock = Any()
    private val liveCacheLock = Any()
    private val weeksCacheLock = Any()

    private var cachedPrefs: JSONObject? = null

    private val SENSITIVE_SESSION_KEYS = setOf(
        "authToken",
        "longToken",
        "kcToken",
        "mobileToken",
        "cookieHeader",
        "eposCookies",
        "deviceKey",
    )

    private val SESSION_KEYS = listOf(
        "sessionVersion",
        "authMode",
        "authMethod",
        "authLabel",
        "username",
        "authToken",
        "longToken",
        "kcToken",
        "mobileToken",
        "deviceKey",
        "cookieHeader",
        "eposCookies",
        "userId",
        "eposProfileId",
        "eposProfileType",
        "eposProfiles",
        "selectedStudentId",
    )

    private val SESSION_KEY_SET = SESSION_KEYS.toSet()

    private fun prefsPath(context: Context): String =
        File(context.applicationContext.filesDir, PREFS_FILE).absolutePath

    private fun cachePath(context: Context): String =
        File(context.applicationContext.filesDir, CACHE_FILE).absolutePath

    private fun weeksCachePath(context: Context): String =
        File(context.applicationContext.filesDir, WEEKS_CACHE_FILE).absolutePath

    private fun cloneJson(src: JSONObject): JSONObject =
        runCatching { JSONObject(src.toString()) }.getOrElse { JSONObject() }

    private fun readPrefsRaw(context: Context): JSONObject {
        val raw = runCatching { nativeReadFile(prefsPath(context)) }.getOrDefault("")
        if (raw.isBlank()) return JSONObject()
        return runCatching { JSONObject(raw) }.getOrElse { JSONObject() }
    }

    private fun writePrefsRaw(context: Context, json: JSONObject): Boolean =
        runCatching { nativeWriteFile(prefsPath(context), json.toString()) }.getOrDefault(false)

    private fun writePrefsSanitizedLocked(context: Context, prefs: JSONObject): Boolean {
        val sanitized = JSONObject()
        val iter = prefs.keys()
        while (iter.hasNext()) {
            val k = iter.next()
            if (k !in SENSITIVE_SESSION_KEYS) {
                sanitized.put(k, prefs.get(k))
            }
        }
        return writePrefsRaw(context, sanitized)
    }

    private fun getOrCreateAesKey(): SecretKey? = runCatching {
        val ks = KeyStore.getInstance("AndroidKeyStore")
        ks.load(null)
        val existing = ks.getKey(KEYSTORE_ALIAS, null) as? SecretKey
        if (existing != null) return@runCatching existing
        val kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        val spec = KeyGenParameterSpec.Builder(
            KEYSTORE_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        kg.init(spec)
        kg.generateKey()
    }.getOrNull()

    private fun encryptSessionBlob(plainJson: String): String? = runCatching {
        val key = getOrCreateAesKey() ?: return@runCatching null
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key)
        val iv = cipher.iv
        val ciphertext = cipher.doFinal(plainJson.toByteArray(Charsets.UTF_8))
        "v1:" + Base64.encodeToString(iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(ciphertext, Base64.NO_WRAP)
    }.getOrNull()

    private fun decryptSessionBlob(blob: String): JSONObject? = runCatching {
        if (!blob.startsWith("v1:")) return@runCatching null
        val parts = blob.split(':')
        if (parts.size != 3) return@runCatching null
        val iv = Base64.decode(parts[1], Base64.NO_WRAP)
        val ciphertext = Base64.decode(parts[2], Base64.NO_WRAP)
        val ks = KeyStore.getInstance("AndroidKeyStore")
        ks.load(null)
        val key = ks.getKey(KEYSTORE_ALIAS, null) as? SecretKey ?: return@runCatching null
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, iv))
        val plain = String(cipher.doFinal(ciphertext), Charsets.UTF_8)
        JSONObject(plain)
    }.getOrNull()

    private fun readEncryptedSession(context: Context): Pair<JSONObject?, Boolean> {
        val sp = context.applicationContext.getSharedPreferences(ENC_SESSION_SP_NAME, Context.MODE_PRIVATE)
        val encBlob = sp.getString(ENC_SESSION_KEY, "").orEmpty()
        if (encBlob.isNotBlank()) {
            val dec = decryptSessionBlob(encBlob)
            if (dec != null) return dec to true
        }
        val fbBlob = sp.getString(ENC_FALLBACK_KEY, "").orEmpty()
        if (fbBlob.isNotBlank()) {
            val decFb = runCatching {
                val plain = String(Base64.decode(fbBlob, Base64.NO_WRAP), Charsets.UTF_8)
                JSONObject(plain)
            }.getOrNull()
            if (decFb != null) return decFb to false
        }
        return null to false
    }

    private fun writeEncryptedSession(context: Context, prefs: JSONObject): Boolean {
        val snapshot = JSONObject()
        for (k in SESSION_KEYS) {
            if (prefs.has(k) && !prefs.isNull(k)) {
                snapshot.put(k, prefs.get(k))
            }
        }
        val plain = snapshot.toString()
        val sp = context.applicationContext.getSharedPreferences(ENC_SESSION_SP_NAME, Context.MODE_PRIVATE)
        val encrypted = encryptSessionBlob(plain)
        return if (encrypted != null) {
            sp.edit()
                .putString(ENC_SESSION_KEY, encrypted)
                .remove(ENC_FALLBACK_KEY)
                .commit()
        } else {
            val fallbackEncoded = Base64.encodeToString(plain.toByteArray(Charsets.UTF_8), Base64.NO_WRAP)
            sp.edit()
                .putString(ENC_FALLBACK_KEY, fallbackEncoded)
                .remove(ENC_SESSION_KEY)
                .commit()
        }
    }

    private fun clearEncryptedSession(context: Context) {
        val appCtx = context.applicationContext
        runCatching {
            appCtx.getSharedPreferences(ENC_SESSION_SP_NAME, Context.MODE_PRIVATE)
                .edit()
                .clear()
                .commit()
        }
        runCatching {
            appCtx.deleteSharedPreferences(ENC_SESSION_SP_NAME)
        }
    }

    private fun legacyBackupFileExists(context: Context): Boolean = runCatching {
        val spDir = File(context.applicationContext.applicationInfo.dataDir, "shared_prefs")
        File(spDir, "$LEGACY_BACKUP_SP_NAME.xml").isFile
    }.getOrDefault(false)

    private fun readLegacyBackupSession(context: Context): JSONObject {
        val sp = context.applicationContext.getSharedPreferences(LEGACY_BACKUP_SP_NAME, Context.MODE_PRIVATE)
        val raw = sp.getString(LEGACY_BACKUP_SP_KEY, "").orEmpty()
        if (raw.isBlank()) return JSONObject()
        return runCatching { JSONObject(raw) }.getOrElse { JSONObject() }
    }

    private fun clearLegacyBackupSession(context: Context) {
        val appCtx = context.applicationContext
        runCatching {
            appCtx.getSharedPreferences(LEGACY_BACKUP_SP_NAME, Context.MODE_PRIVATE)
                .edit()
                .clear()
                .commit()
        }
        runCatching {
            appCtx.deleteSharedPreferences(LEGACY_BACKUP_SP_NAME)
        }
    }

    private fun extractCookieVal(cookie: String, key: String): String {
        if (cookie.isBlank()) return ""
        return cookie.split(';')
            .map { it.trim() }
            .firstOrNull { it.startsWith("$key=") }
            ?.substringAfter('=')
            ?.trim()
            ?.takeIf { it.isNotBlank() && it != "null" }
            .orEmpty()
    }

    private fun hasAnySessionCredential(json: JSONObject): Boolean {
        return json.optString("authToken", "").isNotBlank() ||
            json.optString("longToken", "").isNotBlank() ||
            json.optString("kcToken", "").isNotBlank() ||
            json.optString("mobileToken", "").isNotBlank() ||
            json.optString("cookieHeader", "").isNotBlank() ||
            json.optString("eposCookies", "").isNotBlank()
    }

    private fun hasActiveSessionLocked(prefs: JSONObject): Boolean {
        val token = prefs.optString("authToken", "")
        val cookies = prefs.optString("cookieHeader", "").ifBlank { prefs.optString("eposCookies", "") }
        val longToken = prefs.optString("longToken", "")
        val kcToken = prefs.optString("kcToken", "")
        val mobileToken = prefs.optString("mobileToken", "")
        return (token.isNotBlank() && cookies.isNotBlank()) ||
            longToken.isNotBlank() ||
            kcToken.isNotBlank() ||
            mobileToken.isNotBlank()
    }

    private fun isBrokenOfflineSession(json: JSONObject): Boolean {
        val label = json.optString("authLabel", "")
        val mode = json.optString("authMode", "")
        val userId = json.optLong("userId", 0L)
        val profileId = json.optLong("eposProfileId", 0L)
        val hasRefreshable = json.optString("longToken", "").isNotBlank() ||
            json.optString("kcToken", "").isNotBlank() ||
            json.optString("authToken", "").isNotBlank()
        return label.contains("оффлайн", ignoreCase = true) ||
            mode.contains("offline", ignoreCase = true) ||
            (label == "Аккаунт ЕСИА" && userId <= 0L && profileId <= 0L && !hasRefreshable)
    }

    private fun loadPrefsLocked(context: Context): JSONObject {
        cachedPrefs?.let { return it }

        val prefs = readPrefsRaw(context)
        val hadPlaintextSensitive = SENSITIVE_SESSION_KEYS.any { prefs.has(it) && !prefs.isNull(it) }

        val (encSession, encUsedKeystore) = readEncryptedSession(context)
        var dirty = false
        var needWriteEnc = false

        // 1. Merge encrypted session fields into prefs (restoring session if epos_prefs.json lost metadata)
        if (encSession != null) {
            val prefsHadAnyCreds = hasAnySessionCredential(prefs)
            for (k in SESSION_KEYS) {
                if (encSession.has(k) && !encSession.isNull(k)) {
                    val isSensitive = k in SENSITIVE_SESSION_KEYS
                    if (isSensitive || !prefsHadAnyCreds || !prefs.has(k) || prefs.isNull(k)) {
                        prefs.put(k, encSession.get(k))
                    }
                }
            }
            if (!encUsedKeystore) {
                // Opportunistically upgrade fallback blob to AndroidKeyStore AES-GCM if keystore is now available
                needWriteEnc = true
            }
        }

        // 2. Seamless one-time migration from legacy plaintext epos_session_backup.xml
        val hasLegacyBackupFile = legacyBackupFileExists(context)
        var hadLegacyBackupData = false
        if (hasLegacyBackupFile || !hasAnySessionCredential(prefs)) {
            val legacyBackup = readLegacyBackupSession(context)
            hadLegacyBackupData = legacyBackup.length() > 0
            if (!hasAnySessionCredential(prefs) && hasAnySessionCredential(legacyBackup) && !isBrokenOfflineSession(legacyBackup)) {
                for (k in SESSION_KEYS) {
                    if (legacyBackup.has(k) && !legacyBackup.isNull(k)) {
                        prefs.put(k, legacyBackup.get(k))
                    }
                }
                dirty = true
                needWriteEnc = true
            }
        }

        if (isBrokenOfflineSession(prefs) || !hasAnySessionCredential(prefs)) {
            if (hadPlaintextSensitive || dirty) {
                writePrefsSanitizedLocked(context, prefs)
            }
            if (hasLegacyBackupFile || hadLegacyBackupData) {
                clearLegacyBackupSession(context)
            }
            cachedPrefs = prefs
            return prefs
        }

        // 3. Migrate older schema versions intact instead of wiping valid sessions
        val rawCookie = prefs.optString("cookieHeader", "")
            .ifBlank { prefs.optString("eposCookies", "") }
        if (rawCookie.isNotBlank()) {
            if (prefs.optString("cookieHeader", "") != rawCookie) {
                prefs.put("cookieHeader", rawCookie)
                dirty = true
                needWriteEnc = true
            }
            if (prefs.optString("eposCookies", "") != rawCookie) {
                prefs.put("eposCookies", rawCookie)
                dirty = true
                needWriteEnc = true
            }
        }

        if (prefs.optString("longToken", "").isBlank()) {
            val extractedLong = extractCookieVal(rawCookie, "long_token")
            if (extractedLong.isNotBlank()) {
                prefs.put("longToken", extractedLong)
                dirty = true
                needWriteEnc = true
            }
        }

        if (prefs.optString("kcToken", "").isBlank()) {
            val extractedKc = extractCookieVal(rawCookie, "kc_token")
            if (extractedKc.isNotBlank()) {
                prefs.put("kcToken", extractedKc)
                dirty = true
                needWriteEnc = true
            }
        }

        if (prefs.optString("authToken", "").isBlank()) {
            val fallbackTok = extractCookieVal(rawCookie, "auth_token")
                .ifBlank { prefs.optString("mobileToken", "") }
                .ifBlank { prefs.optString("longToken", "") }
            if (fallbackTok.isNotBlank()) {
                prefs.put("authToken", fallbackTok)
                dirty = true
                needWriteEnc = true
            }
        }

        if (prefs.optString("authMethod", "").isBlank()) {
            val mode = prefs.optString("authMode", "")
            if (mode.isNotBlank()) {
                prefs.put("authMethod", mode)
                dirty = true
                needWriteEnc = true
            }
        }

        if (prefs.optString("username", "").isBlank()) {
            val label = prefs.optString("authLabel", "")
            if (label.isNotBlank()) {
                prefs.put("username", label)
                dirty = true
                needWriteEnc = true
            }
        }

        if (prefs.optString("deviceKey", "").isBlank()) {
            prefs.put("deviceKey", UUID.randomUUID().toString())
            dirty = true
            needWriteEnc = true
        }

        if (prefs.optInt("sessionVersion", 0) < CURRENT_SESSION_VERSION) {
            prefs.put("sessionVersion", CURRENT_SESSION_VERSION)
            dirty = true
            needWriteEnc = true
        }

        if (encSession == null || hadPlaintextSensitive) {
            needWriteEnc = true
        }

        var encPersistOk = encSession != null
        if (needWriteEnc) {
            encPersistOk = writeEncryptedSession(context, prefs)
        }
        if (encPersistOk) {
            if (dirty || hadPlaintextSensitive) {
                writePrefsSanitizedLocked(context, prefs)
            }
            if (hasLegacyBackupFile || hadLegacyBackupData) {
                clearLegacyBackupSession(context)
            }
        }

        cachedPrefs = prefs
        return prefs
    }

    fun readPrefs(context: Context): JSONObject = synchronized(prefsLock) {
        cloneJson(loadPrefsLocked(context))
    }

    fun writePrefs(context: Context, json: JSONObject): Boolean = synchronized(prefsLock) {
        val copy = cloneJson(json)
        val encOk = if (hasAnySessionCredential(copy) || copy.optString("deviceKey", "").isNotBlank()) {
            writeEncryptedSession(context, copy)
        } else {
            true
        }
        val ok = if (encOk) {
            writePrefsSanitizedLocked(context, copy)
        } else {
            writePrefsRaw(context, copy)
        }
        cachedPrefs = copy
        ok
    }

    fun readLiveCache(context: Context): String = synchronized(liveCacheLock) {
        val raw = runCatching { nativeReadFile(cachePath(context)) }.getOrDefault("")
        if (raw.isBlank()) "{}" else raw
    }

    fun writeLiveCache(context: Context, jsonStr: String): Boolean = synchronized(liveCacheLock) {
        runCatching { nativeWriteFile(cachePath(context), jsonStr) }.getOrDefault(false)
    }

    fun clearLiveCache(context: Context) {
        synchronized(liveCacheLock) {
            val path = cachePath(context)
            runCatching { File(path).delete() }
            runCatching { File("$path.tmp").delete() }
        }
    }

    fun readWeeksCache(context: Context): String = synchronized(weeksCacheLock) {
        val raw = runCatching { nativeReadFile(weeksCachePath(context)) }.getOrDefault("")
        if (raw.isBlank()) "{}" else raw
    }

    fun writeWeeksCache(context: Context, jsonStr: String): Boolean = synchronized(weeksCacheLock) {
        runCatching { nativeWriteFile(weeksCachePath(context), jsonStr) }.getOrDefault(false)
    }

    fun hasCachedLiveData(context: Context): Boolean {
        val raw = readLiveCache(context)
        if (raw.isBlank() || raw == "{}") return false
        return runCatching {
            val obj = JSONObject(raw)
            obj.length() > 0 && (
                obj.has("scheduleItems") ||
                    obj.has("marks") ||
                    obj.has("progressMarks") ||
                    obj.has("students")
                )
        }.getOrDefault(false)
    }

    fun getLiveDashboardJson(context: Context): String {
        val authSummary = getAuthSummaryJson(context)
        val rawLive = readLiveCache(context).trim()
        val liveFragment = if (rawLive.startsWith("{") && rawLive.endsWith("}")) rawLive else "{}"
        return "{\"authSummary\":$authSummary,\"liveData\":$liveFragment}"
    }

    fun hasActiveSession(context: Context): Boolean {
        var needsClear = false
        val active = synchronized(prefsLock) {
            val prefs = loadPrefsLocked(context)
            if (isBrokenOfflineSession(prefs)) {
                if (hasAnySessionCredential(prefs) || prefs.optString("authLabel", "").isNotBlank()) {
                    needsClear = true
                }
                false
            } else {
                hasActiveSessionLocked(prefs)
            }
        }
        if (needsClear) {
            clearSession(context)
        }
        return active
    }

    fun getStringPref(context: Context, key: String, default: String): String = synchronized(prefsLock) {
        val v = loadPrefsLocked(context).optString(key, "")
        if (v.isBlank()) default else v
    }

    fun setStringPref(context: Context, key: String, value: String) {
        synchronized(prefsLock) {
            val prefs = loadPrefsLocked(context)
            if (prefs.has(key) && !prefs.isNull(key) && prefs.opt(key)?.toString() == value) {
                return
            }
            prefs.put(key, value)
            if (key in SENSITIVE_SESSION_KEYS) {
                writeEncryptedSession(context, prefs)
            } else {
                writePrefsSanitizedLocked(context, prefs)
                if (key in SESSION_KEY_SET && hasAnySessionCredential(prefs)) {
                    writeEncryptedSession(context, prefs)
                }
            }
        }
    }

    fun removePrefs(context: Context, vararg keys: String) {
        if (keys.isEmpty()) return
        synchronized(prefsLock) {
            val prefs = loadPrefsLocked(context)
            var changed = false
            var sensitiveChanged = false
            for (k in keys) {
                if (prefs.has(k)) {
                    prefs.remove(k)
                    changed = true
                    if (k in SESSION_KEY_SET) sensitiveChanged = true
                }
            }
            if (changed) {
                writePrefsSanitizedLocked(context, prefs)
                if (sensitiveChanged && hasAnySessionCredential(prefs)) {
                    writeEncryptedSession(context, prefs)
                }
            }
        }
    }

    fun getOrCreateDeviceKey(context: Context): String = synchronized(prefsLock) {
        val prefs = loadPrefsLocked(context)
        var dk = prefs.optString("deviceKey", "")
        if (dk.isBlank()) {
            dk = UUID.randomUUID().toString()
            prefs.put("deviceKey", dk)
            writeEncryptedSession(context, prefs)
        }
        dk
    }

    fun saveSession(
        context: Context,
        mode: String,
        label: String,
        token: String,
        cookieHeader: String,
        userId: Long = 0L,
        profileId: Long = 0L,
        profileType: String = "",
        profilesJson: String = "[]",
        studentProfileId: Long = 0L,
        longToken: String = "",
        kcToken: String = "",
        mobileToken: String = "",
        deviceKey: String = "",
        username: String = "",
        authMethod: String = "",
    ) {
        synchronized(prefsLock) {
            val prefs = loadPrefsLocked(context)
            val prevUserId = prefs.optLong("userId", 0L)
            val sameUser = userId <= 0L || prevUserId <= 0L || userId == prevUserId

            val existingLong = if (sameUser) prefs.optString("longToken", "") else ""
            val existingKc = if (sameUser) prefs.optString("kcToken", "") else ""
            val existingMobile = if (sameUser) prefs.optString("mobileToken", "") else ""
            val existingDevice = prefs.optString("deviceKey", "")
            val existingUser = if (sameUser) prefs.optString("username", "") else ""
            val existingMethod = if (sameUser) prefs.optString("authMethod", "") else ""
            val existingTok = if (sameUser) prefs.optString("authToken", "") else ""
            val existingCookie = if (sameUser) prefs.optString("cookieHeader", "") else ""

            val finalCookie = cookieHeader.ifBlank { existingCookie }
            val finalLong = longToken.ifBlank { existingLong }.ifBlank { extractCookieVal(finalCookie, "long_token") }
            val finalKc = kcToken.ifBlank { existingKc }.ifBlank { extractCookieVal(finalCookie, "kc_token") }
            val finalMobile = mobileToken.ifBlank { existingMobile }
            val finalDevice = deviceKey.ifBlank { existingDevice }.ifBlank { UUID.randomUUID().toString() }
            val finalTok = token.ifBlank { existingTok }.ifBlank { finalMobile }.ifBlank { finalLong }
            val finalUser = username.ifBlank { existingUser }.ifBlank { label }
            val finalMethod = authMethod.ifBlank { existingMethod }.ifBlank { mode }

            prefs.put("sessionVersion", CURRENT_SESSION_VERSION)
            prefs.put("authMode", mode)
            prefs.put("authMethod", finalMethod)
            prefs.put("authLabel", label)
            prefs.put("username", finalUser)
            prefs.put("authToken", finalTok)
            prefs.put("cookieHeader", finalCookie)
            prefs.put("eposCookies", finalCookie)
            if (finalLong.isNotBlank()) prefs.put("longToken", finalLong)
            if (finalKc.isNotBlank()) prefs.put("kcToken", finalKc)
            if (finalMobile.isNotBlank()) prefs.put("mobileToken", finalMobile)
            if (finalDevice.isNotBlank()) prefs.put("deviceKey", finalDevice)
            if (userId > 0) prefs.put("userId", userId)
            if (profileId > 0) prefs.put("eposProfileId", profileId)
            if (profileType.isNotBlank()) prefs.put("eposProfileType", profileType)
            if (studentProfileId > 0) prefs.put("selectedStudentId", studentProfileId)
            prefs.put("eposProfiles", profilesJson)

            writeEncryptedSession(context, prefs)
            writePrefsSanitizedLocked(context, prefs)
        }
    }

    fun updateSessionTokens(
        context: Context,
        token: String = "",
        cookieHeader: String = "",
        longToken: String = "",
        kcToken: String = "",
        mobileToken: String = "",
        profileId: Long = 0L,
        userId: Long = 0L,
        deviceKey: String = "",
    ) {
        synchronized(prefsLock) {
            val prefs = loadPrefsLocked(context)
            prefs.put("sessionVersion", CURRENT_SESSION_VERSION)
            if (token.isNotBlank()) prefs.put("authToken", token)
            if (cookieHeader.isNotBlank()) {
                prefs.put("cookieHeader", cookieHeader)
                prefs.put("eposCookies", cookieHeader)
            }
            // NEVER overwrite non-empty longToken/mobileToken/kcToken with blanks
            if (longToken.isNotBlank()) prefs.put("longToken", longToken)
            if (kcToken.isNotBlank()) prefs.put("kcToken", kcToken)
            if (mobileToken.isNotBlank()) prefs.put("mobileToken", mobileToken)
            if (deviceKey.isNotBlank()) prefs.put("deviceKey", deviceKey)
            if (profileId > 0L) prefs.put("eposProfileId", profileId)
            if (userId > 0L) prefs.put("userId", userId)

            writeEncryptedSession(context, prefs)
            if (profileId > 0L || userId > 0L) {
                writePrefsSanitizedLocked(context, prefs)
            }
        }
    }

    fun getAuthSummaryJson(context: Context): String {
        var needsClear = false
        val summary = synchronized(prefsLock) {
            val prefs = loadPrefsLocked(context)
            val broken = isBrokenOfflineSession(prefs)
            if (broken && (hasAnySessionCredential(prefs) || prefs.optString("authLabel", "").isNotBlank())) {
                needsClear = true
            }
            val authenticated = !broken && hasActiveSessionLocked(prefs)
            JSONObject().apply {
                put("authenticated", authenticated)
                put("mode", if (broken) "" else prefs.optString("authMode", ""))
                put("authMethod", if (broken) "" else prefs.optString("authMethod", ""))
                put("label", if (broken) "" else prefs.optString("authLabel", ""))
                put("username", if (broken) "" else prefs.optString("username", ""))
                put("userId", if (broken) 0L else prefs.optLong("userId", 0L))
                put("profileId", if (broken) 0L else prefs.optLong("eposProfileId", 0L))
                put("profileType", if (broken) "" else prefs.optString("eposProfileType", ""))
            }.toString()
        }
        if (needsClear) {
            clearSession(context)
        }
        return summary
    }

    fun clearSession(context: Context) {
        synchronized(prefsLock) {
            val prefs = cachedPrefs ?: readPrefsRaw(context)
            for (k in SESSION_KEYS) {
                prefs.remove(k)
            }
            prefs.remove("knownMarkKeys")
            prefs.remove("knownMarkKeysV2")
            writePrefsSanitizedLocked(context, prefs)
            clearEncryptedSession(context)
            clearLegacyBackupSession(context)
            cachedPrefs = prefs
        }
        clearLiveCache(context)
        synchronized(weeksCacheLock) {
            val path = weeksCachePath(context)
            runCatching { File(path).delete() }
            runCatching { File("$path.tmp").delete() }
        }
        runCatching { MarkNotificationHelper.clearKnownMarks(context) }
        runCatching { EposApiClient.clearMemoryCaches() }
    }

    fun parseDoubleArrayJson(jsonStr: String): DoubleArray {
        return try {
            val arr = JSONArray(jsonStr)
            DoubleArray(arr.length()) { idx -> arr.optDouble(idx, 0.0) }
        } catch (_: Throwable) {
            DoubleArray(0)
        }
    }
}
