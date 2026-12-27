package ru.epos.fast

import android.content.Context
import android.net.Uri
import android.os.Build
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.PrintWriter
import java.io.StringWriter
import java.util.Locale
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

object CrashReporter {
    private const val PENDING_CRASH_FILE = "pending_crash_report.json"
    private const val MAX_CATEGORY_CHARS = 80
    private const val MAX_TITLE_CHARS = 180
    private const val MAX_TITLE_MSG_CHARS = 140
    private const val MAX_DESCRIPTION_CHARS = 4000
    private const val MAX_STACKTRACE_CHARS = 10000
    private const val MAX_PHOTO_LINKS = 5
    private const val MAX_PHOTO_LINK_CHARS = 500
    private const val MAX_BODY_BYTES = 46000
    private const val LAUNCH_FLUSH_DELAY_MS = 1200L
    private const val JS_RATE_WINDOW_MS = 60_000L
    private const val JS_MAX_REPORTS_PER_WINDOW = 2
    private const val JS_DEDUP_CACHE_LIMIT = 64

    private val handlerInstalled = AtomicBoolean(false)
    private val flushingPending = AtomicBoolean(false)
    private val jsRateLock = Any()
    private val jsSendTimestamps = mutableListOf<Long>()
    private val jsDedupSignatures = LinkedHashSet<String>()

