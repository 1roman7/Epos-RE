package ru.epos.fast

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import okhttp3.CacheControl
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.TimeUnit
import java.util.zip.ZipInputStream

class OtaUpdateManager private constructor(appContext: Context) {

    companion object {
        private const val OTA_SP_NAME = "epos_ota_prefs"
        private const val KEY_BOOT_ATTEMPT = "boot_attempt"
        private const val KEY_BOOT_ATTEMPT_COUNT = "boot_attempt_count"
        private const val KEY_BAD_HOT_UI_VER = "bad_hot_ui_version"
        private const val DIR_ACTIVE = "ui_ota_active"
        private const val DIR_PREV = "ui_ota_prev"
        private const val DIR_OTA_APKS = "ota"
        private const val FILE_VERSION_MARKER = "version.txt"
        private const val FILE_MAX_APP_MARKER = "max_app_code.txt"
        private const val MANIFEST_REFRESH_INTERVAL_MS = 5 * 60 * 1000L

        @Volatile
        private var instance: OtaUpdateManager? = null

        fun getInstance(context: Context): OtaUpdateManager {
            return instance ?: synchronized(this) {
                instance ?: OtaUpdateManager(context.applicationContext).also { instance = it }
            }
        }
    }

    private val context: Context = appContext.applicationContext
    private val otaScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val manifestMutex = Mutex()
    private val hotUiMutex = Mutex()
    private val apkMutex = Mutex()
    private val stateLock = Any()

    private enum class HotUiSyncOutcome {
        APPLIED,
        ALREADY_CURRENT,
        FAILED,
    }

    private val userAgent: String = "Epos-RE/${BuildConfig.VERSION_NAME}"

    private val manifestClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(6, TimeUnit.SECONDS)
            .readTimeout(10, TimeUnit.SECONDS)
            .writeTimeout(10, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .build()
    }

    private fun configuredManifestUrl(): String =
        BuildConfig.OTA_MANIFEST_URL.trim().takeIf { it.startsWith("https://", ignoreCase = true) }.orEmpty()

    private fun logicalBaseUrlFor(manifestUrl: String): String =
        manifestUrl.substringBefore('?').substringBefore('#').substringBeforeLast('/').trimEnd('/')

    private fun githubApiReleaseUrl(): String {
        val repo = BuildConfig.GITHUB_RELEASES_REPO.trim().trim('/')
        if (repo.isEmpty() || !repo.contains('/')) return ""
        val endpoint = if (BuildConfig.OTA_CHANNEL.equals("beta", ignoreCase = true)) {
            "releases/tags/beta"
        } else {
            "releases/latest"
        }
        return "https://api.github.com/repos/$repo/$endpoint"
    }

    private fun fetchManifestJson(
        url: String,
        isManual: Boolean,
        accept: String = "application/json",
    ): JSONObject? {
        if (!url.startsWith("https://", ignoreCase = true)) return null
        return runCatching {
            val reqBuilder = Request.Builder()
                .url(url)
                .get()
                .header("Accept", accept)
                .header("User-Agent", userAgent)
            if (isManual) {
                reqBuilder
                    .cacheControl(CacheControl.FORCE_NETWORK)
                    .header("Cache-Control", "no-cache")
                    .header("Pragma", "no-cache")
            }
            manifestClient.newCall(reqBuilder.build()).execute().use { resp ->
                if (!resp.isSuccessful) return@use null
                val body = resp.body?.string().orEmpty()
                if (body.isBlank()) return@use null
                JSONObject(body)
            }
        }.getOrNull()
    }

    private fun fetchManifestViaGithubApiFallback(isManual: Boolean): Pair<JSONObject, String>? {
        val apiUrl = githubApiReleaseUrl()
        if (apiUrl.isEmpty()) return null
        val releaseJson = fetchManifestJson(
            url = apiUrl,
            isManual = isManual,
            accept = "application/vnd.github+json",
        ) ?: return null
        val assets = releaseJson.optJSONArray("assets") ?: return null
        for (i in 0 until assets.length()) {
            val asset = assets.optJSONObject(i) ?: continue
            val name = asset.optString("name", "")
            if (!name.equals("manifest.json", ignoreCase = true)) continue
            val downloadUrl = asset.optString("browser_download_url", "").trim()
            if (!downloadUrl.startsWith("https://", ignoreCase = true)) continue
            val manifestJson = fetchManifestJson(
                url = downloadUrl,
                isManual = isManual,
                accept = "application/json",
            ) ?: continue
            return manifestJson to logicalBaseUrlFor(downloadUrl)
        }
        return null
    }

    private val downloadClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(45, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .build()
    }

    @Volatile
    private var stateListener: ((String) -> Unit)? = null

    @Volatile
    private var hotUiAppliedListener: ((Int) -> Unit)? = null

