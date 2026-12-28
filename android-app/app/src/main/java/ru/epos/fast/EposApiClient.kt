package ru.epos.fast

import android.content.ContentValues
import android.content.Context
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.webkit.MimeTypeMap
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import okhttp3.CacheControl
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.net.URLDecoder
import java.security.MessageDigest
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference

data class AuthOutcome(
    val success: Boolean,
    val message: String,
    val label: String = "",
)

data class AttachmentDownloadResult(
    val success: Boolean,
    val localFile: File?,
    val fileName: String,
    val mimeType: String,
    val message: String,
    val savedToPublic: Boolean = true,
)

data class HomeworkDraftFile(
    val file: File,
    val fileName: String,
    val mimeType: String,
)

data class QuickMarksOutcome(
    val ok: Boolean,
    val changed: Boolean,
    val sessionExpired: Boolean,
    val liveJson: JSONObject? = null,
)

object EposApiClient {
    private const val PASSWORD_SALT = "4f8202ccd76210b47b40627c621daa56"
    private const val DICT_TTL_MS = 30L * 60L * 1000L
    private const val SECONDARY_TTL_MS = 60L * 1000L
    private const val PROGRESS_TTL_MS = 45L * 1000L
    private const val BACKGROUND_PROGRESS_COOLDOWN_MS = 15L * 60L * 1000L
    private const val MAX_CACHED_WEEKS = 16
    private const val MAX_ATTACHMENT_DOWNLOAD_BYTES = 50L * 1024L * 1024L
    private const val DOWNLOAD_CACHE_TTL_MS = 24L * 60L * 60L * 1000L
    private const val MAX_DOWNLOAD_REDIRECTS = 5
    const val EDU_EPOS_BASE = "https://edu-epos.permkrai.ru"
    const val EPOS_REST_AUTHENTICATE_URL = "https://epos.permkrai.ru/rest/authenticate"
    const val UCHEBNIK_BASE = "https://uchebnik-epos.permkrai.ru"
    const val SUDIR_LOGIN_URL =
        "https://login.permkrai.ru/sps/oauth/ae?scope=openid+profile&access_type=offline&response_type=code&redirect_uri=https://uchebnik-epos.permkrai.ru/sudir&client_id=uchebnik.permkrai.ru"
    const val REGISTRATION_URL = "https://uchebnik-epos.permkrai.ru/mobile_registration"
    const val TERMS_URL = "https://uchebnik.permkrai.ru/help/documentation/termsofuse/"

    fun buildEsiaOAuthUrl(deviceKey: String): String =
        "$EDU_EPOS_BASE/authenticate/oauth?app=phone&mode=epos&sub_provider=esia&device_key=$deviceKey"