    private val reportScope: CoroutineScope by lazy {
        CoroutineScope(SupervisorJob() + Dispatchers.IO)
    }

    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(6, TimeUnit.SECONDS)
            .readTimeout(10, TimeUnit.SECONDS)
            .writeTimeout(10, TimeUnit.SECONDS)
            .build()
    }

    private val jsonMediaType by lazy {
        "application/json; charset=utf-8".toMediaType()
    }

    private fun pendingCrashFile(context: Context): File =
        File(context.filesDir, PENDING_CRASH_FILE)

    private data class HttpReportResult(val code: Int, val body: String, val isSuccessful: Boolean)

    fun hasReportsEndpoint(): Boolean = reportsEndpointUrl() != null

    private fun reportsEndpointUrl(): String? {
        val base = BuildConfig.REPORTS_BASE_URL.trim().trimEnd('/')
        if (!base.startsWith("https://", ignoreCase = true)) return null
        return if (base.endsWith("/v1/reports", ignoreCase = true)) base else "$base/v1/reports"
    }

    private fun postReport(url: String, payload: JSONObject): HttpReportResult? {
        val req = buildPostRequest(url, payload)
        return runCatching {
            httpClient.newCall(req).execute().use { resp ->
                HttpReportResult(
                    code = resp.code,
                    body = resp.body?.string().orEmpty(),
                    isSuccessful = resp.isSuccessful,
                )
            }
        }.getOrNull()
    }

    /**
     * Collects strictly anonymous device and app metadata without PII, credentials, or student data.
     */
    fun buildDeviceInfoJson(context: Context): JSONObject {
        val appContext = context.applicationContext ?: context
        val hotUiVersion = runCatching {
            OtaUpdateManager.getInstance(appContext).getActiveHotUiVersion()
        }.getOrDefault(BuildConfig.BUNDLED_HOT_UI_VERSION)
        val rawStyle = runCatching {
            RustCore.getStringPref(appContext, "uiStyle", "pixel")
        }.getOrDefault("pixel")
        val uiStyle = if (rawStyle in setOf("guofeng", "pixel")) rawStyle else "pixel"

        return JSONObject().apply {
            put("appVersionName", BuildConfig.VERSION_NAME)
            put("appVersionCode", BuildConfig.VERSION_CODE)
            put("hotUiVersion", hotUiVersion)
            put("uiStyle", uiStyle)
            put("androidVersion", Build.VERSION.RELEASE.orEmpty())
            put("sdkInt", Build.VERSION.SDK_INT)
            put("manufacturer", Build.MANUFACTURER.orEmpty())
            put("brand", Build.BRAND.orEmpty())
            put("model", Build.MODEL.orEmpty())
            put("abi", Build.SUPPORTED_ABIS.firstOrNull().orEmpty())
            put("reportsEnabled", hasReportsEndpoint())
        }
    }

    /**
     * Installs an idempotent uncaught exception handler that persists crash diagnostics locally without network I/O.
     */
    fun installUncaughtHandler(context: Context) {
        if (!handlerInstalled.compareAndSet(false, true)) return
        val appContext = context.applicationContext ?: context
        val prevHandler = Thread.getDefaultUncaughtExceptionHandler()
        val handler = object : Thread.UncaughtExceptionHandler {
            override fun uncaughtException(thread: Thread, throwable: Throwable) {
                try {
                    writePendingCrashSync(appContext, thread, throwable)
                } catch (_: Throwable) {
                    // Never mask original crash in dying process
                } finally {
                    if (prevHandler != null && prevHandler !== this) {
                        prevHandler.uncaughtException(thread, throwable)
                    }
                }
            }
        }
        Thread.setDefaultUncaughtExceptionHandler(handler)
    }

    /**
     * Flushes a previously persisted crash report on launch; exits immediately when none is pending.
     */
    fun flushPendingOnLaunchAsync(context: Context) {
        val appContext = context.applicationContext ?: context
        val pendingFile = pendingCrashFile(appContext)
        if (!pendingFile.isFile) return
        if (!flushingPending.compareAndSet(false, true)) return

        reportScope.launch {
            try {
                delay(LAUNCH_FLUSH_DELAY_MS)
                if (!pendingFile.isFile) return@launch
                val raw = runCatching { pendingFile.readText(Charsets.UTF_8) }.getOrNull()
                if (raw.isNullOrBlank()) {
                    runCatching { pendingFile.delete() }
                    return@launch
                }
                val payload = runCatching { JSONObject(raw) }.getOrNull()
                if (payload == null) {
                    runCatching { pendingFile.delete() }
                    return@launch
                }
                fitPayloadSize(payload)

                val endpoint = reportsEndpointUrl() ?: return@launch
                val res = postReport(endpoint, payload)
                val shouldDelete = res != null && (res.isSuccessful || res.code in 400..499)

                if (shouldDelete) {
                    runCatching { pendingFile.delete() }
                }
            } finally {
                flushingPending.set(false)
            }
        }
    }

    /**
     * Validates and submits an anonymous manual bug report from the WebView UI.
     */
    suspend fun sendManualReport(context: Context, rawJson: String): JSONObject = withContext(Dispatchers.IO) {
        val appContext = context.applicationContext ?: context
        val input = runCatching { JSONObject(rawJson) }.getOrNull()
            ?: return@withContext buildResultJson(
                ok = false,
                reportId = "",
                message = "Некорректные данные отчёта",
            )

        val title = input.optString("title", "")
            .replace('\n', ' ')
            .replace('\r', ' ')
            .trim()
            .take(MAX_TITLE_CHARS)
        if (title.isBlank()) {
            return@withContext buildResultJson(
                ok = false,
                reportId = "",
                message = "Укажите название проблемы",
            )
        }

        val description = input.optString("description", "")
            .trim()
            .take(MAX_DESCRIPTION_CHARS)
        if (description.isBlank()) {
            return@withContext buildResultJson(
                ok = false,
                reportId = "",
                message = "Опишите проблему подробнее",
            )
        }

        val category = input.optString("category", "")
            .replace('\n', ' ')
            .replace('\r', ' ')
            .trim()
            .ifBlank { "Другое" }
            .take(MAX_CATEGORY_CHARS)
        val photoLinks = normalizePhotoLinks(input)

        val payload = JSONObject().apply {
            put("kind", "bug")
            put("category", category)
            put("title", title)
            put("description", description)
            put("photoLinks", photoLinks)
            put("device", buildDeviceInfoJson(appContext))
            put("occurredAtMs", System.currentTimeMillis())
        }
        appendSanitizedRecentError(input, payload)
        fitPayloadSize(payload)

        val endpoint = reportsEndpointUrl()
            ?: return@withContext buildResultJson(
                ok = false,
                reportId = "",
                message = "Отправка отчётов в этой сборке не настроена. Напишите разработчику @lx_lox3",
            )

        val res = postReport(endpoint, payload)
            ?: return@withContext buildResultJson(
                ok = false,
                reportId = "",
                message = "Нет соединения с сервером отчётов",
            )
        val respJson = runCatching { JSONObject(res.body) }.getOrNull()
        return@withContext if (res.isSuccessful && respJson?.optBoolean("ok", true) != false) {
            val reportId = respJson?.optString("id", "").orEmpty()
            val msg = if (reportId.isNotBlank()) {
                "Отчёт #$reportId отправлен"
            } else {
                "Отчёт отправлен"
            }
            buildResultJson(ok = true, reportId = reportId, message = msg)
        } else {
            val serverMsg = respJson?.optString("error", "").orEmpty()
                .ifBlank { respJson?.optString("message", "").orEmpty() }
            val msg = when {
                serverMsg.isNotBlank() -> serverMsg
                res.code == 429 || res.code == 503 -> "Слишком много запросов. Повторите через минуту."
                res.code in 400..499 -> "Ошибка данных отчёта (HTTP ${res.code})"
                else -> "Сервер отчётов временно недоступен (HTTP ${res.code})"
            }
            buildResultJson(ok = false, reportId = "", message = msg)
        }
    }

    /**
     * Asynchronously submits an uncaught WebView JS error with per-session deduplication and rate limiting.
     */
    fun sendJsErrorReportAsync(context: Context, rawJson: String) {
        if (rawJson.isBlank()) return
        val appContext = context.applicationContext ?: context
        val input = runCatching { JSONObject(rawJson) }.getOrNull() ?: return

        val title = input.optString("title", "")
            .replace('\n', ' ')
            .replace('\r', ' ')
            .trim()
            .ifBlank { "JS Error" }
            .take(MAX_TITLE_CHARS)
        if (title.contains("ResizeObserver loop", ignoreCase = true)) return

        val stacktrace = input.optString("stacktrace", "").trim().take(MAX_STACKTRACE_CHARS)
        val rawDesc = input.optString("description", "").trim()
        val activeTab = input.optString("activeTab", "").trim()
            .takeIf { it in setOf("diary", "marks", "calendar", "library", "profile", "journal") }
            .orEmpty()
        val description = buildString {
            if (rawDesc.isNotEmpty()) append(rawDesc)
            if (activeTab.isNotEmpty()) {
                if (isNotEmpty()) append('\n')
                append("tab=").append(activeTab)
            }
        }.ifBlank { title }.take(MAX_DESCRIPTION_CHARS)

        val signature = "$title\n${stacktrace.take(512)}"
        val now = System.currentTimeMillis()
        synchronized(jsRateLock) {
            if (jsDedupSignatures.contains(signature)) return
            val cutoff = now - JS_RATE_WINDOW_MS
            while (jsSendTimestamps.isNotEmpty() && jsSendTimestamps[0] < cutoff) {
                jsSendTimestamps.removeAt(0)
            }
            if (jsSendTimestamps.size >= JS_MAX_REPORTS_PER_WINDOW) return
            jsSendTimestamps.add(now)
            jsDedupSignatures.add(signature)
            if (jsDedupSignatures.size > JS_DEDUP_CACHE_LIMIT) {
                val it = jsDedupSignatures.iterator()
                if (it.hasNext()) {
                    it.next()
                    it.remove()
                }
            }
        }

        reportScope.launch {
            val endpoint = reportsEndpointUrl() ?: return@launch
            val payload = JSONObject().apply {
                put("kind", "js_error")
                put("category", "Ошибка интерфейса (WebView)")
                put("title", title)
                put("description", description)
                put("stacktrace", stacktrace)
                put("device", buildDeviceInfoJson(appContext))
                put("occurredAtMs", now)
            }
            fitPayloadSize(payload)
            postReport(endpoint, payload)
        }
    }

    private fun writePendingCrashSync(context: Context, thread: Thread, throwable: Throwable) {
        val sw = StringWriter()
        PrintWriter(sw).use { pw ->
            throwable.printStackTrace(pw)
        }
        val stacktrace = sw.toString().take(MAX_STACKTRACE_CHARS)
        val rawMsg = (throwable.localizedMessage ?: throwable.message ?: "")
            .replace('\n', ' ')
            .replace('\r', ' ')
            .trim()
        val simpleName = throwable::class.java.simpleName
            .ifBlank { throwable::class.java.name.substringAfterLast('.') }
            .ifBlank { "Throwable" }
        val title = if (rawMsg.isNotEmpty()) {
            "$simpleName: ${rawMsg.take(MAX_TITLE_MSG_CHARS)}"
        } else {
            simpleName
        }.take(MAX_TITLE_CHARS)

        val threadLabel = thread.name.ifBlank { "unknown" }
        val description = buildString {
            append("Поток: ").append(threadLabel)
            if (rawMsg.isNotEmpty()) {
                append('\n').append(rawMsg)
            }
        }.take(MAX_DESCRIPTION_CHARS)

        val payload = JSONObject().apply {
            put("kind", "crash")
            put("category", "Автоматический краш-лог")
            put("title", title)
            put("description", description)
            put("stacktrace", stacktrace)
            put("device", buildDeviceInfoJson(context))
            put("occurredAtMs", System.currentTimeMillis())
        }
        fitPayloadSize(payload)

        val bytes = payload.toString().toByteArray(Charsets.UTF_8)
        val file = pendingCrashFile(context)
        file.parentFile?.mkdirs()
        FileOutputStream(file, false).use { fos ->
            fos.write(bytes)
            fos.flush()
            runCatching { fos.fd.sync() }
        }
    }

    private fun buildPostRequest(url: String, payload: JSONObject): Request {
        val builder = Request.Builder()
            .url(url)
            .post(payload.toString().toRequestBody(jsonMediaType))
            .header("Content-Type", "application/json; charset=utf-8")
            .header("Accept", "application/json")
            .header("User-Agent", "Epos-RE/${BuildConfig.VERSION_NAME}")
        val apiKey = BuildConfig.REPORTS_API_KEY.trim()
        if (apiKey.isNotEmpty()) {
            builder.header("X-Epos-Key", apiKey)
        }
        return builder.build()
    }

    private fun buildResultJson(ok: Boolean, reportId: String, message: String): JSONObject {
        return JSONObject().apply {
            put("ok", ok)
            put("reportId", reportId)
            put("message", message)
        }
    }

    private fun normalizePhotoLinks(input: JSONObject): JSONArray {
        val rawList = mutableListOf<String>()
        val arr = input.optJSONArray("photoLinks")
        if (arr != null) {
            for (i in 0 until arr.length()) {
                rawList.add(arr.optString(i, ""))
            }
        } else {
            val rawStr = input.optString("photoLinks", "")
            if (rawStr.isNotBlank()) {
                rawStr.lines().forEach { rawList.add(it) }
            }
        }

        val out = JSONArray()
        val seen = HashSet<String>()
        for (item in rawList) {
            if (out.length() >= MAX_PHOTO_LINKS) break
            val trimmed = item.trim()
            if (trimmed.isEmpty() || trimmed.length > MAX_PHOTO_LINK_CHARS) continue
            if (trimmed.any { it.isWhitespace() || it.isISOControl() }) continue
            val lower = trimmed.lowercase(Locale.ROOT)
            if (lower.startsWith("data:") || lower.startsWith("blob:") || lower.startsWith("file:") || lower.startsWith("javascript:")) {
                continue
            }
            if (!lower.startsWith("http://") && !lower.startsWith("https://")) continue

            val uri = runCatching { Uri.parse(trimmed) }.getOrNull() ?: continue
            val scheme = uri.scheme?.lowercase(Locale.ROOT) ?: continue
            val host = uri.host?.trim().orEmpty()
            if ((scheme != "http" && scheme != "https") || host.isEmpty()) continue

            val normalized = "$scheme://${trimmed.substringAfter("://")}"
            if (normalized.length <= MAX_PHOTO_LINK_CHARS && seen.add(normalized)) {
                out.put(normalized)
            }
        }
        return out
    }

    private fun appendSanitizedRecentError(input: JSONObject, payload: JSONObject) {
        if (!input.has("recentError") || input.isNull("recentError")) return
        val recentObj = input.optJSONObject("recentError")
        if (recentObj != null) {
            val clean = JSONObject().apply {
                val rTitle = recentObj.optString("title", "").trim().take(MAX_TITLE_CHARS)
                val rDesc = recentObj.optString("description", "").trim().take(1000)
                val rStack = recentObj.optString("stacktrace", "").trim().take(2000)
                if (rTitle.isNotEmpty()) put("title", rTitle)
                if (rDesc.isNotEmpty()) put("description", rDesc)
                if (rStack.isNotEmpty()) put("stacktrace", rStack)
            }
            if (clean.length() > 0) {
                payload.put("recentError", clean)
            }
            return
        }
        val recentStr = input.optString("recentError", "").trim().take(2000)
        if (recentStr.isNotEmpty()) {
            payload.put("recentError", recentStr)
        }
    }

    private fun fitPayloadSize(payload: JSONObject) {
        var encoded = payload.toString().toByteArray(Charsets.UTF_8)
        if (encoded.size <= MAX_BODY_BYTES) return

        var stack = payload.optString("stacktrace", "")
        while (encoded.size > MAX_BODY_BYTES && stack.isNotEmpty()) {
            val nextLen = (stack.length * 3 / 4).coerceAtMost(stack.length - 256).coerceAtLeast(0)
            stack = stack.take(nextLen)
            payload.put("stacktrace", stack)
            encoded = payload.toString().toByteArray(Charsets.UTF_8)
        }
        if (encoded.size <= MAX_BODY_BYTES) return

        var desc = payload.optString("description", "")
        while (encoded.size > MAX_BODY_BYTES && desc.isNotEmpty()) {
            val nextLen = (desc.length * 3 / 4).coerceAtMost(desc.length - 128).coerceAtLeast(0)
            desc = desc.take(nextLen)
            payload.put("description", desc)
            encoded = payload.toString().toByteArray(Charsets.UTF_8)
        }
    }
}