    @Volatile
    private var checking = false

    @Volatile
    private var pendingManualChecks = 0

    @Volatile
    private var manualCheckSeq = 0

    @Volatile
    private var lastCheckStatus = "idle"

    @Volatile
    private var manualFeedback = ""

    @Volatile
    private var hasCheckedOnLaunch = false

    @Volatile
    private var lastManifestCheckAtMs = 0L

    @Volatile
    private var usingHotUiThisBoot = false

    @Volatile
    private var hotUiPendingReload = false

    @Volatile
    private var hotUiPendingNextBoot = false

    @Volatile
    private var hotUiUpdateAvailable = false

    @Volatile
    private var hotUiLatestVersion = BuildConfig.BUNDLED_HOT_UI_VERSION

    @Volatile
    private var apkUpdateAvailable = false

    @Volatile
    private var dismissedThisLaunch = false

    @Volatile
    private var latestVersionCode = BuildConfig.VERSION_CODE

    @Volatile
    private var latestVersionName = BuildConfig.VERSION_NAME

    @Volatile
    private var apkUrl = ""

    @Volatile
    private var apkSha256 = ""

    @Volatile
    private var sizeBytes = 0L

    @Volatile
    private var changelogItems: List<String> = emptyList()

    @Volatile
    private var downloadState = "idle"

    @Volatile
    private var progress = 0

    @Volatile
    private var errorMessage = ""

    @Volatile
    private var pendingInstallApk: File? = null

    private fun otaPrefs() =
        context.getSharedPreferences(OTA_SP_NAME, Context.MODE_PRIVATE)

    fun setStateListener(listener: ((String) -> Unit)?) {
        stateListener = listener
    }

    fun setHotUiAppliedListener(listener: ((Int) -> Unit)?) {
        hotUiAppliedListener = listener
    }

    private fun emitState() {
        val listener = stateListener ?: return
        val json = getUpdateStateJson()
        runCatching { listener.invoke(json) }
    }

    private fun notifyHotUiApplied(bundleVersion: Int) {
        val listener = hotUiAppliedListener ?: return
        runCatching { listener.invoke(bundleVersion) }
    }

    fun getAppVersionJson(): String {
        return JSONObject().apply {
            put("versionCode", BuildConfig.VERSION_CODE)
            put("versionName", BuildConfig.VERSION_NAME)
            put("bundledHotUiVersion", BuildConfig.BUNDLED_HOT_UI_VERSION)
            put("activeHotUiVersion", getActiveHotUiVersion())
        }.toString()
    }

    fun getUpdateStateJson(): String = synchronized(stateLock) {
        val arr = JSONArray()
        changelogItems.forEach { arr.put(it) }
        JSONObject().apply {
            put("checking", checking)
            put("currentVersionCode", BuildConfig.VERSION_CODE)
            put("currentVersionName", BuildConfig.VERSION_NAME)
            put("activeHotUiVersion", getActiveHotUiVersion())
            put("hotUiUpdateAvailable", hotUiUpdateAvailable)
            put("hotUiLatestVersion", hotUiLatestVersion)
            put("hotUiPendingReload", hotUiPendingReload)
            put("apkUpdateAvailable", apkUpdateAvailable)
            put("dismissedThisLaunch", dismissedThisLaunch)
            put("latestVersionCode", latestVersionCode)
            put("latestVersionName", latestVersionName)
            put("apkUrl", apkUrl)
            put("apkSha256", apkSha256)
            put("sizeBytes", sizeBytes)
            put("changelog", arr)
            put("downloadState", downloadState)
            put("progress", progress)
            put("errorMessage", errorMessage)
            put("manualCheckSeq", manualCheckSeq)
            put("lastCheckStatus", lastCheckStatus)
            put("manualFeedback", manualFeedback)
        }.toString()
    }

    fun getActiveHotUiVersion(): Int {
        if (!hasValidActiveHotUiDir()) {
            return BuildConfig.BUNDLED_HOT_UI_VERSION
        }
        val markerFile = File(File(context.filesDir, DIR_ACTIVE), FILE_VERSION_MARKER)
        val diskVer = runCatching { markerFile.readText().trim().toInt() }.getOrDefault(0)
        return maxOf(BuildConfig.BUNDLED_HOT_UI_VERSION, diskVer)
    }

    private fun readActiveDiskVersion(): Int {
        val markerFile = File(File(context.filesDir, DIR_ACTIVE), FILE_VERSION_MARKER)
        if (!markerFile.isFile) return 0
        return runCatching { markerFile.readText().trim().toInt() }.getOrDefault(0)
    }

