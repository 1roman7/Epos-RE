package ru.epos.fast

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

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
    private const val BACKUP_SP_NAME = "epos_session_backup"
    private const val BACKUP_SP_KEY = "session_json"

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
        File(context.filesDir, PREFS_FILE).absolutePath

    private fun cachePath(context: Context): String =
        File(context.filesDir, CACHE_FILE).absolutePath

    private fun weeksCachePath(context: Context): String =
        File(context.filesDir, WEEKS_CACHE_FILE).absolutePath

    private fun readPrefsRaw(context: Context): JSONObject {
        val raw = runCatching { nativeReadFile(prefsPath(context)) }.getOrDefault("")
        if (raw.isBlank()) return JSONObject()
        return runCatching { JSONObject(raw) }.getOrElse { JSONObject() }
    }

    private fun writePrefsRaw(context: Context, json: JSONObject): Boolean =
        runCatching { nativeWriteFile(prefsPath(context), json.toString()) }.getOrDefault(false)

    private fun readBackupSession(context: Context): JSONObject {
        val sp = context.applicationContext.getSharedPreferences(BACKUP_SP_NAME, Context.MODE_PRIVATE)
        val raw = sp.getString(BACKUP_SP_KEY, "").orEmpty()
        if (raw.isBlank()) return JSONObject()
        return runCatching { JSONObject(raw) }.getOrElse { JSONObject() }
    }

    private fun writeBackupSession(context: Context, prefs: JSONObject) {
        val snapshot = JSONObject()
        for (k in SESSION_KEYS) {
            if (prefs.has(k) && !prefs.isNull(k)) {
                snapshot.put(k, prefs.get(k))
            }
        }
        context.applicationContext
            .getSharedPreferences(BACKUP_SP_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(BACKUP_SP_KEY, snapshot.toString())
            .apply()
    }

    private fun clearBackupSession(context: Context) {
        context.applicationContext
            .getSharedPreferences(BACKUP_SP_NAME, Context.MODE_PRIVATE)
            .edit()
            .clear()
            .commit()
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

    private fun migrateAndRestoreLocked(context: Context, prefs: JSONObject): JSONObject {
        var dirty = false

        // 1. Restore session from SharedPreferences backup if native store missed/reset on APK update
        if (!hasAnySessionCredential(prefs)) {
            val backup = readBackupSession(context)
            if (hasAnySessionCredential(backup) && !isBrokenOfflineSession(backup)) {
                for (k in SESSION_KEYS) {
                    if (backup.has(k) && !backup.isNull(k)) {
                        prefs.put(k, backup.get(k))
                    }
                }
                dirty = true
            }
        }

        if (isBrokenOfflineSession(prefs) || !hasAnySessionCredential(prefs)) {
            if (dirty) writePrefsRaw(context, prefs)
            return prefs
        }

        // 2. Migrate older schema versions intact instead of wiping valid sessions
        val rawCookie = prefs.optString("cookieHeader", "")
            .ifBlank { prefs.optString("eposCookies", "") }
        if (rawCookie.isNotBlank()) {
            if (prefs.optString("cookieHeader", "") != rawCookie) {
                prefs.put("cookieHeader", rawCookie)
                dirty = true
            }
            if (prefs.optString("eposCookies", "") != rawCookie) {
                prefs.put("eposCookies", rawCookie)
                dirty = true
            }
        }

        if (prefs.optString("longToken", "").isBlank()) {
            val extractedLong = extractCookieVal(rawCookie, "long_token")
            if (extractedLong.isNotBlank()) {
                prefs.put("longToken", extractedLong)
                dirty = true
            }
        }

        if (prefs.optString("kcToken", "").isBlank()) {
            val extractedKc = extractCookieVal(rawCookie, "kc_token")
            if (extractedKc.isNotBlank()) {
                prefs.put("kcToken", extractedKc)
                dirty = true
            }
        }

        if (prefs.optString("authToken", "").isBlank()) {
            val fallbackTok = extractCookieVal(rawCookie, "auth_token")
                .ifBlank { prefs.optString("mobileToken", "") }
                .ifBlank { prefs.optString("longToken", "") }
            if (fallbackTok.isNotBlank()) {
                prefs.put("authToken", fallbackTok)
                dirty = true
            }
        }

        if (prefs.optString("authMethod", "").isBlank()) {
            val mode = prefs.optString("authMode", "")
            if (mode.isNotBlank()) {
                prefs.put("authMethod", mode)
                dirty = true
            }
        }

        if (prefs.optString("username", "").isBlank()) {
            val label = prefs.optString("authLabel", "")
            if (label.isNotBlank()) {
                prefs.put("username", label)
                dirty = true
            }
        }

        if (prefs.optString("deviceKey", "").isBlank()) {
            prefs.put("deviceKey", UUID.randomUUID().toString())
            dirty = true
        }

        if (prefs.optInt("sessionVersion", 0) < CURRENT_SESSION_VERSION) {
            prefs.put("sessionVersion", CURRENT_SESSION_VERSION)
            dirty = true
        }

        if (dirty) {
            writePrefsRaw(context, prefs)
            writeBackupSession(context, prefs)
        } else {
            val sp = context.applicationContext.getSharedPreferences(BACKUP_SP_NAME, Context.MODE_PRIVATE)
            if (sp.getString(BACKUP_SP_KEY, "").isNullOrBlank()) {
                writeBackupSession(context, prefs)
            }
        }

        return prefs
    }

    @Synchronized
    fun readPrefs(context: Context): JSONObject {
        val raw = readPrefsRaw(context)
        return migrateAndRestoreLocked(context, raw)
    }

    @Synchronized
    fun writePrefs(context: Context, json: JSONObject): Boolean {
        val ok = writePrefsRaw(context, json)
        if (hasAnySessionCredential(json)) {
            writeBackupSession(context, json)
        }
        return ok
    }

    @Synchronized
    fun readLiveCache(context: Context): String {
        val raw = runCatching { nativeReadFile(cachePath(context)) }.getOrDefault("")
        return if (raw.isBlank()) "{}" else raw
    }

    @Synchronized
    fun writeLiveCache(context: Context, jsonStr: String): Boolean =
        runCatching { nativeWriteFile(cachePath(context), jsonStr) }.getOrDefault(false)

    @Synchronized
    fun readWeeksCache(context: Context): String {
        val raw = runCatching { nativeReadFile(weeksCachePath(context)) }.getOrDefault("")
        return if (raw.isBlank()) "{}" else raw
    }

    @Synchronized
    fun writeWeeksCache(context: Context, jsonStr: String): Boolean =
        runCatching { nativeWriteFile(weeksCachePath(context), jsonStr) }.getOrDefault(false)

    @Synchronized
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

    @Synchronized
    fun getLiveDashboardJson(context: Context): String {
        return JSONObject().apply {
            put("authSummary", JSONObject(getAuthSummaryJson(context)))
            put("liveData", runCatching { JSONObject(readLiveCache(context)) }.getOrElse { JSONObject() })
        }.toString()
    }

    @Synchronized
    fun hasActiveSession(context: Context): Boolean {
        val prefs = readPrefs(context)
        if (isBrokenOfflineSession(prefs)) {
            if (hasAnySessionCredential(prefs) || prefs.optString("authLabel", "").isNotBlank()) {
                clearSession(context)
            }
            return false
        }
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

    @Synchronized
    fun getStringPref(context: Context, key: String, default: String): String {
        val v = readPrefs(context).optString(key, "")
        return if (v.isBlank()) default else v
    }

    @Synchronized
    fun setStringPref(context: Context, key: String, value: String) {
        val prefs = readPrefs(context)
        prefs.put(key, value)
        writePrefsRaw(context, prefs)
        if (key in SESSION_KEY_SET && hasAnySessionCredential(prefs)) {
            writeBackupSession(context, prefs)
        }
    }

    @Synchronized
    fun getOrCreateDeviceKey(context: Context): String {
        val prefs = readPrefs(context)
        var dk = prefs.optString("deviceKey", "")
        if (dk.isBlank()) {
            dk = UUID.randomUUID().toString()
            prefs.put("deviceKey", dk)
            writePrefsRaw(context, prefs)
            if (hasAnySessionCredential(prefs)) {
                writeBackupSession(context, prefs)
            }
        }
        return dk
    }

    @Synchronized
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
        val prefs = readPrefs(context)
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

        writePrefsRaw(context, prefs)
        writeBackupSession(context, prefs)
    }

    @Synchronized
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
        val prefs = readPrefs(context)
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
        writePrefsRaw(context, prefs)
        writeBackupSession(context, prefs)
    }

    @Synchronized
    fun getAuthSummaryJson(context: Context): String {
        val prefs = readPrefs(context)
        val authenticated = hasActiveSession(context)
        return JSONObject().apply {
            put("authenticated", authenticated)
            put("mode", prefs.optString("authMode", ""))
            put("authMethod", prefs.optString("authMethod", ""))
            put("label", prefs.optString("authLabel", ""))
            put("username", prefs.optString("username", ""))
            put("userId", prefs.optLong("userId", 0L))
            put("profileId", prefs.optLong("eposProfileId", 0L))
            put("profileType", prefs.optString("eposProfileType", ""))
        }.toString()
    }

    @Synchronized
    fun clearSession(context: Context) {
        val prefs = readPrefsRaw(context)
        for (k in SESSION_KEYS) {
            if (k != "deviceKey") {
                prefs.remove(k)
            }
        }
        writePrefsRaw(context, prefs)
        clearBackupSession(context)
        writeLiveCache(context, "{}")
        writeWeeksCache(context, "{}")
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
