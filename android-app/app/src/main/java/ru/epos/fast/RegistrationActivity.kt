package ru.epos.fast

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class RegistrationActivity : AppCompatActivity() {

    private lateinit var palette: NativePalette
    private lateinit var webView: WebView
    private lateinit var progressBar: ProgressBar

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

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
        val backBtn = ImageButton(this).apply {
            setImageResource(android.R.drawable.ic_menu_close_clear_cancel)
            setColorFilter(palette.onSecondaryContainer)
            background = NativeThemeHelper.secondaryButtonBackground(this@RegistrationActivity, palette)
            contentDescription = "Закрыть"
            setPadding(dp(7), dp(7), dp(7), dp(7))
            layoutParams = LinearLayout.LayoutParams(dp(36), dp(36)).apply {
                marginEnd = dp(10)
            }
            setOnClickListener { finish() }
        }
        val titleTv = TextView(this).apply {
            text = "Регистрация в ЭПОС"
            setTextColor(palette.onSurface)
            typeface = Typeface.create(if (palette.isGuofeng) "serif" else "sans-serif", Typeface.BOLD)
            textSize = 17f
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
            NativeThemeHelper.styleHorizontalProgress(this@RegistrationActivity, this, palette)
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3))
        }
        root.addView(progressBar)

        webView = WebView(this).apply {
            setBackgroundColor(Color.WHITE)
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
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
            }
            addJavascriptInterface(RegistrationJsBridge(), "MobileRegistration")
            webChromeClient = object : WebChromeClient() {
                override fun onProgressChanged(view: WebView?, newProgress: Int) {
                    progressBar.progress = newProgress
                    progressBar.visibility = if (newProgress in 1..99) View.VISIBLE else View.GONE
                }
            }
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    val uri = request?.url ?: return true
                    val scheme = uri.scheme?.lowercase().orEmpty()
                    val host = uri.host?.lowercase().orEmpty()
                    val allowedHost = host == "permkrai.ru" || host.endsWith(".permkrai.ru") ||
                        host == "gosuslugi.ru" || host.endsWith(".gosuslugi.ru") ||
                        host == "max.ru" || host.endsWith(".max.ru")
                    if (scheme == "https" && allowedHost) {
                        return false
                    }
                    if (scheme == "https") {
                        runCatching {
                            startActivity(Intent(Intent.ACTION_VIEW, uri).apply {
                                addCategory(Intent.CATEGORY_BROWSABLE)
                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            })
                        }
                    }
                    return true
                }
            }
        }

        root.addView(webView)
        setContentView(root)

        CookieManager.getInstance().removeAllCookies {
            if (isFinishing || isDestroyed || !::webView.isInitialized) return@removeAllCookies
            webView.loadUrl(EposApiClient.REGISTRATION_URL)
        }
    }

    override fun onPause() {
        if (::webView.isInitialized) webView.onPause()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized) webView.onResume()
    }

    inner class RegistrationJsBridge {
        @JavascriptInterface
        fun success(login: String, password: String) {
            runOnUiThread {
                if (isFinishing || isDestroyed || !::webView.isInitialized) return@runOnUiThread
                val currentUrl = webView.url.orEmpty()
                if (!currentUrl.startsWith("https://uchebnik-epos.permkrai.ru/", ignoreCase = true)) {
                    return@runOnUiThread
                }
                setResult(RESULT_OK, Intent().apply {
                    putExtra("reg_login", login)
                    putExtra("reg_password", password)
                })
                finish()
            }
        }
    }

    private fun dp(v: Int): Int = NativeThemeHelper.dp(this, v)

    override fun onDestroy() {
        if (::webView.isInitialized) {
            runCatching {
                webView.stopLoading()
                webView.removeJavascriptInterface("MobileRegistration")
                webView.webChromeClient = null
                webView.webViewClient = WebViewClient()
                (webView.parent as? ViewGroup)?.removeView(webView)
                webView.destroy()
            }
        }
        super.onDestroy()
    }
}