    private fun hasValidActiveHotUiDir(): Boolean {
        val activeDir = File(context.filesDir, DIR_ACTIVE)
        val indexFile = File(activeDir, "index.html")
        val markerFile = File(activeDir, FILE_VERSION_MARKER)
        if (!indexFile.isFile || !markerFile.isFile) return false
        val diskVer = runCatching { markerFile.readText().trim().toInt() }.getOrDefault(0)
        if (diskVer <= BuildConfig.BUNDLED_HOT_UI_VERSION) return false
        val maxAppFile = File(activeDir, FILE_MAX_APP_MARKER)
        if (maxAppFile.isFile) {
            val maxAppCode = runCatching { maxAppFile.readText().trim().toInt() }.getOrDefault(Int.MAX_VALUE)
            if (BuildConfig.VERSION_CODE > maxAppCode) return false
        }
        return true
    }

    /**
     * Must run before WebView loads index.html.
     * Returns true if loading from filesDir/ui_ota_active/ (arming boot_attempt watchdog).
     */
    fun prepareWebBoot(): Boolean {
        val activeDir = File(context.filesDir, DIR_ACTIVE)
        if (activeDir.exists() && !hasValidActiveHotUiDir()) {
            runCatching { activeDir.deleteRecursively() }
        }

        val sp = otaPrefs()
        val prevAttempt = sp.getBoolean(KEY_BOOT_ATTEMPT, false)
        val prevCount = sp.getInt(KEY_BOOT_ATTEMPT_COUNT, 0)
        if (prevAttempt && prevCount >= 2 && hasValidActiveHotUiDir()) {
            rollbackHotUi()
            return false
        }

        return if (hasValidActiveHotUiDir()) {
            usingHotUiThisBoot = true
            sp.edit()
                .putBoolean(KEY_BOOT_ATTEMPT, true)
                .putInt(KEY_BOOT_ATTEMPT_COUNT, prevCount + 1)
                .apply()
            true
        } else {
            usingHotUiThisBoot = false
            sp.edit()
                .putBoolean(KEY_BOOT_ATTEMPT, false)
                .putInt(KEY_BOOT_ATTEMPT_COUNT, 0)
                .apply()
            false
        }
    }

    fun isUsingHotUiThisBoot(): Boolean = usingHotUiThisBoot

    fun notifyWebAppReady() {
        otaPrefs().edit()
            .putBoolean(KEY_BOOT_ATTEMPT, false)
            .putInt(KEY_BOOT_ATTEMPT_COUNT, 0)
            .apply()
    }

    fun rollbackHotUi() {
        val badVer = readActiveDiskVersion()
        val spEdit = otaPrefs().edit()
            .putBoolean(KEY_BOOT_ATTEMPT, false)
            .putInt(KEY_BOOT_ATTEMPT_COUNT, 0)
        if (badVer > BuildConfig.BUNDLED_HOT_UI_VERSION) {
            spEdit.putInt(KEY_BAD_HOT_UI_VER, badVer)
        }
        spEdit.apply()

        runCatching { File(context.filesDir, DIR_ACTIVE).deleteRecursively() }
        synchronized(stateLock) {
            usingHotUiThisBoot = false
            hotUiPendingReload = false
            hotUiPendingNextBoot = false
        }
        emitState()
    }

    fun resolveActiveHotUiFile(relPath: String): File? {
        if (!usingHotUiThisBoot || !hasValidActiveHotUiDir()) return null
        val noQuery = relPath.substringBefore('?').substringBefore('#')
        val clean = noQuery.trimStart('/').ifEmpty { "index.html" }
        if (clean.contains("..")) return null
        val activeDir = File(context.filesDir, DIR_ACTIVE)
        return runCatching {
            val activePrefix = activeDir.canonicalPath + File.separator
            val candidate = File(activeDir, clean)
            val candidateCanonical = candidate.canonicalPath
            if (!candidateCanonical.startsWith(activePrefix)) return null
            if (candidate.isFile && candidate.canRead()) candidate else null
        }.getOrNull()
    }

    /**
     * Reads a splash config/media asset from the active remote Hot-UI bundle first,
     * falling back safely to the APK's bundled assets/www/ copy.
     */
    fun openSplashAssetBytes(relPath: String): ByteArray? {
        val noQuery = relPath.substringBefore('?').substringBefore('#')
        val clean = noQuery.trimStart('/')
        if (clean.isEmpty() || clean.contains("..") || clean.contains("\\")) return null
        val otaFile = resolveActiveHotUiFile(clean)
        if (otaFile != null) {
            val bytes = runCatching { otaFile.readBytes() }.getOrNull()
            if (bytes != null && bytes.isNotEmpty()) return bytes
        }
        return runCatching {
            context.assets.open("www/$clean").use { it.readBytes() }
        }.getOrNull()
    }

