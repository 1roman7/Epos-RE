package ru.epos.fast

import android.content.Intent
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.net.Uri
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

class LoginActivity : AppCompatActivity() {

    private val scope = CoroutineScope(
        Dispatchers.Main + SupervisorJob() + CoroutineExceptionHandler { _, _ -> }
    )
    private lateinit var palette: NativePalette
    private lateinit var progressOverlay: LinearLayout
    private var credentialsDialog: AlertDialog? = null
    private var supportDialog: AlertDialog? = null
    private var dialogErrorCard: TextView? = null
    private var dialogLoginBtn: Button? = null
    private var authInFlight = false
    private var navigatingToMain = false

    private val registrationLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == RESULT_OK) {
            val regLogin = result.data?.getStringExtra("reg_login").orEmpty()
            val regPass = result.data?.getStringExtra("reg_password").orEmpty()
            if (regLogin.isNotBlank() && regPass.isNotBlank()) {
                performPasswordLogin(regLogin, regPass)
            }
        }
    }

    private val oauthLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == RESULT_OK) {
            openMainActivity()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        if (RustCore.hasActiveSession(this)) {
            openMainActivity()
            return
        }

        palette = NativeThemeHelper.resolve(this)
        NativeThemeHelper.applySystemBars(this, palette)

        val rootFrame = FrameLayout(this).apply {
            setBackgroundColor(palette.bg)
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
        }

        ViewCompat.setOnApplyWindowInsetsListener(rootFrame) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }

        val scroll = ScrollView(this).apply {
            isFillViewport = true
            setBackgroundColor(Color.TRANSPARENT)
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
            )
        }

        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(20), dp(14), dp(20), dp(18))
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
        }

        // Top bar: small 12-petal scalloped badge + "ЭПОС" / "Вход в систему"
        val topBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply {
                bottomMargin = dp(20)
            }
        }
        val miniBadge = ImageView(this).apply {
            contentDescription = "ЭПОС"
            NativeThemeHelper.applyScallopedLogo(this, palette, paddingDp = 7)
            layoutParams = LinearLayout.LayoutParams(dp(40), dp(40)).apply {
                marginEnd = dp(12)
            }
        }
        val brandCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        brandCol.addView(TextView(this).apply {
            text = "ЭПОС"
            textSize = 18f
            typeface = Typeface.create(if (palette.isGuofeng) "serif" else "sans-serif", Typeface.BOLD)
            setTextColor(palette.onSurface)
            includeFontPadding = false
        })
        brandCol.addView(TextView(this).apply {
            text = "Вход в систему"
            textSize = 12.5f
            setTextColor(palette.onSurfaceVariant)
            setPadding(0, dp(1), 0, 0)
        })
        topBar.addView(miniBadge)
        topBar.addView(brandCol)
        content.addView(topBar)

        // Hero card (Cobalt 32dp rounded card in Pixel, double gold-bordered sapphire plaque in Guofeng)
        val heroCard = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            background = NativeThemeHelper.heroCardBackground(this@LoginActivity, palette)
            setPadding(dp(24), dp(34), dp(24), dp(30))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply {
                bottomMargin = dp(20)
            }
        }

        val heroBadge = ImageView(this).apply {
            contentDescription = "Логотип ЭПОС"
            NativeThemeHelper.applyScallopedLogo(this, palette, paddingDp = 24)
            layoutParams = LinearLayout.LayoutParams(dp(116), dp(116)).apply {
                bottomMargin = dp(22)
            }
        }
        heroCard.addView(heroBadge)

        val heroTitle = TextView(this).apply {
            text = "Электронная пермская\nобразовательная\nсистема"
            gravity = Gravity.CENTER
            textSize = 24f
            typeface = Typeface.create(if (palette.isGuofeng) "serif" else "sans-serif", Typeface.BOLD)
            setLineSpacing(dp(4).toFloat(), 1f)
            setTextColor(palette.heroTitleColor)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply {
                bottomMargin = dp(18)
            }
        }
        heroCard.addView(heroTitle)

        // Expressive wavy divider
        val wavyDivider = NativeThemeHelper.WavyDividerView(this, palette.wavyColor).apply {
            layoutParams = LinearLayout.LayoutParams(dp(132), dp(16))
        }
        heroCard.addView(wavyDivider)
        content.addView(heroCard)

        // Primary action button: "Вход через ЕСИА"
        val esiaPrimaryBtn = Button(this).apply {
            text = "Вход через ЕСИА"
            textSize = 15.5f
            isAllCaps = false
            typeface = Typeface.DEFAULT_BOLD
            stateListAnimator = null
            setTextColor(palette.onPrimary)
            background = NativeThemeHelper.primaryButtonBackground(this@LoginActivity, palette)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(54),
            ).apply {
                bottomMargin = dp(12)
            }
            setOnClickListener {
                oauthLauncher.launch(Intent(this@LoginActivity, EsiaLoginActivity::class.java).apply {
                    putExtra("oauth_mode", "esia")
                })
            }
        }
        content.addView(esiaPrimaryBtn)

        // Secondary action button: "Вход по логину / Регистрация" (opens themed modal dialog)
        val loginDialogBtn = Button(this).apply {
            text = "Вход по логину / Регистрация"
            textSize = 14.5f
            isAllCaps = false
            typeface = Typeface.DEFAULT_BOLD
            stateListAnimator = null
            setTextColor(palette.onSecondaryContainer)
            background = NativeThemeHelper.secondaryButtonBackground(this@LoginActivity, palette)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(50),
            ).apply {
                bottomMargin = dp(16)
            }
            setOnClickListener { showCredentialsDialog() }
        }
        content.addView(loginDialogBtn)

        content.addView(View(this).apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
        })

        // Footer version + links
        content.addView(TextView(this).apply {
            text = "Версия ${BuildConfig.VERSION_NAME}"
            textSize = 13f
            setTextColor(palette.muted)
            gravity = Gravity.CENTER
            setPadding(dp(8), dp(8), dp(8), dp(4))
        })

        content.addView(TextView(this).apply {
            text = "Политика конфиденциальности"
            textSize = 13.5f
            setTextColor(palette.onSurfaceVariant)
            paintFlags = paintFlags or Paint.UNDERLINE_TEXT_FLAG
            gravity = Gravity.CENTER
            setPadding(dp(12), dp(6), dp(12), dp(4))
            setOnClickListener {
                runCatching {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(EposApiClient.TERMS_URL)).apply {
                        addCategory(Intent.CATEGORY_BROWSABLE)
                    })
                }
            }
        })

        content.addView(TextView(this).apply {
            text = "Написать в техподдержку"
            textSize = 13.5f
            setTextColor(palette.onSurfaceVariant)
            paintFlags = paintFlags or Paint.UNDERLINE_TEXT_FLAG
            gravity = Gravity.CENTER
            setPadding(dp(12), dp(4), dp(12), dp(8))
            setOnClickListener { showSupportDialog() }
        })

        // Full-screen loading overlay
        progressOverlay = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            visibility = View.GONE
            isClickable = true
            setBackgroundColor(palette.overlayScrim)
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
            )
            addView(ProgressBar(this@LoginActivity).apply {
                NativeThemeHelper.tintSpinner(this, palette)
                layoutParams = LinearLayout.LayoutParams(dp(44), dp(44)).apply { bottomMargin = dp(14) }
            })
            addView(TextView(this@LoginActivity).apply {
                text = "Авторизация в ЭПОС..."
                setTextColor(palette.onSurface)
                textSize = 15f
                typeface = Typeface.DEFAULT_BOLD
            })
        }

        scroll.addView(content)
        rootFrame.addView(scroll)
        rootFrame.addView(progressOverlay)
        setContentView(rootFrame)

        val expiredNotice = intent?.getStringExtra("session_expired_notice").orEmpty()
        if (expiredNotice.isNotBlank()) {
            Toast.makeText(this, expiredNotice, Toast.LENGTH_LONG).show()
        }
    }

    private fun showCredentialsDialog() {
        var passVisible = false
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(22), dp(22), dp(22), dp(18))
        }

        container.addView(TextView(this).apply {
            text = "Вход по логину"
            textSize = 20f
            typeface = Typeface.create(if (palette.isGuofeng) "serif" else "sans-serif", Typeface.BOLD)
            setTextColor(palette.onSurface)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply { bottomMargin = dp(4) }
        })
        container.addView(TextView(this).apply {
            text = "Используйте логин и пароль ЭПОС, permkrai.ru или регистрацию"
            textSize = 13f
            setTextColor(palette.onSurfaceVariant)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply { bottomMargin = dp(14) }
        })

        val loginBox = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = NativeThemeHelper.inputBoxBackground(this@LoginActivity, palette)
            setPadding(dp(14), dp(8), dp(14), dp(8))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply { bottomMargin = dp(10) }
        }
        loginBox.addView(TextView(this).apply {
            text = "Логин"
            textSize = 11.5f
            setTextColor(palette.muted)
        })
        val loginInput = EditText(this).apply {
            hint = "Введите логин ЭПОС"
            background = null
            textSize = 15f
            setTextColor(palette.onSurface)
            setHintTextColor(palette.muted)
            isSingleLine = true
            setPadding(0, dp(3), 0, dp(2))
        }
        loginBox.addView(loginInput)
        container.addView(loginBox)

        val passWrap = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = NativeThemeHelper.inputBoxBackground(this@LoginActivity, palette)
            setPadding(dp(14), dp(8), dp(6), dp(8))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply { bottomMargin = dp(12) }
        }
        val passCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        passCol.addView(TextView(this).apply {
            text = "Пароль"
            textSize = 11.5f
            setTextColor(palette.muted)
        })
        val passInput = EditText(this).apply {
            hint = "Введите пароль"
            background = null
            textSize = 15f
            setTextColor(palette.onSurface)
            setHintTextColor(palette.muted)
            isSingleLine = true
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            setPadding(0, dp(3), 0, dp(2))
        }
        passCol.addView(passInput)

        val togglePassBtn = ImageButton(this).apply {
            setImageResource(android.R.drawable.ic_menu_view)
            setColorFilter(palette.onSurfaceVariant)
            setBackgroundColor(Color.TRANSPARENT)
            contentDescription = "Показать пароль"
            setPadding(dp(8), dp(6), dp(8), dp(6))
            setOnClickListener {
                passVisible = !passVisible
                passInput.inputType = if (passVisible) {
                    InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD
                } else {
                    InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
                }
                passInput.setSelection(passInput.text?.length ?: 0)
            }
        }
        passWrap.addView(passCol)
        passWrap.addView(togglePassBtn)
        container.addView(passWrap)

        val errorCard = TextView(this).apply {
            visibility = View.GONE
            background = NativeThemeHelper.roundedCard(
                context = this@LoginActivity,
                fill = palette.errorBg,
                radiusDp = if (palette.isGuofeng) 10f else 14f,
                strokeColor = palette.errorBorder,
                strokeDp = 1f,
            )
            setTextColor(palette.errorText)
            textSize = 13f
            setPadding(dp(12), dp(9), dp(12), dp(9))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply { bottomMargin = dp(12) }
        }
        container.addView(errorCard)
        dialogErrorCard = errorCard

        val submitBtn = Button(this).apply {
            text = "Войти"
            textSize = 15f
            typeface = Typeface.DEFAULT_BOLD
            isEnabled = !authInFlight
            NativeThemeHelper.styleDialogButton(this, isPrimary = true, palette = palette)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(48),
            ).apply { bottomMargin = dp(10) }
            setOnClickListener {
                performPasswordLogin(loginInput.text.toString().trim(), passInput.text.toString())
            }
        }
        container.addView(submitBtn)
        dialogLoginBtn = submitBtn

        val actionRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply { bottomMargin = dp(6) }
        }
        val sudirBtn = Button(this).apply {
            text = "permkrai.ru"
            textSize = 13f
            typeface = Typeface.DEFAULT_BOLD
            NativeThemeHelper.styleDialogButton(this, isPrimary = false, palette = palette)
            layoutParams = LinearLayout.LayoutParams(0, dp(42), 1f).apply { marginEnd = dp(6) }
            setOnClickListener {
                credentialsDialog?.dismiss()
                oauthLauncher.launch(Intent(this@LoginActivity, EsiaLoginActivity::class.java).apply {
                    putExtra("oauth_mode", "sudir")
                })
            }
        }
        val regBtn = Button(this).apply {
            text = "Регистрация"
            textSize = 13f
            typeface = Typeface.DEFAULT_BOLD
            NativeThemeHelper.styleDialogButton(this, isPrimary = false, palette = palette)
            layoutParams = LinearLayout.LayoutParams(0, dp(42), 1f).apply { marginStart = dp(6) }
            setOnClickListener {
                credentialsDialog?.dismiss()
                registrationLauncher.launch(Intent(this@LoginActivity, RegistrationActivity::class.java))
            }
        }
        actionRow.addView(sudirBtn)
        actionRow.addView(regBtn)
        container.addView(actionRow)

        val closeBtn = TextView(this).apply {
            text = "Закрыть"
            textSize = 13.5f
            gravity = Gravity.CENTER
            setTextColor(palette.muted)
            setPadding(dp(8), dp(8), dp(8), dp(2))
            setOnClickListener { credentialsDialog?.dismiss() }
        }
        container.addView(closeBtn)

        credentialsDialog?.dismiss()
        val dialog = AlertDialog.Builder(this)
            .setView(container)
            .create()
        dialog.setOnShowListener {
            NativeThemeHelper.styleAlertDialog(this, dialog, palette)
        }
        dialog.setOnDismissListener {
            dialogErrorCard = null
            dialogLoginBtn = null
            if (credentialsDialog === dialog) credentialsDialog = null
        }
        credentialsDialog = dialog
        dialog.show()
    }

    private fun showSupportDialog() {
        supportDialog?.dismiss()
        val dialog = AlertDialog.Builder(this)
            .setTitle("Техподдержка ЭПОС")
            .setMessage(
                "Войдите через кнопку «Вход через ЕСИА» с подтверждённой учётной записью Госуслуг (ЕСИА).\n\n" +
                    "Если привязка ещё не настроена или нужен вход по логину/паролю — откройте «Вход по логину / Регистрация».\n\n" +
                    "Связь с разработчиком: @lx_lox3"
            )
            .setPositiveButton("Закрыть", null)
            .create()
        dialog.setOnShowListener {
            NativeThemeHelper.styleAlertDialog(this, dialog, palette)
        }
        dialog.setOnDismissListener {
            if (supportDialog === dialog) supportDialog = null
        }
        supportDialog = dialog
        dialog.show()
    }

    override fun onResume() {
        super.onResume()
        if (RustCore.hasActiveSession(this)) {
            openMainActivity()
        }
    }

    private fun performPasswordLogin(login: String, password: String) {
        if (login.isBlank()) {
            showError("Введите логин")
            return
        }
        if (password.isBlank()) {
            showError("Введите пароль")
            return
        }
        if (authInFlight) return
        authInFlight = true
        dialogErrorCard?.visibility = View.GONE
        dialogLoginBtn?.isEnabled = false
        progressOverlay.visibility = View.VISIBLE

        scope.launch {
            try {
                val outcome = EposApiClient.loginWithPassword(this@LoginActivity, login, password)
                if (isFinishing || isDestroyed) return@launch
                if (outcome.success) {
                    credentialsDialog?.dismiss()
                    openMainActivity()
                } else {
                    showError(outcome.message)
                }
            } finally {
                authInFlight = false
                if (!isFinishing && !isDestroyed) {
                    progressOverlay.visibility = View.GONE
                    dialogLoginBtn?.isEnabled = true
                }
            }
        }
    }

    private fun showError(msg: String) {
        val card = dialogErrorCard
        if (card != null && credentialsDialog?.isShowing == true) {
            card.text = msg
            card.visibility = View.VISIBLE
        } else {
            Toast.makeText(this, msg, Toast.LENGTH_LONG).show()
        }
    }

    private fun openMainActivity() {
        if (navigatingToMain || isFinishing || isDestroyed) return
        navigatingToMain = true
        startActivity(Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK
        })
        finish()
    }

    private fun dp(v: Int): Int = NativeThemeHelper.dp(this, v)

    override fun onDestroy() {
        credentialsDialog?.dismiss()
        credentialsDialog = null
        supportDialog?.dismiss()
        supportDialog = null
        scope.cancel()
        super.onDestroy()
    }
}
