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
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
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

        private const val MAX_OTA_REDIRECTS = 5
        private const val MAX_MANIFEST_BYTES = 512L * 1024L
        private const val MAX_HOT_UI_ZIP_BYTES = 30L * 1024L * 1024L
        private const val MAX_HOT_UI_UNCOMPRESSED_BYTES = 80L * 1024L * 1024L
        private const val MAX_HOT_UI_ENTRIES = 500
        private const val MAX_APK_BYTES = 150L * 1024L * 1024L

        private val SHA256_HEX_RE = Regex("^[0-9a-f]{64}$")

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
    private val hotUiDirLock = Any()

    private data class HotUiDirCache(
        val valid: Boolean,
        val diskVersion: Int,
    )

    private var hotUiDirCache: HotUiDirCache? = null

    private enum class HotUiSyncOutcome {
        APPLIED,
        ALREADY_CURRENT,
        FAILED,
    }

    private val userAgent: String = "Epos-RE/${BuildConfig.VERSION_NAME}"

    private val manifestClient: OkHttpClient by lazy {
        EposApiClient.sharedHttpClient.newBuilder()
            .connectTimeout(6, TimeUnit.SECONDS)
            .readTimeout(10, TimeUnit.SECONDS)
            .writeTimeout(10, TimeUnit.SECONDS)
            .followRedirects(false)
            .followSslRedirects(false)
            .build()
    }

    private val downloadClient: OkHttpClient by lazy {
        EposApiClient.sharedHttpClient.newBuilder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(45, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .followRedirects(false)
            .followSslRedirects(false)
            .build()
    }

    private fun isAllowedOtaAssetUrl(url: HttpUrl): Boolean {
        if (!url.isHttps) return false
        val host = url.host.lowercase(Locale.ROOT)
        return host == "github.com" || host.endsWith(".githubusercontent.com")
    }

    private fun isAllowedOtaManifestUrl(url: HttpUrl, allowGithubApi: Boolean): Boolean {
        if (isAllowedOtaAssetUrl(url)) return true
        return allowGithubApi && url.isHttps && url.host.lowercase(Locale.ROOT) == "api.github.com"
    }

    private fun executeSafeOtaGet(
        httpClient: OkHttpClient,
        rawUrl: String,
        accept: String? = null,
        forceNetwork: Boolean = false,
        allowGithubApi: Boolean = false,
        stampManifestCheckOnResponse: Boolean = false,
    ): Response? {
        var currentUrl = rawUrl.trim().toHttpUrlOrNull() ?: return null
        if (!isAllowedOtaManifestUrl(currentUrl, allowGithubApi)) return null

        var hops = 0
        while (true) {
            val reqBuilder = Request.Builder()
                .url(currentUrl)
                .get()
                .header("User-Agent", userAgent)
            if (!accept.isNullOrBlank()) {
                reqBuilder.header("Accept", accept)
            }
            if (forceNetwork) {
                reqBuilder
                    .cacheControl(CacheControl.FORCE_NETWORK)
                    .header("Cache-Control", "no-cache")
                    .header("Pragma", "no-cache")
            }
            val resp = httpClient.newCall(reqBuilder.build()).execute()
            if (stampManifestCheckOnResponse) {
                lastManifestCheckAtMs = System.currentTimeMillis()
            }
            if (resp.code in setOf(301, 302, 303, 307, 308)) {
                val loc = resp.header("Location")?.trim().orEmpty()
                resp.close()
                if (loc.isBlank() || hops >= MAX_OTA_REDIRECTS) return null
                val nextUrl = currentUrl.resolve(loc) ?: return null
                if (!isAllowedOtaManifestUrl(nextUrl, allowGithubApi)) return null
                currentUrl = nextUrl
                hops++
                continue
            }
            return resp
        }
    }

    private fun configuredManifestUrl(): String {
        val raw = BuildConfig.OTA_MANIFEST_URL.trim()
        val parsed = raw.toHttpUrlOrNull() ?: return ""
        return if (isAllowedOtaAssetUrl(parsed)) raw else ""
    }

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

    private fun readResponseBodyBounded(resp: Response, maxBytes: Long): String? {
        val body = resp.body ?: return null
        val declaredLen = body.contentLength()
        if (declaredLen > maxBytes) return null
        val out = ByteArrayOutputStream()
        val buf = ByteArray(8 * 1024)
        var total = 0L
        body.byteStream().use { input ->
            while (true) {
                val r = input.read(buf)
                if (r <= 0) break
                total += r
                if (total > maxBytes) return null
                out.write(buf, 0, r)
            }
        }
        return out.toString(Charsets.UTF_8.name())
    }

    private fun fetchManifestJson(
        url: String,
        isManual: Boolean,
        accept: String = "application/json",
        allowGithubApi: Boolean = false,
    ): JSONObject? {
        val parsed = url.trim().toHttpUrlOrNull() ?: return null
        if (!isAllowedOtaManifestUrl(parsed, allowGithubApi)) return null
        return runCatching {
            val resp = executeSafeOtaGet(
                httpClient = manifestClient,
                rawUrl = url,
                accept = accept,
                forceNetwork = isManual,
                allowGithubApi = allowGithubApi,
                stampManifestCheckOnResponse = true,
            ) ?: return@runCatching null
            resp.use { r ->
                if (!r.isSuccessful) return@use null
                val body = readResponseBodyBounded(r, MAX_MANIFEST_BYTES).orEmpty()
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
            allowGithubApi = true,
        ) ?: return null
        val assets = releaseJson.optJSONArray("assets") ?: return null
        for (i in 0 until assets.length()) {
            val asset = assets.optJSONObject(i) ?: continue
            val name = asset.optString("name", "")
            if (!name.equals("manifest.json", ignoreCase = true)) continue
            val downloadUrl = asset.optString("browser_download_url", "").trim()
            val parsedDownload = downloadUrl.toHttpUrlOrNull() ?: continue
            if (!isAllowedOtaAssetUrl(parsedDownload)) continue
            val manifestJson = fetchManifestJson(
                url = downloadUrl,
                isManual = isManual,
                accept = "application/json",
                allowGithubApi = false,
            ) ?: continue
            return manifestJson to logicalBaseUrlFor(downloadUrl)
        }
        return null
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
        synchronized(stateLock) {
            stateListener = listener
        }
    }

    fun setHotUiAppliedListener(listener: ((Int) -> Unit)?) {
        synchronized(stateLock) {
            hotUiAppliedListener = listener
        }
    }

    fun detachListeners(stateCb: ((String) -> Unit)?, reloadCb: Any?) {
        synchronized(stateLock) {
            if (stateCb != null && stateListener === stateCb) {
                stateListener = null
            }
            if (reloadCb != null && hotUiAppliedListener === reloadCb) {
                hotUiAppliedListener = null
            }
        }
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

    fun getUpdateStateJson(): String {
        val activeHotVer = getActiveHotUiVersion()
        return synchronized(stateLock) {
            val arr = JSONArray()
            changelogItems.forEach { arr.put(it) }
            JSONObject().apply {
                put("checking", checking)
                put("currentVersionCode", BuildConfig.VERSION_CODE)
                put("currentVersionName", BuildConfig.VERSION_NAME)
                put("activeHotUiVersion", activeHotVer)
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
    }

    private fun getHotUiDirCacheLocked(): HotUiDirCache {
        hotUiDirCache?.let { return it }
        val activeDir = File(context.filesDir, DIR_ACTIVE)
        val indexFile = File(activeDir, "index.html")
        val markerFile = File(activeDir, FILE_VERSION_MARKER)
        val diskVer = if (markerFile.isFile) {
            runCatching { markerFile.readText().trim().toInt() }.getOrDefault(0)
        } else {
            0
        }
        var valid = indexFile.isFile && markerFile.isFile && diskVer > BuildConfig.BUNDLED_HOT_UI_VERSION
        if (valid) {
            val maxAppFile = File(activeDir, FILE_MAX_APP_MARKER)
            if (maxAppFile.isFile) {
                val maxAppCode = runCatching { maxAppFile.readText().trim().toInt() }.getOrDefault(Int.MAX_VALUE)
                if (BuildConfig.VERSION_CODE > maxAppCode) {
                    valid = false
                }
            }
        }
        val computed = HotUiDirCache(valid = valid, diskVersion = diskVer)
        hotUiDirCache = computed
        return computed
    }

    fun getActiveHotUiVersion(): Int {
        val meta = synchronized(hotUiDirLock) { getHotUiDirCacheLocked() }
        if (!meta.valid) {
            return BuildConfig.BUNDLED_HOT_UI_VERSION
        }
        return maxOf(BuildConfig.BUNDLED_HOT_UI_VERSION, meta.diskVersion)
    }

    private fun readActiveDiskVersion(): Int {
        return synchronized(hotUiDirLock) { getHotUiDirCacheLocked().diskVersion }
    }

    private fun hasValidActiveHotUiDir(): Boolean {
        return synchronized(hotUiDirLock) { getHotUiDirCacheLocked().valid }
    }

    /**
     * Must run before WebView loads index.html.
     * Returns true if loading from filesDir/ui_ota_active/ (arming boot_attempt watchdog).
     */
    fun prepareWebBoot(): Boolean {
        val validActive = synchronized(hotUiDirLock) {
            hotUiDirCache = null
            val activeDir = File(context.filesDir, DIR_ACTIVE)
            val meta = getHotUiDirCacheLocked()
            if (activeDir.exists() && !meta.valid) {
                runCatching { activeDir.deleteRecursively() }
                hotUiDirCache = HotUiDirCache(valid = false, diskVersion = 0)
                false
            } else {
                meta.valid
            }
        }

        val sp = otaPrefs()
        val prevAttempt = sp.getBoolean(KEY_BOOT_ATTEMPT, false)
        val prevCount = sp.getInt(KEY_BOOT_ATTEMPT_COUNT, 0)
        if (prevAttempt && prevCount >= 2 && validActive) {
            rollbackHotUi()
            return false
        }

        val activeVer = getActiveHotUiVersion()
        CrashReporter.updateCachedMetadata(hotUiVersion = activeVer)

        return if (validActive) {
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
        val badVer = synchronized(hotUiDirLock) {
            val ver = getHotUiDirCacheLocked().diskVersion
            runCatching { File(context.filesDir, DIR_ACTIVE).deleteRecursively() }
            hotUiDirCache = HotUiDirCache(valid = false, diskVersion = 0)
            ver
        }
        val spEdit = otaPrefs().edit()
            .putBoolean(KEY_BOOT_ATTEMPT, false)
            .putInt(KEY_BOOT_ATTEMPT_COUNT, 0)
        if (badVer > BuildConfig.BUNDLED_HOT_UI_VERSION) {
            spEdit.putInt(KEY_BAD_HOT_UI_VER, badVer)
        }
        spEdit.apply()

        CrashReporter.updateCachedMetadata(hotUiVersion = BuildConfig.BUNDLED_HOT_UI_VERSION)
        synchronized(stateLock) {
            usingHotUiThisBoot = false
            hotUiPendingReload = false
            hotUiPendingNextBoot = false
        }
        emitState()
    }

    fun resolveActiveHotUiFile(relPath: String): File? {
        if (!usingHotUiThisBoot) return null
        val noQuery = relPath.substringBefore('?').substringBefore('#')
        val clean = noQuery.trimStart('/').ifEmpty { "index.html" }
        if (clean.contains("..") || clean.contains("\\")) return null
        return synchronized(hotUiDirLock) {
            if (!getHotUiDirCacheLocked().valid) return@synchronized null
            val activeDir = File(context.filesDir, DIR_ACTIVE)
            runCatching {
                val activePrefix = activeDir.canonicalPath + File.separator
                val candidate = File(activeDir, clean)
                val candidateCanonical = candidate.canonicalPath
                if (!candidateCanonical.startsWith(activePrefix)) return@runCatching null
                if (candidate.isFile && candidate.canRead()) candidate else null
            }.getOrNull()
        }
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
        val hasValid = hasValidActiveHotUiDir()
        synchronized(stateLock) {
            if (!hasValid) {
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
                otaScope.launch {
                    apkMutex.withLock {
                        launchApkInstaller(targetFile)
                    }
                }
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
            if (!apkUpdateAvailable || !SHA256_HEX_RE.matches(apkSha256)) return
            val parsed = apkUrl.toHttpUrlOrNull() ?: return
            if (!isAllowedOtaAssetUrl(parsed)) return
        }
        otaScope.launch {
            downloadAndInstallApk()
        }
    }

    fun retryApkInstall() {
        val targetFile = pendingInstallApk
            ?: File(File(context.filesDir, DIR_OTA_APKS), "epos-update-$latestVersionCode.apk")
        if (targetFile.isFile && targetFile.length() > 0L) {
            otaScope.launch {
                apkMutex.withLock {
                    launchApkInstaller(targetFile)
                }
            }
        } else {
            startApkUpdate()
        }
    }

    private fun resolveOtaUrl(raw: String, manifestBaseUrl: String): String {
        val trimmed = raw.trim()
        if (trimmed.isBlank()) return ""
        val candidate = when {
            trimmed.startsWith("https://", ignoreCase = true) -> trimmed
            trimmed.contains("://") -> return ""
            else -> {
                val base = manifestBaseUrl.trim().trimEnd('/')
                if (!base.startsWith("https://", ignoreCase = true)) return ""
                val rel = trimmed.trimStart('/')
                if (rel.isBlank() || rel.contains("..") || rel.contains("\\")) return ""
                "$base/$rel"
            }
        }
        val parsed = candidate.toHttpUrlOrNull() ?: return ""
        return if (isAllowedOtaAssetUrl(parsed)) parsed.toString() else ""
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
        var manualCountAccounted = false
        try {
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
                    allowGithubApi = false,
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
                        manualCountAccounted = true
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

            // Parse APK section (strictly require valid 64-hex SHA-256 and GitHub release URL)
            val apkObj = json.optJSONObject("apk")
            if (apkObj != null) {
                val remoteCode = apkObj.optInt("versionCode", apkObj.optInt("version_code", 0))
                val remoteName = apkObj.optString("versionName", apkObj.optString("version_name", ""))
                val remoteUrl = resolveOtaUrl(apkObj.optString("url", ""), manifestBaseUrl)
                val remoteSha = apkObj.optString("sha256", "").trim().lowercase(Locale.ROOT)
                val remoteSize = apkObj.optLong("sizeBytes", apkObj.optLong("size_bytes", apkObj.optLong("size", 0L)))
                val notes = parseChangelog(apkObj)

                val validApkEntry = remoteCode > BuildConfig.VERSION_CODE &&
                    remoteUrl.isNotEmpty() &&
                    SHA256_HEX_RE.matches(remoteSha) &&
                    remoteSize <= MAX_APK_BYTES

                if (validApkEntry) {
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

            // Parse Hot-UI section (strictly require valid 64-hex SHA-256 and GitHub release URL)
            val hotUiObj = json.optJSONObject("hotUi") ?: json.optJSONObject("hot_ui")
            var hotUiUrlToDownload = ""
            var hotUiShaToVerify = ""
            var hotUiTargetVer = 0
            var hotUiMaxApp = Int.MAX_VALUE
            var hotUiSizeBytes = 0L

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
                val expectedSize = hotUiObj.optLong("sizeBytes", hotUiObj.optLong("size_bytes", hotUiObj.optLong("size", 0L)))
                val badVer = otaPrefs().getInt(KEY_BAD_HOT_UI_VER, 0)
                val activeVer = getActiveHotUiVersion()

                synchronized(stateLock) {
                    hotUiLatestVersion = maxOf(activeVer, bundleVer)
                    hotUiUpdateAvailable = false
                    hotUiPendingReload = false
                }

                if (bundleVer > activeVer &&
                    bundleVer != badVer &&
                    BuildConfig.VERSION_CODE in minApp..maxApp &&
                    url.isNotEmpty() &&
                    SHA256_HEX_RE.matches(sha) &&
                    expectedSize <= MAX_HOT_UI_ZIP_BYTES
                ) {
                    hotUiTargetVer = bundleVer
                    hotUiUrlToDownload = url
                    hotUiShaToVerify = sha
                    hotUiMaxApp = maxApp
                    hotUiSizeBytes = expectedSize
                }
            }

            if (hotUiTargetVer > 0 && hotUiUrlToDownload.isNotBlank()) {
                if (isManual) {
                    val outcome = downloadAndApplyHotUi(
                        bundleVersion = hotUiTargetVer,
                        url = hotUiUrlToDownload,
                        expectedSha256 = hotUiShaToVerify,
                        maxAppCode = hotUiMaxApp,
                        expectedSizeBytes = hotUiSizeBytes,
                        forceNetwork = true,
                    )
                    synchronized(stateLock) {
                        pendingManualChecks = (pendingManualChecks - 1).coerceAtLeast(0)
                        manualCountAccounted = true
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
                            expectedSizeBytes = hotUiSizeBytes,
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
                        manualCountAccounted = true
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
        } finally {
            if (isManual && !manualCountAccounted) {
                synchronized(stateLock) {
                    pendingManualChecks = (pendingManualChecks - 1).coerceAtLeast(0)
                    checking = pendingManualChecks > 0
                }
                emitState()
            }
        }
    }

    private suspend fun downloadAndApplyHotUi(
        bundleVersion: Int,
        url: String,
        expectedSha256: String,
        maxAppCode: Int,
        expectedSizeBytes: Long = 0L,
        forceNetwork: Boolean = false,
    ): HotUiSyncOutcome = hotUiMutex.withLock {
        if (bundleVersion <= getActiveHotUiVersion()) return@withLock HotUiSyncOutcome.ALREADY_CURRENT
        if (bundleVersion == otaPrefs().getInt(KEY_BAD_HOT_UI_VER, 0)) return@withLock HotUiSyncOutcome.ALREADY_CURRENT
        if (!SHA256_HEX_RE.matches(expectedSha256)) return@withLock HotUiSyncOutcome.FAILED
        if (expectedSizeBytes > MAX_HOT_UI_ZIP_BYTES) return@withLock HotUiSyncOutcome.FAILED

        val zipFile = File(context.filesDir, "ui_ota_dl_$bundleVersion.zip")
        val stagingDir = File(context.filesDir, "ui_ota_staging_$bundleVersion")
        val activeDir = File(context.filesDir, DIR_ACTIVE)
        val prevDir = File(context.filesDir, DIR_PREV)

        try {
            if (zipFile.exists()) zipFile.delete()
            if (stagingDir.exists()) stagingDir.deleteRecursively()

            val parsedUrl = url.trim().toHttpUrlOrNull() ?: return@withLock HotUiSyncOutcome.FAILED
            if (!isAllowedOtaAssetUrl(parsedUrl)) {
                return@withLock HotUiSyncOutcome.FAILED
            }

            val digest = MessageDigest.getInstance("SHA-256")
            var downloadedBytes = 0L
            val ok = runCatching {
                val resp = executeSafeOtaGet(
                    httpClient = downloadClient,
                    rawUrl = parsedUrl.toString(),
                    forceNetwork = forceNetwork,
                    allowGithubApi = false,
                ) ?: return@runCatching false
                resp.use { r ->
                    if (!r.isSuccessful) return@use false
                    val body = r.body ?: return@use false
                    val contentLen = body.contentLength()
                    if (contentLen > MAX_HOT_UI_ZIP_BYTES) return@use false
                    if (expectedSizeBytes > 0L && contentLen > 0L && contentLen != expectedSizeBytes) return@use false
                    body.byteStream().use { input ->
                        FileOutputStream(zipFile).use { out ->
                            val buf = ByteArray(16 * 1024)
                            while (true) {
                                val read = input.read(buf)
                                if (read <= 0) break
                                downloadedBytes += read
                                if (downloadedBytes > MAX_HOT_UI_ZIP_BYTES) {
                                    throw SecurityException("Hot-UI ZIP exceeds size limit")
                                }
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
            val sizeMatches = expectedSizeBytes <= 0L || downloadedBytes == expectedSizeBytes
            if (!ok || !zipFile.isFile || downloadedBytes <= 0L || !sizeMatches || actualSha != expectedSha256) {
                zipFile.delete()
                return@withLock HotUiSyncOutcome.FAILED
            }

            stagingDir.mkdirs()
            val stagingPrefix = stagingDir.canonicalPath + File.separator
            var entryCount = 0
            var totalUncompressed = 0L
            ZipInputStream(BufferedInputStream(FileInputStream(zipFile))).use { zis ->
                val buf = ByteArray(16 * 1024)
                var entry = zis.nextEntry
                while (entry != null) {
                    entryCount++
                    if (entryCount > MAX_HOT_UI_ENTRIES) {
                        throw SecurityException("Hot-UI ZIP exceeds entry limit ($MAX_HOT_UI_ENTRIES)")
                    }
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
                                totalUncompressed += r
                                if (totalUncompressed > MAX_HOT_UI_UNCOMPRESSED_BYTES) {
                                    throw SecurityException("Hot-UI ZIP exceeds uncompressed size limit")
                                }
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

            val swapped = synchronized(hotUiDirLock) {
                if (prevDir.exists()) prevDir.deleteRecursively()
                val hadActive = activeDir.exists()
                if (hadActive && !activeDir.renameTo(prevDir)) {
                    activeDir.deleteRecursively()
                }
                val okSwap = stagingDir.renameTo(activeDir)
                if (!okSwap) {
                    if (prevDir.exists() && !activeDir.exists()) {
                        prevDir.renameTo(activeDir)
                    }
                    stagingDir.deleteRecursively()
                    hotUiDirCache = null
                    false
                } else {
                    if (prevDir.exists()) prevDir.deleteRecursively()
                    hotUiDirCache = null
                    true
                }
            }
            if (!swapped) {
                return@withLock HotUiSyncOutcome.FAILED
            }

            otaPrefs().edit()
                .putBoolean(KEY_BOOT_ATTEMPT, false)
                .putInt(KEY_BOOT_ATTEMPT_COUNT, 0)
                .apply()

            CrashReporter.updateCachedMetadata(hotUiVersion = bundleVersion)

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

    private fun computeFileSha256(file: File): String = runCatching {
        val d = MessageDigest.getInstance("SHA-256")
        FileInputStream(file).use { fis ->
            val b = ByteArray(16 * 1024)
            while (true) {
                val r = fis.read(b)
                if (r <= 0) break
                d.update(b, 0, r)
            }
        }
        d.digest().joinToString("") { "%02x".format(it) }
    }.getOrDefault("")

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

        if (!SHA256_HEX_RE.matches(expectedSha)) {
            synchronized(stateLock) {
                downloadState = "error"
                errorMessage = "Отсутствует контрольная сумма обновления"
            }
            emitState()
            return@withLock
        }

        if (fallbackSize > MAX_APK_BYTES) {
            synchronized(stateLock) {
                downloadState = "error"
                errorMessage = "Размер обновления превышает допустимый лимит"
            }
            emitState()
            return@withLock
        }

        val otaDir = File(context.filesDir, DIR_OTA_APKS).apply { mkdirs() }
        cleanupOldOtaApks(keepVersionCode = targetCode)
        val partFile = File(otaDir, "epos-update-$targetCode.apk.part")
        val finalFile = File(otaDir, "epos-update-$targetCode.apk")

        if (finalFile.isFile && finalFile.length() > 0L) {
            val sizeOk = fallbackSize <= 0L || finalFile.length() == fallbackSize
            if (sizeOk && computeFileSha256(finalFile) == expectedSha) {
                launchApkInstaller(finalFile)
                return@withLock
            } else {
                runCatching { finalFile.delete() }
            }
        }

        if (partFile.exists()) partFile.delete()

        try {
            val parsedUrl = url.trim().toHttpUrlOrNull()
                ?: throw IllegalStateException("Некорректный адрес обновления")
            if (!isAllowedOtaAssetUrl(parsedUrl)) {
                throw IllegalStateException("Недопустимый источник обновления")
            }

            val digest = MessageDigest.getInstance("SHA-256")
            var downloaded = 0L
            val resp = executeSafeOtaGet(
                httpClient = downloadClient,
                rawUrl = parsedUrl.toString(),
                forceNetwork = false,
                allowGithubApi = false,
            ) ?: throw IllegalStateException("Не удалось подключиться к серверу обновлений")

            resp.use { r ->
                if (!r.isSuccessful) {
                    throw IllegalStateException("Сервер обновлений вернул HTTP ${r.code}")
                }
                val body = r.body ?: throw IllegalStateException("Пустой ответ при загрузке APK")
                val contentLen = body.contentLength()
                if (contentLen > MAX_APK_BYTES) {
                    throw IllegalStateException("Размер файла обновления превышает лимит")
                }
                if (fallbackSize > 0L && contentLen > 0L && contentLen != fallbackSize) {
                    throw IllegalStateException("Размер файла обновления не совпадает с манифестом")
                }
                val total = contentLen.takeIf { it > 0L } ?: fallbackSize
                var lastPct = 0
                var lastEmitAt = 0L

                body.byteStream().use { input ->
                    FileOutputStream(partFile).use { out ->
                        val buf = ByteArray(16 * 1024)
                        while (true) {
                            val read = input.read(buf)
                            if (read <= 0) break
                            downloaded += read
                            if (downloaded > MAX_APK_BYTES) {
                                throw IllegalStateException("Размер файла обновления превышает лимит")
                            }
                            digest.update(buf, 0, read)
                            out.write(buf, 0, read)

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

            if (downloaded <= 0L || (fallbackSize > 0L && downloaded != fallbackSize)) {
                partFile.delete()
                synchronized(stateLock) {
                    downloadState = "error"
                    errorMessage = "Размер загруженного файла не совпадает с манифестом"
                }
                emitState()
                return@withLock
            }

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

        val expectedSha = synchronized(stateLock) { apkSha256 }
        if (!SHA256_HEX_RE.matches(expectedSha) || computeFileSha256(apkFile) != expectedSha) {
            pendingInstallApk = null
            runCatching { apkFile.delete() }
            synchronized(stateLock) {
                downloadState = "error"
                errorMessage = "Ошибка проверки контрольной суммы файла"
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