    fun hasSplashAsset(relPath: String): Boolean {
        val noQuery = relPath.substringBefore('?').substringBefore('#')
        val clean = noQuery.trimStart('/')
        if (clean.isEmpty() || clean.contains("..") || clean.contains("\\")) return false
        if (resolveActiveHotUiFile(clean) != null) return true
        return runCatching {
            context.assets.open("www/$clean").use { true }
        }.getOrDefault(false)
    }

    fun consumeHotUiPendingReload(): Boolean {
        synchronized(stateLock) {
            if (!hasValidActiveHotUiDir()) {
                hotUiPendingReload = false
                hotUiPendingNextBoot = false
                return false
            }
            usingHotUiThisBoot = true
            hotUiPendingNextBoot = false
            hotUiPendingReload = false
        }
        otaPrefs().edit()
            .putBoolean(KEY_BOOT_ATTEMPT, false)
            .putInt(KEY_BOOT_ATTEMPT_COUNT, 0)
            .apply()
        emitState()
        return true
    }

    fun checkOnLaunch() {
        if (hasCheckedOnLaunch) return
        hasCheckedOnLaunch = true
        otaScope.launch {
            fetchManifestInternal(isManual = false)
        }
    }

    fun checkUpdates() {
        hasCheckedOnLaunch = true
        otaScope.launch {
            fetchManifestInternal(isManual = false)
        }
    }

    fun checkUpdatesManual() {
        hasCheckedOnLaunch = true
        synchronized(stateLock) {
            pendingManualChecks++
            manualCheckSeq++
            checking = true
            lastCheckStatus = "checking"
            manualFeedback = ""
        }
        emitState()
        otaScope.launch {
            fetchManifestInternal(isManual = true)
        }
    }

    fun onAppResumed() {
        val pending = pendingInstallApk
        val isPermState = downloadState == "permission_required"
        if (isPermState && (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || context.packageManager.canRequestPackageInstalls())) {
            val targetFile = pending ?: File(File(context.filesDir, DIR_OTA_APKS), "epos-update-$latestVersionCode.apk")
            if (targetFile.isFile && targetFile.length() > 0L) {
                launchApkInstaller(targetFile)
                return
            }
        }

        val now = System.currentTimeMillis()
        val activeTransfer = downloadState == "downloading" || downloadState == "verifying"
        if (hasCheckedOnLaunch && !activeTransfer && now - lastManifestCheckAtMs > MANIFEST_REFRESH_INTERVAL_MS) {
            otaScope.launch {
                fetchManifestInternal(isManual = false)
            }
        }
    }

    fun skipApkUpdate() {
        synchronized(stateLock) {
            dismissedThisLaunch = true
        }
        emitState()
    }

    fun startApkUpdate() {
        synchronized(stateLock) {
            if (downloadState == "downloading" || downloadState == "verifying") return
            if (!apkUpdateAvailable || !apkUrl.startsWith("https://")) return
        }
        otaScope.launch {
            downloadAndInstallApk()
        }
    }

    fun retryApkInstall() {
        val targetFile = pendingInstallApk
            ?: File(File(context.filesDir, DIR_OTA_APKS), "epos-update-$latestVersionCode.apk")
        if (targetFile.isFile && targetFile.length() > 0L) {
            launchApkInstaller(targetFile)
        } else {
            startApkUpdate()
        }
    }

    private fun resolveOtaUrl(raw: String, manifestBaseUrl: String): String {
        val trimmed = raw.trim()
        if (trimmed.isBlank()) return ""
        if (trimmed.startsWith("https://", ignoreCase = true)) return trimmed
        if (trimmed.contains("://")) return ""
        val base = manifestBaseUrl.trim().trimEnd('/')
        if (!base.startsWith("https://", ignoreCase = true)) return ""
        val rel = trimmed.trimStart('/')
        if (rel.isBlank() || rel.contains("..") || rel.contains("\\")) return ""
        return "$base/$rel"
    }

    private fun parseChangelog(apkObj: JSONObject): List<String> {
        val arr = apkObj.optJSONArray("changelog")
            ?: apkObj.optJSONArray("notes")
            ?: apkObj.optJSONArray("releaseNotes")
        if (arr != null) {
            return (0 until arr.length())
                .mapNotNull { idx -> arr.optString(idx, "").trim().takeIf { it.isNotBlank() } }
        }
        val str = apkObj.optString("changelog", "")
            .ifBlank { apkObj.optString("notes", "") }
            .ifBlank { apkObj.optString("releaseNotes", "") }
        if (str.isBlank()) return emptyList()
        return str.lines()
            .map { it.trim().trimStart('-', '•', '*').trim() }
            .filter { it.isNotBlank() }
    }

