package ru.epos.fast

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.util.Locale

class EsiaLoginActivity : AppCompatActivity() {

    private val scope = CoroutineScope(
        Dispatchers.Main + SupervisorJob() + CoroutineExceptionHandler { _, _ -> }
    )
    private lateinit var palette: NativePalette
    private lateinit var webView: WebView
    private lateinit var progressBar: ProgressBar
    private lateinit var loadingOverlay: LinearLayout
    private lateinit var errorOverlay: LinearLayout
    private lateinit var errorMessageTv: TextView
    private var handlingCallback = false
    private var mode = "esia"
    private var startUrl = ""

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        mode = intent.getStringExtra("oauth_mode") ?: "esia"
        startUrl = if (mode == "sudir") {
            EposApiClient.SUDIR_LOGIN_URL
        } else {
            EposApiClient.buildEsiaOAuthUrl(RustCore.getOrCreateDeviceKey(this))
        }

        palette = NativeThemeHelper.resolve(this)
        NativeThemeHelper.applySystemBars(this, palette)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(palette.bg)
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
        }

        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }

        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(palette.bg)
            setPadding(dp(12), dp(10), dp(14), dp(10))
        }
        val backBtn = Button(this).apply {
            text = "← Назад"
            isAllCaps = false
            textSize = 13.5f
            typeface = Typeface.DEFAULT_BOLD
            stateListAnimator = null
            setTextColor(palette.onSecondaryContainer)
            background = NativeThemeHelper.secondaryButtonBackground(this@EsiaLoginActivity, palette)
            setPadding(dp(14), dp(6), dp(14), dp(6))
            minimumHeight = 0
            minHeight = dp(36)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                dp(36),
            ).apply { marginEnd = dp(10) }
            setOnClickListener { finish() }
        }
        val titleTv = TextView(this).apply {
            text = if (mode == "sudir") "Вход через permkrai.ru" else "Вход через ЕСИА"
            setTextColor(palette.onSurface)
            typeface = Typeface.create(if (palette.isGuofeng) "serif" else "sans-serif", Typeface.BOLD)
            textSize = 16.5f
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        val headerBadge = ImageView(this).apply {
            contentDescription = "ЭПОС"
            NativeThemeHelper.applyScallopedLogo(this, palette, paddingDp = 5)
            layoutParams = LinearLayout.LayoutParams(dp(30), dp(30))
        }
        header.addView(backBtn)
        header.addView(titleTv)
        header.addView(headerBadge)
        root.addView(header)

        // Subtle themed header divider
        root.addView(View(this).apply {
            setBackgroundColor(palette.outline)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(1).coerceAtLeast(1),
            )
        })

        progressBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100
            visibility = View.GONE
            NativeThemeHelper.styleHorizontalProgress(this@EsiaLoginActivity, this, palette)
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3))
        }
        root.addView(progressBar)

        val contentFrame = FrameLayout(this).apply {
            setBackgroundColor(Color.WHITE)
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
        }

        webView = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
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
                userAgentString = userAgentString.replace("; wv)", ")")
            }
            webChromeClient = object : WebChromeClient() {
                override fun onProgressChanged(view: WebView?, newProgress: Int) {
                    progressBar.progress = newProgress
                    progressBar.visibility = if (newProgress in 1..99) View.VISIBLE else View.GONE
                }
            }
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    val url = request?.url?.toString().orEmpty()
                    if (interceptUrl(view, url, isNavigation = true)) return true
                    return super.shouldOverrideUrlLoading(view, request)
                }

                @Suppress("DEPRECATION")
                override fun shouldOverrideUrlLoading(view: WebView?, url: String?): Boolean {
                    if (interceptUrl(view, url.orEmpty(), isNavigation = true)) return true
                    return super.shouldOverrideUrlLoading(view, url)
                }

                override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                    if (!url.isNullOrBlank() && interceptUrl(view, url, isNavigation = false)) {
                        return
                    }
                    super.onPageStarted(view, url, favicon)
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    if (!url.isNullOrBlank()) {
                        interceptUrl(view, url, isNavigation = false)
                    }
                }

                override fun onReceivedError(
                    view: WebView?,
                    request: WebResourceRequest?,
                    error: WebResourceError?,
                ) {
                    val failedUrl = request?.url?.toString().orEmpty()
                    val isMainFrame = request?.isForMainFrame == true
                    val isCustomScheme = failedUrl.startsWith("diaryperm://", ignoreCase = true) ||
                        failedUrl.startsWith("intent://", ignoreCase = true)
                    if (isCustomScheme || (isMainFrame && error?.errorCode == ERROR_UNSUPPORTED_SCHEME)) {
                        if (isMainFrame) {
                            view?.stopLoading()
                            if (failedUrl.isNotBlank()) {
                                interceptUrl(view, failedUrl, isNavigation = true)
                            }
                        }
                        return
                    }
                    super.onReceivedError(view, request, error)
                }
            }
        }
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)

        loadingOverlay = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(palette.overlayScrim)
            visibility = View.GONE
            isClickable = true
            layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            addView(ProgressBar(this@EsiaLoginActivity).apply {
                NativeThemeHelper.tintSpinner(this, palette)
                layoutParams = LinearLayout.LayoutParams(dp(44), dp(44)).apply { bottomMargin = dp(14) }
            })
            addView(TextView(this@EsiaLoginActivity).apply {
                text = "Авторизация в ЭПОС..."
                setTextColor(palette.onSurface)
                typeface = Typeface.DEFAULT_BOLD
                textSize = 15f
            })
        }

        val errorCard = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            background = NativeThemeHelper.roundedCard(
                context = this@EsiaLoginActivity,
                fill = palette.surface,
                radiusDp = if (palette.isGuofeng) 18f else 28f,
                strokeColor = if (palette.isGuofeng) palette.heroCardBorder else palette.outline,
                strokeDp = if (palette.isGuofeng) 1.5f else 1f,
            )
            setPadding(dp(24), dp(26), dp(24), dp(24))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            )
        }

        errorMessageTv = TextView(this).apply {
            setTextColor(palette.onSurfaceVariant)
            textSize = 14f
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply { bottomMargin = dp(20) }
        }

        val retryBtn = Button(this).apply {
            text = "Повторить"
            textSize = 14.5f
            typeface = Typeface.DEFAULT_BOLD
            NativeThemeHelper.styleDialogButton(this, isPrimary = true, palette = palette)
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(48)).apply {
                bottomMargin = dp(10)
            }
            setOnClickListener { retryLogin() }
        }

        val errorBackBtn = Button(this).apply {
            text = "Назад"
            textSize = 14f
            typeface = Typeface.DEFAULT_BOLD
            NativeThemeHelper.styleDialogButton(this, isPrimary = false, palette = palette)
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(44))
            setOnClickListener { finish() }
        }

        errorCard.addView(TextView(this).apply {
            text = "Не удалось завершить вход"
            setTextColor(palette.onSurface)
            textSize = 19f
            typeface = Typeface.create(if (palette.isGuofeng) "serif" else "sans-serif", Typeface.BOLD)
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply { bottomMargin = dp(8) }
        })
        errorCard.addView(errorMessageTv)
        errorCard.addView(retryBtn)
        errorCard.addView(errorBackBtn)

        errorOverlay = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(palette.bg)
            setPadding(dp(24), dp(24), dp(24), dp(24))
            visibility = View.GONE
            isClickable = true
            layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            addView(errorCard)
        }

        contentFrame.addView(webView)
        contentFrame.addView(loadingOverlay)
        contentFrame.addView(errorOverlay)
        root.addView(contentFrame)

        setContentView(root)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (!handlingCallback && errorOverlay.visibility != View.VISIBLE && webView.canGoBack()) {
                    webView.goBack()
                } else {
                    finish()
                }
            }
        })

        webView.loadUrl(startUrl)
    }

    private fun matchesDomain(host: String, domain: String): Boolean =
        host == domain || host.endsWith(".$domain")

    private fun isAllowedFallbackAuthUrl(rawUrl: String): Boolean {
        val trimmed = rawUrl.trim()
        if (trimmed.isBlank()) return false
        if (trimmed.startsWith("diaryperm://", ignoreCase = true)) return true
        val uri = runCatching { Uri.parse(trimmed) }.getOrNull() ?: return false
        if (!uri.scheme.equals("https", ignoreCase = true)) return false
        val host = uri.host?.lowercase(Locale.ROOT).orEmpty()
        if (host.isBlank()) return false
        return matchesDomain(host, "permkrai.ru") ||
            matchesDomain(host, "gosuslugi.ru") ||
            matchesDomain(host, "max.ru")
    }

    private fun isAllowedWebViewAuthHost(host: String): Boolean {
        if (host.isBlank()) return false
        return matchesDomain(host, "permkrai.ru") ||
            matchesDomain(host, "gosuslugi.ru") ||
            matchesDomain(host, "max.ru") ||
            matchesDomain(host, "sberbank.ru") ||
            matchesDomain(host, "tbank.ru") ||
            matchesDomain(host, "vtb.ru")
    }

    private fun isSafeExternalIntent(parsedIntent: Intent): Boolean {
        val action = parsedIntent.action
        if (action != null && action != Intent.ACTION_VIEW) return false
        if (action == null) parsedIntent.action = Intent.ACTION_VIEW
        val targetPkg = parsedIntent.`package`
        if (!targetPkg.isNullOrBlank() && targetPkg.equals(packageName, ignoreCase = true)) {
            return false
        }
        val dataUri = parsedIntent.data ?: return false
        val dataScheme = dataUri.scheme?.lowercase(Locale.ROOT).orEmpty()
        if (dataScheme.isBlank()) return false
        if (dataScheme in setOf("file", "content", "android-app", "package", "javascript", "data", "blob")) {
            return false
        }
        return true
    }

    private fun extractTokenFromRedirectUrl(rawUrl: String): String {
        val uri = runCatching { Uri.parse(rawUrl) }.getOrNull() ?: return ""
        val paramKeys = listOf("token", "code", "long_token", "auth_token", "access_token")
        if (!uri.isHierarchical) return ""
        for (key in paramKeys) {
            val value = runCatching { uri.getQueryParameter(key) }.getOrNull()?.trim().orEmpty()
            if (value.isNotBlank()) return value
        }
        val fragment = uri.fragment.orEmpty()
        if (fragment.contains('=')) {
            val fragUri = runCatching { Uri.parse("https://dummy/?$fragment") }.getOrNull()
            if (fragUri != null) {
                for (key in paramKeys) {
                    val value = runCatching { fragUri.getQueryParameter(key) }.getOrNull()?.trim().orEmpty()
                    if (value.isNotBlank()) return value
                }
            }
        }
        return ""
    }

    private fun extractErrorFromRedirectUrl(rawUrl: String): String? {
        val uri = runCatching { Uri.parse(rawUrl) }.getOrNull() ?: return null
        if (!uri.isHierarchical) return null
        val desc = runCatching { uri.getQueryParameter("error_description") }.getOrNull()?.trim().orEmpty()
        if (desc.isNotBlank()) return desc
        val err = runCatching { uri.getQueryParameter("error") }.getOrNull()?.trim().orEmpty()
        if (err.isNotBlank()) return "Ошибка авторизации ЕСИА: $err"
        return null
    }

    private fun extractIntentFallbackUrl(rawUrl: String): String? {
        val key = "browser_fallback_url="
        val idx = rawUrl.indexOf(key, ignoreCase = true)
        if (idx < 0) return null
        val rawVal = rawUrl.substring(idx + key.length)
            .substringBefore(';')
            .trim()
        if (rawVal.isBlank()) return null
        val decoded = runCatching { Uri.decode(rawVal).trim() }.getOrDefault(rawVal)
        return decoded.takeIf { isAllowedFallbackAuthUrl(it) }
    }

    private fun interceptUrl(view: WebView?, url: String, isNavigation: Boolean): Boolean {
        if (url.isBlank()) return false

        if (handlingCallback) {
            if (url.startsWith("diaryperm://", ignoreCase = true) ||
                url.startsWith("intent://", ignoreCase = true)
            ) {
                view?.stopLoading()
            }
            return true
        }

        // 1. Official RSAAAuthFragment callback: diaryperm://redirect?token=... (or ?code=...)
        if (url.startsWith("diaryperm://redirect", ignoreCase = true) ||
            url.startsWith("diaryperm://", ignoreCase = true)
        ) {
            view?.stopLoading()
            handlingCallback = true
            showLoadingState()
            val token = extractTokenFromRedirectUrl(url)
            if (token.isNotBlank()) {
                val cookies = CookieManager.getInstance().getCookie(EposApiClient.EDU_EPOS_BASE).orEmpty()
                completeEsiaAuth(token, cookies)
            } else {
                val errMsg = extractErrorFromRedirectUrl(url)
                    ?: "Не удалось получить токен авторизации ЕСИА"
                Toast.makeText(this, errMsg, Toast.LENGTH_LONG).show()
                showErrorState(errMsg)
            }
            return true
        }

        // 2. Android intent:// schemes (e.g. Gosuslugi MAX 2FA: intent://max.ru...;browser_fallback_url=...;)
        if (url.startsWith("intent://", ignoreCase = true)) {
            view?.stopLoading()
            val parsedIntent = runCatching { Intent.parseUri(url, Intent.URI_INTENT_SCHEME) }.getOrNull()
            if (parsedIntent != null) {
                parsedIntent.addCategory(Intent.CATEGORY_BROWSABLE)
                parsedIntent.component = null
                parsedIntent.selector = null
                val launched = if (isSafeExternalIntent(parsedIntent)) {
                    runCatching {
                        startActivity(parsedIntent)
                        true
                    }
                } else {
                    Result.failure(SecurityException("Blocked unsafe intent URI"))
                }
                if (launched.isSuccess) {
                    return true
                }
                val rawExtraFallback = parsedIntent.getStringExtra("browser_fallback_url")
                    ?.trim()
                    ?.takeIf { isAllowedFallbackAuthUrl(it) }
                val fallbackUrl = rawExtraFallback ?: extractIntentFallbackUrl(url)
                if (!fallbackUrl.isNullOrBlank()) {
                    if (fallbackUrl.startsWith("diaryperm://", ignoreCase = true)) {
                        return interceptUrl(view, fallbackUrl, isNavigation = false)
                    }
                    view?.loadUrl(fallbackUrl)
                    return true
                }
                if (launched.exceptionOrNull() is ActivityNotFoundException) {
                    Toast.makeText(this, "Приложение для подтверждения входа не установлено", Toast.LENGTH_SHORT).show()
                }
            } else {
                val fallbackUrl = extractIntentFallbackUrl(url)
                if (!fallbackUrl.isNullOrBlank()) {
                    if (fallbackUrl.startsWith("diaryperm://", ignoreCase = true)) {
                        return interceptUrl(view, fallbackUrl, isNavigation = false)
                    }
                    view?.loadUrl(fallbackUrl)
                    return true
                }
            }
            return true
        }

        val uri = runCatching { Uri.parse(url) }.getOrNull()
        val scheme = uri?.scheme?.lowercase(Locale.ROOT).orEmpty()
        val host = uri?.host?.lowercase(Locale.ROOT).orEmpty()
        val path = uri?.path.orEmpty()

        // 3. RSAAG direct token/code redirect
        if (scheme == "https" &&
            host == "edu-epos.permkrai.ru" &&
            (path.startsWith("/rsaag", ignoreCase = true) || path.startsWith("//rsaag", ignoreCase = true))
        ) {
            val token = if (uri != null && uri.isHierarchical) {
                listOf("token", "code", "long_token", "auth_token", "access_token")
                    .firstNotNullOfOrNull { k ->
                        runCatching { uri.getQueryParameter(k) }.getOrNull()?.trim()?.takeIf { it.isNotBlank() }
                    }.orEmpty()
            } else {
                ""
            }
            if (token.isNotBlank()) {
                view?.stopLoading()
                handlingCallback = true
                showLoadingState()
                val cookies = CookieManager.getInstance().getCookie(EposApiClient.EDU_EPOS_BASE).orEmpty()
                completeEsiaAuth(token, cookies)
                return true
            }
        }

        // 4. Uchebnik SUDIR redirect with ?code=... (strict origin + path verification)
        if (mode == "sudir" &&
            scheme == "https" &&
            host == "uchebnik-epos.permkrai.ru" &&
            path.startsWith("/sudir", ignoreCase = true)
        ) {
            val code = runCatching { uri?.getQueryParameter("code") }.getOrNull()?.trim().orEmpty()
            if (code.isNotBlank()) {
                view?.stopLoading()
                handlingCallback = true
                showLoadingState()
                val cookies = CookieManager.getInstance().getCookie(EposApiClient.UCHEBNIK_BASE).orEmpty()
                completeSudirAuth(code, cookies)
                return true
            }
        }

        // 5. Restrict in-WebView HTTPS navigation to allowlisted auth domains; open others externally
        if (scheme == "https") {
            if (isAllowedWebViewAuthHost(host)) {
                return false
            }
            if (isNavigation && uri != null && host.isNotBlank()) {
                view?.stopLoading()
                runCatching {
                    startActivity(Intent(Intent.ACTION_VIEW, uri).apply {
                        addCategory(Intent.CATEGORY_BROWSABLE)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    })
                }
                return true
            }
            return false
        }

        if (scheme == "http") {
            if (isNavigation && uri != null) {
                view?.stopLoading()
                runCatching {
                    startActivity(Intent(Intent.ACTION_VIEW, uri).apply {
                        addCategory(Intent.CATEGORY_BROWSABLE)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    })
                }
            }
            return true
        }

        if (scheme == "about") {
            return false
        }

        // 6. Block dangerous/local schemes; open safe external app deep links (max://, gosuslugi://, tel:, mailto:)
        if (scheme.isNotBlank()) {
            if (scheme in setOf("file", "content", "android-app", "package", "javascript", "data", "blob")) {
                if (isNavigation) {
                    view?.stopLoading()
                    return true
                }
                return false
            }
            if (isNavigation && uri != null) {
                view?.stopLoading()
                runCatching {
                    startActivity(Intent(Intent.ACTION_VIEW, uri).apply {
                        addCategory(Intent.CATEGORY_BROWSABLE)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    })
                }
                return true
            }
        }

        return false
    }

    private fun showLoadingState() {
        errorOverlay.visibility = View.GONE
        loadingOverlay.visibility = View.VISIBLE
    }

    private fun showErrorState(message: String) {
        handlingCallback = false
        loadingOverlay.visibility = View.GONE
        errorMessageTv.text = message.ifBlank { "Не удалось завершить авторизацию" }
        errorOverlay.visibility = View.VISIBLE
    }

    private fun retryLogin() {
        handlingCallback = false
        loadingOverlay.visibility = View.GONE
        errorOverlay.visibility = View.GONE
        webView.stopLoading()
        webView.loadUrl(startUrl)
    }

    private fun completeEsiaAuth(token: String, cookies: String) {
        scope.launch {
            val outcome = EposApiClient.exchangeEsiaCode(this@EsiaLoginActivity, token, cookies, "esia")
            finishWithOutcome(outcome)
        }
    }

    private fun completeSudirAuth(code: String, cookies: String) {
        scope.launch {
            val outcome = EposApiClient.exchangeSudirCode(this@EsiaLoginActivity, code, cookies)
            finishWithOutcome(outcome)
        }
    }

    private fun finishWithOutcome(outcome: AuthOutcome) {
        if (isFinishing || isDestroyed) return
        if (outcome.success) {
            Toast.makeText(this, outcome.message, Toast.LENGTH_SHORT).show()
            if (::webView.isInitialized) {
                runCatching {
                    webView.stopLoading()
                    webView.clearCache(true)
                    webView.clearHistory()
                    webView.clearFormData()
                }
            }
            val completeFinish = {
                if (!isFinishing && !isDestroyed) {
                    if (callingActivity == null) {
                        startActivity(Intent(this, MainActivity::class.java).apply {
                            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK
                        })
                        finish()
                    } else {
                        setResult(RESULT_OK, Intent().apply {
                            putExtra("auth_label", outcome.label)
                            putExtra("auth_message", outcome.message)
                        })
                        finish()
                    }
                }
            }
            val cm = runCatching { CookieManager.getInstance() }.getOrNull()
            if (cm != null) {
                cm.removeAllCookies {
                    runCatching { cm.flush() }
                    runOnUiThread { completeFinish() }
                }
            } else {
                completeFinish()
            }
        } else {
            Toast.makeText(this, outcome.message, Toast.LENGTH_LONG).show()
            showErrorState(outcome.message)
        }
    }

    private fun dp(v: Int): Int = NativeThemeHelper.dp(this, v)

    override fun onPause() {
        if (::webView.isInitialized) webView.onPause()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized) webView.onResume()
    }

    override fun onDestroy() {
        scope.cancel()
        if (::webView.isInitialized) {
            runCatching {
                webView.stopLoading()
                webView.webChromeClient = null
                webView.webViewClient = WebViewClient()
                (webView.parent as? ViewGroup)?.removeView(webView)
                webView.destroy()
            }
        }
        super.onDestroy()
    }
}
