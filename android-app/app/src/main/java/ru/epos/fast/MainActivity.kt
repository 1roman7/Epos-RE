package ru.epos.fast

import android.Manifest
import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.annotation.SuppressLint
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Base64
import android.view.View
import android.view.ViewGroup
import android.view.animation.PathInterpolator
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.MimeTypeMap
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.temporal.TemporalAdjusters
import java.util.Locale
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

class MainActivity : AppCompatActivity() {

    companion object {
        private const val HOT_UI_WATCHDOG_MS = 4500L
        private const val SPLASH_FALLBACK_MS = 4500L
        private const val RESUME_REFRESH_COOLDOWN_MS = 15_000L
        private const val HW_DRAFTS_DIR = "hw_drafts"
        private const val MAX_HW_ATTACHMENT_BYTES = 15L * 1024L * 1024L
        private const val MAX_HW_ATTACHMENTS = 10
        private const val HW_DRAFT_TTL_MS = 24L * 60L * 60L * 1000L
        private const val HW_DRAFT_THUMB_MAX_PX = 120
        private const val HW_DRAFT_THUMB_QUALITY = 68
        private val ALLOWED_NOTIF_TABS = setOf("diary", "marks", "attendance", "library", "profile", "journal")
        private val ISO_DATE_EXACT_RE = Regex("^\\d{4}-\\d{2}-\\d{2}$")
        private const val WEB_ASSET_CSP =
            "default-src 'self' https://app.epos.local data: blob:; " +
                "style-src 'self' 'unsafe-inline' https://app.epos.local; " +
                "script-src 'self' 'unsafe-inline' https://app.epos.local; " +
                "img-src 'self' https://app.epos.local data: blob:; " +
                "font-src 'self' https://app.epos.local data:; " +
                "connect-src 'self' https://app.epos.local; " +
                "object-src 'none'; " +
                "base-uri 'self'"

        @Volatile
        private var lastSyncedLauncherStyle: String = ""
    }

    private lateinit var rootContainer: FrameLayout
    private lateinit var webView: WebView
    private lateinit var otaManager: OtaUpdateManager
    private var splashOverlay: SplashOverlayView? = null
    private var splashWebView: WebView? = null
    @Volatile
    private var activeSplashConfig: SplashOverlayView.RemoteSplashConfig? = null
    private var splashCreatedAtUptimeMs = 0L
    private var splashDismissed = false
    private var splashExitScheduled = false
    private var splashDismissRunnable: Runnable? = null
    private var splashSafetyTimeoutRunnable: Runnable? = null
    private var splashFrameWaitActive = false
    private var splashLayerWarmActive = false
    private var postSplashStartupDone = false
    private var postSplashRunnable: Runnable? = null
    private var lastAppliedBarSignature = ""
    private var lastSafeAreaPushSig = ""
    private var pendingLiveHotUiReload = false
    private var webAppReadyReceived = false
    private var initialSyncTriggered = false
    private val scope = CoroutineScope(
        Dispatchers.Main + SupervisorJob() + CoroutineExceptionHandler { _, _ -> }
    )
    @Volatile
    private var safeTopDp = 0
    @Volatile
    private var safeBottomDp = 0
    @Volatile
    private var cachedShouldShowNotifRationale = false

    private var watchdogRunnable: Runnable? = null
    private var splashFallbackRunnable: Runnable? = null
    private var activeLiveFetchJob: Job? = null
    private var activeQuickMarksJob: Job? = null
    @Volatile
    private var activeFetchWeekKey: String = ""
    @Volatile
    private var activeFetchIncludesProgress: Boolean = false
    @Volatile
    private var activeFetchIncludesSecondary: Boolean = false
    private val liveFetchSeq = AtomicLong(0L)
    private val sessionRedirectInProgress = AtomicBoolean(false)
    @Volatile
    private var lastLiveFetchAtMs: Long = 0L
    @Volatile
    private var lastKnownWeekFrom: String = ""
    @Volatile
    private var lastKnownWeekTo: String = ""
    @Volatile
    private var liveHotUiReloadPending = false
    private var pendingPreSplashLiveEnvelope: JSONObject? = null
    private var pendingPreSplashLiveEnvelopeJson: String? = null
    private var waitingNotifSettings = false
    private var wasSystemNotifGranted = false
    @Volatile
    private var pendingNotificationTargetJson: String? = null
    private val notifTargetLock = Any()
    private val notifTargetSeq = AtomicLong(1L)

    private val otaStateListener: (String) -> Unit = { json -> pushUpdateStateToWeb(json) }
    private val otaReloadListener: (Int) -> Unit = {
        runOnUiThread {
            triggerLiveHotUiReload()
        }
    }