    private suspend fun fetchManifestInternal(isManual: Boolean) = manifestMutex.withLock {
        lastManifestCheckAtMs = System.currentTimeMillis()
        val prevApkAvailable: Boolean
        synchronized(stateLock) {
            prevApkAvailable = apkUpdateAvailable
            if (isManual) {
                checking = true
            }
        }
        if (isManual) {
            emitState()
        }

        var json: JSONObject? = null
        var manifestBaseUrl = ""
        val directManifestUrl = configuredManifestUrl()
        if (directManifestUrl.isNotEmpty()) {
            val directJson = fetchManifestJson(
                url = directManifestUrl,
                isManual = isManual,
                accept = "application/json",
            )
            if (directJson != null) {
                json = directJson
                manifestBaseUrl = logicalBaseUrlFor(directManifestUrl)
            }
        }
        if (json == null) {
            val fallback = fetchManifestViaGithubApiFallback(isManual = isManual)
            if (fallback != null) {
                json = fallback.first
                manifestBaseUrl = fallback.second
            }
        }

        if (json == null) {
            // Launch / resume: fail SILENTLY; manual check: report offline clearly
            synchronized(stateLock) {
                if (isManual) {
                    pendingManualChecks = (pendingManualChecks - 1).coerceAtLeast(0)
                    checking = pendingManualChecks > 0
                    lastCheckStatus = "offline"
                    manualFeedback = "Не удалось проверить обновления (нет связи с сервером)"
                }
            }
            if (isManual) {
                emitState()
            }
            return@withLock
        }

        // Parse APK section
        val apkObj = json.optJSONObject("apk")
        if (apkObj != null) {
            val remoteCode = apkObj.optInt("versionCode", apkObj.optInt("version_code", 0))
            val remoteName = apkObj.optString("versionName", apkObj.optString("version_name", ""))
            val remoteUrl = resolveOtaUrl(apkObj.optString("url", ""), manifestBaseUrl)
            val remoteSha = apkObj.optString("sha256", "").trim().lowercase(Locale.ROOT)
            val remoteSize = apkObj.optLong("sizeBytes", apkObj.optLong("size_bytes", apkObj.optLong("size", 0L)))
            val notes = parseChangelog(apkObj)

            if (remoteCode > BuildConfig.VERSION_CODE && remoteUrl.startsWith("https://")) {
                synchronized(stateLock) {
                    apkUpdateAvailable = true
                    if (isManual) {
                        dismissedThisLaunch = false
                        if (downloadState == "error") {
                            downloadState = "idle"
                            errorMessage = ""
                        }
                    }
                    latestVersionCode = remoteCode
                    latestVersionName = remoteName.ifBlank { "$remoteCode" }
                    apkUrl = remoteUrl
                    apkSha256 = remoteSha
                    sizeBytes = remoteSize
                    changelogItems = notes
                }
            } else {
                synchronized(stateLock) {
                    apkUpdateAvailable = false
                    latestVersionCode = BuildConfig.VERSION_CODE
                    latestVersionName = BuildConfig.VERSION_NAME
                    apkUrl = ""
                    apkSha256 = ""
                    sizeBytes = 0L
                    changelogItems = emptyList()
                }
                cleanupOldOtaApks(keepVersionCode = -1)
            }
        } else {
            synchronized(stateLock) {
                apkUpdateAvailable = false
                latestVersionCode = BuildConfig.VERSION_CODE
                latestVersionName = BuildConfig.VERSION_NAME
                apkUrl = ""
                apkSha256 = ""
                sizeBytes = 0L
                changelogItems = emptyList()
            }
        }

        // Parse Hot-UI section (null-safe; unpacks and activates live without modal or toast on background sync)
        val hotUiObj = json.optJSONObject("hotUi") ?: json.optJSONObject("hot_ui")
        var hotUiUrlToDownload = ""
        var hotUiShaToVerify = ""
        var hotUiTargetVer = 0
        var hotUiMaxApp = Int.MAX_VALUE

        if (hotUiObj != null) {
            val bundleVer = hotUiObj.optInt(
                "bundleVersion",
                hotUiObj.optInt("bundle_version", hotUiObj.optInt("version", 0)),
            )
            val minApp = hotUiObj.optInt("minAppCode", hotUiObj.optInt("min_app_code", 0))
            val rawMaxApp = hotUiObj.optInt("maxAppCode", hotUiObj.optInt("max_app_code", Int.MAX_VALUE))
            val maxApp = if (rawMaxApp <= 0) Int.MAX_VALUE else rawMaxApp
            val url = resolveOtaUrl(hotUiObj.optString("url", ""), manifestBaseUrl)
            val sha = hotUiObj.optString("sha256", "").trim().lowercase(Locale.ROOT)
            val badVer = otaPrefs().getInt(KEY_BAD_HOT_UI_VER, 0)

            synchronized(stateLock) {
                hotUiLatestVersion = maxOf(getActiveHotUiVersion(), bundleVer)
                hotUiUpdateAvailable = false
                hotUiPendingReload = false
            }

            if (bundleVer > getActiveHotUiVersion() &&
                bundleVer != badVer &&
                BuildConfig.VERSION_CODE in minApp..maxApp &&
                url.startsWith("https://") &&
                sha.length == 64
            ) {
                hotUiTargetVer = bundleVer
                hotUiUrlToDownload = url
                hotUiShaToVerify = sha
                hotUiMaxApp = maxApp
            }
        }

        if (hotUiTargetVer > 0 && hotUiUrlToDownload.isNotBlank()) {
            if (isManual) {
                val outcome = downloadAndApplyHotUi(
                    bundleVersion = hotUiTargetVer,
                    url = hotUiUrlToDownload,
                    expectedSha256 = hotUiShaToVerify,
                    maxAppCode = hotUiMaxApp,
                    forceNetwork = true,
                )
                synchronized(stateLock) {
                    pendingManualChecks = (pendingManualChecks - 1).coerceAtLeast(0)
                    checking = pendingManualChecks > 0
                    if (apkUpdateAvailable) {
                        lastCheckStatus = "apk_available"
                        manualFeedback = "Доступна новая версия $latestVersionName"
                    } else if (outcome == HotUiSyncOutcome.APPLIED) {
                        lastCheckStatus = "hot_ui_applied"
                        manualFeedback = "Интерфейс обновлён (UI v$hotUiTargetVer)"
                    } else if (outcome == HotUiSyncOutcome.FAILED) {
                        lastCheckStatus = "offline"
                        manualFeedback = "Не удалось загрузить обновление интерфейса (нет связи с сервером)"
                    } else {
                        lastCheckStatus = "up_to_date"
                        manualFeedback = "Обновлений нет"
                    }
                }
                emitState()
                if (outcome == HotUiSyncOutcome.APPLIED) {
                    notifyHotUiApplied(hotUiTargetVer)
                }
            } else {
                val shouldEmitApkChange = synchronized(stateLock) {
                    apkUpdateAvailable != prevApkAvailable || apkUpdateAvailable
                }
                if (shouldEmitApkChange) {
                    emitState()
                }
                otaScope.launch {
                    val outcome = downloadAndApplyHotUi(
                        bundleVersion = hotUiTargetVer,
                        url = hotUiUrlToDownload,
                        expectedSha256 = hotUiShaToVerify,
                        maxAppCode = hotUiMaxApp,
                        forceNetwork = false,
                    )
                    if (outcome == HotUiSyncOutcome.APPLIED) {
                        emitState()
                        notifyHotUiApplied(hotUiTargetVer)
                    }
                }
            }
        } else {
            var shouldEmit = false
            synchronized(stateLock) {
                if (isManual) {
                    pendingManualChecks = (pendingManualChecks - 1).coerceAtLeast(0)
                    checking = pendingManualChecks > 0
                    if (apkUpdateAvailable) {
                        lastCheckStatus = "apk_available"
                        manualFeedback = "Доступна новая версия $latestVersionName"
                    } else if (hotUiPendingNextBoot) {
                        lastCheckStatus = "hot_ui_applied"
                        manualFeedback = "Интерфейс обновлён (UI v$hotUiLatestVersion)"
                    } else {
                        lastCheckStatus = "up_to_date"
                        manualFeedback = "Обновлений нет"
                    }
                    shouldEmit = true
                } else if (apkUpdateAvailable != prevApkAvailable || apkUpdateAvailable) {
                    shouldEmit = true
                }
            }
            if (shouldEmit) {
                emitState()
            }
        }
    }