    val sharedHttpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .writeTimeout(20, TimeUnit.SECONDS)
            .followRedirects(true)
            .build()
    }

    private val client: OkHttpClient by lazy {
        sharedHttpClient.newBuilder().build()
    }

    private val quickClient: OkHttpClient by lazy {
        sharedHttpClient.newBuilder()
            .connectTimeout(5, TimeUnit.SECONDS)
            .readTimeout(7, TimeUnit.SECONDS)
            .writeTimeout(7, TimeUnit.SECONDS)
            .build()
    }

    private val downloadNoRedirectClient: OkHttpClient by lazy {
        sharedHttpClient.newBuilder()
            .followRedirects(false)
            .followSslRedirects(false)
            .build()
    }

    private val refreshMutex = Mutex()
    private val cacheMutex = Mutex()
    private val sessionGen = AtomicLong(0L)
    @Volatile
    private var lastRefreshSuccessAtMs: Long = 0L
    @Volatile
    private var cachedDictStudentId: Long = 0L
    @Volatile
    private var lastDictFetchAtMs: Long = 0L
    @Volatile
    private var lastSecondaryFetchAtMs: Long = 0L
    @Volatile
    private var lastProgressFetchAtMs: Long = 0L
    @Volatile
    private var lastBackgroundProgressAttemptAtMs: Long = 0L
    @Volatile
    private var cachedMarksYearLoadedForStudentId: Long = 0L

    fun bumpSessionGeneration(): Long = sessionGen.incrementAndGet()

    fun resetSecondaryFetchCooldown() {
        lastSecondaryFetchAtMs = 0L
    }

    fun clearMemoryCaches() {
        sessionGen.incrementAndGet()
        cachedDictStudentId = 0L
        lastDictFetchAtMs = 0L
        lastSecondaryFetchAtMs = 0L
        lastProgressFetchAtMs = 0L
        lastBackgroundProgressAttemptAtMs = 0L
        cachedMarksYearLoadedForStudentId = 0L
    }

    private inline fun <T> runSuspendCatching(block: () -> T): Result<T> {
        return try {
            Result.success(block())
        } catch (ce: CancellationException) {
            throw ce
        } catch (t: Throwable) {
            Result.failure(t)
        }
    }

    private suspend fun Call.awaitResponse(): Response {
        val delivered = AtomicReference<Response?>(null)
        val resp = suspendCancellableCoroutine<Response> { cont ->
            cont.invokeOnCancellation {
                runCatching { cancel() }
                runCatching { delivered.getAndSet(null)?.close() }
            }
            enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) {
                    if (cont.isActive) {
                        cont.resumeWith(Result.failure(e))
                    }
                }

                override fun onResponse(call: Call, response: Response) {
                    delivered.set(response)
                    if (cont.isActive) {
                        cont.resumeWith(Result.success(response))
                    } else {
                        runCatching { delivered.getAndSet(null)?.close() }
                    }
                }
            })
        }
        delivered.set(null)
        return resp
    }

    private sealed class RefreshResult {
        data class Refreshed(
            val token: String,
            val cookie: String,
            val profileId: Long,
            val userId: Long,
        ) : RefreshResult()

        data object AuthRejected : RefreshResult()
        data object NetworkOrServerError : RefreshResult()
    }

    fun md5Hex(input: String): String {
        val bytes = MessageDigest.getInstance("MD5").digest(input.toByteArray(Charsets.UTF_8))
        return bytes.joinToString("") { "%02x".format(it) }
    }

    private fun extractSetCookies(resp: okhttp3.Response): String {
        val headers = resp.headers("Set-Cookie")
        if (headers.isEmpty()) return ""
        return headers.mapNotNull { h -> h.substringBefore(';').trim().takeIf { it.contains('=') } }
            .joinToString("; ")
    }

    private val OFFICIAL_COOKIE_KEYS = listOf(
        "aid",
        "auth_token",
        "from_sudir",
        "is_auth",
        "kc_token",
        "long_token",
        "profile_id",
    )

    /**
     * Exact CookieData.cookieString() format expected by EPOS API (@Header("cookie")):
     * keeps strictly official EPOS cookie keys so stale WebView cookies never cause HTTP 403.
     */
    private fun buildCookieHeader(
        token: String,
        profileId: Long,
        rawCookie: String,
        cookieObj: JSONObject? = null,
        forceToken: Boolean = false,
        extraLongToken: String = "",
        extraKcToken: String = "",
    ): String {
        val parts = linkedMapOf<String, String>()
        val allowedExtras = setOf("SERVERID")
        rawCookie.split(';').forEach { kv ->
            val clean = kv.trim()
            val eq = clean.indexOf('=')
            if (eq > 0) {
                val k = clean.substring(0, eq).trim()
                val v = clean.substring(eq + 1).trim()
                if ((k in OFFICIAL_COOKIE_KEYS || k in allowedExtras) && v.isNotBlank() && v != "null") {
                    parts[k] = v
                }
            }
        }
        if (cookieObj != null) {
            for (k in OFFICIAL_COOKIE_KEYS) {
                if (cookieObj.has(k) && !cookieObj.isNull(k)) {
                    val v = cookieObj.opt(k)?.toString().orEmpty().trim()
                    if (v.isNotBlank() && v != "null") parts[k] = v
                }
            }
        }
        if (profileId > 0 && !parts.containsKey("profile_id")) parts["profile_id"] = profileId.toString()
        if (token.isNotBlank() && (forceToken || !parts.containsKey("auth_token"))) {
            parts["auth_token"] = token
        }
        if (extraLongToken.isNotBlank() && !parts.containsKey("long_token")) {
            parts["long_token"] = extraLongToken
        }
        if (extraKcToken.isNotBlank() && !parts.containsKey("kc_token")) {
            parts["kc_token"] = extraKcToken
        }
        if (!parts.containsKey("is_auth")) parts["is_auth"] = "true"

        val ordered = mutableListOf<String>()
        for (k in OFFICIAL_COOKIE_KEYS) {
            val v = parts[k]
            if (!v.isNullOrBlank()) ordered.add("$k=$v")
        }
        for ((k, v) in parts) {
            if (k !in OFFICIAL_COOKIE_KEYS && v.isNotBlank()) ordered.add("$k=$v")
        }
        return ordered.joinToString("; ")
    }

    private fun withCookieProfileId(cookie: String, newProfileId: Long): String {
        if (newProfileId <= 0L) return cookie
        val parts = linkedMapOf<String, String>()
        cookie.split(';').forEach { kv ->
            val eq = kv.indexOf('=')
            if (eq > 0) {
                parts[kv.substring(0, eq).trim()] = kv.substring(eq + 1).trim()
            }
        }
        parts["profile_id"] = newProfileId.toString()
        return parts.entries.joinToString("; ") { "${it.key}=${it.value}" }
    }

    /**
     * Public Mutex-guarded session refresh entrypoint.
     * Returns true if credentials were refreshed (or already refreshed concurrently).
     */
    suspend fun refreshSessionIfNeeded(context: Context): Boolean = withContext(Dispatchers.IO) {
        refreshSessionInternal(context) is RefreshResult.Refreshed
    }

    private suspend fun refreshSessionInternal(
        context: Context,
        failedCookieSnapshot: String = "",
        failedTokenSnapshot: String = "",
        httpClient: OkHttpClient = client,
    ): RefreshResult = refreshMutex.withLock {
        val prefs = RustCore.readPrefs(context)
        val curToken = prefs.optString("authToken", "")
        val curRawCookie = prefs.optString("cookieHeader", "")
            .ifBlank { prefs.optString("eposCookies", "") }
        val curProfileId = prefs.optLong("eposProfileId", 0L)
        val curUserId = prefs.optLong("userId", 0L)
        val longToken = prefs.optString("longToken", "")
            .ifBlank { extractCookieValue(curRawCookie, "long_token") }
        val kcToken = prefs.optString("kcToken", "")
            .ifBlank { extractCookieValue(curRawCookie, "kc_token") }
        val curCookie = buildCookieHeader(
            token = curToken,
            profileId = curProfileId,
            rawCookie = curRawCookie,
            extraLongToken = longToken,
            extraKcToken = kcToken,
        )

        val curAuthCookie = extractCookieValue(curCookie, "auth_token")
        val failedAuthCookie = extractCookieValue(failedCookieSnapshot, "auth_token")
        val snapshotDiffers =
            (failedAuthCookie.isNotBlank() && curAuthCookie.isNotBlank() && curAuthCookie != failedAuthCookie) ||
                (failedTokenSnapshot.isNotBlank() && curToken.isNotBlank() && curToken != failedTokenSnapshot)
        val noSnapshotAndRecent =
            failedCookieSnapshot.isBlank() &&
                failedTokenSnapshot.isBlank() &&
                (System.currentTimeMillis() - lastRefreshSuccessAtMs in 1L..8_000L)
        if ((snapshotDiffers || noSnapshotAndRecent) && curToken.isNotBlank() && curCookie.isNotBlank()) {
            return@withLock RefreshResult.Refreshed(curToken, curCookie, curProfileId, curUserId)
        }

        val mobileToken = prefs.optString("mobileToken", "")
        val deviceKey = prefs.optString("deviceKey", "")
            .ifBlank { RustCore.getOrCreateDeviceKey(context) }

        var sawExplicitAuthRejection = false
        var sawNetworkError = false
        var sawServerError = false

        // 1) Try GET $EDU_EPOS_BASE/authenticate with mobileToken first (official kp.b.o() overwrites longToken with mobileToken),
        // then fallback to longToken. Never hit dead epos.permkrai.ru/rest/authenticate (returns 404 HTML).
        val rsaaTokens = listOf(mobileToken, longToken)
            .map { it.trim() }
            .filter { it.isNotBlank() }
            .distinct()
        for (refreshTok in rsaaTokens) {
            val attempt = runSuspendCatching {
                val req = Request.Builder()
                    .url("$EDU_EPOS_BASE/authenticate")
                    .get()
                    .header("Accept", "application/json")
                    .header("User-Agent", "okhttp/4.12.0")
                    .header("token", refreshTok)
                    .build()
                httpClient.newCall(req).awaitResponse().use { resp ->
                    val body = resp.body?.string().orEmpty()
                    val setCookies = extractSetCookies(resp)
                    Triple(resp.code, body, setCookies)
                }
            }
            if (attempt.isFailure) {
                sawNetworkError = true
                continue
            }
            val (code, body, setCookies) = attempt.getOrThrow()
            if (code in 200..299) {
                val authObj = runCatching { JSONObject(body) }.getOrNull()
                if (authObj != null) {
                    val cookiesObj = authObj.optJSONObject("cookies")
                    val newPid = cookiesObj?.opt("profile_id")?.toString()?.toLongOrNull()
                        ?: authObj.optLong("profile_id", 0L).takeIf { it > 0L }
                        ?: curProfileId
                    val newLongTok = cookiesObj?.optString("long_token", "").orEmpty()
                        .ifBlank { authObj.optString("long_token", "") }
                        .ifBlank { extractCookieValue(setCookies, "long_token") }
                    val newKcTok = cookiesObj?.optString("kc_token", "").orEmpty()
                        .ifBlank { authObj.optString("kc_token", "") }
                        .ifBlank { extractCookieValue(setCookies, "kc_token") }
                    val newMobileTok = authObj.optString("mobile_token", "")
                        .ifBlank { cookiesObj?.optString("mobile_token", "").orEmpty() }
                    val setAuthTok = extractCookieValue(setCookies, "auth_token")
                    val newAuthTok = cookiesObj?.optString("auth_token", "").orEmpty()
                        .ifBlank { authObj.optString("auth_token", "") }
                        .ifBlank { authObj.optString("authentication_token", "") }
                        .ifBlank { authObj.optString("token", "") }
                        .ifBlank { setAuthTok }
                        .ifBlank { newMobileTok }

                    if (newAuthTok.isNotBlank()) {
                        val effectiveToken = newAuthTok
                        val rawMerged = listOf(curRawCookie, setCookies).filter { it.isNotBlank() }.joinToString("; ")
                        val mergedCookie = buildCookieHeader(
                            token = effectiveToken,
                            profileId = newPid,
                            rawCookie = rawMerged,
                            cookieObj = cookiesObj,
                            forceToken = true,
                            extraLongToken = newLongTok.ifBlank { longToken },
                            extraKcToken = newKcTok.ifBlank { kcToken },
                        )
                        RustCore.updateSessionTokens(
                            context = context,
                            token = effectiveToken,
                            cookieHeader = mergedCookie,
                            longToken = newLongTok,
                            kcToken = newKcTok,
                            mobileToken = newMobileTok,
                            profileId = newPid,
                            deviceKey = deviceKey,
                        )
                        lastRefreshSuccessAtMs = System.currentTimeMillis()
                        return@withLock RefreshResult.Refreshed(effectiveToken, mergedCookie, newPid, curUserId)
                    }
                }
                sawServerError = true
            } else if (code == 401 || code == 403 || code == 400 || code == 422) {
                sawExplicitAuthRejection = true
            } else if (code in 500..599 || code == 429) {
                sawServerError = true
            }
        }

        // 2) Optional JSON fallback via /authenticate/loginEom only if it actually returns fresh JSON auth tokens
        // (edu-epos /authenticate/loginEom returns empty HTTP 200 + Set-Cookie: waf_cookie=..., which must NEVER count as refreshed).
        val eomAuthToken = curToken.ifBlank { mobileToken }.ifBlank { longToken }.ifBlank { kcToken }
        val eomInputCookie = buildCookieHeader(
            token = eomAuthToken,
            profileId = curProfileId,
            rawCookie = curRawCookie,
            extraLongToken = longToken,
            extraKcToken = kcToken,
        )
        if (!sawNetworkError && !sawServerError && (kcToken.isNotBlank() || eomAuthToken.isNotBlank())) {
            val eomAttempt = runSuspendCatching {
                val req = Request.Builder()
                    .url("$EDU_EPOS_BASE/authenticate/loginEom")
                    .get()
                    .header("Accept", "application/json")
                    .header("User-Agent", "okhttp/4.12.0")
                    .apply {
                        if (eomAuthToken.isNotBlank()) header("Auth-Token", eomAuthToken)
                        if (curProfileId > 0L) header("Profile-Id", curProfileId.toString())
                        if (eomInputCookie.isNotBlank()) header("Cookie", eomInputCookie)
                        if (deviceKey.isNotBlank()) header("Device-Key", deviceKey)
                        if (kcToken.isNotBlank()) header("Kc-Token", kcToken)
                    }
                    .build()
                httpClient.newCall(req).awaitResponse().use { resp ->
                    val body = resp.body?.string().orEmpty()
                    val setCookies = extractSetCookies(resp)
                    Triple(resp.code, body, setCookies)
                }
            }
            if (eomAttempt.isSuccess) {
                val (code, body, setCookies) = eomAttempt.getOrThrow()
                if (code in 200..299 && body.trimStart().startsWith("{")) {
                    val eomJson = runCatching { JSONObject(body) }.getOrNull()
                    val cookiesObj = eomJson?.optJSONObject("cookies")
                    val eomSetAuthTok = extractCookieValue(setCookies, "auth_token")
                    val eomToken = eomJson?.optString("authentication_token", "").orEmpty()
                        .ifBlank { eomJson?.optString("auth_token", "").orEmpty() }
                        .ifBlank { eomJson?.optString("token", "").orEmpty() }
                        .ifBlank { eomJson?.optString("authToken", "").orEmpty() }
                        .ifBlank { cookiesObj?.optString("auth_token", "").orEmpty() }
                        .ifBlank { eomSetAuthTok }
                    val eomMobile = eomJson?.optString("mobile_token", "").orEmpty()
                        .ifBlank { cookiesObj?.optString("mobile_token", "").orEmpty() }
                    val eomLong = cookiesObj?.optString("long_token", "").orEmpty()
                        .ifBlank { eomJson?.optString("long_token", "").orEmpty() }
                        .ifBlank { extractCookieValue(setCookies, "long_token") }
                    val eomKc = cookiesObj?.optString("kc_token", "").orEmpty()
                        .ifBlank { eomJson?.optString("kc_token", "").orEmpty() }
                        .ifBlank { extractCookieValue(setCookies, "kc_token") }
                    val eomPid = cookiesObj?.opt("profile_id")?.toString()?.toLongOrNull()
                        ?: eomJson?.optLong("profile_id", 0L)?.takeIf { it > 0L }
                        ?: curProfileId

                    val effectiveToken = eomToken.ifBlank { eomMobile }
                    if (effectiveToken.isNotBlank() && effectiveToken != curToken) {
                        val rawMerged = listOf(curRawCookie, setCookies).filter { it.isNotBlank() }.joinToString("; ")
                        val mergedCookie = buildCookieHeader(
                            token = effectiveToken,
                            profileId = eomPid,
                            rawCookie = rawMerged,
                            cookieObj = cookiesObj,
                            forceToken = true,
                            extraLongToken = eomLong.ifBlank { longToken },
                            extraKcToken = eomKc.ifBlank { kcToken },
                        )
                        RustCore.updateSessionTokens(
                            context = context,
                            token = effectiveToken,
                            cookieHeader = mergedCookie,
                            longToken = eomLong,
                            kcToken = eomKc,
                            mobileToken = eomMobile,
                            profileId = eomPid,
                            deviceKey = deviceKey,
                        )
                        lastRefreshSuccessAtMs = System.currentTimeMillis()
                        return@withLock RefreshResult.Refreshed(effectiveToken, mergedCookie, eomPid, curUserId)
                    }
                } else if (code == 401 || code == 403) {
                    sawExplicitAuthRejection = true
                }
            }
        }

        return@withLock when {
            sawExplicitAuthRejection && !sawNetworkError && !sawServerError -> RefreshResult.AuthRejected
            rsaaTokens.isEmpty() && !sawNetworkError && !sawServerError -> RefreshResult.AuthRejected
            sawNetworkError || sawServerError -> RefreshResult.NetworkOrServerError
            else -> RefreshResult.AuthRejected
        }
    }

    private suspend fun executeWithAuthRetry(
        context: Context,
        cookie: String,
        token: String,
        studentCookieOverride: Long = 0L,
        authRejectedFlag: AtomicBoolean? = null,
        httpClient: OkHttpClient = client,
        block: suspend (activeCookie: String, activeToken: String) -> Pair<Int, String>,
    ): Triple<Int, String, Pair<String, String>> {
        val first = runSuspendCatching { block(cookie, token) }.getOrElse { 0 to "" }
        if (first.first != 401 && first.first != 403) {
            return Triple(first.first, first.second, cookie to token)
        }
        return when (val rr = refreshSessionInternal(context, cookie, token, httpClient = httpClient)) {
            is RefreshResult.Refreshed -> {
                val refreshedCookie = if (studentCookieOverride > 0L) {
                    withCookieProfileId(rr.cookie, studentCookieOverride)
                } else {
                    rr.cookie
                }
                val retry = runSuspendCatching { block(refreshedCookie, rr.token) }.getOrElse { 0 to "" }
                Triple(retry.first, retry.second, refreshedCookie to rr.token)
            }
            is RefreshResult.AuthRejected -> {
                authRejectedFlag?.set(true)
                Triple(first.first, first.second, cookie to token)
            }
            is RefreshResult.NetworkOrServerError -> {
                Triple(first.first, first.second, cookie to token)
            }
        }
    }

    private data class ResolvedUserChain(
        val fullName: String,
        val userId: Long,
        val profileId: Long,
        val roleType: String,
        val studentId: Long,
        val aclUserObj: JSONObject?,
        val coreUserDataObj: JSONObject?,
        val httpError: String = "",
        val authRejected: Boolean = false,
        val activeCookie: String = "",
        val activeToken: String = "",
        val hadSuccess: Boolean = false,
    )

    /**
     * Follows AuthHelper.authEsia chain:
     * 1) GET /core/api/profiles?ids=<profileId> -> UserData(user_id, type, user.{first/last/middle})
     * 2) GET /acl/api/users?ids=<userId> -> ProfileData(profiles[] with student/parent/teacher)
     */
    private suspend fun resolveUserChain(
        context: Context,
        cookie: String,
        token: String,
        profileIdHint: Long,
        userIdHint: Long = 0L,
        allowRefresh: Boolean = false,
    ): ResolvedUserChain {
        var activeCookie = cookie
        var activeToken = token
        var resolvedUserId = userIdHint
        var resolvedProfileId = profileIdHint
        var coreUserObj: JSONObject? = null
        var fullName = ""
        var roleType = ""
        var studentId = 0L
        var hadSuccess = false
        val authRejectedFlag = AtomicBoolean(false)

        // Step 1: GET /core/api/profiles?ids=<profileId>
        val coreQuery = if (profileIdHint > 0) "?ids=$profileIdHint" else ""
        var cCode: Int
        var cBody: String
        if (allowRefresh) {
            val step1 = executeWithAuthRetry(context, activeCookie, activeToken, authRejectedFlag = authRejectedFlag) { c, t ->
                getJsonString("$EDU_EPOS_BASE/core/api/profiles$coreQuery", c, t)
            }
            cCode = step1.first
            cBody = step1.second
            activeCookie = step1.third.first
            activeToken = step1.third.second
        } else {
            val raw = runSuspendCatching {
                getJsonString("$EDU_EPOS_BASE/core/api/profiles$coreQuery", activeCookie, activeToken)
            }.getOrDefault(0 to "")
            cCode = raw.first
            cBody = raw.second
        }

        // Fallback to /core/api/profiles/<profileId> if list query returned empty or non-2xx
        if ((cCode !in 200..299 || cBody.trim() in setOf("", "[]", "{}")) && profileIdHint > 0L && !authRejectedFlag.get()) {
            val alt = if (allowRefresh) {
                val r = executeWithAuthRetry(context, activeCookie, activeToken, authRejectedFlag = authRejectedFlag) { c, t ->
                    getJsonString("$EDU_EPOS_BASE/core/api/profiles/$profileIdHint", c, t)
                }
                activeCookie = r.third.first
                activeToken = r.third.second
                r.first to r.second
            } else {
                runSuspendCatching {
                    getJsonString("$EDU_EPOS_BASE/core/api/profiles/$profileIdHint", activeCookie, activeToken)
                }.getOrDefault(0 to "")
            }
            if (alt.first in 200..299 && alt.second.isNotBlank()) {
                cCode = alt.first
                cBody = alt.second
            }
        }

        if (authRejectedFlag.get()) {
            return ResolvedUserChain("", 0L, profileIdHint, "", 0L, null, null, "$cCode", authRejected = true, activeCookie = activeCookie, activeToken = activeToken)
        }
        if (cCode in 200..299) hadSuccess = true
        var errTrace = if (cCode !in 200..299) "profiles:$cCode" else ""

        if (cCode in 200..299 && cBody.isNotBlank()) {
            coreUserObj = runCatching {
                val t = cBody.trim()
                when {
                    t.startsWith("[") -> JSONArray(t).optJSONObject(0)
                    t.startsWith("{") -> JSONObject(t)
                    else -> null
                }
            }.getOrNull()

            if (coreUserObj != null) {
                if (resolvedProfileId <= 0L) resolvedProfileId = coreUserObj.optLong("id", 0L)
                if (resolvedUserId <= 0L) resolvedUserId = coreUserObj.optLong("user_id", 0L)
                roleType = coreUserObj.optString("type", "")
                if (roleType == "student" && resolvedProfileId > 0L) {
                    studentId = resolvedProfileId
                }
                val uParams = coreUserObj.optJSONObject("user") ?: coreUserObj
                fullName = listOf(
                    uParams.optString("last_name", ""),
                    uParams.optString("first_name", ""),
                    uParams.optString("middle_name", ""),
                ).filter { it.isNotBlank() }.joinToString(" ")
            }
        }

        // Step 2: GET /acl/api/users?ids=<userId>
        var aclObj: JSONObject? = null
        val aclIdToQuery = if (resolvedUserId > 0L) resolvedUserId else resolvedProfileId
        if (aclIdToQuery > 0L) {
            val aCode: Int
            val aBody: String
            if (allowRefresh) {
                val step2 = executeWithAuthRetry(context, activeCookie, activeToken, authRejectedFlag = authRejectedFlag) { c, t ->
                    getJsonString("$EDU_EPOS_BASE/acl/api/users?ids=$aclIdToQuery", c, t)
                }
                aCode = step2.first
                aBody = step2.second
                activeCookie = step2.third.first
                activeToken = step2.third.second
            } else {
                val raw = runSuspendCatching {
                    getJsonString("$EDU_EPOS_BASE/acl/api/users?ids=$aclIdToQuery", activeCookie, activeToken)
                }.getOrDefault(0 to "")
                aCode = raw.first
                aBody = raw.second
            }

            if (authRejectedFlag.get()) {
                return ResolvedUserChain(fullName, resolvedUserId, resolvedProfileId, roleType, studentId, null, coreUserObj, "$aCode", authRejected = true, activeCookie = activeCookie, activeToken = activeToken, hadSuccess = hadSuccess)
            }
            if (aCode in 200..299) hadSuccess = true
            if (aCode !in 200..299 && errTrace.isBlank()) {
                errTrace = "acl:$aCode"
            }
            if (aCode in 200..299 && aBody.isNotBlank()) {
                aclObj = runCatching {
                    val t = aBody.trim()
                    when {
                        t.startsWith("[") -> JSONArray(t).optJSONObject(0)
                        t.startsWith("{") -> JSONObject(t)
                        else -> null
                    }
                }.getOrNull()
            }
        }

        if (aclObj != null) {
            if (resolvedUserId <= 0L) resolvedUserId = aclObj.optLong("id", 0L)
            val aclName = listOf(
                aclObj.optString("last_name", ""),
                aclObj.optString("first_name", ""),
                aclObj.optString("middle_name", ""),
            ).filter { it.isNotBlank() }.joinToString(" ")
            if (aclName.isNotBlank()) fullName = aclName

            val roles = aclObj.optJSONArray("profiles")
            if (roles != null) {
                for (i in 0 until roles.length()) {
                    val rp = roles.optJSONObject(i) ?: continue
                    val rt = rp.optString("type", "")
                    if (rt == "student" && (rp.optBoolean("is_default", false) || studentId == 0L)) {
                        studentId = rp.optLong("id", 0L)
                        roleType = "student"
                    } else if (rt == "parent" && studentId == 0L) {
                        val children = rp.optJSONArray("children_profile_ids")
                        if (children != null && children.length() > 0) {
                            studentId = children.optLong(0, 0L)
                        }
                        if (roleType.isBlank()) roleType = "parent"
                    } else if (roleType.isBlank() && rt.isNotBlank()) {
                        roleType = rt
                    }
                }
            }
        }

        return ResolvedUserChain(
            fullName = fullName,
            userId = resolvedUserId,
            profileId = resolvedProfileId,
            roleType = roleType,
            studentId = studentId,
            aclUserObj = aclObj,
            coreUserDataObj = coreUserObj,
            httpError = errTrace,
            authRejected = false,
            activeCookie = activeCookie,
            activeToken = activeToken,
            hadSuccess = hadSuccess,
        )
    }

    private suspend fun loginEomAndPersist(
        context: Context,
        mode: String,
        sessionJson: JSONObject,
        extraCookies: String = "",
        usernameHint: String = "",
        authMethod: String = "",
    ): AuthOutcome {
        val deviceKey = RustCore.getOrCreateDeviceKey(context)
        val userId = sessionJson.optLong("id", sessionJson.optLong("user_id", 0L))
        val sessionCookiesObj = sessionJson.optJSONObject("cookies")
        var token = sessionJson.optString("authentication_token", "")
            .ifBlank { sessionJson.optString("auth_token", "") }
            .ifBlank { sessionJson.optString("token", "") }
            .ifBlank { sessionCookiesObj?.optString("auth_token", "").orEmpty() }
        var mobileToken = sessionJson.optString("mobile_token", "")
            .ifBlank { sessionCookiesObj?.optString("mobile_token", "").orEmpty() }
        var longToken = sessionCookiesObj?.optString("long_token", "").orEmpty()
            .ifBlank { sessionJson.optString("long_token", "") }
            .ifBlank { extractCookieValue(extraCookies, "long_token") }
        var kcToken = sessionCookiesObj?.optString("kc_token", "").orEmpty()
            .ifBlank { sessionJson.optString("kc_token", "") }
            .ifBlank { extractCookieValue(extraCookies, "kc_token") }

        val profiles = sessionJson.optJSONArray("profiles") ?: JSONArray()
        val firstProfile = if (profiles.length() > 0) profiles.optJSONObject(0) else null
        var profileId = firstProfile?.optLong("id", firstProfile.optLong("profile_id", 0L))
            ?: sessionCookiesObj?.opt("profile_id")?.toString()?.toLongOrNull()
            ?: 0L
        var cookieHeader = buildCookieHeader(
            token = token.ifBlank { mobileToken },
            profileId = profileId,
            rawCookie = extraCookies,
            cookieObj = sessionCookiesObj,
            extraLongToken = longToken,
            extraKcToken = kcToken,
        )

        if (token.isNotBlank() || mobileToken.isNotBlank() || kcToken.isNotBlank()) {
            runSuspendCatching {
                val eomAuthHdr = token.ifBlank { mobileToken }.ifBlank { kcToken }
                val req = Request.Builder()
                    .url("$EDU_EPOS_BASE/authenticate/loginEom")
                    .get()
                    .header("Accept", "application/json")
                    .header("Auth-Token", eomAuthHdr)
                    .apply {
                        if (profileId > 0) header("Profile-Id", profileId.toString())
                        if (cookieHeader.isNotBlank()) header("Cookie", cookieHeader)
                        if (deviceKey.isNotBlank()) header("Device-Key", deviceKey)
                        if (kcToken.isNotBlank()) header("Kc-Token", kcToken)
                    }
                    .build()
                client.newCall(req).awaitResponse().use { r ->
                    val bodyStr = r.body?.string().orEmpty()
                    val setCookies = extractSetCookies(r)
                    val eomJson = runCatching { JSONObject(bodyStr) }.getOrNull()
                    val eomCookiesObj = eomJson?.optJSONObject("cookies")

                    val eomToken = eomJson?.optString("authentication_token", "").orEmpty()
                        .ifBlank { eomJson?.optString("auth_token", "").orEmpty() }
                        .ifBlank { eomJson?.optString("token", "").orEmpty() }
                        .ifBlank { eomCookiesObj?.optString("auth_token", "").orEmpty() }
                    val eomMobile = eomJson?.optString("mobile_token", "").orEmpty()
                        .ifBlank { eomCookiesObj?.optString("mobile_token", "").orEmpty() }
                    val eomLong = eomCookiesObj?.optString("long_token", "").orEmpty()
                        .ifBlank { eomJson?.optString("long_token", "").orEmpty() }
                        .ifBlank { extractCookieValue(setCookies, "long_token") }
                    val eomKc = eomCookiesObj?.optString("kc_token", "").orEmpty()
                        .ifBlank { eomJson?.optString("kc_token", "").orEmpty() }
                        .ifBlank { extractCookieValue(setCookies, "kc_token") }
                    val eomPid = eomCookiesObj?.opt("profile_id")?.toString()?.toLongOrNull()
                        ?: eomJson?.optLong("profile_id", 0L)?.takeIf { it > 0L }
                        ?: 0L

                    if (eomToken.isNotBlank()) token = eomToken
                    if (eomMobile.isNotBlank()) mobileToken = eomMobile
                    if (eomLong.isNotBlank()) longToken = eomLong
                    if (eomKc.isNotBlank()) kcToken = eomKc
                    if (eomPid > 0L) profileId = eomPid

                    val mergedRaw = listOf(cookieHeader, setCookies).filter { it.isNotBlank() }.joinToString("; ")
                    cookieHeader = buildCookieHeader(
                        token = token.ifBlank { mobileToken },
                        profileId = profileId,
                        rawCookie = mergedRaw,
                        cookieObj = eomCookiesObj,
                        forceToken = eomToken.isNotBlank(),
                        extraLongToken = longToken,
                        extraKcToken = kcToken,
                    )
                }
            }
        }

        val effectiveToken = token.ifBlank { mobileToken }.ifBlank { longToken }
        val chain = resolveUserChain(context, cookieHeader, effectiveToken, profileId, userId, allowRefresh = false)
        val rawName = listOf(
            sessionJson.optString("last_name", ""),
            sessionJson.optString("first_name", ""),
            sessionJson.optString("middle_name", ""),
        ).filter { it.isNotBlank() }.joinToString(" ")
        val finalName = chain.fullName.ifBlank { rawName }.ifBlank { sessionJson.optString("email", "Профиль ЭПОС") }
        val finalProfiles = chain.aclUserObj?.optJSONArray("profiles") ?: profiles
        val finalUsername = usernameHint.ifBlank { sessionJson.optString("login", "") }
            .ifBlank { sessionJson.optString("email", "") }
            .ifBlank { finalName }
        val finalAuthMethod = authMethod.ifBlank { mode }

        RustCore.saveSession(
            context = context,
            mode = mode,
            label = finalName,
            token = effectiveToken,
            cookieHeader = cookieHeader,
            userId = if (chain.userId > 0) chain.userId else userId,
            profileId = if (chain.profileId > 0) chain.profileId else profileId,
            profileType = chain.roleType.ifBlank { firstProfile?.optString("type", "").orEmpty() },
            profilesJson = finalProfiles.toString(),
            studentProfileId = chain.studentId,
            longToken = longToken,
            kcToken = kcToken,
            mobileToken = mobileToken,
            deviceKey = deviceKey,
            username = finalUsername,
            authMethod = finalAuthMethod,
        )
        return AuthOutcome(true, "Вход выполнен: $finalName", finalName)
    }

    suspend fun loginWithPassword(context: Context, login: String, password: String): AuthOutcome =
        withContext(Dispatchers.IO) {
            val cleanLogin = login.trim()
            val hash1 = md5Hex(password + PASSWORD_SALT)
            val hash2 = md5Hex(password)
            val payload = JSONObject().apply {
                put("login", cleanLogin)
                put("password_hash", hash1)
                put("password_hash2", hash2)
            }.toString()

            try {
                val req = Request.Builder()
                    .url("$UCHEBNIK_BASE/api/sessions")
                    .post(payload.toRequestBody("application/json; charset=utf-8".toMediaType()))
                    .header("Accept", "application/json")
                    .header("User-Agent", "mobile")
                    .build()

                client.newCall(req).awaitResponse().use { resp ->
                    val body = resp.body?.string().orEmpty()
                    val setCookies = extractSetCookies(resp)
                    if (!resp.isSuccessful) {
                        val errObj = runCatching { JSONObject(body) }.getOrNull()
                        val msg = errObj?.optString("message", "")
                            ?.ifBlank { errObj.optString("error", "") }
                            .orEmpty()
                        return@withContext AuthOutcome(
                            false,
                            when {
                                resp.code == 401 || resp.code == 403 || resp.code == 422 ->
                                    msg.ifBlank { "Неверный логин или пароль" }
                                msg.isNotBlank() -> "$msg (HTTP ${resp.code})"
                                else -> "Ошибка входа (HTTP ${resp.code})"
                            }
                        )
                    }
                    val sessionJson = JSONObject(body)
                    loginEomAndPersist(
                        context = context,
                        mode = "ЭПОС",
                        sessionJson = sessionJson,
                        extraCookies = setCookies,
                        usernameHint = cleanLogin,
                        authMethod = "password",
                    )
                }
            } catch (ce: CancellationException) {
                throw ce
            } catch (t: Throwable) {
                AuthOutcome(false, "Не удалось соединиться с сервером ЭПОС: ${t.localizedMessage ?: t.javaClass.simpleName}")
            }
        }

    /**
     * Exact official RSAAAuthFragment -> EposApi.getAuthToken(@Header("token") longToken) exchange
     * Never mixes WebView cookies into /authenticate or stored EPOS Cookie header.
     */
    suspend fun exchangeEsiaCode(
        context: Context,
        code: String,
        _webCookies: String = "",
        authMethod: String = "esia",
    ): AuthOutcome =
        withContext(Dispatchers.IO) {
            try {
                val deviceKey = RustCore.getOrCreateDeviceKey(context)
                val req = Request.Builder()
                    .url("$EDU_EPOS_BASE/authenticate")
                    .get()
                    .header("Accept", "application/json")
                    .header("User-Agent", "okhttp/4.12.0")
                    .header("token", code)
                    .build()

                client.newCall(req).awaitResponse().use { resp ->
                    val body = resp.body?.string().orEmpty()
                    val setCookies = extractSetCookies(resp)
                    if (!resp.isSuccessful) {
                        return@withContext AuthOutcome(false, "Сервер ЭПОС отклонил токен ЕСИА (HTTP ${resp.code})")
                    }
                    val authObj = runCatching { JSONObject(body) }.getOrNull()
                        ?: return@withContext AuthOutcome(false, "Некорректный ответ авторизации ЭПОС")

                    val cookiesObj = authObj.optJSONObject("cookies")
                    val pid = cookiesObj?.opt("profile_id")?.toString()?.toLongOrNull()
                        ?: authObj.optLong("profile_id", 0L)
                    val longTok = cookiesObj?.optString("long_token", "").orEmpty()
                        .ifBlank { authObj.optString("long_token", "") }
                        .ifBlank { extractCookieValue(setCookies, "long_token") }
                    val kcTok = cookiesObj?.optString("kc_token", "").orEmpty()
                        .ifBlank { authObj.optString("kc_token", "") }
                        .ifBlank { extractCookieValue(setCookies, "kc_token") }
                    val mobileTok = authObj.optString("mobile_token", "")
                        .ifBlank { cookiesObj?.optString("mobile_token", "").orEmpty() }
                    val authTok = cookiesObj?.optString("auth_token", "").orEmpty()
                        .ifBlank { authObj.optString("auth_token", "") }
                        .ifBlank { authObj.optString("authentication_token", "") }
                        .ifBlank { mobileTok }
                        .ifBlank { longTok }

                    val fullCookie = buildCookieHeader(
                        token = authTok,
                        profileId = pid,
                        rawCookie = setCookies,
                        cookieObj = cookiesObj,
                        forceToken = authTok.isNotBlank(),
                        extraLongToken = longTok,
                        extraKcToken = kcTok,
                    )
                    val chain = resolveUserChain(context, fullCookie, authTok, pid, allowRefresh = false)
                    if (chain.fullName.isBlank() && chain.coreUserDataObj == null && chain.aclUserObj == null && pid <= 0L) {
                        return@withContext AuthOutcome(false, "Не удалось загрузить профиль ЭПОС после ЕСИА (${chain.httpError})")
                    }

                    val label = chain.fullName.ifBlank { "Профиль #$pid" }
                    val aclProfiles = chain.aclUserObj?.optJSONArray("profiles") ?: JSONArray()
                    val username = authObj.optString("username", "")
                        .ifBlank { chain.aclUserObj?.optString("email", "").orEmpty() }
                        .ifBlank { label }

                    RustCore.saveSession(
                        context = context,
                        mode = "ЕСИА",
                        label = label,
                        token = authTok,
                        cookieHeader = fullCookie,
                        userId = chain.userId,
                        profileId = if (chain.profileId > 0) chain.profileId else pid,
                        profileType = chain.roleType,
                        profilesJson = aclProfiles.toString(),
                        studentProfileId = chain.studentId,
                        longToken = longTok,
                        kcToken = kcTok,
                        mobileToken = mobileTok,
                        deviceKey = deviceKey,
                        username = username,
                        authMethod = authMethod.ifBlank { "esia" },
                    )
                    return@withContext AuthOutcome(true, "Вход выполнен: $label", label)
                }
            } catch (ce: CancellationException) {
                throw ce
            } catch (t: Throwable) {
                AuthOutcome(false, "Ошибка сети при обмене токена ЕСИА: ${t.localizedMessage ?: t.javaClass.simpleName}")
            }
        }

    suspend fun exchangeSudirCode(context: Context, code: String, webCookies: String): AuthOutcome =
        withContext(Dispatchers.IO) {
            try {
                val url = "$UCHEBNIK_BASE/api/sudir/oauth/te?code=${java.net.URLEncoder.encode(code, "UTF-8")}&is_mobile=true"
                val req = Request.Builder()
                    .url(url)
                    .get()
                    .header("Accept", "application/json")
                    .header("User-Agent", "mobile")
                    .apply { if (webCookies.isNotBlank()) header("Cookie", webCookies) }
                    .build()

                client.newCall(req).awaitResponse().use { resp ->
                    val body = resp.body?.string().orEmpty()
                    val setCookies = extractSetCookies(resp)
                    val combinedCookies = listOf(webCookies, setCookies).filter { it.isNotBlank() }.joinToString("; ")
                    if (resp.isSuccessful && body.trimStart().startsWith("{")) {
                        val json = JSONObject(body)
                        return@withContext loginEomAndPersist(
                            context = context,
                            mode = "permkrai.ru",
                            sessionJson = json,
                            extraCookies = combinedCookies,
                            authMethod = "sudir",
                        )
                    }
                    return@withContext AuthOutcome(false, "Не удалось завершить вход через permkrai.ru (HTTP ${resp.code})")
                }
            } catch (ce: CancellationException) {
                throw ce
            } catch (t: Throwable) {
                AuthOutcome(false, "Ошибка сети при входе через permkrai.ru: ${t.localizedMessage ?: t.javaClass.simpleName}")
            }
        }

    suspend fun completeWebViewCookieSession(context: Context, cookies: String): AuthOutcome =
        withContext(Dispatchers.IO) {
            if (cookies.isBlank()) {
                return@withContext AuthOutcome(false, "Не получены cookie сессии ЭПОС")
            }
            val deviceKey = RustCore.getOrCreateDeviceKey(context)
            val authToken = extractCookieValue(cookies, "auth_token")
            val longTok = extractCookieValue(cookies, "long_token")
            val kcTok = extractCookieValue(cookies, "kc_token")
            val token = authToken.ifBlank { longTok }
            val pid = extractCookieValue(cookies, "profile_id").toLongOrNull() ?: 0L

            val fullCookie = buildCookieHeader(
                token = token,
                profileId = pid,
                rawCookie = cookies,
                extraLongToken = longTok,
                extraKcToken = kcTok,
            )
            val chain = resolveUserChain(context, fullCookie, token, pid, allowRefresh = false)
            if (chain.coreUserDataObj == null && chain.aclUserObj == null) {
                return@withContext AuthOutcome(false, "Сервер ЭПОС не подтвердил cookie сессии")
            }
            val label = chain.fullName.ifBlank { "Профиль #${chain.profileId}" }
            val aclProfiles = chain.aclUserObj?.optJSONArray("profiles") ?: JSONArray()
            val username = chain.aclUserObj?.optString("email", "").orEmpty().ifBlank { label }

            RustCore.saveSession(
                context = context,
                mode = "ЕСИА",
                label = label,
                token = token,
                cookieHeader = fullCookie,
                userId = chain.userId,
                profileId = if (chain.profileId > 0) chain.profileId else pid,
                profileType = chain.roleType,
                profilesJson = aclProfiles.toString(),
                studentProfileId = chain.studentId,
                longToken = longTok,
                kcToken = kcTok,
                deviceKey = deviceKey,
                username = username,
                authMethod = "webview_cookie",
            )
            AuthOutcome(true, "Вход выполнен: $label", label)
        }

    private suspend fun getJsonString(
        url: String,
        cookie: String,
        _authToken: String = "",
        httpClient: OkHttpClient = client,
    ): Pair<Int, String> {
        val req = Request.Builder()
            .url(url)
            .get()
            .cacheControl(CacheControl.FORCE_NETWORK)
            .header("Accept", "application/json")
            .header("Cache-Control", "no-cache, no-store")
            .header("Pragma", "no-cache")
            .header("User-Agent", "okhttp/4.12.0")
            .apply {
                if (cookie.isNotBlank()) header("cookie", cookie)
            }
            .build()
        return httpClient.newCall(req).awaitResponse().use { resp ->
            resp.code to resp.body?.string().orEmpty()
        }
    }

    private fun extractTeacherDisplayName(obj: JSONObject?): String {
        if (obj == null) return ""
        val directFio = listOf("last_name", "first_name", "middle_name")
            .map { obj.optString(it, "").trim().takeUnless { s -> s.equals("null", true) }.orEmpty() }
            .filter { it.isNotBlank() }
            .joinToString(" ")
        if (directFio.isNotBlank()) return directFio
        for (key in listOf("full_name", "user_name", "name", "short_name")) {
            val v = obj.optString(key, "").trim()
            if (v.isNotBlank() && !v.equals("null", ignoreCase = true)) return v
        }
        val nestedUser = obj.optJSONObject("user")
        if (nestedUser != null) {
            val nested = extractTeacherDisplayName(nestedUser)
            if (nested.isNotBlank()) return nested
        }
        return ""
    }

    private fun collectTeacherIdsFromJson(obj: JSONObject?, outIds: MutableSet<Long>) {
        if (obj == null) return
        val tid = obj.optLong("teacher_id", 0L)
        if (tid > 0L) outIds.add(tid)
        val tids = obj.optJSONArray("teacher_ids")
        if (tids != null) {
            for (i in 0 until tids.length()) {
                val id = tids.optLong(i, 0L)
                if (id > 0L) outIds.add(id)
            }
        }
        val tObj = obj.optJSONObject("teacher")
        if (tObj != null) {
            val id = tObj.optLong("id", 0L)
            if (id > 0L) outIds.add(id)
        }
        val teachers = obj.optJSONArray("teachers")
        if (teachers != null) {
            for (i in 0 until teachers.length()) {
                val item = teachers.opt(i)
                when (item) {
                    is Number -> item.toLong().takeIf { it > 0L }?.let { outIds.add(it) }
                    is JSONObject -> item.optLong("id", 0L).takeIf { it > 0L }?.let { outIds.add(it) }
                }
            }
        }
    }

    private suspend fun postJsonString(url: String, jsonBody: String, cookie: String, _authToken: String = ""): Pair<Int, String> {
        val req = Request.Builder()
            .url(url)
            .post(jsonBody.toRequestBody("application/json; charset=utf-8".toMediaType()))
            .header("Accept", "application/json")
            .header("User-Agent", "okhttp/4.12.0")
            .apply {
                if (cookie.isNotBlank()) header("cookie", cookie)
            }
            .build()
        return client.newCall(req).awaitResponse().use { resp ->
            resp.code to resp.body?.string().orEmpty()
        }
    }

    private suspend fun putJsonString(url: String, jsonBody: String, cookie: String, _authToken: String = ""): Pair<Int, String> {
        val req = Request.Builder()
            .url(url)
            .put(jsonBody.toRequestBody("application/json; charset=utf-8".toMediaType()))
            .header("Accept", "application/json")
            .header("User-Agent", "okhttp/4.12.0")
            .apply {
                if (cookie.isNotBlank()) header("cookie", cookie)
            }
            .build()
        return client.newCall(req).awaitResponse().use { resp ->
            resp.code to resp.body?.string().orEmpty()
        }
    }

    private suspend fun deleteRequest(url: String, cookie: String, _authToken: String = ""): Int {
        val req = Request.Builder()
            .url(url)
            .delete()
            .header("Accept", "application/json")
            .header("User-Agent", "okhttp/4.12.0")
            .apply {
                if (cookie.isNotBlank()) header("cookie", cookie)
            }
            .build()
        return client.newCall(req).awaitResponse().use { it.code }
    }

    private fun extractCookieValue(cookie: String, key: String): String {
        if (cookie.isBlank()) return ""
        return cookie.split(';')
            .map { it.trim() }
            .firstOrNull { it.startsWith("$key=") }
            ?.substringAfter('=')
            ?.trim()
            ?.takeIf { it.isNotBlank() && it != "null" }
            .orEmpty()
    }

    private fun itemMergeKey(obj: JSONObject, fallbackPrefix: String, fallbackIdx: Int): String {
        val id = obj.optLong("id", 0L)
        if (id > 0L) return "id:$id"
        val entryId = obj.optLong("homework_entry_id", 0L)
        if (entryId > 0L) return "he:$entryId"
        val schedId = obj.optLong("lesson_schedule_item_id", 0L)
        if (schedId > 0L) return "lsc:$schedId"
        val weekFrom = obj.optCleanString("week_from")
        if (weekFrom.isNotBlank()) return "wf:$weekFrom"
        return "$fallbackPrefix:$fallbackIdx:${obj.toString().hashCode()}"
    }

    private fun mergeArraysByKey(
        incomingFirst: JSONArray,
        existingFallback: JSONArray?,
        fallbackPrefix: String = "item",
    ): Pair<JSONArray, Boolean> {
        val incomingItems = ArrayList<Pair<String, JSONObject>>(incomingFirst.length())
        val incomingKeys = HashSet<String>(incomingFirst.length() * 2)
        for (i in 0 until incomingFirst.length()) {
            val obj = incomingFirst.optJSONObject(i) ?: continue
            val key = itemMergeKey(obj, fallbackPrefix, i)
            if (incomingKeys.add(key)) {
                incomingItems.add(key to obj)
            }
        }
        val map = LinkedHashMap<String, JSONObject>(incomingItems.size + (existingFallback?.length() ?: 0))
        val existingObjByIncomingKey = HashMap<String, JSONObject>(incomingItems.size * 2)
        val existingRest = ArrayList<Pair<String, JSONObject>>()
        if (existingFallback != null) {
            for (i in 0 until existingFallback.length()) {
                val obj = existingFallback.optJSONObject(i) ?: continue
                val key = itemMergeKey(obj, fallbackPrefix, i)
                if (key in incomingKeys) {
                    if (!existingObjByIncomingKey.containsKey(key)) {
                        existingObjByIncomingKey[key] = obj
                    }
                } else {
                    existingRest.add(key to obj)
                }
            }
        }
        var changed = false
        for ((key, obj) in incomingItems) {
            map[key] = obj
            val prevObj = existingObjByIncomingKey[key]
            if (prevObj == null || prevObj.length() != obj.length() || prevObj.toString() != obj.toString()) {
                changed = true
            }
        }
        for ((key, obj) in existingRest) {
            if (!map.containsKey(key)) {
                map[key] = obj
            }
        }
        val out = JSONArray()
        for (obj in map.values) out.put(obj)
        return out to changed
    }

    private fun collectKnownIds(arr: JSONArray?): Set<Long> {
        if (arr == null || arr.length() == 0) return emptySet()
        val out = HashSet<Long>(arr.length() * 2)
        for (i in 0 until arr.length()) {
            val id = arr.optJSONObject(i)?.optLong("id", 0L) ?: 0L
            if (id > 0L) out.add(id)
        }
        return out
    }

    private suspend fun mergeAndFlattenWeeksCache(
        context: Context,
        studentId: Long,
        weekFromIso: String,
        weekToIso: String,
        schedArr: JSONArray?,
        ecSchedArr: JSONArray?,
        hwArr: JSONArray?,
        awareArr: JSONArray?,
        vkCallsArr: JSONArray?,
        expectedSessionGen: Long,
    ): JSONObject = cacheMutex.withLock {
        if (sessionGen.get() != expectedSessionGen) {
            return@withLock JSONObject()
        }
        val now = System.currentTimeMillis()
        val root = runCatching { JSONObject(RustCore.readWeeksCache(context)) }.getOrElse { JSONObject() }
        val prevStudentId = root.optLong("studentId", 0L)
        val weeksObj = if (prevStudentId == studentId && root.optJSONObject("weeks") != null) {
            root.optJSONObject("weeks")!!
        } else {
            JSONObject()
        }
        val weekKey = "$weekFromIso|$weekToIso"
        val curBucket = weeksObj.optJSONObject(weekKey) ?: JSONObject()
        curBucket.put("savedAt", now)
        if (schedArr != null) curBucket.put("scheduleItems", schedArr)
        if (ecSchedArr != null) curBucket.put("ecScheduleItems", ecSchedArr)
        if (hwArr != null) curBucket.put("studentHomeworks", hwArr)
        if (awareArr != null) curBucket.put("awareJournals", awareArr)
        if (vkCallsArr != null) curBucket.put("vkChatCalls", vkCallsArr)
        weeksObj.put(weekKey, curBucket)

        // Keep only the most recently accessed MAX_CACHED_WEEKS buckets
        val keyList = mutableListOf<Pair<String, Long>>()
        val iter = weeksObj.keys()
        while (iter.hasNext()) {
            val k = iter.next()
            val savedAt = weeksObj.optJSONObject(k)?.optLong("savedAt", 0L) ?: 0L
            keyList.add(k to savedAt)
        }
        keyList.sortByDescending { if (it.first == weekKey) Long.MAX_VALUE else it.second }
        val prunedWeeks = JSONObject()
        for ((k, _) in keyList.take(MAX_CACHED_WEEKS)) {
            weeksObj.optJSONObject(k)?.let { prunedWeeks.put(k, it) }
        }

        val newRoot = JSONObject().apply {
            put("studentId", studentId)
            put("weeks", prunedWeeks)
        }
        RustCore.writeWeeksCache(context, newRoot.toString())

        // Flatten newest-first so active week's fresh items always win dedup collisions
        val fieldKeys = listOf("scheduleItems", "ecScheduleItems", "studentHomeworks", "awareJournals", "vkChatCalls")
        val flattened = JSONObject()
        for (field in fieldKeys) {
            val mergedMap = LinkedHashMap<String, JSONObject>()
            for ((k, _) in keyList.take(MAX_CACHED_WEEKS)) {
                val arr = prunedWeeks.optJSONObject(k)?.optJSONArray(field) ?: continue
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    val mk = itemMergeKey(obj, "$k:$field", i)
                    if (!mergedMap.containsKey(mk)) {
                        mergedMap[mk] = obj
                    }
                }
            }
            val outArr = JSONArray()
            for (obj in mergedMap.values) outArr.put(obj)
            flattened.put(field, outArr)
        }
        flattened
    }

    suspend fun fetchFullLiveData(context: Context, weekFromIso: String, weekToIso: String): JSONObject =
        fetchWeekDataFast(
            context = context,
            weekFromIso = weekFromIso,
            weekToIso = weekToIso,
            forceFull = true,
            includeProgress = true,
            includeSecondary = true,
        )

    suspend fun fetchQuickMarksForNotifications(context: Context): Boolean {
        val outcome = fetchQuickMarksResult(
            context = context,
            allowNetworkProgressFallback = true,
            isBackground = true,
        )
        return outcome.ok
    }

    suspend fun fetchQuickMarksResult(
        context: Context,
        allowNetworkProgressFallback: Boolean = true,
        isBackground: Boolean = false,
    ): QuickMarksOutcome = withContext(Dispatchers.IO) {
        val startGen = sessionGen.get()
        val cachedLive = runCatching { JSONObject(RustCore.readLiveCache(context)) }.getOrElse { JSONObject() }
        val creds = ensureFreshCredentials(context, cachedLive, httpClient = quickClient)
        if (creds.authRejected) {
            return@withContext QuickMarksOutcome(ok = false, changed = false, sessionExpired = true)
        }
        if (creds.effectiveStudentId <= 0L || (creds.cookie.isBlank() && creds.token.isBlank())) {
            return@withContext QuickMarksOutcome(ok = false, changed = false, sessionExpired = false)
        }

        val today = LocalDate.now()
        val permToday = runCatching { LocalDate.now(ZoneId.of("Asia/Yekaterinburg")) }.getOrDefault(today)
        val effectiveToday = if (permToday.isAfter(today)) permToday else today
        val recentFromRu = effectiveToday.minusDays(30).format(RU_DATE_FMT)
        val marksToRu = effectiveToday.plusDays(2).format(RU_DATE_FMT)
        val studentParam = "student_profile_id=${creds.effectiveStudentId}"
        val academicYearId = cachedLive.optInt("academicYearId", 0)
        val acadQuery = if (academicYearId > 0) "&academic_year_id=$academicYearId" else ""
        val authRejectedFlag = AtomicBoolean(false)

        val marksRes = executeWithAuthRetry(
            context = context,
            cookie = creds.cookie,
            token = creds.token,
            studentCookieOverride = creds.studentOverride,
            authRejectedFlag = authRejectedFlag,
            httpClient = quickClient,
        ) { c, t ->
            getJsonString(
                url = "$EDU_EPOS_BASE/core/api/marks?created_at_from=$recentFromRu&created_at_to=$marksToRu&$studentParam&page=1&per_page=100",
                cookie = c,
                _authToken = t,
                httpClient = quickClient,
            )
        }
        if (authRejectedFlag.get()) {
            return@withContext QuickMarksOutcome(ok = false, changed = false, sessionExpired = true)
        }

        val marksOk = marksRes.first in 200..299
        val incomingMarks = if (marksOk) parseJsonArraySafe(marksRes.second) else JSONArray()
        val now = System.currentTimeMillis()

        val bgProgressCooldownElapsed =
            (now - lastBackgroundProgressAttemptAtMs >= BACKGROUND_PROGRESS_COOLDOWN_MS) &&
                (now - lastProgressFetchAtMs >= BACKGROUND_PROGRESS_COOLDOWN_MS)
        val shouldFetchProgress = allowNetworkProgressFallback && if (isBackground) {
            (!marksOk || incomingMarks.length() == 0) && bgProgressCooldownElapsed
        } else {
            (!marksOk) ||
                (incomingMarks.length() == 0) ||
                (now - lastProgressFetchAtMs > PROGRESS_TTL_MS)
        }
        var progressOk = false
        var incomingProgress: JSONArray? = null
        if (shouldFetchProgress) {
            if (isBackground) {
                lastBackgroundProgressAttemptAtMs = now
            }
            val activeCookie = marksRes.third.first.ifBlank { creds.cookie }
            val activeToken = marksRes.third.second.ifBlank { creds.token }
            val pRes = executeWithAuthRetry(
                context = context,
                cookie = activeCookie,
                token = activeToken,
                studentCookieOverride = creds.studentOverride,
                authRejectedFlag = authRejectedFlag,
                httpClient = quickClient,
            ) { c, t ->
                getJsonString(
                    url = "$EDU_EPOS_BASE/reports/api/progress/json?$studentParam$acadQuery",
                    cookie = c,
                    _authToken = t,
                    httpClient = quickClient,
                )
            }
            if (authRejectedFlag.get()) {
                return@withContext QuickMarksOutcome(ok = false, changed = false, sessionExpired = true)
            }
            if (pRes.first in 200..299) {
                progressOk = true
                incomingProgress = parseJsonArraySafe(pRes.second)
                lastProgressFetchAtMs = now
            }
        }

        if (!marksOk && !progressOk) {
            return@withContext QuickMarksOutcome(ok = false, changed = false, sessionExpired = false)
        }

        var changed = false
        var staleSession = false
        val mergedOut = cacheMutex.withLock {
            if (sessionGen.get() != startGen) {
                staleSession = true
                return@withLock JSONObject()
            }
            val latestCached = runCatching { JSONObject(RustCore.readLiveCache(context)) }.getOrElse { JSONObject() }
            if (marksOk) {
                val (mergedMarks, marksChanged) = mergeArraysByKey(
                    incomingFirst = incomingMarks,
                    existingFallback = latestCached.optJSONArray("marks"),
                    fallbackPrefix = "mk",
                )
                if (marksChanged) {
                    latestCached.put("marks", mergedMarks)
                    changed = true
                }
            }
            if (progressOk && incomingProgress != null) {
                val prevProg = latestCached.optJSONArray("progressMarks")
                val progressChanged = prevProg == null ||
                    prevProg.length() != incomingProgress.length() ||
                    prevProg.toString() != incomingProgress.toString()
                if (progressChanged) {
                    latestCached.put("progressMarks", incomingProgress)
                    changed = true
                }
            }

            // Build lightweight payload for mark notifications (keeps cached subject/cf/schedule maps in RAM only)
            val notifyPayload = JSONObject().apply {
                put("selectedStudentId", creds.effectiveStudentId)
                latestCached.optJSONArray("subjects")?.let { put("subjects", it) }
                latestCached.optJSONArray("controlForms")?.let { put("controlForms", it) }
                latestCached.optJSONArray("scheduleItems")?.let { put("scheduleItems", it) }
                latestCached.optJSONArray("ecScheduleItems")?.let { put("ecScheduleItems", it) }
                if (marksOk) put("marks", incomingMarks)
                if (progressOk && incomingProgress != null) put("progressMarks", incomingProgress)
            }
            runCatching {
                MarkNotificationHelper.inspectAndNotifyNewMarks(context, notifyPayload, allowBaseline = false)
            }

            if (changed) {
                latestCached.put("fetchedAt", now)
                latestCached.put("networkError", "")
                RustCore.writeLiveCache(context, latestCached.toString())
            }
            latestCached
        }

        if (staleSession) {
            return@withContext QuickMarksOutcome(ok = false, changed = false, sessionExpired = false)
        }

        mergedOut.put("fetchMode", "marks_quick")
        QuickMarksOutcome(
            ok = true,
            changed = changed,
            sessionExpired = false,
            liveJson = if (changed) mergedOut else null,
        )
    }

    suspend fun fetchWeekDataFast(
        context: Context,
        weekFromIso: String,
        weekToIso: String,
        forceFull: Boolean = false,
        includeProgress: Boolean = false,
        includeSecondary: Boolean = false,
    ): JSONObject =
        withContext(Dispatchers.IO) {
            val startGen = sessionGen.get()
            val prefs = RustCore.readPrefs(context)
            val initToken = prefs.optString("authToken", "")
            val rawCookie = prefs.optString("cookieHeader", "")
                .ifBlank { prefs.optString("eposCookies", "") }
            var pid = prefs.optLong("eposProfileId", 0L)
            var uid = prefs.optLong("userId", 0L)
            val initCookie = buildCookieHeader(
                token = initToken,
                profileId = pid,
                rawCookie = rawCookie,
                extraLongToken = prefs.optString("longToken", ""),
                extraKcToken = prefs.optString("kcToken", ""),
            )
            // Persist sanitized cookieHeader back if legacy WebView cookies were stripped
            if (initCookie != rawCookie && initCookie.isNotBlank() && sessionGen.get() == startGen) {
                RustCore.setStringPref(context, "cookieHeader", initCookie)
                RustCore.setStringPref(context, "eposCookies", initCookie)
            }

            val activeCredsRef = AtomicReference(initCookie to initToken)
            val cachedLive = runCatching { JSONObject(RustCore.readLiveCache(context)) }.getOrElse { JSONObject() }
            val result = JSONObject()
            val now = System.currentTimeMillis()
            result.put("fetchedAt", now)
            result.put("fetchedWeekFrom", weekFromIso)
            result.put("fetchedWeekTo", weekToIso)
            result.put("fetchMode", if (forceFull) "full" else "week")

            val authRejectedFlag = AtomicBoolean(false)
            val okCount = AtomicInteger(0)

            try {
                // If token or cookie is missing (e.g., restored from backup having only longToken/kcToken), refresh proactively
                if (initToken.isBlank() || initCookie.isBlank()) {
                    when (val rr = refreshSessionInternal(context)) {
                        is RefreshResult.Refreshed -> {
                            activeCredsRef.set(rr.cookie to rr.token)
                            if (rr.profileId > 0L) pid = rr.profileId
                        }
                        is RefreshResult.AuthRejected -> {
                            result.put("sessionExpired", true)
                            return@withContext result
                        }
                        is RefreshResult.NetworkOrServerError -> Unit
                    }
                }

                // Helper for sequential/parallel authenticated GETs with single Mutex-guarded refresh on 401/403
                suspend fun authedGet(
                    url: String,
                    studentCookieOverride: Long = 0L,
                    countAsCore: Boolean = true,
                ): Pair<Int, String> {
                    val (curCookie, curToken) = activeCredsRef.get()
                    val reqCookie = if (studentCookieOverride > 0L) {
                        withCookieProfileId(curCookie, studentCookieOverride)
                    } else {
                        curCookie
                    }
                    val res = executeWithAuthRetry(
                        context = context,
                        cookie = reqCookie,
                        token = curToken,
                        studentCookieOverride = studentCookieOverride,
                        authRejectedFlag = authRejectedFlag,
                    ) { c, t ->
                        getJsonString(url, c, t)
                    }
                    if (res.third.second.isNotBlank() && (res.third.second != curToken || res.third.first != reqCookie)) {
                        val updatedCookie = if (res.third.first.isNotBlank()) {
                            if (studentCookieOverride > 0L) {
                                withCookieProfileId(res.third.first, studentCookieOverride)
                            } else {
                                res.third.first
                            }
                        } else {
                            reqCookie
                        }
                        activeCredsRef.set(updatedCookie to res.third.second)
                    }
                    if (countAsCore && res.first in 200..299) {
                        okCount.incrementAndGet()
                    }
                    return res.first to res.second
                }

                val savedStudentIdPref = prefs.optLong("selectedStudentId", 0L)
                val cachedStudentId = cachedLive.optLong("selectedStudentId", 0L)
                val cachedRoleType = prefs.optString("eposProfileType", "")
                val hasDictCache =
                    cachedLive.optJSONArray("students")?.let { it.length() > 0 } == true &&
                        cachedLive.optJSONArray("subjects")?.let { it.length() > 0 } == true &&
                        cachedStudentId > 0L &&
                        (savedStudentIdPref <= 0L || savedStudentIdPref == cachedStudentId)
                val dictFresh = !forceFull &&
                    hasDictCache &&
                    cachedDictStudentId == cachedStudentId &&
                    (now - lastDictFetchAtMs in 1L..DICT_TTL_MS)

                var roleType = cachedRoleType
                var selectedStudentId = if (savedStudentIdPref > 0L) savedStudentIdPref else cachedStudentId
                var academicYearId = cachedLive.optInt("academicYearId", 0)
                var studentsArr = cachedLive.optJSONArray("students") ?: JSONArray()
                var detailedStudent: JSONObject? = null
                var chainHttpError = ""
                var needDictRefresh = !dictFresh

                if (needDictRefresh) {
                    // 1. Resolve UserData (/core/api/profiles?ids=$pid -> user_id) -> ProfileData (/acl/api/users?ids=$uid)
                    val (curCookie, curToken) = activeCredsRef.get()
                    val chain = resolveUserChain(context, curCookie, curToken, pid, uid, allowRefresh = true)
                    if (chain.activeCookie.isNotBlank() || chain.activeToken.isNotBlank()) {
                        activeCredsRef.set(
                            chain.activeCookie.ifBlank { curCookie } to chain.activeToken.ifBlank { curToken }
                        )
                    }
                    if (chain.hadSuccess) okCount.incrementAndGet()
                    chainHttpError = chain.httpError
                    if (chain.roleType.isNotBlank()) roleType = chain.roleType

                    if (chain.authRejected) {
                        result.put("sessionExpired", true)
                        return@withContext result
                    }

                    if (sessionGen.get() != startGen) {
                        return@withContext result
                    }
                    if (chain.profileId > 0L) {
                        pid = chain.profileId
                        RustCore.setStringPref(context, "eposProfileId", pid.toString())
                    }
                    if (chain.userId > 0L) {
                        uid = chain.userId
                        RustCore.setStringPref(context, "userId", uid.toString())
                    }
                    if (chain.fullName.isNotBlank()) {
                        RustCore.setStringPref(context, "authLabel", chain.fullName)
                    }
                    if (chain.roleType.isNotBlank()) {
                        RustCore.setStringPref(context, "eposProfileType", chain.roleType)
                    }

                    val profileObj = chain.aclUserObj ?: chain.coreUserDataObj ?: cachedLive.optJSONObject("userProfile") ?: JSONObject()
                    result.put("userProfile", profileObj)

                    val discoveredStudentIds = mutableListOf<Long>()
                    if (chain.studentId > 0L) discoveredStudentIds.add(chain.studentId)
                    val aclProfiles = profileObj.optJSONArray("profiles") ?: JSONArray()
                    if (aclProfiles.length() > 0 && sessionGen.get() == startGen) {
                        RustCore.setStringPref(context, "eposProfiles", aclProfiles.toString())
                    }
                    for (i in 0 until aclProfiles.length()) {
                        val rp = aclProfiles.optJSONObject(i) ?: continue
                        when (rp.optString("type")) {
                            "student" -> {
                                val id = rp.optLong("id", 0L)
                                if (id > 0 && !discoveredStudentIds.contains(id)) {
                                    if (rp.optBoolean("is_default", false)) discoveredStudentIds.add(0, id)
                                    else discoveredStudentIds.add(id)
                                }
                            }
                            "parent" -> {
                                val children = rp.optJSONArray("children_profile_ids")
                                if (children != null) {
                                    for (c in 0 until children.length()) {
                                        val cid = children.optLong(c, 0L)
                                        if (cid > 0 && !discoveredStudentIds.contains(cid)) discoveredStudentIds.add(cid)
                                    }
                                }
                            }
                        }
                    }

                    // Current academic year id (needed by student_profiles/{id})
                    val acadRes = authedGet("$EDU_EPOS_BASE/core/api/academic_years?only_current_year=true")
                    if (authRejectedFlag.get()) {
                        result.put("sessionExpired", true)
                        return@withContext result
                    }
                    if (acadRes.first in 200..299) {
                        val parsedYear = parseJsonArraySafe(acadRes.second).optJSONObject(0)?.optInt("id", 0) ?: 0
                        if (parsedYear > 0) academicYearId = parsedYear
                    }
                    val acadQuery = if (academicYearId > 0) "&academic_year_id=$academicYearId" else ""

                    // 2. Fetch student_profiles list & detailed /core/api/student_profiles/{id}
                    val studentsQuery = when {
                        discoveredStudentIds.isNotEmpty() -> "?ids=${discoveredStudentIds.joinToString(",")}&with_groups=true"
                        pid > 0 -> "?user_profile_id=$pid&with_groups=true&by_user=true&pid=$pid"
                        else -> "?with_groups=true"
                    }
                    val studentsListRes = authedGet("$EDU_EPOS_BASE/core/api/student_profiles$studentsQuery")
                    if (authRejectedFlag.get()) {
                        result.put("sessionExpired", true)
                        return@withContext result
                    }
                    if (studentsListRes.first in 200..299) {
                        val parsedStudents = parseJsonArraySafe(studentsListRes.second)
                        if (parsedStudents.length() > 0) {
                            studentsArr = parsedStudents
                        }
                    }

                    selectedStudentId = when {
                        savedStudentIdPref > 0 -> savedStudentIdPref
                        discoveredStudentIds.isNotEmpty() -> discoveredStudentIds.first()
                        else -> studentsArr.optJSONObject(0)?.optLong("id", 0L) ?: cachedStudentId
                    }

                    val candidateDetailId = if (selectedStudentId > 0) selectedStudentId else pid
                    if (candidateDetailId > 0) {
                        val detailRes = authedGet(
                            "$EDU_EPOS_BASE/core/api/student_profiles/$candidateDetailId?with_attendance=true&with_ec_attendance=true&with_ae_attendance=true&with_subjects=true&with_lesson_info=true&with_ae_lesson_info=true&with_final_marks=true&with_archived_groups=true$acadQuery"
                        )
                        if (authRejectedFlag.get()) {
                            result.put("sessionExpired", true)
                            return@withContext result
                        }
                        if (detailRes.first in 200..299 && detailRes.second.trimStart().startsWith("{")) {
                            detailedStudent = runCatching { JSONObject(detailRes.second) }.getOrNull()
                            if (detailedStudent != null && selectedStudentId <= 0L) {
                                selectedStudentId = detailedStudent.optLong("id", candidateDetailId)
                            }
                        }
                    }

                    if (detailedStudent != null) {
                        if (studentsArr.length() == 0) {
                            studentsArr = JSONArray().put(detailedStudent)
                        } else {
                            for (i in 0 until studentsArr.length()) {
                                if (studentsArr.optJSONObject(i)?.optLong("id") == selectedStudentId) {
                                    studentsArr.put(i, detailedStudent)
                                }
                            }
                        }
                        val schoolId = detailedStudent.optInt("school_id", 0)
                        if (schoolId > 0 && (!cachedLive.has("schoolInfo") || forceFull)) {
                            val schRes = authedGet("$EDU_EPOS_BASE/core/api/schools/$schoolId", if (selectedStudentId > 0L && roleType != "parent" && selectedStudentId != pid) selectedStudentId else 0L)
                            if (schRes.first in 200..299 && schRes.second.trimStart().startsWith("{")) {
                                runCatching { result.put("schoolInfo", JSONObject(schRes.second)) }
                            }
                        } else {
                            cachedLive.optJSONObject("schoolInfo")?.let { result.put("schoolInfo", it) }
                        }
                    } else {
                        cachedLive.optJSONObject("schoolInfo")?.let { result.put("schoolInfo", it) }
                    }
                } else {
                    cachedLive.optJSONObject("userProfile")?.let { result.put("userProfile", it) }
                    cachedLive.optJSONObject("schoolInfo")?.let { result.put("schoolInfo", it) }
                }

                val studentCookieOverride = if (selectedStudentId > 0L && roleType != "parent" && selectedStudentId != pid) {
                    selectedStudentId
                } else {
                    0L
                }
                if (selectedStudentId > 0L) {
                    if (selectedStudentId != savedStudentIdPref && sessionGen.get() == startGen) {
                        RustCore.setStringPref(context, "selectedStudentId", selectedStudentId.toString())
                    }
                    if (studentCookieOverride > 0L) {
                        val (curC, curT) = activeCredsRef.get()
                        activeCredsRef.set(withCookieProfileId(curC, studentCookieOverride) to curT)
                    }
                }

                result.put("students", studentsArr)
                result.put("selectedStudentId", selectedStudentId)
                if (detailedStudent != null) {
                    result.put("attendances", detailedStudent.optJSONArray("attendances") ?: JSONArray())
                } else {
                    result.put("attendances", cachedLive.optJSONArray("attendances") ?: JSONArray())
                }

                val effectiveStudentId = if (selectedStudentId > 0) selectedStudentId else pid
                val studentParam = if (effectiveStudentId > 0) "student_profile_id=$effectiveStudentId" else ""
                val acadQuery = if (academicYearId > 0) "&academic_year_id=$academicYearId" else ""
                val groupIds = mutableListOf<Long>()
                val groupsArr = detailedStudent?.optJSONArray("groups")
                    ?: (0 until studentsArr.length()).firstNotNullOfOrNull { idx ->
                        studentsArr.optJSONObject(idx)?.takeIf { it.optLong("id") == effectiveStudentId }?.optJSONArray("groups")
                    }
                if (groupsArr != null) {
                    for (i in 0 until groupsArr.length()) {
                        val gid = groupsArr.optJSONObject(i)?.optLong("id", 0L) ?: 0L
                        if (gid > 0L && !groupIds.contains(gid)) groupIds.add(gid)
                    }
                }
                val groupIdsCsv = groupIds.joinToString(",")
                val today = LocalDate.now()
                val permToday = runCatching { LocalDate.now(ZoneId.of("Asia/Yekaterinburg")) }.getOrDefault(today)
                val effectiveToday = if (permToday.isAfter(today)) permToday else today
                val monthFrom = today.withDayOfMonth(1).toString()
                val monthTo = effectiveToday.plusMonths(1).withDayOfMonth(1).minusDays(1).toString()
                val yearFrom = if (today.monthValue >= 9) "${today.year}-09-01" else "${today.year - 1}-09-01"
                val todayStr = effectiveToday.toString()
                val needFullMarksHistory = forceFull ||
                    cachedMarksYearLoadedForStudentId != effectiveStudentId ||
                    (cachedLive.optJSONArray("marks")?.length() ?: 0) == 0
                val marksFromRu = if (needFullMarksHistory) {
                    isoToRuDate(yearFrom)
                } else {
                    effectiveToday.minusDays(35).format(RU_DATE_FMT)
                }
                val marksToRu = effectiveToday.plusDays(2).format(RU_DATE_FMT)
                val weekFromRu = isoToRuDate(weekFromIso)
                val weekToRu = isoToRuDate(weekToIso)

                val shouldFetchProgress = forceFull || includeProgress ||
                    (cachedLive.optJSONArray("progressMarks")?.length() ?: 0) == 0 ||
                    (now - lastProgressFetchAtMs > PROGRESS_TTL_MS)
                val shouldFetchSecondary = forceFull || includeSecondary ||
                    (now - lastSecondaryFetchAtMs > SECONDARY_TTL_MS) ||
                    !cachedLive.has("finalMarks")
                val shouldFetchDictArrays = needDictRefresh || forceFull ||
                    (cachedLive.optJSONArray("subjects")?.length() ?: 0) == 0 ||
                    (cachedLive.optJSONArray("controlForms")?.length() ?: 0) == 0

                result.put("academicYearId", academicYearId)

                // Existing dictionaries so we ONLY request missing IDs!
                val cachedTeachersArr = if (cachedDictStudentId == effectiveStudentId) {
                    cachedLive.optJSONArray("teacherProfiles") ?: JSONArray()
                } else {
                    JSONArray()
                }
                val cachedRoomsArr = cachedLive.optJSONArray("rooms") ?: JSONArray()
                val cachedAttachmentsArr = cachedLive.optJSONArray("attachments") ?: JSONArray()
                val knownTeacherIds = collectKnownIds(cachedTeachersArr)
                val knownRoomIds = collectKnownIds(cachedRoomsArr)
                val knownAttachmentIds = collectKnownIds(cachedAttachmentsArr)

                // 3. Parallel data fetch (fast cached path skips ~15 redundant calls!)
                var schedCode = 0
                var schedOk = false
                var ecOk = false
                var hwOk = false
                var awareOk = false
                var marksOk = false
                var progressOk = false
                var subjectsOk = false
                var cfOk = false
                var periodsOk = false
                var finalOk = false
                var attNotifOk = false
                var reasonsOk = false
                var eventsOk = false
                var newsOk = false
                var chatsOk = false
                var vkCallsOk = false

                coroutineScope {
                    val scheduleDef = async {
                        val groupQuery = if (groupIdsCsv.isNotBlank()) "&group_id=$groupIdsCsv" else ""
                        val primaryUrl = if (roleType == "teacher" && selectedStudentId <= 0) {
                            "$EDU_EPOS_BASE/jersey/api/schedule_items?per_page=100&from=$weekFromIso&to=$weekToIso&teacher_id=$pid&with_lesson_info=true&with_course_calendar_info=true&with_group_class_subject_info=true&with_rooms_info=true"
                        } else {
                            "$EDU_EPOS_BASE/jersey/api/schedule_items?per_page=100&from=$weekFromIso&to=$weekToIso&student_profile_id=$effectiveStudentId$groupQuery&with_lesson_info=1&with_course_calendar_info=true&with_group_class_subject_info=true&with_rooms_info=true"
                        }
                        var res = authedGet(primaryUrl, studentCookieOverride)
                        if (res.first == 400 && groupIdsCsv.isNotBlank() && !(roleType == "teacher" && selectedStudentId <= 0)) {
                            val noGroupUrl = "$EDU_EPOS_BASE/jersey/api/schedule_items?per_page=100&from=$weekFromIso&to=$weekToIso&student_profile_id=$effectiveStudentId&with_lesson_info=1&with_course_calendar_info=true&with_group_class_subject_info=true&with_rooms_info=true"
                            res = authedGet(noGroupUrl, studentCookieOverride)
                        }
                        if (res.first == 400 && !(roleType == "teacher" && selectedStudentId <= 0)) {
                            val boolInfoUrl = "$EDU_EPOS_BASE/jersey/api/schedule_items?per_page=100&from=$weekFromIso&to=$weekToIso&student_profile_id=$effectiveStudentId$groupQuery&with_lesson_info=true&with_course_calendar_info=true&with_group_class_subject_info=true&with_rooms_info=true"
                            val resAlt = authedGet(boolInfoUrl, studentCookieOverride)
                            if (resAlt.first in 200..299) res = resAlt
                        }
                        schedCode = res.first
                        schedOk = res.first in 200..299
                        if (schedOk) parseJsonArraySafe(res.second) else null
                    }
                    val ecScheduleDef = async {
                        if (effectiveStudentId <= 0) {
                            ecOk = true
                            JSONArray()
                        } else {
                            val r = authedGet(
                                "$EDU_EPOS_BASE/ec/api/ec_schedule_items?from=$weekFromIso&to=$weekToIso&student_profile_ids=$effectiveStudentId&page=1&per_page=100",
                                studentCookieOverride,
                            )
                            ecOk = r.first in 200..299
                            if (ecOk) parseJsonArraySafe(r.second) else null
                        }
                    }
                    val homeworksDef = async {
                        val r = authedGet(
                            "$EDU_EPOS_BASE/core/api/student_homeworks?$studentParam&page=1&per_page=200&begin_date=$weekFromRu&end_date=$weekToRu&begin_prepared_date=$weekFromRu&end_prepared_date=$weekToRu",
                            studentCookieOverride,
                        )
                        hwOk = r.first in 200..299
                        if (hwOk) parseJsonArraySafe(r.second) else null
                    }
                    val awareDef = async {
                        val r = authedGet(
                            "$EDU_EPOS_BASE/core/api/aware_journals?week_from=$weekFromIso&week_to=$weekToIso&student_profile_ids=$effectiveStudentId",
                            studentCookieOverride,
                        )
                        awareOk = r.first in 200..299
                        if (awareOk) parseJsonArraySafe(r.second) else null
                    }
                    val subjectsDef = async {
                        if (!shouldFetchDictArrays) null
                        else {
                            val r = authedGet("$EDU_EPOS_BASE/core/api/subjects?$studentParam", studentCookieOverride)
                            subjectsOk = r.first in 200..299
                            if (subjectsOk) parseJsonArraySafe(r.second) else null
                        }
                    }
                    val progressMarksDef = async {
                        if (!shouldFetchProgress || effectiveStudentId <= 0) null
                        else {
                            val r = authedGet(
                                "$EDU_EPOS_BASE/reports/api/progress/json?$studentParam$acadQuery",
                                studentCookieOverride,
                            )
                            progressOk = r.first in 200..299
                            if (progressOk) parseJsonArraySafe(r.second) else null
                        }
                    }
                    val marksDef = async {
                        val combinedMarks = JSONArray()
                        val maxPages = if (needFullMarksHistory) 5 else 1
                        val perPage = if (needFullMarksHistory) 1000 else 150
                        var anyOk = false
                        for (page in 1..maxPages) {
                            val r = authedGet(
                                "$EDU_EPOS_BASE/core/api/marks?created_at_from=$marksFromRu&created_at_to=$marksToRu&$studentParam&page=$page&per_page=$perPage",
                                studentCookieOverride,
                            )
                            if (r.first !in 200..299) break
                            anyOk = true
                            val arr = parseJsonArraySafe(r.second)
                            for (i in 0 until arr.length()) {
                                arr.optJSONObject(i)?.let { combinedMarks.put(it) }
                            }
                            if (arr.length() < perPage) break
                        }
                        marksOk = anyOk
                        if (anyOk) combinedMarks else null
                    }
                    val finalMarksDef = async {
                        if (!shouldFetchSecondary) null
                        else {
                            val r = authedGet(
                                "$EDU_EPOS_BASE/core/api/final_marks?$studentParam&page=1&per_page=200",
                                studentCookieOverride,
                            )
                            finalOk = r.first in 200..299
                            if (finalOk) parseJsonArraySafe(r.second) else null
                        }
                    }
                    val periodsDef = async {
                        if (!shouldFetchDictArrays) null
                        else {
                            val r = authedGet(
                                "$EDU_EPOS_BASE/core/api/periods_schedules?$studentParam",
                                studentCookieOverride,
                            )
                            periodsOk = r.first in 200..299
                            if (periodsOk) parseJsonArraySafe(r.second) else null
                        }
                    }
                    val controlFormsDef = async {
                        if (!shouldFetchDictArrays) null
                        else {
                            val r = authedGet("$EDU_EPOS_BASE/core/api/control_forms", studentCookieOverride)
                            cfOk = r.first in 200..299
                            if (cfOk) parseJsonArraySafe(r.second) else null
                        }
                    }
                    val attendanceNotifsDef = async {
                        if (!shouldFetchSecondary) null
                        else {
                            val r = authedGet(
                                "$EDU_EPOS_BASE/core/api/attendance_notifications?date_from=$monthFrom&date_to=$monthTo&$studentParam",
                                studentCookieOverride,
                            )
                            attNotifOk = r.first in 200..299
                            if (attNotifOk) parseJsonArraySafe(r.second) else null
                        }
                    }
                    val reasonsDef = async {
                        if (!shouldFetchDictArrays) null
                        else {
                            val r = authedGet("$EDU_EPOS_BASE/core/api/nonattendance_reasons", studentCookieOverride)
                            reasonsOk = r.first in 200..299
                            if (reasonsOk) parseJsonArraySafe(r.second) else null
                        }
                    }
                    val eventsDef = async {
                        if (!shouldFetchSecondary) null
                        else {
                            val r = authedGet(
                                "$EDU_EPOS_BASE/organizer/api/events?begin_date=$monthFrom&end_date=$monthTo",
                                studentCookieOverride,
                            )
                            eventsOk = r.first in 200..299
                            if (eventsOk) parseJsonArraySafe(r.second) else null
                        }
                    }
                    val newsDef = async {
                        if (!shouldFetchSecondary) null
                        else {
                            val r = authedGet(
                                "$EDU_EPOS_BASE/core/api/news_items?date_from=$monthFrom&date_to=$todayStr",
                                studentCookieOverride,
                            )
                            newsOk = r.first in 200..299
                            if (newsOk) parseJsonArraySafe(r.second) else null
                        }
                    }
                    val chatsDef = async {
                        if (!shouldFetchSecondary) null
                        else {
                            // /core/api/chats?page=1 can return HTTP 200 [] even unauthenticated, so do not count toward okCount
                            val r = authedGet("$EDU_EPOS_BASE/core/api/chats?page=1", studentCookieOverride, countAsCore = false)
                            chatsOk = r.first in 200..299
                            if (chatsOk) parseJsonArraySafe(r.second) else null
                        }
                    }

                    val schedArr = scheduleDef.await()
                    val ecSchedArr = ecScheduleDef.await()
                    val studentHwArr = homeworksDef.await()
                    val fetchedMarksArr = marksDef.await()

                    val roomIds = linkedSetOf<Long>()
                    val attachmentIds = linkedSetOf<Long>()
                    val teacherIds = linkedSetOf<Long>()
                    val schedItemIds = linkedSetOf<Long>()
                    if (groupsArr != null) {
                        for (i in 0 until groupsArr.length()) {
                            collectTeacherIdsFromJson(groupsArr.optJSONObject(i), teacherIds)
                        }
                    }
                    if (fetchedMarksArr != null) {
                        for (i in 0 until fetchedMarksArr.length()) {
                            collectTeacherIdsFromJson(fetchedMarksArr.optJSONObject(i), teacherIds)
                        }
                    }
                    for ((idxArr, arr) in listOf(schedArr ?: JSONArray(), ecSchedArr ?: JSONArray()).withIndex()) {
                        for (i in 0 until arr.length()) {
                            val item = arr.optJSONObject(i) ?: continue
                            if (idxArr == 0) {
                                val sidItem = item.optLong("id", 0L)
                                if (sidItem > 0L) schedItemIds.add(sidItem)
                            }
                            val rid = item.optLong("room_id", 0L)
                            if (rid > 0L) roomIds.add(rid)
                            collectTeacherIdsFromJson(item, teacherIds)
                            appendIntIds(item.optJSONArray("attachment_ids"), attachmentIds)
                            for (hwKey in listOf("homeworks_to_verify", "homeworks_to_give", "homeworks")) {
                                val hwList = item.optJSONArray(hwKey) ?: continue
                                for (j in 0 until hwList.length()) {
                                    collectHomeworkAttachmentIds(hwList.optJSONObject(j), attachmentIds)
                                }
                            }
                        }
                    }
                    if (studentHwArr != null) {
                        for (i in 0 until studentHwArr.length()) {
                            val hwItem = studentHwArr.optJSONObject(i)
                            collectTeacherIdsFromJson(hwItem, teacherIds)
                            collectTeacherIdsFromJson(hwItem?.optJSONObject("homework_entry"), teacherIds)
                            collectHomeworkAttachmentIds(hwItem, attachmentIds)
                        }
                    }

                    // Fetch ONLY IDs missing from existing cache dictionaries
                    val missingTeacherIds = if (forceFull) teacherIds.toList() else teacherIds.filter { it !in knownTeacherIds }
                    val missingRoomIds = if (forceFull) roomIds.toList() else roomIds.filter { it !in knownRoomIds }
                    val missingAttachmentIds = if (forceFull) attachmentIds.toList() else attachmentIds.filter { it !in knownAttachmentIds }

                    val teachersDef = async {
                        val combinedTeachers = JSONArray()
                        val resolvedIds = HashSet<Long>()
                        if (missingTeacherIds.isNotEmpty()) {
                            for (chunk in missingTeacherIds.chunked(50)) {
                                var r = authedGet(
                                    "$EDU_EPOS_BASE/core/api/teacher_profiles?ids=${chunk.joinToString(",")}",
                                    studentCookieOverride,
                                    countAsCore = false,
                                )
                                var arr = if (r.first in 200..299) parseJsonArraySafe(r.second) else JSONArray()
                                if (arr.length() == 0 && chunk.size > 1) {
                                    val altQuery = chunk.joinToString("&") { "ids[]=$it" }
                                    r = authedGet(
                                        "$EDU_EPOS_BASE/core/api/teacher_profiles?$altQuery",
                                        studentCookieOverride,
                                        countAsCore = false,
                                    )
                                    if (r.first in 200..299) arr = parseJsonArraySafe(r.second)
                                }
                                for (k in 0 until arr.length()) {
                                    val tp = arr.optJSONObject(k) ?: continue
                                    val tpId = tp.optLong("id", 0L)
                                    val displayName = extractTeacherDisplayName(tp)
                                    if (tpId > 0L && displayName.isNotBlank()) {
                                        if (!tp.has("name") || tp.optString("name", "").isBlank()) {
                                            tp.put("name", displayName)
                                        }
                                        resolvedIds.add(tpId)
                                        combinedTeachers.put(tp)
                                    }
                                }
                            }
                            val stillMissing = missingTeacherIds.filter { it !in resolvedIds }
                            if (stillMissing.isNotEmpty()) {
                                for (chunk in stillMissing.chunked(50)) {
                                    val r = authedGet(
                                        "$EDU_EPOS_BASE/core/api/profiles?ids=${chunk.joinToString(",")}",
                                        studentCookieOverride,
                                        countAsCore = false,
                                    )
                                    if (r.first in 200..299) {
                                        val arr = parseJsonArraySafe(r.second)
                                        for (k in 0 until arr.length()) {
                                            val pr = arr.optJSONObject(k) ?: continue
                                            val prId = pr.optLong("id", 0L)
                                            val displayName = extractTeacherDisplayName(pr)
                                            if (prId > 0L && displayName.isNotBlank()) {
                                                if (!pr.has("name") || pr.optString("name", "").isBlank()) {
                                                    pr.put("name", displayName)
                                                }
                                                resolvedIds.add(prId)
                                                combinedTeachers.put(pr)
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        combinedTeachers
                    }

                    val roomsDef = async {
                        if (missingRoomIds.isNotEmpty()) {
                            val r = authedGet(
                                "$EDU_EPOS_BASE/core/api/rooms?ids=${missingRoomIds.joinToString(",")}&all_schools=true",
                                studentCookieOverride,
                            )
                            if (r.first in 200..299) parseJsonArraySafe(r.second) else JSONArray()
                        } else {
                            JSONArray()
                        }
                    }
                    val attachmentsDef = async {
                        val combined = JSONArray()
                        if (missingAttachmentIds.isNotEmpty()) {
                            for (chunk in missingAttachmentIds.chunked(80)) {
                                val r = authedGet(
                                    "$EDU_EPOS_BASE/core/api/attachments?ids=${chunk.joinToString(",")}",
                                    studentCookieOverride,
                                )
                                if (r.first in 200..299) {
                                    val chunkArr = parseAttachmentsArraySafe(r.second)
                                    for (k in 0 until chunkArr.length()) {
                                        val attObj = chunkArr.optJSONObject(k)
                                        if (attObj != null) combined.put(attObj)
                                    }
                                }
                            }
                        }
                        combined
                    }

                    val vkCallsDef = async {
                        if (schedItemIds.isEmpty()) {
                            vkCallsOk = true
                            JSONArray()
                        } else {
                            runSuspendCatching {
                                val (curC, curT) = activeCredsRef.get()
                                val callCookie = if (studentCookieOverride > 0L) withCookieProfileId(curC, studentCookieOverride) else curC
                                val body = JSONObject().apply {
                                    put("lesson_schedule_item_ids", JSONArray(schedItemIds.toList()))
                                    put("with_call", true)
                                    put("with_lesson_schedule_item", true)
                                }.toString()
                                val res = executeWithAuthRetry(
                                    context = context,
                                    cookie = callCookie,
                                    token = curT,
                                    studentCookieOverride = studentCookieOverride,
                                    authRejectedFlag = authRejectedFlag,
                                ) { c, t ->
                                    postJsonString(
                                        "$EDU_EPOS_BASE/vk-id/api/chat_call/list_chat_calls",
                                        body,
                                        c,
                                        t,
                                    )
                                }
                                if (res.third.second.isNotBlank() && (res.third.second != curT || res.third.first != callCookie)) {
                                    val updatedCookie = if (res.third.first.isNotBlank()) {
                                        if (studentCookieOverride > 0L) {
                                            withCookieProfileId(res.third.first, studentCookieOverride)
                                        } else {
                                            res.third.first
                                        }
                                    } else {
                                        callCookie
                                    }
                                    activeCredsRef.set(updatedCookie to res.third.second)
                                }
                                vkCallsOk = res.first in 200..299
                                if (vkCallsOk) parseJsonArraySafe(res.second) else null
                            }.getOrNull()
                        }
                    }

                    val newRoomsArr = roomsDef.await()
                    val newAttachmentsArr = attachmentsDef.await()
                    val newTeacherProfilesArr = teachersDef.await()
                    val vkCallsArr = vkCallsDef.await()
                    val awareArr = awareDef.await()
                    val subjectsArr = subjectsDef.await()
                    val progressArr = progressMarksDef.await()
                    val finalMarksArr = finalMarksDef.await()
                    val periodsArr = periodsDef.await()
                    val cfArr = controlFormsDef.await()
                    val attNotifArr = attendanceNotifsDef.await()
                    val reasonsArr = reasonsDef.await()
                    val eventsArr = eventsDef.await()
                    val newsArr = newsDef.await()
                    val chatsArr = chatsDef.await()

                    val (mergedRooms, _) = mergeArraysByKey(newRoomsArr, cachedRoomsArr, "rm")
                    val (mergedTeachers, _) = mergeArraysByKey(newTeacherProfilesArr, cachedTeachersArr, "tp")
                    val (mergedAttachments, _) = mergeArraysByKey(newAttachmentsArr, cachedAttachmentsArr, "att")

                    val mergedMarks = when {
                        marksOk && fetchedMarksArr != null && needFullMarksHistory -> fetchedMarksArr
                        marksOk && fetchedMarksArr != null -> mergeArraysByKey(fetchedMarksArr, cachedLive.optJSONArray("marks"), "mk").first
                        else -> cachedLive.optJSONArray("marks") ?: JSONArray()
                    }
                    if (marksOk && needFullMarksHistory && effectiveStudentId > 0L) {
                        cachedMarksYearLoadedForStudentId = effectiveStudentId
                    }
                    if (progressOk) lastProgressFetchAtMs = now
                    if (subjectsOk && cfOk && needDictRefresh && effectiveStudentId > 0L) {
                        cachedDictStudentId = effectiveStudentId
                        lastDictFetchAtMs = now
                    }
                    if ((finalOk || attNotifOk || eventsOk || newsOk) && shouldFetchSecondary) {
                        lastSecondaryFetchAtMs = now
                    }

                    // Merge this week's slice into persistent week cache so past/future weeks never wipe each other!
                    val flattenedWeeks = mergeAndFlattenWeeksCache(
                        context = context,
                        studentId = effectiveStudentId,
                        weekFromIso = weekFromIso,
                        weekToIso = weekToIso,
                        schedArr = if (schedOk) schedArr else null,
                        ecSchedArr = if (ecOk) ecSchedArr else null,
                        hwArr = if (hwOk) studentHwArr else null,
                        awareArr = if (awareOk) awareArr else null,
                        vkCallsArr = if (vkCallsOk) vkCallsArr else null,
                        expectedSessionGen = startGen,
                    )

                    result.put("scheduleItems", flattenedWeeks.optJSONArray("scheduleItems") ?: JSONArray())
                    result.put("ecScheduleItems", flattenedWeeks.optJSONArray("ecScheduleItems") ?: JSONArray())
                    result.put("vkChatCalls", flattenedWeeks.optJSONArray("vkChatCalls") ?: JSONArray())
                    result.put("studentHomeworks", flattenedWeeks.optJSONArray("studentHomeworks") ?: JSONArray())
                    result.put("awareJournals", flattenedWeeks.optJSONArray("awareJournals") ?: JSONArray())
                    result.put("rooms", mergedRooms)
                    result.put("teacherProfiles", mergedTeachers)
                    result.put("attachments", mergedAttachments)
                    result.put("subjects", if (subjectsOk && subjectsArr != null) subjectsArr else (cachedLive.optJSONArray("subjects") ?: JSONArray()))
                    result.put("progressMarks", if (progressOk && progressArr != null) progressArr else (cachedLive.optJSONArray("progressMarks") ?: JSONArray()))
                    result.put("marks", mergedMarks)
                    result.put("finalMarks", if (finalOk && finalMarksArr != null) finalMarksArr else (cachedLive.optJSONArray("finalMarks") ?: JSONArray()))
                    result.put("periods", if (periodsOk && periodsArr != null) periodsArr else (cachedLive.optJSONArray("periods") ?: JSONArray()))
                    result.put("controlForms", if (cfOk && cfArr != null) cfArr else (cachedLive.optJSONArray("controlForms") ?: JSONArray()))
                    result.put("attendanceNotifications", if (attNotifOk && attNotifArr != null) attNotifArr else (cachedLive.optJSONArray("attendanceNotifications") ?: JSONArray()))
                    result.put("attendanceReasons", if (reasonsOk && reasonsArr != null) reasonsArr else (cachedLive.optJSONArray("attendanceReasons") ?: JSONArray()))
                    result.put("events", if (eventsOk && eventsArr != null) eventsArr else (cachedLive.optJSONArray("events") ?: JSONArray()))
                    result.put("news", if (newsOk && newsArr != null) newsArr else (cachedLive.optJSONArray("news") ?: JSONArray()))
                    result.put("chats", if (chatsOk && chatsArr != null) chatsArr else (cachedLive.optJSONArray("chats") ?: JSONArray()))
                }

                // Expire session cleanly if refresh rejected auth OR if all core endpoints stayed 401/403
                val allCoreUnauthorized = okCount.get() == 0 &&
                    (chainHttpError == "profiles:401" || chainHttpError == "profiles:403") &&
                    (schedCode == 401 || schedCode == 403)
                if (authRejectedFlag.get() || allCoreUnauthorized) {
                    result.put("sessionExpired", true)
                    return@withContext result
                }

                // If completely offline / unreachable (0 successful HTTP responses), preserve existing live cache!
                if (okCount.get() == 0) {
                    val cached = runCatching { JSONObject(RustCore.readLiveCache(context)) }.getOrElse { JSONObject() }
                    if (cached.length() > 0 && (cached.has("scheduleItems") || cached.has("marks") || cached.has("students"))) {
                        cached.put("networkError", "Нет соединения с сервером ЭПОС")
                        cached.put("fetchedWeekFrom", weekFromIso)
                        cached.put("fetchedWeekTo", weekToIso)
                        cached.put("fetchMode", if (forceFull) "full" else "week")
                        return@withContext cached
                    }
                    result.put("networkError", "Нет соединения с сервером ЭПОС")
                    return@withContext result
                }

                val errHint = when {
                    schedCode in 500..599 -> "Сервер ЭПОС временно недоступен (HTTP $schedCode)"
                    schedCode !in 200..299 && schedCode > 0 -> {
                        val trace = listOf(chainHttpError, "sched:$schedCode").filter { it.isNotBlank() }.joinToString(", ")
                        "Ошибка ЭПОС ($trace)"
                    }
                    selectedStudentId <= 0L && chainHttpError.isNotBlank() ->
                        "Профиль ученика не найден ($chainHttpError)"
                    else -> ""
                }
                result.put("networkError", errHint)
                val didNeedProgress = shouldFetchProgress && effectiveStudentId > 0L
                val canEstablishBaseline = (needFullMarksHistory || forceFull) &&
                    marksOk &&
                    (!didNeedProgress || progressOk)
                cacheMutex.withLock {
                    if (sessionGen.get() != startGen) {
                        return@withContext result
                    }
                    // Re-read liveCache under cacheMutex before merging so concurrent quick-marks updates aren't clobbered
                    val latestCached = runCatching { JSONObject(RustCore.readLiveCache(context)) }.getOrElse { JSONObject() }
                    val latestMarks = latestCached.optJSONArray("marks")
                    if (latestMarks != null && latestMarks.length() > 0) {
                        if (!marksOk) {
                            result.put("marks", latestMarks)
                        } else if (!needFullMarksHistory) {
                            val curMarks = result.optJSONArray("marks") ?: JSONArray()
                            result.put("marks", mergeArraysByKey(curMarks, latestMarks, "mk").first)
                        }
                    }
                    if (!progressOk) {
                        val latestProgress = latestCached.optJSONArray("progressMarks")
                        if (latestProgress != null && latestProgress.length() > 0) {
                            result.put("progressMarks", latestProgress)
                        }
                    }
                    runCatching {
                        MarkNotificationHelper.inspectAndNotifyNewMarks(
                            context = context,
                            liveJson = result,
                            allowBaseline = canEstablishBaseline,
                        )
                    }
                    RustCore.writeLiveCache(context, result.toString())
                }
            } catch (t: Throwable) {
                if (t is kotlinx.coroutines.CancellationException) throw t
                val cached = runCatching { JSONObject(RustCore.readLiveCache(context)) }.getOrElse { JSONObject() }
                cached.put("networkError", t.localizedMessage ?: "Ошибка подключения к ЭПОС")
                cached.put("fetchedWeekFrom", weekFromIso)
                cached.put("fetchedWeekTo", weekToIso)
                cached.put("fetchMode", if (forceFull) "full" else "week")
                return@withContext cached
            }

            result
        }

    private data class ActiveCredentials(
        val cookie: String,
        val token: String,
        val effectiveStudentId: Long,
        val studentOverride: Long,
        val authRejected: Boolean = false,
    )

    private fun currentCookieAndToken(context: Context): Pair<String, String> {
        val prefs = RustCore.readPrefs(context)
        val token = prefs.optString("authToken", "")
        val cookie = buildCookieHeader(
            token = token,
            profileId = prefs.optLong("eposProfileId", 0L),
            rawCookie = prefs.optString("cookieHeader", "").ifBlank { prefs.optString("eposCookies", "") },
            extraLongToken = prefs.optString("longToken", ""),
            extraKcToken = prefs.optString("kcToken", ""),
        )
        return cookie to token
    }

    private suspend fun ensureFreshCredentials(
        context: Context,
        liveCache: JSONObject? = null,
        httpClient: OkHttpClient = client,
    ): ActiveCredentials {
        val prefs = RustCore.readPrefs(context)
        var token = prefs.optString("authToken", "")
        var profileId = prefs.optLong("eposProfileId", 0L)
        val roleType = prefs.optString("eposProfileType", "")
        val rawCookie = prefs.optString("cookieHeader", "")
            .ifBlank { prefs.optString("eposCookies", "") }
        var cookie = buildCookieHeader(
            token = token,
            profileId = profileId,
            rawCookie = rawCookie,
            extraLongToken = prefs.optString("longToken", ""),
            extraKcToken = prefs.optString("kcToken", ""),
        )

        if (token.isBlank() || cookie.isBlank()) {
            when (val rr = refreshSessionInternal(context, httpClient = httpClient)) {
                is RefreshResult.Refreshed -> {
                    token = rr.token
                    cookie = rr.cookie
                    if (rr.profileId > 0L) profileId = rr.profileId
                }
                is RefreshResult.AuthRejected -> {
                    return ActiveCredentials(cookie, token, 0L, 0L, authRejected = true)
                }
                is RefreshResult.NetworkOrServerError -> Unit
            }
        }

        val savedStudentId = prefs.optLong("selectedStudentId", 0L)
        val cachedStudentId = liveCache?.optLong("selectedStudentId", 0L)?.takeIf { it > 0L }
            ?: liveCache?.optJSONArray("students")?.optJSONObject(0)?.optLong("id", 0L)?.takeIf { it > 0L }
            ?: 0L
        val profilesStudentId = runCatching {
            val arr = JSONArray(prefs.optString("eposProfiles", "[]"))
            var found = 0L
            for (i in 0 until arr.length()) {
                val p = arr.optJSONObject(i) ?: continue
                when (p.optString("type")) {
                    "student" -> {
                        val id = p.optLong("id", 0L)
                        if (id > 0L && (found == 0L || p.optBoolean("is_default", false))) {
                            found = id
                        }
                    }
                    "parent" -> {
                        if (found == 0L) {
                            val children = p.optJSONArray("children_profile_ids")
                            if (children != null && children.length() > 0) {
                                found = children.optLong(0, 0L)
                            }
                        }
                    }
                }
            }
            found
        }.getOrDefault(0L)

        val effectiveStudentId = when {
            savedStudentId > 0L -> savedStudentId
            cachedStudentId > 0L -> cachedStudentId
            profilesStudentId > 0L -> profilesStudentId
            else -> profileId
        }
        val studentOverride = if (effectiveStudentId > 0L && roleType != "parent" && effectiveStudentId != profileId) {
            effectiveStudentId
        } else {
            0L
        }
        val effectiveCookie = if (studentOverride > 0L) {
            withCookieProfileId(cookie, studentOverride)
        } else {
            cookie
        }
        return ActiveCredentials(
            cookie = effectiveCookie,
            token = token,
            effectiveStudentId = effectiveStudentId,
            studentOverride = studentOverride,
            authRejected = false,
        )
    }

    private data class HomeworkHistoryEntry(
        val json: JSONObject,
        val id: Long,
        val homeworkEntryId: Long,
        val datePreparedFor: String,
        val dateAssignedOn: String,
    )

    private fun JSONObject?.optCleanString(key: String): String {
        if (this == null || isNull(key)) return ""
        val v = optString(key, "").trim()
        return if (v.equals("null", ignoreCase = true)) "" else v
    }

    private fun normalizeSubjectKey(raw: String?): String =
        raw.orEmpty()
            .trim()
            .replace(Regex("""\s+"""), " ")
            .lowercase(Locale.ROOT)
            .replace('ё', 'е')

    private fun normalizeDateIso(raw: String?): String {
        val s = raw?.trim().orEmpty()
        if (s.isBlank() || s.equals("null", ignoreCase = true)) return ""
        val isoMatch = Regex("""^\d{4}-\d{2}-\d{2}""").find(s)
        if (isoMatch != null) return isoMatch.value
        val ruMatch = Regex("""^(\d{1,2})\.(\d{1,2})\.(\d{2,4})""").find(s)
        if (ruMatch != null) {
            val dd = ruMatch.groupValues[1].padStart(2, '0')
            val mm = ruMatch.groupValues[2].padStart(2, '0')
            val yyyyRaw = ruMatch.groupValues[3]
            val yyyy = if (yyyyRaw.length == 2) "20$yyyyRaw" else yyyyRaw
            return "$yyyy-$mm-$dd"
        }
        return ""
    }

    private fun parseAnchorDate(raw: String): LocalDate {
        val clean = normalizeDateIso(raw)
        if (clean.isNotBlank()) {
            runCatching { return LocalDate.parse(clean) }
        }
        return LocalDate.now()
    }

    private fun buildSubjectsMapFromCache(liveCache: JSONObject?): Map<Long, String> {
        val map = mutableMapOf<Long, String>()
        if (liveCache == null) return map
        val subjectsArr = liveCache.optJSONArray("subjects")
        if (subjectsArr != null) {
            for (i in 0 until subjectsArr.length()) {
                val s = subjectsArr.optJSONObject(i) ?: continue
                val id = s.optLong("id", 0L)
                val name = s.optCleanString("name").ifBlank { s.optCleanString("short_name") }
                if (id > 0L && name.isNotBlank()) map[id] = name
            }
        }
        for (key in listOf("scheduleItems", "ecScheduleItems")) {
            val arr = liveCache.optJSONArray(key) ?: continue
            for (i in 0 until arr.length()) {
                val it = arr.optJSONObject(i) ?: continue
                val sid = it.optLong("subject_id", 0L)
                val sname = it.optCleanString("subject_name").ifBlank { it.optCleanString("ec_activity_name") }
                if (sid > 0L && sname.isNotBlank() && !map.containsKey(sid)) {
                    map[sid] = sname
                }
            }
        }
        return map
    }

    private fun buildAttachmentMapFromArray(arr: JSONArray?): MutableMap<Long, JSONObject> {
        val map = mutableMapOf<Long, JSONObject>()
        if (arr == null) return map
        for (i in 0 until arr.length()) {
            val att = arr.optJSONObject(i) ?: continue
            val id = att.optLong("id", 0L)
            if (id > 0L) map[id] = att
        }
        return map
    }

    private fun resolveHomeworkSubjectInfo(
        hw: JSONObject,
        subjectsMap: Map<Long, String>,
    ): Pair<Long, String> {
        val he = hw.optJSONObject("homework_entry")
        val hwDef = he?.optJSONObject("homework")
        val subjId = hwDef?.optLong("subject_id", 0L)?.takeIf { it > 0L }
            ?: hwDef?.optJSONObject("subject")?.optLong("id", 0L)?.takeIf { it > 0L }
            ?: hw.optLong("subject_id", 0L).takeIf { it > 0L }
            ?: hw.optJSONObject("subject")?.optLong("id", 0L)?.takeIf { it > 0L }
            ?: he?.optLong("subject_id", 0L)?.takeIf { it > 0L }
            ?: 0L
        val subjName = hwDef?.optJSONObject("subject")?.optCleanString("name").orEmpty()
            .ifBlank { hwDef?.optJSONObject("subject")?.optCleanString("short_name").orEmpty() }
            .ifBlank { hwDef?.optCleanString("subject_name").orEmpty() }
            .ifBlank { hw.optJSONObject("subject")?.optCleanString("name").orEmpty() }
            .ifBlank { hw.optCleanString("subject_name") }
            .ifBlank { he?.optCleanString("subject_name").orEmpty() }
            .ifBlank { subjectsMap[subjId].orEmpty() }
        return subjId to subjName
    }

    private fun matchesRequestedSubject(
        itemSubjId: Long,
        itemSubjName: String,
        targetSubjId: Long,
        targetSubjNorm: String,
        allowUnlabeledMatch: Boolean,
    ): Boolean {
        if (targetSubjId > 0L && itemSubjId > 0L && itemSubjId == targetSubjId) return true
        val itemNorm = normalizeSubjectKey(itemSubjName)
        if (targetSubjNorm.isNotBlank() && itemNorm.isNotBlank()) {
            return itemNorm == targetSubjNorm
        }
        return allowUnlabeledMatch && itemSubjId <= 0L && itemNorm.isBlank()
    }

    private fun collectAllAttachmentIdsForHomework(hwObj: JSONObject?, out: MutableSet<Long>) {
        if (hwObj == null) return
        collectHomeworkAttachmentIds(hwObj, out)
        val he = hwObj.optJSONObject("homework_entry")
        val hwDef = he?.optJSONObject("homework")
        val containers = listOfNotNull(hwObj, he, hwDef)
        val arrayKeys = listOf("attachments", "remote_attachments", "files")
        for (container in containers) {
            for (k in arrayKeys) {
                val arr = container.optJSONArray(k) ?: continue
                for (i in 0 until arr.length()) {
                    when (val item = arr.opt(i)) {
                        is Number -> {
                            val id = item.toLong()
                            if (id > 0L) out.add(id)
                        }
                        is String -> {
                            val id = item.trim().toLongOrNull() ?: 0L
                            if (id > 0L) out.add(id)
                        }
                        is JSONObject -> {
                            val id = item.optLong("id", 0L)
                            val rawPath = item.optCleanString("path")
                                .ifBlank { item.optCleanString("url") }
                                .ifBlank { item.optCleanString("download_url") }
                            if (id > 0L && rawPath.isBlank()) {
                                out.add(id)
                            }
                        }
                    }
                }
            }
        }
    }

    private fun extractHomeworkCommentsJson(
        hw: JSONObject,
        he: JSONObject?,
        resolvedId: Long,
    ): JSONArray {
        val out = JSONArray()
        val rawComments = he?.optJSONArray("homework_entry_comments")?.takeIf { it.length() > 0 }
            ?: he?.optJSONArray("comments")?.takeIf { it.length() > 0 }
            ?: hw.optJSONArray("comments")

        val selfComment = hw.optCleanString("comment")
        if (selfComment.isNotBlank()) {
            out.put(JSONObject().apply {
                put("id", "self-$resolvedId")
                put("author", "Мой ответ")
                put("text", selfComment)
                put("date", normalizeDateIso(hw.optCleanString("updated_at").ifBlank { hw.optCleanString("created_at") }))
            })
        }

        if (rawComments != null) {
            for (i in 0 until rawComments.length()) {
                val c = rawComments.optJSONObject(i) ?: continue
                val txt = c.optCleanString("comment")
                    .ifBlank { c.optCleanString("content") }
                    .ifBlank { c.optCleanString("text") }
                if (txt.isBlank()) continue
                val cid = c.opt("id")?.takeUnless { it == JSONObject.NULL } ?: "comment-${i + 1}"
                val author = c.optCleanString("teacher_name")
                    .ifBlank { c.optCleanString("author_name") }
                    .ifBlank { c.optCleanString("user_name") }
                    .ifBlank { if (c.optLong("user_id", 0L) > 0L) "Участник" else "Комментарий" }
                val date = normalizeDateIso(c.optCleanString("created_at").ifBlank { c.optCleanString("date") })
                out.put(JSONObject().apply {
                    put("id", cid)
                    put("author", author)
                    put("text", txt)
                    put("date", date)
                })
            }
        }
        return out
    }

    private fun getAttachmentDisplayName(obj: JSONObject?, byId: JSONObject?): String {
        val keys = listOf("file_file_name", "file_name", "filename", "original_filename", "name", "title")
        for (k in keys) {
            val v = obj.optCleanString(k)
            if (v.isNotBlank()) return v
        }
        for (k in keys) {
            val v = byId.optCleanString(k)
            if (v.isNotBlank()) return v
        }
        return ""
    }

    private fun extractFileNameFromPath(rawPath: String): String {
        val clean = rawPath.substringBefore('?').substringBefore('#').trim()
        if (clean.isBlank()) return ""
        val seg = clean.substringAfterLast('/')
        if (!Regex("""\.[a-z0-9]{1,8}$""", RegexOption.IGNORE_CASE).containsMatchIn(seg)) return ""
        return runCatching { URLDecoder.decode(seg.replace("+", "%2B"), "UTF-8") }.getOrDefault(seg)
    }

    private fun extractHomeworkAttachmentsJson(
        hw: JSONObject,
        he: JSONObject?,
        attachmentById: Map<Long, JSONObject>,
    ): JSONArray {
        val hwDef = he?.optJSONObject("homework")
        val collected = mutableListOf<JSONObject>()

        fun pushAttachmentRecord(attObj: JSONObject?, fallbackId: Long? = null) {
            if (attObj == null) return
            val rawId = attObj.optLong("id", 0L).takeIf { it > 0L } ?: (fallbackId?.takeIf { it > 0L })
            val byId = if (rawId != null) attachmentById[rawId] else null
            val rawPath = attObj.optCleanString("path")
                .ifBlank { attObj.optCleanString("url") }
                .ifBlank { attObj.optCleanString("download_url") }
                .ifBlank { attObj.optCleanString("external_link") }
                .ifBlank { attObj.optCleanString("link") }
                .ifBlank { byId.optCleanString("path") }
                .ifBlank { byId.optCleanString("url") }
                .ifBlank { byId.optCleanString("download_url") }
            val url = normalizeAttachmentUrl(rawPath)
            val rawName = getAttachmentDisplayName(attObj, byId)
            if (url.isBlank() && rawName.isBlank()) return
            val name = rawName
                .ifBlank { extractFileNameFromPath(rawPath) }
                .ifBlank { "Файл ${collected.size + 1}" }
            collected.add(JSONObject().apply {
                put("id", rawId ?: byId?.optLong("id", 0L)?.takeIf { it > 0L } ?: JSONObject.NULL)
                put("name", name)
                put("url", url)
                put("isExternal", false)
            })
        }

        val rawArrays = listOf(
            hw.optJSONArray("attachments"),
            he?.optJSONArray("attachments"),
            hwDef?.optJSONArray("attachments"),
            hw.optJSONArray("remote_attachments"),
            he?.optJSONArray("remote_attachments"),
            hw.optJSONArray("files"),
            he?.optJSONArray("files"),
        )
        for (arr in rawArrays) {
            if (arr == null) continue
            for (i in 0 until arr.length()) {
                when (val a = arr.opt(i)) {
                    is Number -> {
                        val id = a.toLong()
                        if (id > 0L) pushAttachmentRecord(attachmentById[id], id)
                    }
                    is String -> {
                        val trimmed = a.trim()
                        val asId = trimmed.toLongOrNull()
                        if (asId != null && asId > 0L) {
                            pushAttachmentRecord(attachmentById[asId], asId)
                        } else {
                            val url = normalizeAttachmentUrl(trimmed)
                            if (url.isNotBlank()) {
                                val name = extractFileNameFromPath(trimmed).ifBlank { "Файл ${collected.size + 1}" }
                                collected.add(JSONObject().apply {
                                    put("id", JSONObject.NULL)
                                    put("name", name)
                                    put("url", url)
                                    put("isExternal", false)
                                })
                            }
                        }
                    }
                    is JSONObject -> pushAttachmentRecord(a)
                }
            }
        }

        for (idArr in listOf(hw.optJSONArray("attachment_ids"), he?.optJSONArray("attachment_ids"), hwDef?.optJSONArray("attachment_ids"))) {
            if (idArr == null) continue
            for (i in 0 until idArr.length()) {
                val raw = idArr.opt(i) ?: continue
                val numId = when (raw) {
                    is Number -> raw.toLong()
                    is JSONObject -> raw.optLong("id", 0L)
                    else -> raw.toString().trim().toLongOrNull() ?: 0L
                }
                if (numId > 0L) {
                    pushAttachmentRecord(attachmentById[numId], numId)
                }
            }
        }

        val materialGroups = listOf(
            Triple("cok", "Материал ЦОК", listOf(he?.optJSONArray("cok_materials"), hw.optJSONArray("cok_materials"), hwDef?.optJSONArray("cok_materials"))),
            Triple("book", "Учебник", listOf(he?.optJSONArray("books"), hw.optJSONArray("books"), hwDef?.optJSONArray("books"))),
            Triple("script", "Сценарий урока", listOf(he?.optJSONArray("scripts"), hw.optJSONArray("scripts"), hwDef?.optJSONArray("scripts"))),
            Triple("test", "Тест", listOf(he?.optJSONArray("tests"), hw.optJSONArray("tests"), hwDef?.optJSONArray("tests"))),
        )
        for ((key, label, arrays) in materialGroups) {
            for (arr in arrays) {
                if (arr == null) continue
                for (mIdx in 0 until arr.length()) {
                    val m = arr.optJSONObject(mIdx) ?: continue
                    val rawLink = m.optCleanString("external_link")
                        .ifBlank { m.optCleanString("url") }
                        .ifBlank { m.optCleanString("path") }
                        .ifBlank { m.optCleanString("link") }
                    val url = normalizeAttachmentUrl(rawLink)
                    if (url.isBlank()) continue
                    val name = m.optCleanString("name")
                        .ifBlank { m.optCleanString("title") }
                        .ifBlank { m.optCleanString("file_file_name") }
                        .ifBlank { m.optCleanString("file_name") }
                        .ifBlank { "$label ${mIdx + 1}" }
                    val matRawId = m.opt("id")?.takeUnless { it == JSONObject.NULL }?.toString()?.trim().orEmpty()
                    val matId = if (matRawId.isNotBlank()) "$key-$matRawId" else "$key-$mIdx-$name"
                    collected.add(JSONObject().apply {
                        put("id", matId)
                        put("name", name)
                        put("url", url)
                        put("isExternal", true)
                    })
                }
            }
        }

        val deduped = mutableListOf<JSONObject>()
        val idIndex = mutableMapOf<String, Int>()
        val urlIndex = mutableMapOf<String, Int>()
        val nameSet = mutableSetOf<String>()
        val placeholderRe = Regex("""^Файл \d+$""")

        for (item in collected) {
            val isExternal = item.optBoolean("isExternal", false)
            val scope = if (isExternal) "ext" else "att"
            val normUrl = item.optCleanString("url")
            val normName = item.optCleanString("name")
            val rawId = item.opt("id")?.takeUnless { it == JSONObject.NULL }
            val hasId = rawId != null && rawId.toString().isNotBlank()
            val scopedId = if (hasId) "$scope:$rawId" else ""
            val scopedUrl = if (normUrl.isNotBlank()) "$scope:$normUrl" else ""

            val existingIdx = (if (scopedId.isNotEmpty()) idIndex[scopedId] else null)
                ?: (if (scopedUrl.isNotEmpty()) urlIndex[scopedUrl] else null)
            if (existingIdx != null) {
                val existing = deduped[existingIdx]
                if (existing.optCleanString("url").isBlank() && normUrl.isNotBlank()) {
                    existing.put("url", normUrl)
                    urlIndex[scopedUrl] = existingIdx
                }
                val exName = existing.optCleanString("name")
                if ((exName.isBlank() || placeholderRe.matches(exName)) && normName.isNotBlank() && !placeholderRe.matches(normName)) {
                    existing.put("name", normName)
                }
                if (existing.isNull("id") && hasId) {
                    existing.put("id", rawId)
                    idIndex[scopedId] = existingIdx
                }
                continue
            }

            if (scopedId.isEmpty() && scopedUrl.isEmpty() && normName.isNotBlank()) {
                val scopedName = "$scope:$normName"
                if (!nameSet.add(scopedName)) continue
            }

            val idx = deduped.size
            val outObj = JSONObject().apply {
                put("id", rawId ?: JSONObject.NULL)
                put("name", normName.ifBlank { "Файл ${idx + 1}" })
                put("url", normUrl)
                put("isExternal", isExternal)
            }
            deduped.add(outObj)
            if (scopedId.isNotEmpty()) idIndex[scopedId] = idx
            if (scopedUrl.isNotEmpty()) urlIndex[scopedUrl] = idx
        }

        return JSONArray().apply { deduped.forEach { put(it) } }
    }

    private fun buildHomeworkHistoryEntry(
        hw: JSONObject,
        attachmentById: Map<Long, JSONObject>,
        subjectsMap: Map<Long, String>,
        fallbackSubjectId: Long = 0L,
        fallbackSubjectName: String = "",
        fallbackDateIso: String = "",
    ): HomeworkHistoryEntry? {
        val he = hw.optJSONObject("homework_entry")
        val hwDef = he?.optJSONObject("homework")
        val rawId = hw.optLong("id", 0L)
        val entryId = hw.optLong("homework_entry_id", 0L).takeIf { it > 0L }
            ?: (he?.optLong("id", 0L) ?: 0L)
        val homeworkId = he?.optLong("homework_id", 0L)?.takeIf { it > 0L }
            ?: hwDef?.optLong("id", 0L)?.takeIf { it > 0L }
            ?: hw.optLong("homework_id", 0L)
        val resolvedId = if (rawId > 0L) rawId else entryId

        val (resolvedSubjId, resolvedSubjName) = resolveHomeworkSubjectInfo(hw, subjectsMap)
        val finalSubjId = if (resolvedSubjId > 0L) resolvedSubjId else fallbackSubjectId
        val finalSubjName = resolvedSubjName.ifBlank { fallbackSubjectName }

        val datePreparedFor = normalizeDateIso(
            hwDef?.optCleanString("date_prepared_for").orEmpty()
                .ifBlank { hw.optCleanString("date_prepared_for") }
                .ifBlank { he?.optCleanString("date_prepared_for").orEmpty() }
                .ifBlank { hw.optCleanString("prepared_for") }
                .ifBlank { fallbackDateIso }
                .ifBlank { hwDef?.optCleanString("created_at").orEmpty() }
                .ifBlank { hw.optCleanString("created_at") }
        )
        val dateAssignedOn = normalizeDateIso(
            hwDef?.optCleanString("date_assigned_on").orEmpty()
                .ifBlank { hw.optCleanString("date_assigned_on") }
                .ifBlank { he?.optCleanString("date_assigned_on").orEmpty() }
                .ifBlank { hwDef?.optCleanString("created_at").orEmpty() }
                .ifBlank { he?.optCleanString("created_at").orEmpty() }
                .ifBlank { hw.optCleanString("created_at") }
        )

        val text = he?.optCleanString("description").orEmpty()
            .ifBlank { hw.optCleanString("description") }
            .ifBlank { hwDef?.optCleanString("description").orEmpty() }
            .ifBlank { hw.optCleanString("text") }
        val comment = hw.optCleanString("comment")
        val commentsArr = extractHomeworkCommentsJson(hw, he, resolvedId)
        val done = hw.optBoolean("is_ready", hw.optBoolean("done", false))

        val attIdSet = linkedSetOf<Long>()
        collectHomeworkAttachmentIds(hw, attIdSet)
        val attIdsJson = JSONArray().apply { attIdSet.forEach { put(it) } }
        val attachmentsJson = extractHomeworkAttachmentsJson(hw, he, attachmentById)

        if (text.isBlank() && comment.isBlank() && commentsArr.length() == 0 && attachmentsJson.length() == 0 && attIdsJson.length() == 0) {
            return null
        }

        val itemJson = JSONObject().apply {
            put("id", resolvedId)
            put("homeworkEntryId", entryId)
            put("homeworkId", homeworkId)
            put("datePreparedFor", datePreparedFor)
            put("dateAssignedOn", dateAssignedOn)
            put("text", text)
            put("comment", comment)
            put("comments", commentsArr)
            put("done", done)
            put("subjectId", finalSubjId)
            put("subjectName", finalSubjName)
            put("attachmentIds", attIdsJson)
            put("attachments", attachmentsJson)
        }
        return HomeworkHistoryEntry(
            json = itemJson,
            id = resolvedId,
            homeworkEntryId = entryId,
            datePreparedFor = datePreparedFor,
            dateAssignedOn = dateAssignedOn,
        )
    }

    private fun dedupeAndSortHistoryEntries(entries: List<HomeworkHistoryEntry>): JSONArray {
        val seenKeys = HashSet<String>()
        val unique = mutableListOf<HomeworkHistoryEntry>()
        for (entry in entries) {
            val key = when {
                entry.homeworkEntryId > 0L -> "he:${entry.homeworkEntryId}"
                entry.id > 0L -> "id:${entry.id}"
                else -> "txt:${entry.datePreparedFor}:${entry.json.optCleanString("text")}:${entry.json.optJSONArray("attachments")?.length() ?: 0}"
            }
            if (seenKeys.add(key)) {
                unique.add(entry)
            }
        }
        unique.sortWith(
            compareByDescending<HomeworkHistoryEntry> { it.datePreparedFor.ifBlank { "0000-00-00" } }
                .thenByDescending { it.dateAssignedOn.ifBlank { "0000-00-00" } }
                .thenByDescending { it.id }
        )
        return JSONArray().apply { unique.forEach { put(it.json) } }
    }

    private fun buildCachedHomeworkHistoryItems(
        liveCache: JSONObject?,
        subjectId: Long,
        subjectName: String,
        subjectsMap: Map<Long, String>,
        attachmentById: Map<Long, JSONObject>,
    ): JSONArray {
        if (liveCache == null) return JSONArray()
        val normTarget = normalizeSubjectKey(subjectName)
        val entries = mutableListOf<HomeworkHistoryEntry>()
        val seenEntryIds = HashSet<Long>()
        val seenRecordIds = HashSet<Long>()

        val hwArr = liveCache.optJSONArray("studentHomeworks")
        if (hwArr != null) {
            for (i in 0 until hwArr.length()) {
                val hw = hwArr.optJSONObject(i) ?: continue
                val (sid, sname) = resolveHomeworkSubjectInfo(hw, subjectsMap)
                if (!matchesRequestedSubject(sid, sname, subjectId, normTarget, allowUnlabeledMatch = false)) {
                    continue
                }
                val entry = buildHomeworkHistoryEntry(
                    hw = hw,
                    attachmentById = attachmentById,
                    subjectsMap = subjectsMap,
                    fallbackSubjectId = subjectId,
                    fallbackSubjectName = subjectName,
                ) ?: continue
                if (entry.homeworkEntryId > 0L) seenEntryIds.add(entry.homeworkEntryId)
                if (entry.id > 0L) seenRecordIds.add(entry.id)
                entries.add(entry)
            }
        }

        for (schedKey in listOf("scheduleItems", "ecScheduleItems")) {
            val schedArr = liveCache.optJSONArray(schedKey) ?: continue
            for (i in 0 until schedArr.length()) {
                val sched = schedArr.optJSONObject(i) ?: continue
                val schedSubjId = sched.optLong("subject_id", 0L)
                val schedSubjName = sched.optCleanString("subject_name")
                    .ifBlank { sched.optCleanString("ec_activity_name") }
                    .ifBlank { subjectsMap[schedSubjId].orEmpty() }
                if (!matchesRequestedSubject(schedSubjId, schedSubjName, subjectId, normTarget, allowUnlabeledMatch = false)) {
                    continue
                }
                val schedDateIso = normalizeDateIso(
                    sched.optCleanString("iso_date_time").ifBlank { sched.optCleanString("date") }
                )
                for (hwKey in listOf("homeworks_to_verify", "homeworks_to_give", "homeworks")) {
                    val list = sched.optJSONArray(hwKey) ?: continue
                    for (j in 0 until list.length()) {
                        val hwObj = list.optJSONObject(j) ?: continue
                        val rawId = hwObj.optLong("id", 0L)
                        val rawEntryId = hwObj.optLong("homework_entry_id", 0L)
                            .takeIf { it > 0L }
                            ?: (hwObj.optJSONObject("homework_entry")?.optLong("id", 0L) ?: 0L)
                        if ((rawId > 0L && (rawId in seenRecordIds || rawId in seenEntryIds)) ||
                            (rawEntryId > 0L && rawEntryId in seenEntryIds)
                        ) {
                            continue
                        }
                        val entry = buildHomeworkHistoryEntry(
                            hw = hwObj,
                            attachmentById = attachmentById,
                            subjectsMap = subjectsMap,
                            fallbackSubjectId = if (schedSubjId > 0L) schedSubjId else subjectId,
                            fallbackSubjectName = schedSubjName.ifBlank { subjectName },
                            fallbackDateIso = schedDateIso,
                        ) ?: continue
                        if (entry.homeworkEntryId > 0L) seenEntryIds.add(entry.homeworkEntryId)
                        if (entry.id > 0L) seenRecordIds.add(entry.id)
                        entries.add(entry)
                    }
                }
            }
        }

        return dedupeAndSortHistoryEntries(entries)
    }

    suspend fun fetchSubjectHomeworkHistory(
        context: Context,
        subjectId: Long,
        subjectName: String,
        anchorDateIso: String,
    ): String = withContext(Dispatchers.IO) {
        val anchorDate = parseAnchorDate(anchorDateIso)
        val effectiveAnchorIso = anchorDateIso.trim().ifBlank { anchorDate.toString() }
        val liveCache = runCatching { JSONObject(RustCore.readLiveCache(context)) }.getOrNull()
        val subjectsMap = buildSubjectsMapFromCache(liveCache)
        val attachmentById = buildAttachmentMapFromArray(liveCache?.optJSONArray("attachments"))
        val normTargetName = normalizeSubjectKey(subjectName)

        fun buildErrorJson(errorMsg: String): String {
            val fallbackItems = buildCachedHomeworkHistoryItems(
                liveCache = liveCache,
                subjectId = subjectId,
                subjectName = subjectName,
                subjectsMap = subjectsMap,
                attachmentById = attachmentById,
            )
            return JSONObject().apply {
                put("ok", false)
                put("subjectId", subjectId)
                put("subjectName", subjectName)
                put("anchorDateIso", effectiveAnchorIso)
                put("items", fallbackItems)
                put("error", errorMsg)
            }.toString()
        }

        val creds = ensureFreshCredentials(context, liveCache)
        if (creds.authRejected) {
            return@withContext buildErrorJson("Сессия ЭПОС завершилась. Войдите снова.")
        }

        var activeCookie = creds.cookie
        var activeToken = creds.token
        val authRejectedFlag = AtomicBoolean(false)
        val studentPart = if (creds.effectiveStudentId > 0L) "student_profile_id=${creds.effectiveStudentId}&" else ""

        suspend fun authedGet(url: String): Pair<Int, String> {
            val res = executeWithAuthRetry(
                context = context,
                cookie = activeCookie,
                token = activeToken,
                studentCookieOverride = creds.studentOverride,
                authRejectedFlag = authRejectedFlag,
            ) { c, t ->
                getJsonString(url, c, t)
            }
            if (res.third.second.isNotBlank() && res.third.second != activeToken) {
                activeToken = res.third.second
            }
            if (res.third.first.isNotBlank()) {
                activeCookie = res.third.first
            }
            return res.first to res.second
        }

        val primaryBegin = anchorDate.minusDays(75).format(RU_DATE_FMT)
        val primaryEnd = anchorDate.plusDays(14).format(RU_DATE_FMT)
        val subjectPart = if (subjectId > 0L) "subject_id=$subjectId&" else ""
        val primaryUrl =
            "$EDU_EPOS_BASE/core/api/student_homeworks?${studentPart}${subjectPart}page=1&per_page=200&begin_date=$primaryBegin&end_date=$primaryEnd&begin_prepared_date=$primaryBegin&end_prepared_date=$primaryEnd"

        val primaryRes = authedGet(primaryUrl)
        if (authRejectedFlag.get()) {
            return@withContext buildErrorJson("Сессия ЭПОС завершилась. Войдите снова.")
        }

        fun filterRawHomeworks(arr: JSONArray, allowUnlabeledMatch: Boolean): List<JSONObject> {
            val out = mutableListOf<JSONObject>()
            for (i in 0 until arr.length()) {
                val hw = arr.optJSONObject(i) ?: continue
                val (sid, sname) = resolveHomeworkSubjectInfo(hw, subjectsMap)
                if (matchesRequestedSubject(sid, sname, subjectId, normTargetName, allowUnlabeledMatch)) {
                    out.add(hw)
                }
            }
            return out
        }

        var anyHttpSuccess = primaryRes.first in 200..299
        var matchedRaw = if (anyHttpSuccess) {
            filterRawHomeworks(parseJsonArraySafe(primaryRes.second), allowUnlabeledMatch = subjectId > 0L)
        } else {
            emptyList()
        }

        // Safe fallback without subject_id over [anchorDate - 45 .. anchorDate + 14] when subject_id yielded empty
        val shouldTrySubjectFallback = subjectId > 0L &&
            matchedRaw.isEmpty() &&
            (primaryRes.first in 200..299 || primaryRes.first in setOf(400, 404, 422))
        if (shouldTrySubjectFallback) {
            val fallbackBegin = anchorDate.minusDays(45).format(RU_DATE_FMT)
            val fallbackEnd = anchorDate.plusDays(14).format(RU_DATE_FMT)
            val fallbackUrl =
                "$EDU_EPOS_BASE/core/api/student_homeworks?${studentPart}page=1&per_page=200&begin_date=$fallbackBegin&end_date=$fallbackEnd&begin_prepared_date=$fallbackBegin&end_prepared_date=$fallbackEnd"
            val fallbackRes = authedGet(fallbackUrl)
            if (authRejectedFlag.get()) {
                return@withContext buildErrorJson("Сессия ЭПОС завершилась. Войдите снова.")
            }
            if (fallbackRes.first in 200..299) {
                anyHttpSuccess = true
                matchedRaw = filterRawHomeworks(parseJsonArraySafe(fallbackRes.second), allowUnlabeledMatch = false)
            }
        }

        if (!anyHttpSuccess) {
            return@withContext buildErrorJson("Нет соединения с ЭПОС")
        }

        val attachmentIds = linkedSetOf<Long>()
        for (hw in matchedRaw) {
            collectAllAttachmentIdsForHomework(hw, attachmentIds)
        }

        if (attachmentIds.isNotEmpty()) {
            for (chunk in attachmentIds.toList().chunked(80)) {
                val attRes = authedGet("$EDU_EPOS_BASE/core/api/attachments?ids=${chunk.joinToString(",")}")
                if (authRejectedFlag.get()) break
                if (attRes.first in 200..299) {
                    val chunkArr = parseAttachmentsArraySafe(attRes.second)
                    for (k in 0 until chunkArr.length()) {
                        val attObj = chunkArr.optJSONObject(k) ?: continue
                        val id = attObj.optLong("id", 0L)
                        if (id > 0L) attachmentById[id] = attObj
                    }
                }
            }
        }

        val entries = matchedRaw.mapNotNull { hw ->
            buildHomeworkHistoryEntry(
                hw = hw,
                attachmentById = attachmentById,
                subjectsMap = subjectsMap,
                fallbackSubjectId = subjectId,
                fallbackSubjectName = subjectName,
            )
        }

        val sortedItems = dedupeAndSortHistoryEntries(entries)
        JSONObject().apply {
            put("ok", true)
            put("subjectId", subjectId)
            put("subjectName", subjectName)
            put("anchorDateIso", effectiveAnchorIso)
            put("items", sortedItems)
            put("error", "")
        }.toString()
    }

    suspend fun setHomeworkReady(context: Context, studentHomeworkId: Long, isReady: Boolean): Boolean =
        withContext(Dispatchers.IO) {
            val liveCache = runCatching { JSONObject(RustCore.readLiveCache(context)) }.getOrNull()
            val creds = ensureFreshCredentials(context, liveCache)
            if (creds.authRejected) return@withContext false
            val authRejectedFlag = AtomicBoolean(false)
            val body = JSONObject().apply { put("is_ready", isReady) }.toString()
            val (code, _, _) = executeWithAuthRetry(
                context = context,
                cookie = creds.cookie,
                token = creds.token,
                studentCookieOverride = creds.studentOverride,
                authRejectedFlag = authRejectedFlag,
            ) { c, t ->
                putJsonString("$EDU_EPOS_BASE/core/api/student_homeworks/$studentHomeworkId", body, c, t)
            }
            !authRejectedFlag.get() && code in 200..299
        }

    suspend fun postAwareJournal(context: Context, weekFrom: String, weekTo: String, studentId: Long): Boolean =
        withContext(Dispatchers.IO) {
            val liveCache = runCatching { JSONObject(RustCore.readLiveCache(context)) }.getOrNull()
            val creds = ensureFreshCredentials(context, liveCache)
            if (creds.authRejected) return@withContext false
            val authRejectedFlag = AtomicBoolean(false)
            val targetStudentId = if (studentId > 0L) studentId else creds.effectiveStudentId
            val body = JSONObject().apply {
                put("week_from", weekFrom)
                put("week_to", weekTo)
                put("student_profile_id", targetStudentId)
            }.toString()
            val (code, _, _) = executeWithAuthRetry(
                context = context,
                cookie = creds.cookie,
                token = creds.token,
                studentCookieOverride = creds.studentOverride,
                authRejectedFlag = authRejectedFlag,
            ) { c, t ->
                postJsonString("$EDU_EPOS_BASE/core/api/aware_journals", body, c, t)
            }
            !authRejectedFlag.get() && code in 200..299
        }

    suspend fun createAbsenceNotification(
        context: Context,
        dateIso: String,
        studentId: Long,
        reasonId: Int,
        description: String,
    ): Boolean = withContext(Dispatchers.IO) {
        val liveCache = runCatching { JSONObject(RustCore.readLiveCache(context)) }.getOrNull()
        val creds = ensureFreshCredentials(context, liveCache)
        if (creds.authRejected) return@withContext false
        val authRejectedFlag = AtomicBoolean(false)
        val targetStudentId = if (studentId > 0L) studentId else creds.effectiveStudentId
        val body = JSONObject().apply {
            put("student_profile_id", targetStudentId)
            put("date_from", dateIso)
            put("date_to", dateIso)
            put("reason_id", reasonId)
            put("description", description)
        }.toString()
        val (code, _, _) = executeWithAuthRetry(
            context = context,
            cookie = creds.cookie,
            token = creds.token,
            studentCookieOverride = creds.studentOverride,
            authRejectedFlag = authRejectedFlag,
        ) { c, t ->
            postJsonString("$EDU_EPOS_BASE/core/api/attendance_notifications", body, c, t)
        }
        val ok = !authRejectedFlag.get() && code in 200..299
        if (ok) {
            lastSecondaryFetchAtMs = 0L
        }
        ok
    }

    suspend fun postHomeworkComment(
        context: Context,
        homeworkEntryId: Long,
        comment: String,
    ): Pair<Boolean, String> = withContext(Dispatchers.IO) {
        if (homeworkEntryId <= 0L || comment.isBlank()) {
            return@withContext false to "Не указан идентификатор задания или текст комментария"
        }
        val liveCache = runCatching { JSONObject(RustCore.readLiveCache(context)) }.getOrNull()
        val creds = ensureFreshCredentials(context, liveCache)
        if (creds.authRejected) {
            return@withContext false to "Сессия ЭПОС завершилась. Войдите снова."
        }
        val prefs = RustCore.readPrefs(context)
        val uid = prefs.optLong("userId", 0L)
        val authRejectedFlag = AtomicBoolean(false)
        val body = JSONObject().apply {
            if (uid > 0L) put("user_id", uid)
            put("homework_entry_id", homeworkEntryId)
            put("comment", comment.trim())
            put("homework_entry", JSONObject())
        }.toString()
        val (code, resp, _) = executeWithAuthRetry(
            context = context,
            cookie = creds.cookie,
            token = creds.token,
            studentCookieOverride = creds.studentOverride,
            authRejectedFlag = authRejectedFlag,
        ) { c, t ->
            postJsonString("$EDU_EPOS_BASE/core/api/homework_entry_comments", body, c, t)
        }
        if (authRejectedFlag.get()) {
            false to "Сессия ЭПОС завершилась. Войдите снова."
        } else if (code in 200..299) {
            true to "Комментарий добавлен"
        } else {
            false to "Не удалось отправить комментарий (HTTP $code${if (resp.isNotBlank()) ": ${resp.take(80)}" else ""})"
        }
    }

    private data class ResolvedStudentHomework(
        val id: Long,
        val homeworkEntryId: Long,
        val homeworkId: Long,
        val existingAttachmentIds: List<Int>,
    )

    private fun extractApiErrorHint(rawBody: String): String {
        val trimmed = rawBody.trim()
        if (trimmed.isBlank() || trimmed.startsWith("<")) return ""
        val parsed = runCatching {
            val obj = JSONObject(trimmed)
            obj.optCleanString("message")
                .ifBlank { obj.optCleanString("error") }
        }.getOrDefault("")
        return parsed.ifBlank { trimmed }.take(80)
    }

    private fun findStudentHomeworkInArray(
        arr: JSONArray,
        homeworkEntryId: Long,
        homeworkId: Long,
    ): ResolvedStudentHomework? {
        fun buildRecord(hw: JSONObject, shId: Long): ResolvedStudentHomework {
            val he = hw.optJSONObject("homework_entry")
            val entryId = hw.optLong("homework_entry_id", 0L).takeIf { it > 0L }
                ?: he?.optLong("id", 0L)
                ?: 0L
            val hwDefId = he?.optLong("homework_id", 0L)?.takeIf { it > 0L }
                ?: he?.optJSONObject("homework")?.optLong("id", 0L)?.takeIf { it > 0L }
                ?: hw.optLong("homework_id", 0L)
            val ids = mutableListOf<Int>()
            val rawIds = hw.optJSONArray("attachment_ids")
            if (rawIds != null) {
                for (j in 0 until rawIds.length()) {
                    val v = rawIds.optInt(j, -1)
                    if (v > 0 && v !in ids) ids.add(v)
                }
            }
            return ResolvedStudentHomework(
                id = shId,
                homeworkEntryId = entryId,
                homeworkId = hwDefId,
                existingAttachmentIds = ids,
            )
        }

        if (homeworkEntryId > 0L) {
            for (i in 0 until arr.length()) {
                val hw = arr.optJSONObject(i) ?: continue
                val shId = hw.optLong("id", 0L)
                if (shId <= 0L) continue
                val he = hw.optJSONObject("homework_entry")
                val entryId = hw.optLong("homework_entry_id", 0L).takeIf { it > 0L }
                    ?: he?.optLong("id", 0L)
                    ?: 0L
                if (entryId > 0L && entryId == homeworkEntryId) {
                    return buildRecord(hw, shId)
                }
            }
        }
        if (homeworkId > 0L) {
            for (i in 0 until arr.length()) {
                val hw = arr.optJSONObject(i) ?: continue
                val shId = hw.optLong("id", 0L)
                if (shId <= 0L) continue
                val he = hw.optJSONObject("homework_entry")
                val hwDefId = he?.optLong("homework_id", 0L)?.takeIf { it > 0L }
                    ?: he?.optJSONObject("homework")?.optLong("id", 0L)?.takeIf { it > 0L }
                    ?: hw.optLong("homework_id", 0L)
                if (hwDefId > 0L && hwDefId == homeworkId) {
                    return buildRecord(hw, shId)
                }
            }
        }
        return null
    }

    suspend fun uploadHomeworkAttachments(
        context: Context,
        studentHomeworkId: Long,
        homeworkEntryId: Long,
        homeworkId: Long,
        existingAttachmentIds: List<Int>,
        answerComment: String,
        files: List<HomeworkDraftFile>,
        onProgress: (uploadedCount: Int, totalCount: Int, currentFileName: String) -> Unit = { _, _, _ -> },
    ): Pair<Boolean, String> = withContext(Dispatchers.IO) {
        if (files.isEmpty()) {
            return@withContext false to "Не выбрано ни одного файла для отправки"
        }
        if (studentHomeworkId <= 0L && homeworkEntryId <= 0L) {
            return@withContext false to "Задание не выбрано"
        }
        for (draft in files) {
            if (!draft.file.isFile || draft.file.length() <= 0L) {
                return@withContext false to "Файл «${draft.fileName}» пуст или недоступен"
            }
        }

        val liveCache = if (studentHomeworkId <= 0L) {
            runCatching { JSONObject(RustCore.readLiveCache(context)) }.getOrNull()
        } else {
            null
        }
        val creds = ensureFreshCredentials(context, liveCache)
        if (creds.authRejected) {
            return@withContext false to "Сессия ЭПОС завершилась. Войдите снова."
        }
        var activeCookie = creds.cookie
        var activeToken = creds.token
        val authRejectedFlag = AtomicBoolean(false)

        suspend fun authedGet(url: String): Pair<Int, String> {
            val res = executeWithAuthRetry(
                context = context,
                cookie = activeCookie,
                token = activeToken,
                studentCookieOverride = creds.studentOverride,
                authRejectedFlag = authRejectedFlag,
            ) { c, t ->
                getJsonString(url, c, t)
            }
            if (res.third.second.isNotBlank()) activeToken = res.third.second
            if (res.third.first.isNotBlank()) activeCookie = res.third.first
            return res.first to res.second
        }

        var resolvedStudentHomeworkId = studentHomeworkId
        var resolvedHomeworkEntryId = homeworkEntryId
        var resolvedHomeworkId = homeworkId
        var fallbackExistingIds = emptyList<Int>()

        if (resolvedStudentHomeworkId <= 0L && homeworkEntryId > 0L) {
            val studentPart = if (creds.effectiveStudentId > 0L) "student_profile_id=${creds.effectiveStudentId}&" else ""
            val directRes = authedGet(
                "$EDU_EPOS_BASE/core/api/student_homeworks?${studentPart}homework_entry_id=$homeworkEntryId&page=1&per_page=50"
            )
            if (authRejectedFlag.get()) {
                return@withContext false to "Сессия ЭПОС завершилась. Войдите снова."
            }
            var found = if (directRes.first in 200..299) {
                findStudentHomeworkInArray(parseJsonArraySafe(directRes.second), homeworkEntryId, homeworkId)
            } else {
                null
            }

            if (found == null) {
                val now = LocalDate.now()
                val beginRu = now.minusDays(30).format(RU_DATE_FMT)
                val endRu = now.plusDays(21).format(RU_DATE_FMT)
                val rangeRes = authedGet(
                    "$EDU_EPOS_BASE/core/api/student_homeworks?${studentPart}page=1&per_page=200&begin_date=$beginRu&end_date=$endRu&begin_prepared_date=$beginRu&end_prepared_date=$endRu"
                )
                if (authRejectedFlag.get()) {
                    return@withContext false to "Сессия ЭПОС завершилась. Войдите снова."
                }
                if (rangeRes.first in 200..299) {
                    found = findStudentHomeworkInArray(parseJsonArraySafe(rangeRes.second), homeworkEntryId, homeworkId)
                }
            }

            if (found == null || found.id <= 0L) {
                return@withContext false to "Не удалось найти запись ДЗ ученика в ЭПОС"
            }
            resolvedStudentHomeworkId = found.id
            if (resolvedHomeworkEntryId <= 0L && found.homeworkEntryId > 0L) {
                resolvedHomeworkEntryId = found.homeworkEntryId
            }
            if (resolvedHomeworkId <= 0L && found.homeworkId > 0L) {
                resolvedHomeworkId = found.homeworkId
            }
            if (existingAttachmentIds.isEmpty()) {
                fallbackExistingIds = found.existingAttachmentIds
            }
        }

        if (resolvedStudentHomeworkId <= 0L) {
            return@withContext false to "Задание не выбрано"
        }

        val uploadedIds = mutableListOf<Int>()
        for ((idx, draft) in files.withIndex()) {
            onProgress(idx + 1, files.size, draft.fileName)
            val mediaType = runCatching { draft.mimeType.toMediaType() }
                .getOrElse { "application/octet-stream".toMediaType() }

            val upRes = executeWithAuthRetry(
                context = context,
                cookie = activeCookie,
                token = activeToken,
                studentCookieOverride = creds.studentOverride,
                authRejectedFlag = authRejectedFlag,
            ) { c, _ ->
                val multipart = MultipartBody.Builder()
                    .setType(MultipartBody.FORM)
                    .addFormDataPart("file", draft.fileName, draft.file.asRequestBody(mediaType))
                    .build()
                val uploadReq = Request.Builder()
                    .url("$EDU_EPOS_BASE/core/api/attachments")
                    .post(multipart)
                    .header("Accept", "application/json")
                    .header("User-Agent", "okhttp/4.12.0")
                    .apply { if (c.isNotBlank()) header("cookie", c) }
                    .build()
                client.newCall(uploadReq).awaitResponse().use { r -> r.code to r.body?.string().orEmpty() }
            }
            if (upRes.third.second.isNotBlank()) activeToken = upRes.third.second
            if (upRes.third.first.isNotBlank()) activeCookie = upRes.third.first

            if (authRejectedFlag.get()) {
                return@withContext false to "Сессия ЭПОС завершилась. Войдите снова."
            }
            val upCode = upRes.first
            val upBody = upRes.second
            if (upCode !in 200..299) {
                val hint = extractApiErrorHint(upBody)
                val suffix = if (hint.isNotBlank()) ": $hint" else ""
                return@withContext false to "Ошибка загрузки «${draft.fileName}» (HTTP $upCode$suffix)"
            }
            val newAttachmentId = runCatching {
                val obj = JSONObject(upBody)
                obj.optInt("id", 0).takeIf { it > 0 }
                    ?: obj.optJSONObject("data")?.optInt("id", 0)
                    ?: 0
            }.getOrDefault(0)
            if (newAttachmentId <= 0) {
                return@withContext false to "Сервер ЭПОС не вернул id вложения для «${draft.fileName}»"
            }
            uploadedIds.add(newAttachmentId)
        }

        val mergedIds = LinkedHashSet<Int>()
        existingAttachmentIds.forEach { if (it > 0) mergedIds.add(it) }
        fallbackExistingIds.forEach { if (it > 0) mergedIds.add(it) }
        uploadedIds.forEach { if (it > 0) mergedIds.add(it) }

        val allIds = JSONArray().apply {
            mergedIds.forEach { put(it) }
        }

        val hwPayload = JSONObject().apply {
            put("comment", answerComment)
            put("attachment_ids", allIds)
            put("homework_entry", JSONObject().apply {
                put("id", resolvedHomeworkEntryId)
                if (resolvedHomeworkId > 0L) put("homework_id", resolvedHomeworkId)
            })
        }.toString()

        val (putCode, putBody, _) = executeWithAuthRetry(
            context = context,
            cookie = activeCookie,
            token = activeToken,
            studentCookieOverride = creds.studentOverride,
            authRejectedFlag = authRejectedFlag,
        ) { c, t ->
            putJsonString("$EDU_EPOS_BASE/core/api/student_homeworks/$resolvedStudentHomeworkId", hwPayload, c, t)
        }

        if (authRejectedFlag.get()) {
            return@withContext false to "Сессия ЭПОС завершилась. Войдите снова."
        }
        if (putCode in 200..299) {
            val okMsg = if (files.size == 1) {
                "Файл «${files.first().fileName}» прикреплён"
            } else {
                "Прикреплено файлов: ${files.size}"
            }
            true to okMsg
        } else {
            val hint = extractApiErrorHint(putBody)
            val suffix = if (hint.isNotBlank()) ": $hint" else ""
            false to "Файлы загружены, но не привязаны к ДЗ (HTTP $putCode$suffix)"
        }
    }

    suspend fun uploadHomeworkAttachment(
        context: Context,
        studentHomeworkId: Long,
        homeworkEntryId: Long,
        homeworkId: Long,
        existingAttachmentIds: List<Int>,
        existingComment: String,
        fileName: String,
        mimeType: String,
        bytes: ByteArray,
    ): Pair<Boolean, String> = withContext(Dispatchers.IO) {
        if (bytes.isEmpty() || (studentHomeworkId <= 0L && homeworkEntryId <= 0L)) {
            return@withContext false to "Файл пуст или задание не выбрано"
        }
        val tmpDir = File(context.cacheDir, "hw_drafts").apply { mkdirs() }
        val tmpFile = File(tmpDir, "legacy_${System.nanoTime()}.bin")
        try {
            tmpFile.writeBytes(bytes)
            uploadHomeworkAttachments(
                context = context,
                studentHomeworkId = studentHomeworkId,
                homeworkEntryId = homeworkEntryId,
                homeworkId = homeworkId,
                existingAttachmentIds = existingAttachmentIds,
                answerComment = existingComment,
                files = listOf(HomeworkDraftFile(tmpFile, fileName, mimeType)),
            )
        } finally {
            runCatching { tmpFile.delete() }
        }
    }

    suspend fun deleteAbsenceNotification(context: Context, notifId: Long): Boolean =
        withContext(Dispatchers.IO) {
            val liveCache = runCatching { JSONObject(RustCore.readLiveCache(context)) }.getOrNull()
            val creds = ensureFreshCredentials(context, liveCache)
            if (creds.authRejected) return@withContext false
            val authRejectedFlag = AtomicBoolean(false)
            val (code, _, _) = executeWithAuthRetry(
                context = context,
                cookie = creds.cookie,
                token = creds.token,
                studentCookieOverride = creds.studentOverride,
                authRejectedFlag = authRejectedFlag,
            ) { c, t ->
                deleteRequest("$EDU_EPOS_BASE/core/api/attendance_notifications/$notifId", c, t) to ""
            }
            val ok = !authRejectedFlag.get() && code in 200..299
            if (ok) {
                lastSecondaryFetchAtMs = 0L
            }
            ok
        }

    private fun isTrustedPermkraiHttpsUrl(url: HttpUrl): Boolean {
        if (!url.isHttps) return false
        val host = url.host.lowercase(Locale.ROOT)
        return host == "permkrai.ru" || host.endsWith(".permkrai.ru")
    }

    private fun pruneOldCachedDownloads(downloadsDir: File) {
        val cutoff = System.currentTimeMillis() - DOWNLOAD_CACHE_TTL_MS
        downloadsDir.listFiles()?.forEach { f ->
            if (f.isFile && f.lastModified() in 1L until cutoff) {
                runCatching { f.delete() }
            }
        }
    }

    suspend fun downloadAuthenticatedFile(
        context: Context,
        rawUrl: String,
        suggestedName: String,
    ): AttachmentDownloadResult = withContext(Dispatchers.IO) {
        val normalizedUrl = normalizeAttachmentUrl(rawUrl).replace(" ", "%20")
        val initialUrl = normalizedUrl.toHttpUrlOrNull()
        if (initialUrl == null || !initialUrl.isHttps) {
            return@withContext AttachmentDownloadResult(
                success = false,
                localFile = null,
                fileName = "",
                mimeType = "",
                message = "Некорректная или небезопасная ссылка на файл",
                savedToPublic = false,
            )
        }

        val downloadsDir = File(context.cacheDir, "downloads").apply { mkdirs() }
        pruneOldCachedDownloads(downloadsDir)
        val tempFile = File(downloadsDir, ".tmp_${System.currentTimeMillis()}_${normalizedUrl.hashCode().toUInt()}.part")

        var contentDisposition = ""
        var contentTypeHeader = ""
        var finalUrl = initialUrl.toString()
        var htmlErrorDetected = false
        var sizeLimitExceeded = false
        var attemptIndex = 0

        try {
            val liveCache = runCatching { JSONObject(RustCore.readLiveCache(context)) }.getOrNull()
            val creds = ensureFreshCredentials(context, liveCache)
            if (creds.authRejected) {
                return@withContext AttachmentDownloadResult(
                    success = false,
                    localFile = null,
                    fileName = "",
                    mimeType = "",
                    message = "Сессия ЭПОС завершилась. Войдите снова.",
                    savedToPublic = false,
                )
            }

            val (httpCode, statusNote, _) = executeWithAuthRetry(
                context = context,
                cookie = creds.cookie,
                token = creds.token,
                studentCookieOverride = creds.studentOverride,
            ) { activeCookie, _ ->
                val currentAttempt = attemptIndex++
                if (tempFile.exists()) tempFile.delete()

                var hopUrl: HttpUrl = initialUrl
                var hops = 0
                var finalResp: Response? = null
                while (true) {
                    val reqBuilder = Request.Builder()
                        .url(hopUrl)
                        .get()
                        .header("Accept", "*/*")
                        .header("User-Agent", "okhttp/4.12.0")

                    if (activeCookie.isNotBlank() && isTrustedPermkraiHttpsUrl(hopUrl)) {
                        reqBuilder.header("cookie", activeCookie)
                    }

                    val resp = downloadNoRedirectClient.newCall(reqBuilder.build()).awaitResponse()
                    if (resp.code in setOf(301, 302, 303, 307, 308)) {
                        val location = resp.header("Location")?.trim().orEmpty()
                        resp.close()
                        if (location.isBlank() || hops >= MAX_DOWNLOAD_REDIRECTS) {
                            return@executeWithAuthRetry 0 to "redirect_error"
                        }
                        val nextUrl = hopUrl.resolve(location)
                        if (nextUrl == null || !nextUrl.isHttps) {
                            return@executeWithAuthRetry 0 to "unsafe_redirect"
                        }
                        if (isLoginRedirectUrl(nextUrl.toString())) {
                            htmlErrorDetected = true
                            return@executeWithAuthRetry if (currentAttempt == 0) 401 to "html_auth" else 422 to "html_error"
                        }
                        hopUrl = nextUrl
                        hops++
                        continue
                    }
                    finalResp = resp
                    break
                }

                finalResp!!.use { resp ->
                    val code = resp.code
                    if (code == 401 || code == 403) {
                        return@executeWithAuthRetry code to "auth"
                    }
                    val respFinalUrl = resp.request.url.toString()
                    val disp = resp.header("Content-Disposition").orEmpty()
                    val ct = resp.header("Content-Type").orEmpty()
                    val ctMime = ct.substringBefore(';').trim().lowercase(Locale.ROOT)
                    val cdName = parseContentDispositionFilename(disp)
                    val urlName = resp.request.url.pathSegments.lastOrNull { it.isNotBlank() }.orEmpty()
                    val expectsHtml = hasHtmlExtension(suggestedName) ||
                        hasHtmlExtension(cdName) ||
                        hasHtmlExtension(urlName) ||
                        hasHtmlExtension(normalizedUrl)
                    val isHtml = ctMime == "text/html" || ctMime == "application/xhtml+xml"

                    if (isLoginRedirectUrl(respFinalUrl) || (isHtml && !expectsHtml)) {
                        htmlErrorDetected = true
                        return@executeWithAuthRetry if (currentAttempt == 0) 401 to "html_auth" else 422 to "html_error"
                    }

                    if (!resp.isSuccessful) {
                        return@executeWithAuthRetry code to "http_$code"
                    }

                    val body = resp.body ?: return@executeWithAuthRetry 0 to "empty"
                    val contentLen = body.contentLength()
                    if (contentLen > MAX_ATTACHMENT_DOWNLOAD_BYTES) {
                        sizeLimitExceeded = true
                        return@executeWithAuthRetry 413 to "size_limit"
                    }

                    var totalWritten = 0L
                    body.byteStream().use { input ->
                        FileOutputStream(tempFile).use { out ->
                            val buf = ByteArray(16 * 1024)
                            while (true) {
                                val r = input.read(buf)
                                if (r <= 0) break
                                totalWritten += r
                                if (totalWritten > MAX_ATTACHMENT_DOWNLOAD_BYTES) {
                                    sizeLimitExceeded = true
                                    return@executeWithAuthRetry 413 to "size_limit"
                                }
                                out.write(buf, 0, r)
                            }
                            out.flush()
                        }
                    }
                    if (!tempFile.isFile || tempFile.length() == 0L) {
                        return@executeWithAuthRetry 0 to "empty_file"
                    }

                    htmlErrorDetected = false
                    contentDisposition = disp
                    contentTypeHeader = ct
                    finalUrl = respFinalUrl
                    code to "ok"
                }
            }

            if (statusNote != "ok" || httpCode !in 200..299 || !tempFile.isFile || tempFile.length() <= 0L) {
                tempFile.delete()
                val errMsg = when {
                    sizeLimitExceeded || statusNote == "size_limit" ->
                        "Файл слишком большой (максимум 50 МБ)"
                    statusNote == "unsafe_redirect" || statusNote == "redirect_error" ->
                        "Не удалось скачать файл (некорректное перенаправление)"
                    htmlErrorDetected || statusNote == "html_error" || statusNote == "html_auth" ->
                        "Не удалось скачать файл (сервер вернул страницу входа вместо файла)"
                    httpCode == 401 || httpCode == 403 ->
                        "Нет доступа к файлу (HTTP $httpCode)"
                    httpCode == 404 ->
                        "Файл не найден на сервере (HTTP 404)"
                    httpCode > 0 ->
                        "Не удалось скачать файл (HTTP $httpCode)"
                    else ->
                        "Не удалось скачать файл (проверьте подключение)"
                }
                return@withContext AttachmentDownloadResult(false, null, "", "", errMsg, savedToPublic = false)
            }

            val cdFileName = parseContentDispositionFilename(contentDisposition)
            val urlFileName = runCatching {
                val seg = java.net.URI(finalUrl).path?.substringAfterLast('/')?.trim().orEmpty()
                if (seg.isNotBlank()) URLDecoder.decode(seg.replace("+", "%2B"), "UTF-8") else ""
            }.getOrDefault("")
            val fallbackUrlName = rawUrl.substringBefore('?').substringBefore('#').substringAfterLast('/').trim()

            val cleanHeaderMime = contentTypeHeader.substringBefore(';').trim().lowercase(Locale.ROOT)
            val headerExt = if (cleanHeaderMime.isNotBlank() &&
                cleanHeaderMime != "application/octet-stream" &&
                cleanHeaderMime != "binary/octet-stream"
            ) {
                MimeTypeMap.getSingleton().getExtensionFromMimeType(cleanHeaderMime).orEmpty()
            } else {
                ""
            }

            val cdExt = cdFileName.substringAfterLast('.', "").takeIf { cdFileName.contains('.') && it.length in 1..10 }.orEmpty()
            val urlExt = urlFileName.substringAfterLast('.', "").takeIf { urlFileName.contains('.') && it.length in 1..10 }.orEmpty()
            val fallbackExt = cdExt.ifBlank { urlExt }.ifBlank { headerExt }

            val chosenRawName = suggestedName.trim()
                .ifBlank { cdFileName }
                .ifBlank { urlFileName }
                .ifBlank { fallbackUrlName }
                .ifBlank { "epos_file" }

            val safeName = sanitizeFileName(chosenRawName, fallbackExt)
            val finalMime = inferMimeType(safeName, contentTypeHeader)
            val uniqueCacheName = "${System.currentTimeMillis()}_$safeName"
            val localFile = File(downloadsDir, uniqueCacheName)

            if (localFile.exists()) localFile.delete()
            if (!tempFile.renameTo(localFile)) {
                tempFile.copyTo(localFile, overwrite = true)
                tempFile.delete()
            }

            val savedPublic = copyToPublicDownloads(context, localFile, safeName, finalMime)

            AttachmentDownloadResult(
                success = true,
                localFile = localFile,
                fileName = safeName,
                mimeType = finalMime,
                message = if (savedPublic) "Файл сохранён в Загрузки/EPOS" else "Файл загружен для просмотра",
                savedToPublic = savedPublic,
            )
        } catch (ce: CancellationException) {
            runCatching { tempFile.delete() }
            throw ce
        } catch (t: Throwable) {
            runCatching { tempFile.delete() }
            AttachmentDownloadResult(
                success = false,
                localFile = null,
                fileName = "",
                mimeType = "",
                message = "Ошибка загрузки файла: ${t.localizedMessage ?: t.javaClass.simpleName}",
                savedToPublic = false,
            )
        }
    }

    private fun copyToPublicDownloads(context: Context, sourceFile: File, fileName: String, mimeType: String): Boolean {
        return runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val resolver = context.contentResolver
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, fileName)
                    put(MediaStore.Downloads.MIME_TYPE, mimeType)
                    put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/EPOS")
                    put(MediaStore.Downloads.IS_PENDING, 1)
                }
                val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: return@runCatching false
                try {
                    val stream = resolver.openOutputStream(uri) ?: run {
                        runCatching { resolver.delete(uri, null, null) }
                        return@runCatching false
                    }
                    stream.use { out ->
                        FileInputStream(sourceFile).use { input ->
                            input.copyTo(out)
                        }
                        out.flush()
                    }
                    val doneValues = ContentValues().apply {
                        put(MediaStore.Downloads.IS_PENDING, 0)
                    }
                    resolver.update(uri, doneValues, null, null)
                    true
                } catch (t: Throwable) {
                    runCatching { resolver.delete(uri, null, null) }
                    throw t
                }
            } else {
                @Suppress("DEPRECATION")
                val baseDownloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                val targetDir = File(baseDownloads, "EPOS").apply { mkdirs() }
                val destFile = File(targetDir, fileName)
                sourceFile.copyTo(destFile, overwrite = true)
                destFile.isFile && destFile.length() == sourceFile.length()
            }
        }.getOrDefault(false)
    }

    private fun normalizeAttachmentUrl(rawUrl: String): String {
        val trimmed = rawUrl.trim()
        if (trimmed.isBlank()) return ""
        return when {
            trimmed.startsWith("//") -> "https:$trimmed"
            trimmed.startsWith("/") -> "$EDU_EPOS_BASE$trimmed"
            trimmed.startsWith("https://", ignoreCase = true) -> trimmed
            trimmed.startsWith("http://", ignoreCase = true) -> {
                if (trimmed.contains("permkrai.ru", ignoreCase = true)) {
                    "https://" + trimmed.removePrefix("http://").removePrefix("HTTP://")
                } else {
                    trimmed
                }
            }
            !trimmed.contains("://") -> "$EDU_EPOS_BASE/${trimmed.trimStart('/')}"
            else -> ""
        }
    }

    private fun hasHtmlExtension(nameOrPath: String): Boolean {
        val clean = nameOrPath.substringBefore('?').substringBefore('#').trim().lowercase(Locale.ROOT)
        return clean.endsWith(".html") || clean.endsWith(".htm")
    }

    private fun isLoginRedirectUrl(finalUrl: String): Boolean {
        val lower = finalUrl.lowercase(Locale.ROOT)
        return lower.contains("login.permkrai.ru") ||
            lower.contains("esia.gosuslugi.ru") ||
            lower.contains("/authenticate") ||
            lower.contains("/sudir") ||
            lower.contains("/users/sign_in")
    }

    private fun parseContentDispositionFilename(header: String?): String {
        if (header.isNullOrBlank()) return ""
        val extMatch = Regex("""filename\*\s*=\s*(?:UTF-8''|utf-8'')?([^;\r\n]+)""", RegexOption.IGNORE_CASE)
            .find(header)
        if (extMatch != null) {
            val rawVal = extMatch.groupValues[1].trim().trim('"', '\'')
            val decoded = runCatching { URLDecoder.decode(rawVal.replace("+", "%2B"), "UTF-8") }.getOrDefault(rawVal)
            if (decoded.isNotBlank()) return decoded
        }
        val plainMatch = Regex("""filename\s*=\s*(?:"([^"]+)"|([^;\r\n]+))""", RegexOption.IGNORE_CASE)
            .find(header)
        if (plainMatch != null) {
            val rawVal = (plainMatch.groupValues[1].ifBlank { plainMatch.groupValues[2] }).trim().trim('"', '\'')
            val decoded = runCatching { URLDecoder.decode(rawVal.replace("+", "%2B"), "UTF-8") }.getOrDefault(rawVal)
            if (decoded.isNotBlank()) return decoded
        }
        return ""
    }

    private fun sanitizeFileName(rawName: String, fallbackExt: String = ""): String {
        val leaf = rawName.substringAfterLast('/').substringAfterLast('\\').trim()
        val cleaned = leaf
            .replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001F]"), "_")
            .trim(' ', '.')
            .takeIf { it.isNotBlank() && it != "." && it != ".." }
            ?: "epos_file"

        val dotIdx = cleaned.lastIndexOf('.')
        val hasValidExt = dotIdx > 0 && dotIdx < cleaned.length - 1 &&
            cleaned.substring(dotIdx + 1).all { it.isLetterOrDigit() } &&
            cleaned.length - dotIdx - 1 <= 10

        val finalName = if (!hasValidExt && fallbackExt.isNotBlank()) {
            val cleanExt = fallbackExt.trimStart('.').lowercase(Locale.ROOT)
            if (cleanExt.isNotBlank()) "$cleaned.$cleanExt" else cleaned
        } else {
            cleaned
        }

        if (finalName.length <= 140) return finalName
        val extPart = finalName.substringAfterLast('.', "")
        return if (extPart.isNotBlank() && extPart.length <= 10) {
            val stemMax = (140 - extPart.length - 1).coerceAtLeast(16)
            "${finalName.substringBeforeLast('.').take(stemMax)}.$extPart"
        } else {
            finalName.take(140)
        }
    }

    private fun inferMimeType(fileName: String, headerContentType: String): String {
        val ext = fileName.substringAfterLast('.', "").lowercase(Locale.ROOT)
        val fromMap = if (ext.isNotBlank()) {
            MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext).orEmpty()
        } else {
            ""
        }
        if (fromMap.isNotBlank()) return fromMap

        val manualExtMime = when (ext) {
            "pdf" -> "application/pdf"
            "doc" -> "application/msword"
            "docx" -> "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            "xls" -> "application/vnd.ms-excel"
            "xlsx" -> "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            "ppt" -> "application/vnd.ms-powerpoint"
            "pptx" -> "application/vnd.openxmlformats-officedocument.presentationml.presentation"
            "zip" -> "application/zip"
            "rar" -> "application/vnd.rar"
            "7z" -> "application/x-7z-compressed"
            "txt" -> "text/plain"
            "jpg", "jpeg" -> "image/jpeg"
            "png" -> "image/png"
            "webp" -> "image/webp"
            "mp3" -> "audio/mpeg"
            "mp4" -> "video/mp4"
            else -> ""
        }
        if (manualExtMime.isNotBlank()) return manualExtMime

        val cleanHeader = headerContentType.substringBefore(';').trim().lowercase(Locale.ROOT)
        if (cleanHeader.isNotBlank() && cleanHeader != "application/octet-stream" && cleanHeader != "binary/octet-stream") {
            return cleanHeader
        }
        return "application/octet-stream"
    }

    private fun appendIntIds(arr: JSONArray?, out: MutableSet<Long>) {
        if (arr == null) return
        for (i in 0 until arr.length()) {
            val raw = arr.opt(i) ?: continue
            val id = when (raw) {
                is Number -> raw.toLong()
                else -> raw.toString().trim().toLongOrNull() ?: 0L
            }
            if (id > 0L) out.add(id)
        }
    }

    private fun collectHomeworkAttachmentIds(hwObj: JSONObject?, out: MutableSet<Long>) {
        if (hwObj == null) return
        appendIntIds(hwObj.optJSONArray("attachment_ids"), out)
        val he = hwObj.optJSONObject("homework_entry")
        if (he != null) {
            appendIntIds(he.optJSONArray("attachment_ids"), out)
            appendIntIds(he.optJSONObject("homework")?.optJSONArray("attachment_ids"), out)
        }
    }

    private fun parseAttachmentsArraySafe(raw: String): JSONArray {
        val t = raw.trim()
        return runCatching {
            when {
                t.startsWith("[") -> JSONArray(t)
                t.startsWith("{") -> {
                    val obj = JSONObject(t)
                    obj.optJSONArray("data")
                        ?: obj.optJSONArray("items")
                        ?: obj.optJSONArray("attachments")
                        ?: if (obj.has("id") || obj.has("path")) JSONArray().put(obj) else JSONArray()
                }
                else -> JSONArray()
            }
        }.getOrElse { JSONArray() }
    }

    private val RU_DATE_FMT: DateTimeFormatter = DateTimeFormatter.ofPattern("dd.MM.yyyy")

    private fun isoToRuDate(iso: String): String =
        runCatching { LocalDate.parse(iso.take(10)).format(RU_DATE_FMT) }.getOrDefault(iso)

    private fun parseJsonArraySafe(raw: String): JSONArray {
        val t = raw.trim()
        return runCatching {
            when {
                t.startsWith("[") -> JSONArray(t)
                t.startsWith("{") -> {
                    val obj = JSONObject(t)
                    obj.optJSONArray("data") ?: obj.optJSONArray("items") ?: JSONArray()
                }
                else -> JSONArray()
            }
        }.getOrElse { JSONArray() }
    }
}