    private val notifPermLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        refreshNotifRationaleCache()
        if (granted) {
            val newlyGranted = !wasSystemNotifGranted
            wasSystemNotifGranted = true
            waitingNotifSettings = false
            MarkNotificationHelper.setEnabled(this, true)
            if (MarkNotificationHelper.isAppInForeground) {
                MarkNotificationHelper.pauseForegroundAlarm(this)
            }
            pushNotificationStateToWeb()
            if (newlyGranted) {
                pushWebToast("Уведомления об оценках включены")
            }
        } else {
            wasSystemNotifGranted = false
            waitingNotifSettings = false
            MarkNotificationHelper.setEnabled(this, false)
            pushNotificationStateToWeb()
        }
    }

    private data class PendingHomeworkPick(
        val targetKey: String,
        val studentHwId: Long,
        val homeworkEntryId: Long,
        val homeworkId: Long,
        val existingIds: List<Int>,
        val alreadyStagedCount: Int,
    )

    private data class StagedHomeworkDraft(
        val draftId: String,
        val file: File,
        val name: String,
        val mime: String,
        val sizeBytes: Long,
    )

    private sealed class UriStageResult {
        data class Added(
            val draft: StagedHomeworkDraft,
            val isImage: Boolean,
            val previewUrl: String,
        ) : UriStageResult()

        data class Rejected(val message: String) : UriStageResult()
    }

    private var pendingHomeworkPick: PendingHomeworkPick? = null
    private val stagedHomeworkDrafts = ConcurrentHashMap<String, StagedHomeworkDraft>()
    private val activeHomeworkUploads = ConcurrentHashMap.newKeySet<String>()
    private val inFlightDraftIds = ConcurrentHashMap.newKeySet<String>()
    private val pendingDiscardDraftIds = ConcurrentHashMap.newKeySet<String>()

    private val authLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == RESULT_OK) {
            triggerRefreshForCurrentWeek()
        }
    }

    private val filePickerLauncher = registerForActivityResult(
        ActivityResultContracts.OpenMultipleDocuments()
    ) { uris: List<Uri> ->
        val target = pendingHomeworkPick ?: return@registerForActivityResult
        pendingHomeworkPick = null
        if (uris.isEmpty()) return@registerForActivityResult

        scope.launch {
            val outcome = withContext(Dispatchers.IO) {
                val draftsDir = File(cacheDir, HW_DRAFTS_DIR).apply { mkdirs() }
                val remainingSlots = (MAX_HW_ATTACHMENTS - target.existingIds.size - target.alreadyStagedCount)
                    .coerceAtLeast(0)
                var added = 0
                var limitExceeded = false
                var firstErrorToast: String? = null
                val pickedArr = JSONArray()

                for (uri in uris) {
                    if (added >= remainingSlots) {
                        limitExceeded = true
                        break
                    }
                    when (val staged = stagePickedUri(uri, draftsDir)) {
                        is UriStageResult.Added -> {
                            stagedHomeworkDrafts[staged.draft.draftId] = staged.draft
                            added++
                            pickedArr.put(JSONObject().apply {
                                put("draftId", staged.draft.draftId)
                                put("name", staged.draft.name)
                                put("mime", staged.draft.mime)
                                put("sizeBytes", staged.draft.sizeBytes)
                                put("isImage", staged.isImage)
                                put("previewUrl", staged.previewUrl)
                            })
                        }
                        is UriStageResult.Rejected -> {
                            if (firstErrorToast == null) {
                                firstErrorToast = staged.message
                            }
                        }
                    }
                }

                val payloadJson = if (pickedArr.length() > 0) {
                    JSONObject().apply {
                        put("targetKey", target.targetKey)
                        put("drafts", pickedArr)
                    }.toString()
                } else {
                    ""
                }
                Triple(payloadJson, limitExceeded, firstErrorToast)
            }

            val (payloadJson, limitExceeded, firstErrorToast) = outcome
            if (payloadJson.isNotBlank()) {
                pushQuotedJsonCallback("__eposHomeworkDraftsPicked", payloadJson)
            }
            if (limitExceeded) {
                pushWebToast("Можно прикрепить максимум 10 файлов к заданию")
            } else if (!firstErrorToast.isNullOrBlank()) {
                pushWebToast(firstErrorToast)
            }
        }
    }

    private fun cleanupOldHomeworkDraftsAsync() {
        scope.launch(Dispatchers.IO) {
            runCatching {
                val dir = File(cacheDir, HW_DRAFTS_DIR)
                if (!dir.isDirectory) return@runCatching
                val cutoff = System.currentTimeMillis() - HW_DRAFT_TTL_MS
                dir.listFiles()?.forEach { f ->
                    if (f.isFile && f.lastModified() < cutoff) {
                        runCatching { f.delete() }
                    }
                }
            }
        }
    }

    private fun sanitizeDraftIdForFile(rawId: String): String =
        rawId.trim().takeIf { it.matches(Regex("[A-Za-z0-9_-]+")) }.orEmpty()

    private fun parsePositiveIntIdsJson(json: String?): List<Int> {
        if (json.isNullOrBlank()) return emptyList()
        return runCatching {
            val arr = JSONArray(json)
            val unique = LinkedHashSet<Int>()
            for (i in 0 until arr.length()) {
                val id = arr.optInt(i, -1)
                if (id > 0) unique.add(id)
            }
            unique.toList()
        }.getOrDefault(emptyList())
    }

    private fun parseDraftIdsJson(json: String?): List<String> {
        if (json.isNullOrBlank()) return emptyList()
        return runCatching {
            val arr = JSONArray(json)
            val unique = LinkedHashSet<String>()
            for (i in 0 until arr.length()) {
                val id = arr.optString(i, "").trim()
                if (id.isNotBlank()) unique.add(id)
            }
            unique.toList()
        }.getOrDefault(emptyList())
    }

    private fun stagePickedUri(uri: Uri, draftsDir: File): UriStageResult {
        var displayName = ""
        var reportedSize = -1L
        runCatching {
            contentResolver.query(
                uri,
                arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE),
                null,
                null,
                null,
            )?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (nameIdx >= 0 && !cursor.isNull(nameIdx)) {
                        displayName = cursor.getString(nameIdx)?.trim().orEmpty()
                    }
                    val sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE)
                    if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) {
                        reportedSize = cursor.getLong(sizeIdx)
                    }
                }
            }
        }

        val resolverMime = runCatching { contentResolver.getType(uri)?.trim().orEmpty() }.getOrDefault("")
        val extFromName = displayName.substringAfterLast('.', "").lowercase(Locale.ROOT)
        val mimeFromExt = if (extFromName.isNotBlank()) {
            MimeTypeMap.getSingleton().getMimeTypeFromExtension(extFromName).orEmpty()
        } else {
            ""
        }
        val mime = when {
            resolverMime.isNotBlank() && !resolverMime.equals("application/octet-stream", ignoreCase = true) -> resolverMime
            mimeFromExt.isNotBlank() -> mimeFromExt
            resolverMime.isNotBlank() -> resolverMime
            else -> "application/octet-stream"
        }

        if (displayName.isBlank()) {
            val extFromMime = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime).orEmpty()
            displayName = if (extFromMime.isNotBlank()) "attachment.$extFromMime" else "attachment.bin"
        }

        if (reportedSize > MAX_HW_ATTACHMENT_BYTES) {
            return UriStageResult.Rejected("Файл «$displayName» превышает 15 МБ")
        }

        val draftId = UUID.randomUUID().toString()
        val destFile = File(draftsDir, "$draftId.bin")
        var copiedBytes = 0L
        var exceededMax = false
        val opened = runCatching {
            contentResolver.openInputStream(uri)?.use { input ->
                FileOutputStream(destFile).use { output ->
                    val buf = ByteArray(16 * 1024)
                    while (true) {
                        val read = input.read(buf)
                        if (read <= 0) break
                        copiedBytes += read
                        if (copiedBytes > MAX_HW_ATTACHMENT_BYTES) {
                            exceededMax = true
                            break
                        }
                        output.write(buf, 0, read)
                    }
                    if (!exceededMax) output.flush()
                }
                true
            } ?: false
        }.getOrDefault(false)

        if (exceededMax) {
            runCatching { destFile.delete() }
            return UriStageResult.Rejected("Файл «$displayName» превышает 15 МБ")
        }
        if (!opened || copiedBytes <= 0L) {
            runCatching { destFile.delete() }
            val msg = if (opened && copiedBytes == 0L) {
                "Файл «$displayName» пустой"
            } else {
                "Не удалось прочитать файл «$displayName»"
            }
            return UriStageResult.Rejected(msg)
        }

        val isImage = mime.startsWith("image/", ignoreCase = true)
        val previewUrl = if (isImage) buildImageThumbnailDataUri(destFile) else ""
        return UriStageResult.Added(
            draft = StagedHomeworkDraft(
                draftId = draftId,
                file = destFile,
                name = displayName,
                mime = mime,
                sizeBytes = copiedBytes,
            ),
            isImage = isImage,
            previewUrl = previewUrl,
        )
    }

    private fun readExifRotationDegrees(file: File): Int = runCatching {
        val exif = ExifInterface(file.absolutePath)
        when (exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
            ExifInterface.ORIENTATION_ROTATE_90 -> 90
            ExifInterface.ORIENTATION_ROTATE_180 -> 180
            ExifInterface.ORIENTATION_ROTATE_270 -> 270
            else -> 0
        }
    }.getOrDefault(0)

    private fun buildImageThumbnailDataUri(imageFile: File): String {
        return runCatching {
            val boundsOpts = BitmapFactory.Options().apply {
                inJustDecodeBounds = true
            }
            BitmapFactory.decodeFile(imageFile.absolutePath, boundsOpts)
            val srcW = boundsOpts.outWidth
            val srcH = boundsOpts.outHeight
            if (srcW <= 0 || srcH <= 0) return ""

            var sample = 1
            val maxDim = maxOf(srcW, srcH)
            while (maxDim / (sample * 2) >= HW_DRAFT_THUMB_MAX_PX) {
                sample *= 2
            }

            val decodeOpts = BitmapFactory.Options().apply {
                inSampleSize = sample
            }
            val decoded = BitmapFactory.decodeFile(imageFile.absolutePath, decodeOpts) ?: return ""
            var oriented = decoded
            val rotationDeg = readExifRotationDegrees(imageFile)
            if (rotationDeg != 0) {
                val matrix = Matrix().apply { postRotate(rotationDeg.toFloat()) }
                val rotated = runCatching {
                    Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true)
                }.getOrNull()
                if (rotated != null && rotated !== decoded) {
                    decoded.recycle()
                    oriented = rotated
                }
            }

            val curMax = maxOf(oriented.width, oriented.height)
            val scaledBmp = if (curMax > HW_DRAFT_THUMB_MAX_PX) {
                val scale = HW_DRAFT_THUMB_MAX_PX.toFloat() / curMax.toFloat()
                val dstW = (oriented.width * scale).toInt().coerceAtLeast(1)
                val dstH = (oriented.height * scale).toInt().coerceAtLeast(1)
                val scaled = Bitmap.createScaledBitmap(oriented, dstW, dstH, true)
                if (scaled !== oriented) oriented.recycle()
                scaled
            } else {
                oriented
            }

            val finalBmp = if (scaledBmp.hasAlpha()) {
                val flattened = Bitmap.createBitmap(scaledBmp.width, scaledBmp.height, Bitmap.Config.ARGB_8888)
                val canvas = Canvas(flattened)
                canvas.drawColor(Color.WHITE)
                canvas.drawBitmap(scaledBmp, 0f, 0f, null)
                scaledBmp.recycle()
                flattened
            } else {
                scaledBmp
            }

            val out = ByteArrayOutputStream()
            finalBmp.compress(Bitmap.CompressFormat.JPEG, HW_DRAFT_THUMB_QUALITY, out)
            finalBmp.recycle()
            val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
            if (b64.isBlank()) "" else "data:image/jpeg;base64,$b64"
        }.getOrDefault("")
    }

    private fun pushHomeworkUploadProgressToWeb(
        targetKey: String,
        state: String,
        uploadedCount: Int,
        totalCount: Int,
        currentFileName: String,
        message: String,
    ) {
        val json = JSONObject().apply {
            put("targetKey", targetKey)
            put("state", state)
            put("uploadedCount", uploadedCount)
            put("totalCount", totalCount)
            put("currentFileName", currentFileName)
            put("message", message)
        }.toString()
        pushQuotedJsonCallback("__eposHomeworkUploadProgress", json)
    }

    private fun jsQuote(s: String): String =
        JSONObject.quote(s)
            .replace("\u2028", "\\u2028")
            .replace("\u2029", "\\u2029")

    private fun refreshNotifRationaleCache() {
        cachedShouldShowNotifRationale = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ActivityCompat.shouldShowRequestPermissionRationale(
                this,
                Manifest.permission.POST_NOTIFICATIONS,
            )
        } else {
            false
        }
    }

    private fun syncLauncherIconIfNeeded(style: String, force: Boolean = false) {
        val normalized = MarkNotificationHelper.normalizeStyle(style)
        if (!force && lastSyncedLauncherStyle == normalized) return
        if (force) {
            MarkNotificationHelper.switchLauncherIcon(this, normalized)
        } else {
            MarkNotificationHelper.ensureValidLauncherIcon(this)
        }
        lastSyncedLauncherStyle = normalized
    }

    private fun pushWebToast(msg: String) {
        if (!::webView.isInitialized || isFinishing || isDestroyed) return
        val quoted = jsQuote(msg)
        webView.post {
            if (!isFinishing && !isDestroyed && ::webView.isInitialized) {
                webView.evaluateJavascript("window.__eposToast && window.__eposToast($quoted);", null)
            }
        }
    }

    private fun pushUpdateStateToWeb(json: String) {
        if (!::webView.isInitialized || isFinishing || isDestroyed) return
        val js = "window.__eposApplyUpdateState && window.__eposApplyUpdateState(${jsQuote(json)});"
        webView.post {
            if (!isFinishing && !isDestroyed && ::webView.isInitialized) {
                webView.evaluateJavascript(js, null)
            }
        }
    }

    private fun buildNotificationStateJson(): String {
        val systemGranted = MarkNotificationHelper.hasPostPermission(this)
        val prefEnabled = MarkNotificationHelper.isEnabled(this)
        val enabled = systemGranted && prefEnabled
        val canRequestDialog = if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || systemGranted) {
            true
        } else {
            val askedBefore = RustCore.getStringPref(this, "notifPermRequestedV2", "") == "true"
            !askedBefore || cachedShouldShowNotifRationale
        }
        val needsSettings = !systemGranted && !canRequestDialog
        val bgState = MarkNotificationHelper.getBackgroundPollState(this)
        return JSONObject().apply {
            put("systemGranted", systemGranted)
            put("prefEnabled", prefEnabled)
            put("enabled", enabled)
            put("canRequestDialog", canRequestDialog)
            put("needsSettings", needsSettings)
            put("exactAlarmAllowed", bgState.optBoolean("exactAlarmAllowed", false))
            put("ignoringBatteryOptimizations", bgState.optBoolean("ignoringBatteryOptimizations", false))
            put("pollIntervalSec", bgState.optInt("pollIntervalSec", 30))
            put("fastBackgroundReady", bgState.optBoolean("fastBackgroundReady", false))
        }.toString()
    }

    private fun pushNotificationStateToWeb() {
        if (!::webView.isInitialized || isFinishing || isDestroyed) return
        val quoted = jsQuote(buildNotificationStateJson())
        val js = "window.__eposApplyNotificationState && window.__eposApplyNotificationState($quoted);"
        webView.post {
            if (!isFinishing && !isDestroyed && ::webView.isInitialized) {
                webView.evaluateJavascript(js, null)
            }
        }
    }

    private fun openAppNotificationSettings() {
        waitingNotifSettings = true
        val notifIntent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
            putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
        }
        val opened = runCatching {
            startActivity(notifIntent)
            true
        }.getOrDefault(false)
        if (!opened) {
            val detailsIntent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.fromParts("package", packageName, null)
            }
            val detailsOpened = runCatching {
                startActivity(detailsIntent)
                true
            }.getOrDefault(false)
            if (!detailsOpened) {
                waitingNotifSettings = false
                pushWebToast("Откройте настройки уведомлений Android вручную")
            }
        }
    }

    private fun attachOtaListeners() {
        otaManager.setStateListener(otaStateListener)
        otaManager.setHotUiAppliedListener(otaReloadListener)
    }

    private fun triggerLiveHotUiReload() {
        if (isFinishing || isDestroyed || !::webView.isInitialized) return
        webAppReadyReceived = false
        liveHotUiReloadPending = true
        lastSafeAreaPushSig = ""
        CrashReporter.updateCachedMetadata(hotUiVersion = otaManager.getActiveHotUiVersion())
        webView.clearCache(false)
        armHotUiWatchdog()
        webView.loadUrl("https://app.epos.local/index.html")
    }

    private fun pushQuotedJsonCallback(callbackName: String, json: String) {
        if (!::webView.isInitialized || isFinishing || isDestroyed) return
        val quoted = jsQuote(json)
        val js = "window.$callbackName && window.$callbackName($quoted);"
        webView.post {
            if (!isFinishing && !isDestroyed && ::webView.isInitialized) {
                webView.evaluateJavascript(js, null)
            }
        }
    }

    private fun pushHomeworkHistoryToWeb(json: String) {
        pushQuotedJsonCallback("__eposApplyHomeworkHistory", json)
    }

    private fun pushBugReportResultToWeb(json: String) {
        pushQuotedJsonCallback("__eposApplyBugReportResult", json)
    }

    private fun buildNotificationTargetJson(intent: Intent?): String? {
        if (intent == null) return null
        if (intent.component?.className != MainActivity::class.java.name) return null
        val isMarkAction = intent.action == MarkNotificationHelper.ACTION_OPEN_MARK_LESSON
        val hasExtras = intent.hasExtra(MarkNotificationHelper.EXTRA_NOTIF_OPEN_TAB) ||
            intent.hasExtra(MarkNotificationHelper.EXTRA_NOTIF_DATE) ||
            intent.hasExtra(MarkNotificationHelper.EXTRA_NOTIF_SCHEDULE_ID) ||
            intent.hasExtra(MarkNotificationHelper.EXTRA_NOTIF_LESSON_ID)
        if (!isMarkAction && !hasExtras) return null

        val rawTab = intent.getStringExtra(MarkNotificationHelper.EXTRA_NOTIF_OPEN_TAB)
            .orEmpty().trim().lowercase(Locale.ROOT)
        val tab = if (rawTab in ALLOWED_NOTIF_TABS) rawTab else "diary"
        val rawDate = intent.getStringExtra(MarkNotificationHelper.EXTRA_NOTIF_DATE).orEmpty().trim()
        val dateIso = if (ISO_DATE_EXACT_RE.matches(rawDate)) rawDate else ""
        val scheduleId = intent.getLongExtra(MarkNotificationHelper.EXTRA_NOTIF_SCHEDULE_ID, 0L).coerceAtLeast(0L)
        val lessonId = intent.getLongExtra(MarkNotificationHelper.EXTRA_NOTIF_LESSON_ID, 0L).coerceAtLeast(0L)
        val subject = intent.getStringExtra(MarkNotificationHelper.EXTRA_NOTIF_SUBJECT).orEmpty().take(160)
        val mark = intent.getStringExtra(MarkNotificationHelper.EXTRA_NOTIF_MARK).orEmpty().take(32)

        return JSONObject().apply {
            put("tab", tab)
            put("dateIso", dateIso)
            put("scheduleId", scheduleId)
            put("lessonId", lessonId)
            put("subject", subject)
            put("mark", mark)
            put("seq", notifTargetSeq.incrementAndGet())
        }.toString()
    }

    private fun pushNotificationTargetToWeb(json: String) {
        if (!::webView.isInitialized || isFinishing || isDestroyed) return
        val quoted = jsQuote(json)
        val js = "window.__eposOpenMarkNotification && window.__eposOpenMarkNotification($quoted);"
        webView.post {
            if (!isFinishing && !isDestroyed && ::webView.isInitialized) {
                webView.evaluateJavascript(js, null)
            }
        }
    }

    private fun captureNotificationIntent(intent: Intent?) {
        val json = buildNotificationTargetJson(intent) ?: return
        val dispatchNow: Boolean
        synchronized(notifTargetLock) {
            if (::webView.isInitialized && webAppReadyReceived && !isFinishing && !isDestroyed) {
                pendingNotificationTargetJson = null
                dispatchNow = true
            } else {
                pendingNotificationTargetJson = json
                dispatchNow = false
            }
        }
        if (dispatchNow) {
            pushNotificationTargetToWeb(json)
        }
    }

    private fun consumePendingNotificationTargetInternal(): String = synchronized(notifTargetLock) {
        val value = pendingNotificationTargetJson.orEmpty()
        pendingNotificationTargetJson = null
        value
    }

    private data class TestNotifTarget(
        val dateIso: String,
        val scheduleId: Long,
        val lessonId: Long,
        val subject: String,
        val mark: String,
    )

    private fun pickTestNotificationTargetFromCache(): TestNotifTarget {
        val todayIso = LocalDate.now().toString()
        val live = runCatching { JSONObject(RustCore.readLiveCache(this)) }.getOrNull()
            ?: return TestNotifTarget(todayIso, 0L, 0L, "", "")

        fun JSONObject.optClean(key: String): String {
            if (isNull(key)) return ""
            val v = optString(key, "").trim()
            return if (v.equals("null", ignoreCase = true)) "" else v
        }

        val subjMap = mutableMapOf<Long, String>()
        val subjArr = live.optJSONArray("subjects")
        if (subjArr != null) {
            for (i in 0 until subjArr.length()) {
                val s = subjArr.optJSONObject(i) ?: continue
                val id = s.optLong("id", 0L)
                val name = s.optClean("name").ifBlank { s.optClean("short_name") }
                if (id > 0L && name.isNotBlank()) subjMap[id] = name
            }
        }

        val lessons = mutableListOf<TestNotifTarget>()
        val lessonBySchedId = mutableMapOf<Long, TestNotifTarget>()
        val lessonByLessonId = mutableMapOf<Long, TestNotifTarget>()
        val lessonBySubjDate = mutableMapOf<Pair<String, String>, TestNotifTarget>()

        for (arrKey in listOf("scheduleItems", "ecScheduleItems")) {
            val arr = live.optJSONArray(arrKey) ?: continue
            for (i in 0 until arr.length()) {
                val it = arr.optJSONObject(i) ?: continue
                val dateIso = MarkNotificationHelper.normalizeDateIso(
                    it.optClean("iso_date_time").ifBlank { it.optClean("date") }
                )
                val schedId = it.optLong("id", 0L)
                val lId = it.optLong("lesson_id", 0L).takeIf { v -> v > 0L } ?: schedId
                val subjId = it.optLong("subject_id", 0L)
                val subj = it.optClean("subject_name")
                    .ifBlank { it.optClean("ec_activity_name") }
                    .ifBlank { subjMap[subjId].orEmpty() }
                if (dateIso.isBlank() && subj.isBlank()) continue
                val item = TestNotifTarget(dateIso, schedId, lId, subj, "")
                lessons.add(item)
                if (schedId > 0L && !lessonBySchedId.containsKey(schedId)) lessonBySchedId[schedId] = item
                if (lId > 0L && !lessonByLessonId.containsKey(lId)) lessonByLessonId[lId] = item
                val subjNorm = subj.trim().lowercase(Locale.ROOT)
                if (subjNorm.isNotBlank() && dateIso.isNotBlank() && !lessonBySubjDate.containsKey(subjNorm to dateIso)) {
                    lessonBySubjDate[subjNorm to dateIso] = item
                }
            }
        }

        val marksArr = live.optJSONArray("marks")
        if (marksArr != null) {
            var fallbackMarkTarget: TestNotifTarget? = null
            for (i in marksArr.length() - 1 downTo 0) {
                val m = marksArr.optJSONObject(i) ?: continue
                val markStr = MarkNotificationHelper.extractMarkValue(m)
                if (markStr.isBlank()) continue
                val sid = m.optLong("subject_id", 0L)
                val rawSchedId = m.optLong("schedule_lesson_id", 0L)
                val rawLessonId = m.optLong("lesson_id", 0L)
                val rawDt = m.optClean("date")
                    .ifBlank { m.optClean("point_date") }
                    .ifBlank { m.optClean("created_at") }
                val dateIso = MarkNotificationHelper.normalizeDateIso(rawDt)
                val subj = subjMap[sid]?.takeIf { it.isNotBlank() } ?: m.optClean("subject_name")
                val matched = lessonBySchedId[rawSchedId]
                    ?: lessonByLessonId[rawSchedId]
                    ?: lessonByLessonId[rawLessonId]
                    ?: lessonBySubjDate[subj.trim().lowercase(Locale.ROOT) to dateIso]
                if (matched != null) {
                    return matched.copy(mark = markStr)
                }
                if (fallbackMarkTarget == null && (dateIso.isNotBlank() || subj.isNotBlank())) {
                    fallbackMarkTarget = TestNotifTarget(
                        dateIso = dateIso,
                        scheduleId = rawSchedId,
                        lessonId = rawLessonId.takeIf { it > 0L } ?: rawSchedId,
                        subject = subj,
                        mark = markStr,
                    )
                }
            }
            if (fallbackMarkTarget != null && lessons.isEmpty()) {
                return fallbackMarkTarget
            }
        }

        return lessons.firstOrNull { it.dateIso == todayIso }
            ?: lessons.firstOrNull()
            ?: TestNotifTarget(todayIso, 0L, 0L, "", "")
    }

    private fun cancelWatchdogAndFallback() {
        if (!::rootContainer.isInitialized) return
        watchdogRunnable?.let { rootContainer.removeCallbacks(it) }
        watchdogRunnable = null
        splashFallbackRunnable?.let { rootContainer.removeCallbacks(it) }
        splashFallbackRunnable = null
    }

    private fun armHotUiWatchdog() {
        cancelWatchdogAndFallback()
        val watchdog = Runnable {
            if (!webAppReadyReceived && otaManager.isUsingHotUiThisBoot() && !isFinishing && !isDestroyed) {
                otaManager.rollbackHotUi()
                webView.clearCache(false)
                webView.loadUrl("https://app.epos.local/index.html")
                val fallback = Runnable { dismissSplash(immediate = false) }
                splashFallbackRunnable = fallback
                rootContainer.postDelayed(fallback, SPLASH_FALLBACK_MS)
            }
        }
        watchdogRunnable = watchdog
        rootContainer.postDelayed(watchdog, HOT_UI_WATCHDOG_MS)
    }

    private fun armSplashFallback() {
        splashFallbackRunnable?.let { rootContainer.removeCallbacks(it) }
        val fallback = Runnable { scheduleSmoothSplashDismiss(respectMinDisplay = false) }
        splashFallbackRunnable = fallback
        val holdMs = activeSplashConfig?.maxHoldMs ?: SPLASH_FALLBACK_MS
        rootContainer.postDelayed(fallback, holdMs)
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        if (!RustCore.hasActiveSession(this)) {
            startActivity(Intent(this, LoginActivity::class.java))
            finish()
            return
        }

        cleanupOldHomeworkDraftsAsync()

        otaManager = OtaUpdateManager.getInstance(applicationContext)
        attachOtaListeners()
        wasSystemNotifGranted = MarkNotificationHelper.hasPostPermission(this)
        refreshNotifRationaleCache()
        captureNotificationIntent(intent)

        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isStatusBarContrastEnforced = false
            window.isNavigationBarContrastEnforced = false
        }

        rootContainer = FrameLayout(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
        }

        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val density = resources.displayMetrics.density.coerceAtLeast(1f)
            safeTopDp = (bars.top / density + 0.5f).toInt()
            safeBottomDp = (bars.bottom / density + 0.5f).toInt()
            // Keep left/right horizontal safe padding only; top & bottom extend seamlessly inside CSS!
            v.setPadding(bars.left, 0, bars.right, 0)
            pushSafeAreaToWeb()
            insets
        }

        val rawSavedStyle = RustCore.getStringPref(this, "uiStyle", "pixel")
        val savedStyle = MarkNotificationHelper.normalizeStyle(rawSavedStyle)
        if (savedStyle != rawSavedStyle) {
            RustCore.setStringPref(this, "uiStyle", savedStyle)
        }
        syncLauncherIconIfNeeded(savedStyle, force = false)
        MarkNotificationHelper.applyTaskDescription(this, savedStyle)
        val savedThemeMode = RustCore.getStringPref(this, "themeMode", "auto")
        val savedIsDark = when (savedStyle) {
            "guofeng" -> true
            else -> resolveDarkForTheme(savedThemeMode)
        }
        val savedPixelSeed = RustCore.getStringPref(this, "pixelSeed", "blue")
        val (savedPxBg, _, _) = pixelSeedColors(savedPixelSeed, savedIsDark)
        val initialBootBg = when (savedStyle) {
            "guofeng" -> Color.parseColor("#020024")
            else -> savedPxBg
        }
        applySystemBars(savedStyle, "diary")

        // Prepare Hot-UI OTA boot before WebView opens index.html
        val usingHotUi = otaManager.prepareWebBoot()
        CrashReporter.updateCachedMetadata(
            uiStyle = savedStyle,
            hotUiVersion = otaManager.getActiveHotUiVersion(),
        )

        webView = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
            )
            setBackgroundColor(initialBootBg)
            overScrollMode = WebView.OVER_SCROLL_NEVER
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                defaultFocusHighlightEnabled = false
            }
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                allowFileAccess = false
                allowContentAccess = false
                @Suppress("DEPRECATION")
                allowFileAccessFromFileURLs = false
                @Suppress("DEPRECATION")
                allowUniversalAccessFromFileURLs = false
                setSupportMultipleWindows(false)
                cacheMode = WebSettings.LOAD_DEFAULT
                mediaPlaybackRequiresUserGesture = false
            }
            addJavascriptInterface(EposNativeBridge(), "EposNative")
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    val url = request?.url ?: return true
                    if (url.scheme.equals("https", ignoreCase = true) &&
                        url.host.equals("app.epos.local", ignoreCase = true)
                    ) {
                        return false
                    }
                    if (url.scheme.equals("https", ignoreCase = true)) {
                        runCatching {
                            startActivity(Intent(Intent.ACTION_VIEW, url).apply {
                                addCategory(Intent.CATEGORY_BROWSABLE)
                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            })
                        }
                    }
                    return true
                }

                override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                    val url = request?.url ?: return null
                    if (url.scheme.equals("https", ignoreCase = true) &&
                        url.host.equals("app.epos.local", ignoreCase = true)
                    ) {
                        val rawPath = url.path?.trimStart('/').orEmpty()
                        val assetRel = if (rawPath.isEmpty()) "index.html" else rawPath
                        return openLocalWebAsset(assetRel)
                    }
                    return null
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    lastSafeAreaPushSig = ""
                    pushSafeAreaToWeb()
                }
            }
        }

        rootContainer.addView(webView)
        val splashCfg = SplashOverlayView.RemoteSplashConfig.load(otaManager)
        activeSplashConfig = splashCfg
        splashCreatedAtUptimeMs = SystemClock.uptimeMillis()
        val willUseWebSplash = canMountRemoteWebSplash(splashCfg)
        val splash = SplashOverlayView(this, splashCfg, otaManager, skipNativeRendering = willUseWebSplash)
        splashOverlay = splash
        rootContainer.addView(splash)
        if (willUseWebSplash) {
            maybeMountRemoteWebSplash(splashCfg)
        }
        applySplashSystemBars(splashCfg.bgColor)
        setContentView(rootContainer)

        if (usingHotUi) {
            armHotUiWatchdog()
        } else {
            armSplashFallback()
        }

        webView.loadUrl("https://app.epos.local/index.html")

        // Start initial network sync early on IO while splash is showing; result is buffered until splash clears
        initialSyncTriggered = true
        triggerRefreshForCurrentWeek(forceFull = true, includeProgress = true, includeSecondary = true)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (isFinishing || isDestroyed || !::webView.isInitialized) {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                    return
                }
                webView.evaluateJavascript(
                    "(function(){ return window.__eposHandleBack ? !!window.__eposHandleBack() : false; })();"
                ) { res ->
                    if (isFinishing || isDestroyed) return@evaluateJavascript
                    if (res != "true") {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                        isEnabled = true
                    }
                }
            }
        })
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        if (!isFinishing && !isDestroyed && splashOverlay == null && splashWebView == null) {
            val activeStyle = MarkNotificationHelper.normalizeStyle(
                RustCore.getStringPref(this, "uiStyle", "pixel")
            )
            lastAppliedBarSignature = ""
            applySystemBars(activeStyle, "diary")
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        captureNotificationIntent(intent)
    }

    override fun onPause() {
        MarkNotificationHelper.isAppInForeground = false
        if (::webView.isInitialized) webView.onPause()
        splashWebView?.onPause()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        MarkNotificationHelper.isAppInForeground = true
        if (::webView.isInitialized) webView.onResume()
        splashWebView?.onResume()

        // Ensure a cancelled/interrupted splash fade never leaves a ghost overlay over WebView
        if (splashDismissed && (splashOverlay != null || splashWebView != null)) {
            removeSplashViews()
        }

        refreshNotifRationaleCache()
        val activeStyle = MarkNotificationHelper.normalizeStyle(RustCore.getStringPref(this, "uiStyle", "pixel"))
        syncLauncherIconIfNeeded(activeStyle, force = false)
        MarkNotificationHelper.applyTaskDescription(this, activeStyle)

        val nowSystemGranted = MarkNotificationHelper.hasPostPermission(this)
        val becameGranted = (!wasSystemNotifGranted || waitingNotifSettings) && nowSystemGranted
        wasSystemNotifGranted = nowSystemGranted
        if (becameGranted) {
            waitingNotifSettings = false
            MarkNotificationHelper.setEnabled(this, true)
            pushNotificationStateToWeb()
            pushWebToast("Уведомления об оценках включены")
        } else {
            if (waitingNotifSettings) {
                waitingNotifSettings = false
            }
            pushNotificationStateToWeb()
        }
        MarkNotificationHelper.pauseForegroundAlarm(this)

        if (::otaManager.isInitialized) {
            attachOtaListeners()
            otaManager.onAppResumed()
        }

        if (webAppReadyReceived && RustCore.hasActiveSession(this)) {
            val now = System.currentTimeMillis()
            if (now - lastLiveFetchAtMs >= RESUME_REFRESH_COOLDOWN_MS) {
                triggerRefreshForCurrentWeek(forceFull = false, includeProgress = true, includeSecondary = true)
            }
        }
    }

    override fun onStop() {
        super.onStop()
        if (!sessionRedirectInProgress.get() && RustCore.hasActiveSession(this)) {
            MarkNotificationHelper.scheduleBackgroundCheck(this)
        }
    }

    private fun pushSafeAreaToWeb() {
        if (!::webView.isInitialized || isFinishing || isDestroyed) return
        val sig = "$safeTopDp|$safeBottomDp"
        if (sig == lastSafeAreaPushSig) return
        lastSafeAreaPushSig = sig
        val js = """
            (function(){
              document.documentElement.style.setProperty('--safe-top', '${safeTopDp}px');
              document.documentElement.style.setProperty('--safe-bottom', '${safeBottomDp}px');
            })();
        """.trimIndent()
        webView.post {
            if (!isFinishing && !isDestroyed && ::webView.isInitialized) {
                webView.evaluateJavascript(js, null)
            }
        }
    }

    private fun performLogoutAndRedirectToLogin(expiredNotice: String?) {
        if (!sessionRedirectInProgress.compareAndSet(false, true)) return
        EposApiClient.bumpSessionGeneration()
        liveFetchSeq.incrementAndGet()
        MarkNotificationHelper.cancelBackgroundCheck(this)
        RustCore.clearSession(this)
        stagedHomeworkDrafts.clear()
        inFlightDraftIds.clear()
        pendingDiscardDraftIds.clear()
        activeHomeworkUploads.clear()
        runCatching { File(cacheDir, HW_DRAFTS_DIR).deleteRecursively() }
        runCatching { File(cacheDir, "downloads").deleteRecursively() }
        runCatching { File(filesDir, "downloads").deleteRecursively() }
        runCatching { File(filesDir, "pending_crash_report.json").delete() }

        runOnUiThread {
            activeLiveFetchJob?.cancel()
            activeLiveFetchJob = null
            activeQuickMarksJob?.cancel()
            activeQuickMarksJob = null
            activeFetchWeekKey = ""
            activeFetchIncludesProgress = false
            activeFetchIncludesSecondary = false
            pendingPreSplashLiveEnvelope = null
            pendingPreSplashLiveEnvelopeJson = null

            runCatching { WebStorage.getInstance().deleteAllData() }
            if (::webView.isInitialized) {
                runCatching {
                    webView.stopLoading()
                    webView.clearCache(true)
                    webView.clearHistory()
                    webView.clearFormData()
                }
            }

            val launchLogin = {
                if (!isFinishing && !isDestroyed) {
                    startActivity(Intent(this@MainActivity, LoginActivity::class.java).apply {
                        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK
                        if (!expiredNotice.isNullOrBlank()) {
                            putExtra("session_expired_notice", expiredNotice)
                        }
                    })
                    finish()
                }
            }

            val cm = runCatching { CookieManager.getInstance() }.getOrNull()
            if (cm != null) {
                cm.removeAllCookies {
                    runCatching { cm.flush() }
                    runOnUiThread { launchLogin() }
                }
            } else {
                launchLogin()
            }
        }
    }

    private fun handleSessionExpiredRedirect() {
        performLogoutAndRedirectToLogin("Сессия ЭПОС завершилась. Войдите снова.")
    }

    private fun isSplashStillVisible(): Boolean =
        !splashDismissed || splashOverlay != null || splashWebView != null

    private suspend fun serializeLiveEnvelope(live: JSONObject): String = withContext(Dispatchers.Default) {
        JSONObject().apply {
            put("authSummary", JSONObject(RustCore.getAuthSummaryJson(this@MainActivity)))
            put("liveData", live)
        }.toString()
    }

    private fun pushSerializedEnvelopeToWeb(envelopeJson: String) {
        if (!::webView.isInitialized || isFinishing || isDestroyed) return
        val quoted = jsQuote(envelopeJson)
        val js = "window.__eposApplyLiveData && window.__eposApplyLiveData(JSON.parse($quoted));"
        webView.post {
            if (!isFinishing && !isDestroyed && ::webView.isInitialized) {
                webView.evaluateJavascript(js, null)
            }
        }
    }

    private fun pushLiveEnvelopeToWeb(live: JSONObject) {
        if (!::webView.isInitialized || isFinishing || isDestroyed) return
        scope.launch {
            val envelopeJson = serializeLiveEnvelope(live)
            pushSerializedEnvelopeToWeb(envelopeJson)
        }
    }

    private fun flushPendingPreSplashEnvelopeIfReady() {
        if (!webAppReadyReceived || isSplashStillVisible()) return
        val buffered = pendingPreSplashLiveEnvelope ?: return
        val bufferedJson = pendingPreSplashLiveEnvelopeJson
        pendingPreSplashLiveEnvelope = null
        pendingPreSplashLiveEnvelopeJson = null
        if (!bufferedJson.isNullOrBlank()) {
            pushSerializedEnvelopeToWeb(bufferedJson)
        } else {
            pushLiveEnvelopeToWeb(buffered)
        }
    }

    private fun triggerRefreshForCurrentWeek(
        forceFull: Boolean = false,
        includeProgress: Boolean = false,
        includeSecondary: Boolean = false,
    ) {
        val savedFrom = lastKnownWeekFrom
        val savedTo = lastKnownWeekTo
        if (savedFrom.isNotBlank() && savedTo.isNotBlank()) {
            fetchAndPushLiveData(savedFrom, savedTo, forceFull, includeProgress, includeSecondary)
            return
        }
        val today = LocalDate.now()
        val monday = today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))
        val sunday = monday.plusDays(6)
        fetchAndPushLiveData(monday.toString(), sunday.toString(), forceFull, includeProgress, includeSecondary)
    }

    private fun fetchAndPushLiveData(
        weekFrom: String,
        weekTo: String,
        forceFull: Boolean = false,
        includeProgress: Boolean = false,
        includeSecondary: Boolean = false,
    ) {
        lastKnownWeekFrom = weekFrom
        lastKnownWeekTo = weekTo
        val weekKey = "$weekFrom|$weekTo"
        val wantProgress = forceFull || includeProgress
        val wantSecondary = forceFull || includeSecondary
        runOnUiThread {
            if (isFinishing || isDestroyed || sessionRedirectInProgress.get()) return@runOnUiThread
            // Cancel stale in-flight request when switching weeks or escalating to marks/secondary/full sync
            if (activeLiveFetchJob?.isActive == true) {
                val needsEscalation =
                    activeFetchWeekKey != weekKey ||
                        forceFull ||
                        (wantProgress && !activeFetchIncludesProgress) ||
                        (wantSecondary && !activeFetchIncludesSecondary)
                if (needsEscalation) {
                    activeLiveFetchJob?.cancel()
                } else {
                    return@runOnUiThread
                }
            }
            activeQuickMarksJob?.cancel()
            activeQuickMarksJob = null

            val reqSeq = liveFetchSeq.incrementAndGet()
            activeFetchWeekKey = weekKey
            activeFetchIncludesProgress = wantProgress
            activeFetchIncludesSecondary = wantSecondary
            activeLiveFetchJob = scope.launch {
                try {
                    val live = EposApiClient.fetchWeekDataFast(
                        context = this@MainActivity,
                        weekFromIso = weekFrom,
                        weekToIso = weekTo,
                        forceFull = forceFull,
                        includeProgress = includeProgress,
                        includeSecondary = includeSecondary,
                    )
                    if (reqSeq != liveFetchSeq.get() || sessionRedirectInProgress.get()) return@launch
                    lastLiveFetchAtMs = System.currentTimeMillis()
                    if (live.optBoolean("sessionExpired", false)) {
                        handleSessionExpiredRedirect()
                        return@launch
                    }
                    live.put("weekFetchSeq", reqSeq)
                    val envelopeJson = serializeLiveEnvelope(live)
                    if (reqSeq != liveFetchSeq.get() || sessionRedirectInProgress.get()) return@launch
                    if (isSplashStillVisible() || !webAppReadyReceived) {
                        pendingPreSplashLiveEnvelope = live
                        pendingPreSplashLiveEnvelopeJson = envelopeJson
                    } else {
                        pushSerializedEnvelopeToWeb(envelopeJson)
                    }
                } catch (t: kotlinx.coroutines.CancellationException) {
                    throw t
                } finally {
                    if (reqSeq == liveFetchSeq.get()) {
                        activeFetchWeekKey = ""
                        activeFetchIncludesProgress = false
                        activeFetchIncludesSecondary = false
                    }
                }
            }
        }
    }

    private fun runQuickMarksRefresh() {
        runOnUiThread {
            if (isFinishing || isDestroyed || sessionRedirectInProgress.get()) return@runOnUiThread
            if (activeQuickMarksJob?.isActive == true || activeLiveFetchJob?.isActive == true) return@runOnUiThread
            activeQuickMarksJob = scope.launch {
                val outcome = EposApiClient.fetchQuickMarksResult(
                    context = this@MainActivity,
                    allowNetworkProgressFallback = true,
                    isBackground = false,
                )
                if (sessionRedirectInProgress.get()) return@launch
                if (outcome.sessionExpired) {
                    handleSessionExpiredRedirect()
                    return@launch
                }
                if (outcome.ok) {
                    lastLiveFetchAtMs = System.currentTimeMillis()
                }
                val updated = outcome.liveJson
                if (outcome.changed && updated != null) {
                    updated.put("fetchedWeekFrom", lastKnownWeekFrom)
                    updated.put("fetchedWeekTo", lastKnownWeekTo)
                    val envelopeJson = serializeLiveEnvelope(updated)
                    if (sessionRedirectInProgress.get()) return@launch
                    if (isSplashStillVisible() || !webAppReadyReceived) {
                        pendingPreSplashLiveEnvelope = updated
                        pendingPreSplashLiveEnvelopeJson = envelopeJson
                    } else {
                        pushSerializedEnvelopeToWeb(envelopeJson)
                    }
                }
            }
        }
    }

    private fun guessWebMimeType(cleanPath: String): String {
        val lower = cleanPath.lowercase(Locale.ROOT)
        return when {
            lower.endsWith(".html") || lower.endsWith(".htm") -> "text/html"
            lower.endsWith(".js") || lower.endsWith(".mjs") -> "application/javascript"
            lower.endsWith(".css") -> "text/css"
            lower.endsWith(".svg") -> "image/svg+xml"
            lower.endsWith(".png") -> "image/png"
            lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg"
            lower.endsWith(".webp") -> "image/webp"
            lower.endsWith(".json") -> "application/json"
            lower.endsWith(".woff2") -> "font/woff2"
            lower.endsWith(".woff") -> "font/woff"
            lower.endsWith(".ttf") -> "font/ttf"
            lower.endsWith(".ico") -> "image/x-icon"
            else -> "application/octet-stream"
        }
    }

    private fun openLocalWebAsset(assetRel: String): WebResourceResponse? {
        val noQuery = assetRel.substringBefore('?').substringBefore('#')
        if (noQuery.contains("..") || noQuery.contains("\\")) return null
        val clean = noQuery.trimStart('/').ifEmpty { "index.html" }
        val mime = guessWebMimeType(clean)
        val encoding = if (
            mime.startsWith("text/") ||
            mime == "application/javascript" ||
            mime == "application/json" ||
            mime == "image/svg+xml"
        ) "UTF-8" else null
        val headers = mapOf(
            "Cache-Control" to "no-store, no-cache, must-revalidate",
            "Pragma" to "no-cache",
            "Expires" to "0",
            "Content-Security-Policy" to WEB_ASSET_CSP,
        )

        val otaFile = otaManager.resolveActiveHotUiFile(noQuery)
        if (otaFile != null) {
            val otaStream = runCatching { FileInputStream(otaFile) }.getOrNull()
            if (otaStream != null) {
                return WebResourceResponse(mime, encoding, 200, "OK", headers, otaStream)
            }
        }

        return try {
            val stream = assets.open("www/$clean")
            WebResourceResponse(mime, encoding, 200, "OK", headers, stream)
        } catch (_: Throwable) {
            null
        }
    }

    private fun isSystemNightMode(): Boolean {
        val uiMode = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
        return uiMode == Configuration.UI_MODE_NIGHT_YES
    }

    private fun resolveDarkForTheme(themeMode: String): Boolean = when (themeMode) {
        "dark" -> true
        "light" -> false
        else -> isSystemNightMode()
    }

    private fun pixelSeedColors(seed: String, isDark: Boolean): Triple<Int, Int, Int> {
        return when (seed) {
            "sage" -> if (isDark) {
                Triple(Color.parseColor("#0F1512"), Color.parseColor("#18211C"), Color.parseColor("#9AD7A3"))
            } else {
                Triple(Color.parseColor("#F5FAF5"), Color.parseColor("#E6F2E8"), Color.parseColor("#1F6D39"))
            }
            "terracotta" -> if (isDark) {
                Triple(Color.parseColor("#1A1110"), Color.parseColor("#251916"), Color.parseColor("#FFB4A2"))
            } else {
                Triple(Color.parseColor("#FFF8F6"), Color.parseColor("#FCECE7"), Color.parseColor("#9E3E28"))
            }
            "violet" -> if (isDark) {
                Triple(Color.parseColor("#141219"), Color.parseColor("#201B29"), Color.parseColor("#CFBCFF"))
            } else {
                Triple(Color.parseColor("#FAF7FF"), Color.parseColor("#EFE9FC"), Color.parseColor("#6750A4"))
            }
            else -> if (isDark) {
                Triple(Color.parseColor("#111318"), Color.parseColor("#1B212E"), Color.parseColor("#A8C7FA"))
            } else {
                Triple(Color.parseColor("#F6F8FC"), Color.parseColor("#E6EEF9"), Color.parseColor("#0B57D0"))
            }
        }
    }

    private fun applySplashSystemBars(bgColor: Int) {
        // Clear cached bar signature so removeSplashViews() always restores app bar icons
        lastAppliedBarSignature = ""
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        val lum = (0.299 * Color.red(bgColor) + 0.587 * Color.green(bgColor) + 0.114 * Color.blue(bgColor)) / 255.0
        val lightBg = lum > 0.65
        controller.isAppearanceLightStatusBars = lightBg
        controller.isAppearanceLightNavigationBars = lightBg
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        if (::rootContainer.isInitialized) rootContainer.setBackgroundColor(bgColor)
    }

    inner class EposSplashBridge(private val rawConfigJson: String) {
        @JavascriptInterface
        fun dismiss() {
            runOnUiThread {
                scheduleSmoothSplashDismiss(respectMinDisplay = false)
            }
        }

        @JavascriptInterface
        fun getConfigJson(): String = rawConfigJson
    }

    private fun canMountRemoteWebSplash(cfg: SplashOverlayView.RemoteSplashConfig): Boolean {
        if (cfg.mode != "web") return false
        val entry = cfg.webEntry.trim().trimStart('/')
        if (entry.isEmpty() || entry.contains("..") || entry.contains("\\")) return false
        return otaManager.hasSplashAsset(entry)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun maybeMountRemoteWebSplash(cfg: SplashOverlayView.RemoteSplashConfig) {
        if (!canMountRemoteWebSplash(cfg)) return
        val entry = cfg.webEntry.trim().trimStart('/')
        val wv = runCatching {
            WebView(this).apply {
                layoutParams = FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT,
                )
                setBackgroundColor(Color.TRANSPARENT)
                overScrollMode = WebView.OVER_SCROLL_NEVER
                settings.apply {
                    javaScriptEnabled = true
                    domStorageEnabled = false
                    allowFileAccess = false
                    allowContentAccess = false
                    @Suppress("DEPRECATION")
                    allowFileAccessFromFileURLs = false
                    @Suppress("DEPRECATION")
                    allowUniversalAccessFromFileURLs = false
                    setSupportMultipleWindows(false)
                    cacheMode = WebSettings.LOAD_NO_CACHE
                    mediaPlaybackRequiresUserGesture = false
                }
                addJavascriptInterface(EposSplashBridge(cfg.rawJson), "EposSplash")
                webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                        val u = request?.url ?: return true
                        return !(u.scheme.equals("https", true) && u.host.equals("app.epos.local", true))
                    }

                    override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                        val u = request?.url ?: return null
                        if (u.scheme.equals("https", true) && u.host.equals("app.epos.local", true)) {
                            val rawPath = u.path?.trimStart('/').orEmpty()
                            return openLocalWebAsset(rawPath.ifEmpty { entry })
                        }
                        return null
                    }
                }
                loadUrl("https://app.epos.local/$entry")
            }
        }.getOrNull() ?: return
        splashWebView = wv
        rootContainer.addView(wv)
    }

    private fun schedulePostSplashStartup(delayMs: Long) {
        if (postSplashStartupDone || !::rootContainer.isInitialized) return
        postSplashRunnable?.let { rootContainer.removeCallbacks(it) }
        val r = Runnable {
            postSplashRunnable = null
            if (postSplashStartupDone || isFinishing || isDestroyed) return@Runnable
            postSplashStartupDone = true

            flushPendingPreSplashEnvelopeIfReady()

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                !MarkNotificationHelper.hasPostPermission(this@MainActivity) &&
                RustCore.getStringPref(this@MainActivity, "notifPermRequestedV2", "") != "true"
            ) {
                RustCore.setStringPref(this@MainActivity, "notifPermRequestedV2", "true")
                pushNotificationStateToWeb()
                notifPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            } else {
                pushNotificationStateToWeb()
            }

            if (!initialSyncTriggered && !pendingLiveHotUiReload) {
                initialSyncTriggered = true
                triggerRefreshForCurrentWeek(forceFull = true, includeProgress = true, includeSecondary = true)
            }
            pendingLiveHotUiReload = false

            otaManager.checkOnLaunch()
            CrashReporter.flushPendingOnLaunchAsync(applicationContext)
        }
        postSplashRunnable = r
        rootContainer.postDelayed(r, delayMs.coerceAtLeast(0L))
    }

    private fun waitForWebViewFramesAndDismiss() {
        if (splashDismissed || splashFrameWaitActive || !::rootContainer.isInitialized) return
        splashFrameWaitActive = true
        val anchor: View = if (::webView.isInitialized) webView else rootContainer
        anchor.postOnAnimation {
            if (isFinishing || isDestroyed || splashDismissed) {
                splashFrameWaitActive = false
                return@postOnAnimation
            }
            anchor.postOnAnimation {
                splashFrameWaitActive = false
                if (!isFinishing && !isDestroyed && !splashDismissed) {
                    dismissSplash(immediate = false)
                }
            }
        }
    }

    private fun scheduleSmoothSplashDismiss(respectMinDisplay: Boolean) {
        if (splashDismissed || (splashOverlay == null && splashWebView == null)) return
        if (splashExitScheduled || splashFrameWaitActive) return
        val minMs = if (respectMinDisplay) (activeSplashConfig?.minDisplayMs ?: 1400L) else 0L
        val elapsed = (SystemClock.uptimeMillis() - splashCreatedAtUptimeMs).coerceAtLeast(0L)
        val waitMs = (minMs - elapsed).coerceAtLeast(0L)
        if (waitMs <= 0L) {
            waitForWebViewFramesAndDismiss()
            return
        }
        splashExitScheduled = true
        val r = Runnable {
            splashDismissRunnable = null
            splashExitScheduled = false
            waitForWebViewFramesAndDismiss()
        }
        splashDismissRunnable = r
        rootContainer.postDelayed(r, waitMs)
    }

    private fun cancelSplashSafetyTimeout() {
        splashSafetyTimeoutRunnable?.let {
            if (::rootContainer.isInitialized) rootContainer.removeCallbacks(it)
        }
        splashSafetyTimeoutRunnable = null
    }

    private fun removeSplashViews() {
        cancelSplashSafetyTimeout()
        splashFrameWaitActive = false
        splashLayerWarmActive = false
        splashOverlay?.let { ov ->
            ov.animate().setListener(null)
            ov.animate().cancel()
            ov.stopAnimations()
            ov.releaseHardwareLayer()
            ov.visibility = View.GONE
            if (::rootContainer.isInitialized) {
                rootContainer.removeView(ov)
            }
        }
        splashOverlay = null
        splashWebView?.let { wv ->
            wv.animate().setListener(null)
            wv.animate().cancel()
            wv.visibility = View.GONE
            runCatching {
                wv.stopLoading()
                wv.removeJavascriptInterface("EposSplash")
                wv.webViewClient = WebViewClient()
                (wv.parent as? ViewGroup)?.removeView(wv)
                wv.destroy()
            }
        }
        splashWebView = null
        if (!isFinishing && !isDestroyed) {
            val activeStyle = MarkNotificationHelper.normalizeStyle(RustCore.getStringPref(this, "uiStyle", "pixel"))
            lastAppliedBarSignature = ""
            applySystemBars(activeStyle, "diary")
            if (postSplashStartupDone) {
                flushPendingPreSplashEnvelopeIfReady()
            } else {
                schedulePostSplashStartup(delayMs = 50L)
            }
        }
    }

    private fun dismissSplash(immediate: Boolean = false) {
        if (splashDismissed || (splashOverlay == null && splashWebView == null)) return
        splashDismissed = true
        splashExitScheduled = false
        splashFrameWaitActive = false
        splashDismissRunnable?.let { rootContainer.removeCallbacks(it) }
        splashDismissRunnable = null

        if (immediate) {
            removeSplashViews()
            return
        }
        schedulePostSplashStartup(delayMs = 1800L)

        val dur = (activeSplashConfig?.exit?.durationMs ?: 620L).coerceAtLeast(560L)
        cancelSplashSafetyTimeout()
        val safetyTimeout = Runnable {
            splashSafetyTimeoutRunnable = null
            if (!isFinishing && !isDestroyed && (splashOverlay != null || splashWebView != null)) {
                removeSplashViews()
            }
        }
        splashSafetyTimeoutRunnable = safetyTimeout
        rootContainer.postDelayed(safetyTimeout, dur + 450L)

        // Pre-promote splash view to a cached hardware texture BEFORE alpha drops so weak GPUs
        // never drop the first 150-250ms of the fade rasterizing a full-screen offscreen layer.
        val ov = splashOverlay
        val wv = splashWebView
        ov?.prepareHardwareLayerForExit()
        wv?.setLayerType(View.LAYER_TYPE_HARDWARE, null)

        val startFade = Runnable {
            if (isFinishing || isDestroyed) {
                removeSplashViews()
                return@Runnable
            }
            splashLayerWarmActive = false
            val scaleTo = (activeSplashConfig?.exit?.scaleTo ?: 1.028f).coerceIn(1.0f, 1.04f)
            // Gentle ease-in-out curve avoids the 4.5x initial opacity snap of (0.22, 1, 0.36, 1)
            val interp = PathInterpolator(0.36f, 0f, 0.22f, 1f)
            val targets = listOfNotNull(splashOverlay, splashWebView)
            var pendingEnds = targets.size
            if (pendingEnds == 0) {
                removeSplashViews()
                return@Runnable
            }
            for (v in targets) {
                val handled = AtomicBoolean(false)
                v.animate()
                    .alpha(0f)
                    .scaleX(scaleTo)
                    .scaleY(scaleTo)
                    .setDuration(dur)
                    .setInterpolator(interp)
                    .setListener(object : AnimatorListenerAdapter() {
                        override fun onAnimationEnd(animation: Animator) {
                            if (!handled.compareAndSet(false, true)) return
                            v.animate().setListener(null)
                            pendingEnds--
                            if (pendingEnds <= 0) {
                                removeSplashViews()
                            }
                        }
                    })
                    .start()
            }
        }

        val anchor: View = ov ?: wv ?: rootContainer
        splashLayerWarmActive = true
        anchor.postOnAnimation {
            if (isFinishing || isDestroyed || !splashLayerWarmActive) return@postOnAnimation
            anchor.postOnAnimation {
                if (isFinishing || isDestroyed || !splashLayerWarmActive) return@postOnAnimation
                startFade.run()
            }
        }
    }

    private fun applySystemBars(uiStyle: String, activeTab: String) {
        val normalizedStyle = MarkNotificationHelper.normalizeStyle(uiStyle)
        val themeMode = RustCore.getStringPref(this, "themeMode", "auto")
        val isDark = when (normalizedStyle) {
            "guofeng" -> true
            else -> resolveDarkForTheme(themeMode)
        }
        val pixelSeed = RustCore.getStringPref(this, "pixelSeed", "blue")
        val sig = "$normalizedStyle|$isDark|$pixelSeed"
        if (sig == lastAppliedBarSignature) return
        lastAppliedBarSignature = sig
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        val isLightBars = normalizedStyle == "pixel" && !isDark
        controller.isAppearanceLightStatusBars = isLightBars
        controller.isAppearanceLightNavigationBars = isLightBars
        val (pxBg, _, _) = pixelSeedColors(pixelSeed, isDark)
        val bg = when (normalizedStyle) {
            "guofeng" -> Color.parseColor("#020024")
            else -> pxBg
        }
        if (::rootContainer.isInitialized) rootContainer.setBackgroundColor(bg)
        if (::webView.isInitialized) webView.setBackgroundColor(bg)
    }

    override fun onDestroy() {
        cancelWatchdogAndFallback()
        cancelSplashSafetyTimeout()
        splashDismissRunnable?.let { if (::rootContainer.isInitialized) rootContainer.removeCallbacks(it) }
        splashDismissRunnable = null
        postSplashRunnable?.let { if (::rootContainer.isInitialized) rootContainer.removeCallbacks(it) }
        postSplashRunnable = null
        splashFrameWaitActive = false
        splashLayerWarmActive = false
        splashOverlay?.let { ov ->
            ov.animate().setListener(null)
            ov.animate().cancel()
            ov.stopAnimations()
            ov.releaseHardwareLayer()
            (ov.parent as? ViewGroup)?.removeView(ov)
        }
        splashOverlay = null
        splashWebView?.let { wv ->
            wv.animate().setListener(null)
            wv.animate().cancel()
            runCatching {
                wv.stopLoading()
                wv.removeJavascriptInterface("EposSplash")
                wv.webViewClient = WebViewClient()
                (wv.parent as? ViewGroup)?.removeView(wv)
                wv.destroy()
            }
        }
        splashWebView = null
        if (::otaManager.isInitialized) {
            otaManager.detachListeners(otaStateListener, otaReloadListener)
        }
        scope.cancel()
        if (::webView.isInitialized) {
            runCatching {
                webView.stopLoading()
                webView.removeJavascriptInterface("EposNative")
                webView.webViewClient = WebViewClient()
                (webView.parent as? ViewGroup)?.removeView(webView)
                webView.destroy()
            }
        }
        super.onDestroy()
    }

    inner class EposNativeBridge {
        @JavascriptInterface
        fun getSafeTopDp(): Int = safeTopDp

        @JavascriptInterface
        fun getSafeBottomDp(): Int = safeBottomDp

        @JavascriptInterface
        fun getSavedStyle(): String =
            MarkNotificationHelper.normalizeStyle(RustCore.getStringPref(this@MainActivity, "uiStyle", "pixel"))

        @JavascriptInterface
        fun saveStyle(style: String) {
            val normalized = MarkNotificationHelper.normalizeStyle(style)
            RustCore.setStringPref(this@MainActivity, "uiStyle", normalized)
            CrashReporter.updateCachedMetadata(uiStyle = normalized)
            runOnUiThread {
                syncLauncherIconIfNeeded(normalized, force = true)
                MarkNotificationHelper.applyTaskDescription(this@MainActivity, normalized)
            }
        }

        @JavascriptInterface
        fun getSavedThemeMode(): String = RustCore.getStringPref(this@MainActivity, "themeMode", "auto")

        @JavascriptInterface
        fun saveThemeMode(mode: String) {
            RustCore.setStringPref(this@MainActivity, "themeMode", mode)
            runOnUiThread {
                applySystemBars(
                    RustCore.getStringPref(this@MainActivity, "uiStyle", "pixel"),
                    "profile",
                )
            }
        }

        @JavascriptInterface
        fun getSystemDarkMode(): Boolean = isSystemNightMode()

        @JavascriptInterface
        fun getSavedPixelSeed(): String = RustCore.getStringPref(this@MainActivity, "pixelSeed", "blue")

        @JavascriptInterface
        fun savePixelSeed(seed: String) {
            RustCore.setStringPref(this@MainActivity, "pixelSeed", seed)
            runOnUiThread {
                applySystemBars(
                    RustCore.getStringPref(this@MainActivity, "uiStyle", "pixel"),
                    "profile",
                )
            }
        }

        @JavascriptInterface
        fun isNotificationsEnabled(): Boolean =
            MarkNotificationHelper.isEnabled(this@MainActivity) &&
                MarkNotificationHelper.hasPostPermission(this@MainActivity)

        @JavascriptInterface
        fun getNotificationStateJson(): String = buildNotificationStateJson()

        @JavascriptInterface
        fun requestNotificationPermission() {
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                if (MarkNotificationHelper.hasPostPermission(this@MainActivity)) {
                    wasSystemNotifGranted = true
                    waitingNotifSettings = false
                    MarkNotificationHelper.setEnabled(this@MainActivity, true)
                    pushNotificationStateToWeb()
                    pushWebToast("Уведомления об оценках включены")
                    return@runOnUiThread
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    val askedBefore = RustCore.getStringPref(this@MainActivity, "notifPermRequestedV2", "") == "true"
                    val showRationale = ActivityCompat.shouldShowRequestPermissionRationale(
                        this@MainActivity,
                        Manifest.permission.POST_NOTIFICATIONS,
                    )
                    if (askedBefore && !showRationale) {
                        openAppNotificationSettings()
                    } else {
                        RustCore.setStringPref(this@MainActivity, "notifPermRequestedV2", "true")
                        notifPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                    }
                }
            }
        }

        @JavascriptInterface
        fun setNotificationsEnabled(enabled: Boolean) {
            if (enabled && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                !MarkNotificationHelper.hasPostPermission(this@MainActivity)
            ) {
                requestNotificationPermission()
            } else {
                MarkNotificationHelper.setEnabled(this@MainActivity, enabled)
                if (enabled && MarkNotificationHelper.isAppInForeground) {
                    MarkNotificationHelper.pauseForegroundAlarm(this@MainActivity)
                }
                pushNotificationStateToWeb()
            }
        }

        @JavascriptInterface
        fun consumePendingNotificationTarget(): String = consumePendingNotificationTargetInternal()

        @JavascriptInterface
        fun testMarkNotification() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                !MarkNotificationHelper.hasPostPermission(this@MainActivity)
            ) {
                requestNotificationPermission()
                return
            }
            val activeStyle = MarkNotificationHelper.normalizeStyle(
                RustCore.getStringPref(this@MainActivity, "uiStyle", "pixel"),
            )
            val target = pickTestNotificationTargetFromCache()
            val title = if (target.mark.isNotBlank() && target.subject.isNotBlank()) {
                "ЭПОС · Тест: ${target.mark} по «${target.subject}»"
            } else {
                "ЭПОС · Проверка уведомлений"
            }
            val text = if (target.subject.isNotBlank()) {
                val dateHint = if (target.dateIso.isNotBlank()) " (${target.dateIso})" else ""
                "Нажмите, чтобы открыть пару «${target.subject}»$dateHint в дневнике."
            } else {
                "При выставлении новой оценки сюда придёт мгновенное уведомление."
            }
            MarkNotificationHelper.showMarkNotification(
                context = this@MainActivity,
                title = title,
                text = text,
                styleId = activeStyle,
                targetDateIso = target.dateIso,
                targetScheduleId = target.scheduleId,
                targetLessonId = target.lessonId,
                targetSubject = target.subject,
                targetMark = target.mark,
            )
            pushWebToast("Тестовое уведомление отправлено")
        }

        @JavascriptInterface
        fun onWebAppReady() {
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                val isLiveHotUiReload = liveHotUiReloadPending
                liveHotUiReloadPending = false
                pendingLiveHotUiReload = isLiveHotUiReload
                webAppReadyReceived = true
                cancelWatchdogAndFallback()
                otaManager.notifyWebAppReady()
                CrashReporter.updateCachedMetadata(hotUiVersion = otaManager.getActiveHotUiVersion())

                if (isLiveHotUiReload) {
                    scope.launch(Dispatchers.Default) {
                        if (RustCore.hasCachedLiveData(this@MainActivity)) {
                            val cachedEnvelope = RustCore.getLiveDashboardJson(this@MainActivity)
                            pushSerializedEnvelopeToWeb(cachedEnvelope)
                        }
                    }
                }
                scheduleSmoothSplashDismiss(respectMinDisplay = !isLiveHotUiReload)
                flushPendingPreSplashEnvelopeIfReady()
                pushUpdateStateToWeb(otaManager.getUpdateStateJson())

                val pendingTarget = consumePendingNotificationTargetInternal()
                if (pendingTarget.isNotBlank()) {
                    pushNotificationTargetToWeb(pendingTarget)
                }

                if (isLiveHotUiReload) {
                    schedulePostSplashStartup(delayMs = 200L)
                }
            }
        }

        @JavascriptInterface
        fun getSavedAccent(): String = ""

        @JavascriptInterface
        fun saveAccent(accent: String) {
            // Legacy no-op kept only for backward compatibility with older cached Hot-UI bundles.
        }

        @JavascriptInterface
        fun getSavedScale(): String = RustCore.getStringPref(this@MainActivity, "gradeScale", "five")

        @JavascriptInterface
        fun saveScale(scale: String) {
            RustCore.setStringPref(this@MainActivity, "gradeScale", scale)
        }

        @JavascriptInterface
        fun getInitialBootstrapJson(): String = RustCore.getLiveDashboardJson(this@MainActivity)

        @JavascriptInterface
        fun getUpdateStateJson(): String = otaManager.getUpdateStateJson()

        @JavascriptInterface
        fun checkUpdates() {
            otaManager.checkUpdates()
        }

        @JavascriptInterface
        fun checkUpdatesManual() {
            otaManager.checkUpdatesManual()
        }

        @JavascriptInterface
        fun startApkUpdate() {
            otaManager.startApkUpdate()
        }

        @JavascriptInterface
        fun skipApkUpdate() {
            otaManager.skipApkUpdate()
        }

        @JavascriptInterface
        fun retryApkInstall() {
            otaManager.retryApkInstall()
        }

        @JavascriptInterface
        fun reloadHotUiIfReady(): Boolean {
            if (!otaManager.consumeHotUiPendingReload()) {
                return false
            }
            runOnUiThread {
                triggerLiveHotUiReload()
            }
            return true
        }

        @JavascriptInterface
        fun fetchHomeworkHistory(subjectId: Long, subjectName: String?, anchorDateIso: String?) {
            val cleanName = subjectName?.trim()
                ?.takeUnless { it.equals("undefined", ignoreCase = true) || it.equals("null", ignoreCase = true) }
                .orEmpty()
            val cleanAnchor = anchorDateIso?.trim()
                ?.takeUnless { it.equals("undefined", ignoreCase = true) || it.equals("null", ignoreCase = true) }
                .orEmpty()
            scope.launch {
                val json = runCatching {
                    EposApiClient.fetchSubjectHomeworkHistory(
                        context = this@MainActivity,
                        subjectId = subjectId,
                        subjectName = cleanName,
                        anchorDateIso = cleanAnchor,
                    )
                }.getOrElse {
                    JSONObject().apply {
                        put("ok", false)
                        put("subjectId", subjectId)
                        put("subjectName", cleanName)
                        put("anchorDateIso", cleanAnchor)
                        put("items", JSONArray())
                        put("error", "Нет соединения с ЭПОС")
                    }.toString()
                }
                pushHomeworkHistoryToWeb(json)
            }
        }

        @JavascriptInterface
        fun getAppVersionJson(): String = otaManager.getAppVersionJson()

        @JavascriptInterface
        fun getSplashConfigJson(): String = activeSplashConfig?.rawJson ?: "{}"

        @JavascriptInterface
        fun setActiveWeekRange(weekFrom: String?, weekTo: String?) {
            val f = weekFrom?.trim().orEmpty()
            val t = weekTo?.trim().orEmpty()
            if (f.isNotBlank() && t.isNotBlank()) {
                lastKnownWeekFrom = f
                lastKnownWeekTo = t
            }
        }

        @JavascriptInterface
        fun refreshAllData(weekFrom: String, weekTo: String) {
            fetchAndPushLiveData(weekFrom, weekTo, forceFull = false, includeProgress = true, includeSecondary = true)
        }

        @JavascriptInterface
        fun refreshWeekOnly(weekFrom: String, weekTo: String) {
            fetchAndPushLiveData(weekFrom, weekTo, forceFull = false, includeProgress = false, includeSecondary = false)
        }

        @JavascriptInterface
        fun refreshMarksQuick() {
            runQuickMarksRefresh()
        }

        @JavascriptInterface
        fun refreshTabData(tabId: String?, weekFrom: String?, weekTo: String?) {
            val f = weekFrom?.trim().orEmpty().ifBlank { lastKnownWeekFrom }
            val t = weekTo?.trim().orEmpty().ifBlank { lastKnownWeekTo }
            if (f.isBlank() || t.isBlank()) {
                triggerRefreshForCurrentWeek(forceFull = false, includeProgress = true, includeSecondary = true)
                return
            }
            when (tabId?.trim()?.lowercase(Locale.ROOT)) {
                "marks" -> fetchAndPushLiveData(f, t, forceFull = false, includeProgress = true, includeSecondary = true)
                "attendance" -> fetchAndPushLiveData(f, t, forceFull = false, includeProgress = false, includeSecondary = true)
                "profile" -> fetchAndPushLiveData(f, t, forceFull = false, includeProgress = false, includeSecondary = true)
                else -> fetchAndPushLiveData(f, t, forceFull = false, includeProgress = true, includeSecondary = false)
            }
        }

        @JavascriptInterface
        fun openBackgroundPollSettings() {
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                val exactAllowed = MarkNotificationHelper.canScheduleExactPoll(this@MainActivity)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !exactAllowed) {
                    val opened = runCatching {
                        startActivity(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM).apply {
                            data = Uri.fromParts("package", packageName, null)
                        })
                        true
                    }.getOrDefault(false)
                    if (opened) return@runOnUiThread
                }
                val batteryOpened = runCatching {
                    startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
                    true
                }.getOrDefault(false)
                if (!batteryOpened) {
                    openAppNotificationSettings()
                }
            }
        }

        @JavascriptInterface
        fun selectStudentProfile(studentId: Long, weekFrom: String, weekTo: String) {
            EposApiClient.bumpSessionGeneration()
            liveFetchSeq.incrementAndGet()
            EposApiClient.clearMemoryCaches()
            RustCore.writeWeeksCache(this@MainActivity, "{}")
            RustCore.clearLiveCache(this@MainActivity)
            RustCore.setStringPref(this@MainActivity, "selectedStudentId", studentId.toString())
            runOnUiThread {
                activeLiveFetchJob?.cancel()
                activeLiveFetchJob = null
                activeQuickMarksJob?.cancel()
                activeQuickMarksJob = null
                activeFetchWeekKey = ""
                activeFetchIncludesProgress = false
                activeFetchIncludesSecondary = false
                pendingPreSplashLiveEnvelope = null
                pendingPreSplashLiveEnvelopeJson = null
            }
            fetchAndPushLiveData(weekFrom, weekTo, forceFull = true, includeProgress = true, includeSecondary = true)
        }

        @JavascriptInterface
        fun setHomeworkReady(studentHwId: Long, ready: Boolean, weekFrom: String, weekTo: String) {
            scope.launch {
                val ok = runCatching {
                    EposApiClient.setHomeworkReady(this@MainActivity, studentHwId, ready)
                }.getOrDefault(false)
                if (!ok) {
                    pushWebToast("Не удалось обновить статус задания")
                }
                fetchAndPushLiveData(weekFrom, weekTo)
            }
        }

        @JavascriptInterface
        fun postHomeworkComment(homeworkEntryId: Long, comment: String, weekFrom: String, weekTo: String) {
            scope.launch {
                val (ok, msg) = runCatching {
                    EposApiClient.postHomeworkComment(this@MainActivity, homeworkEntryId, comment)
                }.getOrElse { false to "Не удалось отправить комментарий" }
                pushWebToast(msg.ifBlank { if (ok) "Комментарий добавлен" else "Не удалось отправить комментарий" })
                if (ok) {
                    fetchAndPushLiveData(weekFrom, weekTo)
                }
            }
        }

        @JavascriptInterface
        fun pickHomeworkDrafts(
            targetKey: String?,
            studentHwId: Long,
            homeworkEntryId: Long,
            homeworkId: Long,
            existingIdsJson: String?,
            alreadyStagedCount: Int,
        ) {
            val cleanTargetKey = targetKey?.trim().orEmpty().ifBlank {
                when {
                    studentHwId > 0L -> "id:$studentHwId"
                    homeworkEntryId > 0L -> "he:$homeworkEntryId"
                    homeworkId > 0L -> "hw:$homeworkId"
                    else -> "draft:${System.currentTimeMillis()}"
                }
            }
            val existingIds = parsePositiveIntIdsJson(existingIdsJson)
            val cleanStagedCount = alreadyStagedCount.coerceAtLeast(0)
            val remainingSlots = MAX_HW_ATTACHMENTS - existingIds.size - cleanStagedCount
            if (remainingSlots <= 0) {
                pushWebToast("Можно прикрепить максимум 10 файлов к заданию")
                return
            }

            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                pendingHomeworkPick = PendingHomeworkPick(
                    targetKey = cleanTargetKey,
                    studentHwId = studentHwId,
                    homeworkEntryId = homeworkEntryId,
                    homeworkId = homeworkId,
                    existingIds = existingIds,
                    alreadyStagedCount = cleanStagedCount,
                )
                runCatching {
                    filePickerLauncher.launch(arrayOf("*/*"))
                }.onFailure {
                    pendingHomeworkPick = null
                    pushWebToast("Не удалось открыть выбор файла")
                }
            }
        }

        @JavascriptInterface
        fun pickHomeworkAttachment(
            studentHwId: Long,
            homeworkEntryId: Long,
            homeworkId: Long,
            existingIdsJson: String?,
            existingComment: String?,
            weekFrom: String?,
            weekTo: String?,
        ) {
            val targetKey = when {
                studentHwId > 0L -> "id:$studentHwId"
                homeworkEntryId > 0L -> "he:$homeworkEntryId"
                homeworkId > 0L -> "hw:$homeworkId"
                else -> "legacy:${System.currentTimeMillis()}"
            }
            pickHomeworkDrafts(
                targetKey = targetKey,
                studentHwId = studentHwId,
                homeworkEntryId = homeworkEntryId,
                homeworkId = homeworkId,
                existingIdsJson = existingIdsJson,
                alreadyStagedCount = 0,
            )
        }

        @JavascriptInterface
        fun discardHomeworkDraft(draftId: String?) {
            val rawId = draftId?.trim().orEmpty()
            if (rawId.isBlank()) return
            if (inFlightDraftIds.contains(rawId)) {
                pendingDiscardDraftIds.add(rawId)
                return
            }
            val removed = stagedHomeworkDrafts.remove(rawId)
            val safeId = sanitizeDraftIdForFile(rawId)
            scope.launch(Dispatchers.IO) {
                if (inFlightDraftIds.contains(rawId)) {
                    pendingDiscardDraftIds.add(rawId)
                    return@launch
                }
                runCatching { removed?.file?.delete() }
                if (safeId.isNotBlank()) {
                    val fileOnDisk = File(File(cacheDir, HW_DRAFTS_DIR), "$safeId.bin")
                    if (fileOnDisk.isFile) {
                        runCatching { fileOnDisk.delete() }
                    }
                }
            }
        }

        @JavascriptInterface
        fun submitHomeworkDrafts(
            targetKey: String?,
            studentHwId: Long,
            homeworkEntryId: Long,
            homeworkId: Long,
            existingIdsJson: String?,
            answerComment: String?,
            draftIdsJson: String?,
            weekFrom: String?,
            weekTo: String?,
        ) {
            val cleanTargetKey = targetKey?.trim().orEmpty().ifBlank {
                when {
                    studentHwId > 0L -> "id:$studentHwId"
                    homeworkEntryId > 0L -> "he:$homeworkEntryId"
                    homeworkId > 0L -> "hw:$homeworkId"
                    else -> "draft:${System.currentTimeMillis()}"
                }
            }

            val existingIds = parsePositiveIntIdsJson(existingIdsJson)
            val draftIds = parseDraftIdsJson(draftIdsJson)
            val cleanComment = answerComment.orEmpty()
            val cleanWeekFrom = weekFrom?.trim().orEmpty()
            val cleanWeekTo = weekTo?.trim().orEmpty()

            scope.launch {
                if (!activeHomeworkUploads.add(cleanTargetKey)) {
                    return@launch
                }
                val markedInFlight = mutableListOf<String>()
                try {
                    if (draftIds.isEmpty()) {
                        val msg = "Выберите хотя бы один файл для отправки"
                        pushHomeworkUploadProgressToWeb(cleanTargetKey, "error", 0, 0, "", msg)
                        pushWebToast(msg)
                        return@launch
                    }

                    for (id in draftIds) {
                        if (inFlightDraftIds.add(id)) {
                            markedInFlight.add(id)
                        }
                    }

                    val (resolvedDrafts, missingName) = withContext(Dispatchers.IO) {
                        val list = mutableListOf<Pair<String, HomeworkDraftFile>>()
                        var missing = ""
                        for (id in draftIds) {
                            val staged = stagedHomeworkDrafts[id]
                            if (staged == null || !staged.file.isFile || staged.file.length() <= 0L) {
                                missing = staged?.name.orEmpty()
                                break
                            }
                            list.add(
                                id to HomeworkDraftFile(
                                    file = staged.file,
                                    fileName = staged.name,
                                    mimeType = staged.mime,
                                )
                            )
                        }
                        list to missing
                    }

                    if (resolvedDrafts.size != draftIds.size) {
                        val msg = if (missingName.isNotBlank()) {
                            "Файл «$missingName» недоступен. Выберите его заново."
                        } else {
                            "Один из выбранных файлов недоступен. Выберите его заново."
                        }
                        pushHomeworkUploadProgressToWeb(cleanTargetKey, "error", 0, draftIds.size, missingName, msg)
                        pushWebToast(msg)
                        return@launch
                    }

                    val filesToUpload = resolvedDrafts.map { it.second }
                    val totalCount = filesToUpload.size
                    var lastStep = 1
                    var lastFileName = filesToUpload.first().fileName

                    pushHomeworkUploadProgressToWeb(
                        targetKey = cleanTargetKey,
                        state = "uploading",
                        uploadedCount = 1,
                        totalCount = totalCount,
                        currentFileName = lastFileName,
                        message = "Загрузка 1/$totalCount...",
                    )

                    val (ok, msg) = EposApiClient.uploadHomeworkAttachments(
                        context = this@MainActivity,
                        studentHomeworkId = studentHwId,
                        homeworkEntryId = homeworkEntryId,
                        homeworkId = homeworkId,
                        existingAttachmentIds = existingIds,
                        answerComment = cleanComment,
                        files = filesToUpload,
                        onProgress = { uploadedCount, total, fileName ->
                            lastStep = uploadedCount
                            lastFileName = fileName
                            pushHomeworkUploadProgressToWeb(
                                targetKey = cleanTargetKey,
                                state = "uploading",
                                uploadedCount = uploadedCount,
                                totalCount = total,
                                currentFileName = fileName,
                                message = "Загрузка $uploadedCount/$total...",
                            )
                        },
                    )

                    if (ok) {
                        withContext(Dispatchers.IO) {
                            for ((draftId, draftFile) in resolvedDrafts) {
                                stagedHomeworkDrafts.remove(draftId)
                                pendingDiscardDraftIds.remove(draftId)
                                runCatching { draftFile.file.delete() }
                            }
                        }
                        pushHomeworkUploadProgressToWeb(
                            targetKey = cleanTargetKey,
                            state = "done",
                            uploadedCount = totalCount,
                            totalCount = totalCount,
                            currentFileName = "",
                            message = msg,
                        )
                        pushWebToast(msg)
                        if (cleanWeekFrom.isNotBlank() && cleanWeekTo.isNotBlank()) {
                            fetchAndPushLiveData(cleanWeekFrom, cleanWeekTo)
                        } else {
                            triggerRefreshForCurrentWeek()
                        }
                    } else {
                        pushHomeworkUploadProgressToWeb(
                            targetKey = cleanTargetKey,
                            state = "error",
                            uploadedCount = lastStep,
                            totalCount = totalCount,
                            currentFileName = lastFileName,
                            message = msg,
                        )
                        pushWebToast(msg)
                    }
                } finally {
                    val deferredToDelete = mutableListOf<Pair<String, File?>>()
                    for (id in markedInFlight) {
                        inFlightDraftIds.remove(id)
                        if (pendingDiscardDraftIds.remove(id)) {
                            deferredToDelete.add(id to stagedHomeworkDrafts.remove(id)?.file)
                        }
                    }
                    activeHomeworkUploads.remove(cleanTargetKey)
                    if (deferredToDelete.isNotEmpty()) {
                        scope.launch(Dispatchers.IO) {
                            for ((id, file) in deferredToDelete) {
                                runCatching { file?.delete() }
                                val safeId = sanitizeDraftIdForFile(id)
                                if (safeId.isNotBlank()) {
                                    val fileOnDisk = File(File(cacheDir, HW_DRAFTS_DIR), "$safeId.bin")
                                    if (fileOnDisk.isFile) runCatching { fileOnDisk.delete() }
                                }
                            }
                        }
                    }
                }
            }
        }

        @JavascriptInterface
        fun downloadAttachment(url: String?, fileName: String?) {
            val rawUrl = url?.trim().orEmpty()
            val suggested = fileName?.trim().orEmpty()
            if (rawUrl.isBlank()) {
                pushWebToast("Ссылка на файл отсутствует")
                return
            }
            val displayTarget = suggested.ifBlank {
                rawUrl.substringBefore('?').substringBefore('#').substringAfterLast('/').ifBlank { "файл" }
            }
            scope.launch {
                pushWebToast("Загрузка «$displayTarget»...")
                val res = EposApiClient.downloadAuthenticatedFile(this@MainActivity, rawUrl, suggested)
                if (!res.success || res.localFile == null || !res.localFile.isFile) {
                    pushWebToast(res.message.ifBlank { "Не удалось скачать файл" })
                    return@launch
                }
                if (res.savedToPublic) {
                    pushWebToast("Файл сохранён в Загрузки/EPOS")
                } else {
                    pushWebToast("Файл загружен: «${res.fileName.ifBlank { displayTarget }}»")
                }
                openDownloadedLocalFile(res.localFile, res.mimeType, res.fileName, res.savedToPublic)
            }
        }

        @JavascriptInterface
        fun signAwareJournal(weekFrom: String, weekTo: String, studentId: Long) {
            scope.launch {
                val ok = runCatching {
                    EposApiClient.postAwareJournal(this@MainActivity, weekFrom, weekTo, studentId)
                }.getOrDefault(false)
                if (!ok) {
                    pushWebToast("Не удалось подписать дневник")
                }
                fetchAndPushLiveData(weekFrom, weekTo)
            }
        }

        @JavascriptInterface
        fun createAbsenceNotification(dateIso: String, studentId: Long, reasonId: Int, description: String, weekFrom: String, weekTo: String) {
            scope.launch {
                val ok = runCatching {
                    EposApiClient.createAbsenceNotification(this@MainActivity, dateIso, studentId, reasonId, description)
                }.getOrDefault(false)
                if (ok) {
                    EposApiClient.resetSecondaryFetchCooldown()
                    fetchAndPushLiveData(weekFrom, weekTo, includeSecondary = true)
                } else {
                    pushWebToast("Не удалось отправить уведомление об отсутствии")
                }
            }
        }

        @JavascriptInterface
        fun deleteAbsenceNotification(notifId: Long, weekFrom: String, weekTo: String) {
            scope.launch {
                val ok = runCatching {
                    EposApiClient.deleteAbsenceNotification(this@MainActivity, notifId)
                }.getOrDefault(false)
                if (ok) {
                    EposApiClient.resetSecondaryFetchCooldown()
                    fetchAndPushLiveData(weekFrom, weekTo, includeSecondary = true)
                } else {
                    pushWebToast("Не удалось удалить уведомление об отсутствии")
                }
            }
        }

        @JavascriptInterface
        fun openUrl(url: String?) {
            val raw = url?.trim().orEmpty()
            if (raw.isBlank()) return
            if (looksLikeEposAttachmentUrl(raw)) {
                downloadAttachment(raw, "")
                return
            }
            val targetUrl = if (raw.startsWith("/") && !raw.startsWith("//")) {
                EposApiClient.EDU_EPOS_BASE + raw
            } else {
                raw
            }
            val parsed = runCatching { Uri.parse(targetUrl) }.getOrNull() ?: return
            val scheme = parsed.scheme?.lowercase(Locale.ROOT).orEmpty()
            if (scheme !in setOf("https", "mailto", "tel")) return
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                runCatching {
                    val intent = Intent(Intent.ACTION_VIEW, parsed).apply {
                        if (scheme == "https") {
                            addCategory(Intent.CATEGORY_BROWSABLE)
                        }
                    }
                    startActivity(intent)
                }
            }
        }

        private fun looksLikeEposAttachmentUrl(rawUrl: String): Boolean {
            val trimmed = rawUrl.trim()
            if (trimmed.isBlank()) return false
            val isEposOrigin = trimmed.startsWith(EposApiClient.EDU_EPOS_BASE, ignoreCase = true) ||
                (trimmed.startsWith("/") && !trimmed.startsWith("//"))
            if (!isEposOrigin) return false

            val pathLower = trimmed.substringBefore('?').substringBefore('#').lowercase(Locale.ROOT)
            val pathMarkers = listOf("/attachments", "/storage/", "/system/", "/uploads/", "/active_storage")
            if (pathMarkers.any { pathLower.contains(it) }) return true

            val fileExts = listOf(
                ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx",
                ".zip", ".rar", ".7z", ".txt", ".jpg", ".jpeg", ".png", ".webp", ".mp3", ".mp4",
            )
            return fileExts.any { pathLower.endsWith(it) }
        }

        private fun openDownloadedLocalFile(
            localFile: File,
            mimeType: String,
            displayName: String,
            savedToPublic: Boolean,
        ) {
            val cleanMime = mimeType.substringBefore(';').trim().lowercase(Locale.ROOT)
            val lowerFile = localFile.name.lowercase(Locale.ROOT)
            val lowerDisplay = displayName.trim().lowercase(Locale.ROOT)
            if (cleanMime == "application/vnd.android.package-archive" ||
                lowerFile.endsWith(".apk") ||
                lowerDisplay.endsWith(".apk")
            ) {
                pushWebToast("Установка APK из вложений заблокирована из соображений безопасности")
                return
            }
            runCatching {
                val uri = FileProvider.getUriForFile(
                    this@MainActivity,
                    "${packageName}.fileprovider",
                    localFile,
                )
                val viewIntent = Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(uri, mimeType.ifBlank { "*/*" })
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                startActivity(viewIntent)
            }.onFailure {
                val shownName = displayName.ifBlank { localFile.name }
                val msg = if (savedToPublic) {
                    "Файл сохранён в Загрузки/EPOS (нет приложения для открытия «$shownName»)"
                } else {
                    "Нет приложения для открытия «$shownName»"
                }
                pushWebToast(msg)
            }
        }

        @JavascriptInterface
        fun openLogin() {
            runOnUiThread {
                authLauncher.launch(Intent(this@MainActivity, LoginActivity::class.java))
            }
        }

        @JavascriptInterface
        fun logout() {
            performLogoutAndRedirectToLogin(expiredNotice = null)
        }

        @JavascriptInterface
        fun calcWeightedAvg(valuesJson: String, weightsJson: String): Double {
            val v = RustCore.parseDoubleArrayJson(valuesJson)
            val w = RustCore.parseDoubleArrayJson(weightsJson)
            return runCatching { RustCore.nativeCalcWeightedAvg(v, w) }.getOrDefault(-1.0)
        }

        @JavascriptInterface
        fun howManyFivesNeeded(valuesJson: String, weightsJson: String, target: Double): Int {
            val v = RustCore.parseDoubleArrayJson(valuesJson)
            val w = RustCore.parseDoubleArrayJson(weightsJson)
            return runCatching { RustCore.nativeHowManyFivesNeeded(v, w, target) }.getOrDefault(0)
        }

        @JavascriptInterface
        fun getSafeAreaJson(): String {
            return JSONObject().apply {
                put("top", safeTopDp)
                put("bottom", safeBottomDp)
            }.toString()
        }

        @JavascriptInterface
        fun setSystemBarStyle(uiStyle: String, activeTab: String, _unusedThemeColor: String) {
            runOnUiThread {
                // Keep splash system bars intact while the cold-launch splash is still visible
                if (!splashDismissed && (splashOverlay != null || splashWebView != null)) return@runOnUiThread
                applySystemBars(uiStyle, activeTab)
            }
        }

        @JavascriptInterface
        fun getDeviceDiagnosticsJson(): String =
            CrashReporter.buildDeviceInfoJson(this@MainActivity).toString()

        @JavascriptInterface
        fun submitBugReport(payloadJson: String?) {
            val raw = payloadJson.orEmpty()
            scope.launch {
                val resultJson = runCatching {
                    CrashReporter.sendManualReport(this@MainActivity, raw)
                }.getOrElse {
                    JSONObject().apply {
                        put("ok", false)
                        put("reportId", "")
                        put("message", "Не удалось отправить отчёт")
                    }
                }.toString()
                pushBugReportResultToWeb(resultJson)
            }
        }

        @JavascriptInterface
        fun reportClientError(payloadJson: String?) {
            CrashReporter.sendJsErrorReportAsync(this@MainActivity, payloadJson.orEmpty())
        }
    }
}