    private suspend fun downloadAndApplyHotUi(
        bundleVersion: Int,
        url: String,
        expectedSha256: String,
        maxAppCode: Int,
        forceNetwork: Boolean = false,
    ): HotUiSyncOutcome = hotUiMutex.withLock {
        if (bundleVersion <= getActiveHotUiVersion()) return@withLock HotUiSyncOutcome.ALREADY_CURRENT
        if (bundleVersion == otaPrefs().getInt(KEY_BAD_HOT_UI_VER, 0)) return@withLock HotUiSyncOutcome.ALREADY_CURRENT

        val zipFile = File(context.filesDir, "ui_ota_dl_$bundleVersion.zip")
        val stagingDir = File(context.filesDir, "ui_ota_staging_$bundleVersion")
        val activeDir = File(context.filesDir, DIR_ACTIVE)
        val prevDir = File(context.filesDir, DIR_PREV)

        try {
            if (zipFile.exists()) zipFile.delete()
            if (stagingDir.exists()) stagingDir.deleteRecursively()

            val candidateUrl = url.trim()
            if (!candidateUrl.startsWith("https://", ignoreCase = true)) {
                return@withLock HotUiSyncOutcome.FAILED
            }
            val reqBuilder = Request.Builder()
                .url(candidateUrl)
                .get()
                .header("User-Agent", userAgent)
            if (forceNetwork) {
                reqBuilder
                    .cacheControl(CacheControl.FORCE_NETWORK)
                    .header("Cache-Control", "no-cache")
            }

            val digest = MessageDigest.getInstance("SHA-256")
            val ok = runCatching {
                downloadClient.newCall(reqBuilder.build()).execute().use { resp ->
                    if (!resp.isSuccessful) return@use false
                    val body = resp.body ?: return@use false
                    body.byteStream().use { input ->
                        FileOutputStream(zipFile).use { out ->
                            val buf = ByteArray(16 * 1024)
                            while (true) {
                                val read = input.read(buf)
                                if (read <= 0) break
                                digest.update(buf, 0, read)
                                out.write(buf, 0, read)
                            }
                            out.flush()
                        }
                    }
                    true
                }
            }.getOrDefault(false)
            val actualSha = if (ok && zipFile.isFile) {
                digest.digest().joinToString("") { "%02x".format(it) }
            } else {
                ""
            }
            if (!ok || !zipFile.isFile || actualSha != expectedSha256) {
                zipFile.delete()
                return@withLock HotUiSyncOutcome.FAILED
            }

            stagingDir.mkdirs()
            val stagingPrefix = stagingDir.canonicalPath + File.separator
            ZipInputStream(BufferedInputStream(FileInputStream(zipFile))).use { zis ->
                val buf = ByteArray(16 * 1024)
                var entry = zis.nextEntry
                while (entry != null) {
                    val entryName = entry.name
                    val destFile = File(stagingDir, entryName)
                    val destCanonical = destFile.canonicalPath
                    if (!destCanonical.startsWith(stagingPrefix) && destCanonical != stagingDir.canonicalPath) {
                        throw SecurityException("Blocked zip-slip entry: $entryName")
                    }
                    if (entry.isDirectory) {
                        destFile.mkdirs()
                    } else {
                        destFile.parentFile?.mkdirs()
                        FileOutputStream(destFile).use { out ->
                            while (true) {
                                val r = zis.read(buf)
                                if (r <= 0) break
                                out.write(buf, 0, r)
                            }
                            out.flush()
                        }
                    }
                    zis.closeEntry()
                    entry = zis.nextEntry
                }
            }
            zipFile.delete()

            val indexFile = File(stagingDir, "index.html")
            if (!indexFile.isFile) {
                stagingDir.deleteRecursively()
                return@withLock HotUiSyncOutcome.FAILED
            }

            File(stagingDir, FILE_VERSION_MARKER).writeText(bundleVersion.toString())
            if (maxAppCode != Int.MAX_VALUE) {
                File(stagingDir, FILE_MAX_APP_MARKER).writeText(maxAppCode.toString())
            }

            if (prevDir.exists()) prevDir.deleteRecursively()
            val hadActive = activeDir.exists()
            if (hadActive && !activeDir.renameTo(prevDir)) {
                activeDir.deleteRecursively()
            }

            val swapped = stagingDir.renameTo(activeDir)
            if (!swapped) {
                if (prevDir.exists() && !activeDir.exists()) {
                    prevDir.renameTo(activeDir)
                }
                stagingDir.deleteRecursively()
                return@withLock HotUiSyncOutcome.FAILED
            }

            if (prevDir.exists()) prevDir.deleteRecursively()

            otaPrefs().edit()
                .putBoolean(KEY_BOOT_ATTEMPT, false)
                .putInt(KEY_BOOT_ATTEMPT_COUNT, 0)
                .apply()

            synchronized(stateLock) {
                usingHotUiThisBoot = true
                hotUiPendingNextBoot = false
                hotUiPendingReload = false
                hotUiUpdateAvailable = false
                hotUiLatestVersion = bundleVersion
            }
            HotUiSyncOutcome.APPLIED
        } catch (_: Throwable) {
            runCatching { zipFile.delete() }
            runCatching { stagingDir.deleteRecursively() }
            HotUiSyncOutcome.FAILED
        }
    }

    private suspend fun downloadAndInstallApk() = apkMutex.withLock {
        val url: String
        val targetCode: Int
        val expectedSha: String
        val fallbackSize: Long
        synchronized(stateLock) {
            url = apkUrl
            targetCode = latestVersionCode
            expectedSha = apkSha256
            fallbackSize = sizeBytes
            downloadState = "downloading"
            progress = 0
            errorMessage = ""
        }
        emitState()

        val otaDir = File(context.filesDir, DIR_OTA_APKS).apply { mkdirs() }
        cleanupOldOtaApks(keepVersionCode = targetCode)
        val partFile = File(otaDir, "epos-update-$targetCode.apk.part")
        val finalFile = File(otaDir, "epos-update-$targetCode.apk")

        if (finalFile.isFile && finalFile.length() > 0L && expectedSha.isNotBlank()) {
            val cachedSha = runCatching {
                val d = MessageDigest.getInstance("SHA-256")
                FileInputStream(finalFile).use { fis ->
                    val b = ByteArray(16 * 1024)
                    while (true) {
                        val r = fis.read(b)
                        if (r <= 0) break
                        d.update(b, 0, r)
                    }
                }
                d.digest().joinToString("") { "%02x".format(it) }
            }.getOrDefault("")
            if (cachedSha == expectedSha) {
                launchApkInstaller(finalFile)
                return@withLock
            }
        }

        if (partFile.exists()) partFile.delete()

        try {
            val candidateUrl = url.trim()
            if (!candidateUrl.startsWith("https://", ignoreCase = true)) {
                throw IllegalStateException("Некорректный адрес обновления")
            }
            val req = Request.Builder()
                .url(candidateUrl)
                .get()
                .header("User-Agent", userAgent)
                .build()

            val digest = MessageDigest.getInstance("SHA-256")
            downloadClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    throw IllegalStateException("Сервер обновлений вернул HTTP ${resp.code}")
                }
                val body = resp.body ?: throw IllegalStateException("Пустой ответ при загрузке APK")
                val total = body.contentLength().takeIf { it > 0L } ?: fallbackSize
                var downloaded = 0L
                var lastPct = 0
                var lastEmitAt = 0L

                body.byteStream().use { input ->
                    FileOutputStream(partFile).use { out ->
                        val buf = ByteArray(16 * 1024)
                        while (true) {
                            val read = input.read(buf)
                            if (read <= 0) break
                            digest.update(buf, 0, read)
                            out.write(buf, 0, read)
                            downloaded += read

                            if (total > 0L) {
                                val pct = ((downloaded * 100L) / total).toInt().coerceIn(0, 100)
                                val now = System.currentTimeMillis()
                                if (pct != lastPct && (pct - lastPct >= 2 || now - lastEmitAt >= 150L || pct == 100)) {
                                    lastPct = pct
                                    lastEmitAt = now
                                    synchronized(stateLock) {
                                        progress = pct
                                    }
                                    emitState()
                                }
                            }
                        }
                        out.flush()
                    }
                }
            }

            synchronized(stateLock) {
                downloadState = "verifying"
                progress = 100
            }
            emitState()

            if (expectedSha.isNotBlank()) {
                val actualSha = digest.digest().joinToString("") { "%02x".format(it) }
                if (actualSha != expectedSha) {
                    partFile.delete()
                    synchronized(stateLock) {
                        downloadState = "error"
                        errorMessage = "Ошибка проверки контрольной суммы файла"
                    }
                    emitState()
                    return@withLock
                }
            }

            if (finalFile.exists()) finalFile.delete()
            if (!partFile.renameTo(finalFile)) {
                partFile.copyTo(finalFile, overwrite = true)
                partFile.delete()
            }

            launchApkInstaller(finalFile)
        } catch (t: Throwable) {
            runCatching { partFile.delete() }
            synchronized(stateLock) {
                downloadState = "error"
                errorMessage = t.localizedMessage?.takeIf { it.isNotBlank() } ?: "Не удалось скачать обновление"
            }
            emitState()
        }
    }

    private fun launchApkInstaller(apkFile: File) {
        if (!apkFile.isFile || apkFile.length() <= 0L) {
            synchronized(stateLock) {
                downloadState = "error"
                errorMessage = "Файл обновления не найден"
            }
            emitState()
            return
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
            pendingInstallApk = apkFile
            synchronized(stateLock) {
                downloadState = "permission_required"
                errorMessage = ""
            }
            emitState()

            val settingsIntent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${context.packageName}"),
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            runCatching { context.startActivity(settingsIntent) }
            return
        }

        pendingInstallApk = null
        synchronized(stateLock) {
            downloadState = "ready_to_install"
            errorMessage = ""
        }
        emitState()

        val uriResult = runCatching {
            val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", apkFile)
            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(installIntent)
        }

        if (uriResult.isFailure) {
            synchronized(stateLock) {
                downloadState = "error"
                errorMessage = "Не удалось запустить установщик APK"
            }
            emitState()
        }
    }

    private fun cleanupOldOtaApks(keepVersionCode: Int) {
        val otaDir = File(context.filesDir, DIR_OTA_APKS)
        if (!otaDir.isDirectory) return
        val keepName = if (keepVersionCode > 0) "epos-update-$keepVersionCode.apk" else ""
        otaDir.listFiles()?.forEach { f ->
            if (f.name != keepName) {
                runCatching { f.delete() }
            }
        }
    }
}
