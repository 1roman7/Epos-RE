package ru.epos.fast

import android.content.Intent
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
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
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

class LoginActivity : AppCompatActivity() {

    private val scope = CoroutineScope(Dispatchers.Main + Job())
    private lateinit var loginInput: EditText
    private lateinit var passInput: EditText
    private lateinit var errorCard: TextView
    private lateinit var loginBtn: Button
    private lateinit var directAuthPanel: LinearLayout
    private lateinit var progressOverlay: LinearLayout
    private var passVisible = false

    private val registrationLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == RESULT_OK) {
            val regLogin = result.data?.getStringExtra("reg_login").orEmpty()
            val regPass = result.data?.getStringExtra("reg_password").orEmpty()
            if (regLogin.isNotBlank() && regPass.isNotBlank()) {
                directAuthPanel.visibility = View.VISIBLE
                loginInput.setText(regLogin)
                passInput.setText(regPass)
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

        val purple = Color.parseColor("#704ABB")
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = purple
        window.navigationBarColor = Color.WHITE
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = true
        }

        val rootFrame = FrameLayout(this).apply {
            setBackgroundColor(Color.WHITE)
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

        // Background: official school doodle wallpaper + curved #704ABB wave
        val bgDoodle = ImageView(this).apply {
            setImageResource(R.drawable.bg_main)
            scaleType = ImageView.ScaleType.CENTER_CROP
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
            )
        }
        val topWaveBg = ImageView(this).apply {
            setImageResource(R.drawable.ic_bg_menu_shape)
            scaleType = ImageView.ScaleType.FIT_XY
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                dp(520),
            ).apply {
                gravity = Gravity.TOP
            }
        }
        rootFrame.addView(bgDoodle)
        rootFrame.addView(topWaveBg)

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
            setPadding(dp(28), dp(28), dp(28), dp(20))
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
        }

        val logoIv = ImageView(this).apply {
            setImageResource(R.drawable.ic_logo)
            scaleType = ImageView.ScaleType.FIT_CENTER
            contentDescription = "ЭПОС"
            layoutParams = LinearLayout.LayoutParams(dp(94), dp(94)).apply {
                topMargin = dp(10)
                bottomMargin = dp(18)
            }
        }
        content.addView(logoIv)

        val titleTv = TextView(this).apply {
            text = "ЭЛЕКТРОННАЯ\nПЕРМСКАЯ\nОБРАЗОВАТЕЛЬНАЯ\nСИСТЕМА"
            gravity = Gravity.CENTER
            textSize = 20f
            typeface = Typeface.DEFAULT_BOLD
            setLineSpacing(dp(4).toFloat(), 1f)
            setTextColor(Color.WHITE)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply {
                bottomMargin = dp(22)
            }
        }
        content.addView(titleTv)

        // Primary white button "ВХОД ЧЕРЕЗ ЕСИА" (in-app WebView OAuth)
        val esiaPrimaryBtn = Button(this).apply {
            text = "ВХОД ЧЕРЕЗ ЕСИА"
            textSize = 15.5f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(purple)
            background = roundedBox(Color.WHITE, 10, Color.parseColor("#E6DCF7"), 1)
            elevation = dp(4).toFloat()
            layoutParams = LinearLayout.LayoutParams(dp(276), dp(50)).apply {
                bottomMargin = dp(14)
            }
            setOnClickListener {
                oauthLauncher.launch(Intent(this@LoginActivity, EsiaLoginActivity::class.java).apply {
                    putExtra("oauth_mode", "esia")
                })
            }
        }
        content.addView(esiaPrimaryBtn)

        // Secondary pill to reveal Login/Password/Registration/permkrai.ru
        val toggleDirectBtn = TextView(this).apply {
            text = "Вход по логину / Регистрация"
            textSize = 13.5f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(Color.WHITE)
            background = roundedBox(Color.parseColor("#2AFFFFFF"), 18, Color.parseColor("#66FFFFFF"), 1)
            setPadding(dp(16), dp(8), dp(16), dp(8))
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(14)
            }
        }
        content.addView(toggleDirectBtn)

        // Collapsible Classic Login/Password + Registration card
        directAuthPanel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
            background = roundedBox(Color.WHITE, 14, Color.parseColor("#E1DCEB"), 1)
            elevation = dp(6).toFloat()
            setPadding(dp(16), dp(16), dp(16), dp(16))
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(16)
            }
        }

        val loginBox = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = roundedBox(Color.parseColor("#F2F6F7"), 8, Color.parseColor("#E1EAEB"), 1)
            setPadding(dp(12), dp(6), dp(12), dp(6))
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(10)
            }
        }
        loginBox.addView(TextView(this).apply {
            text = "Логин"
            textSize = 11.5f
            setTextColor(Color.parseColor("#6F757B"))
        })
        loginInput = EditText(this).apply {
            hint = "Введите логин ЭПОС"
            background = null
            textSize = 15f
            setTextColor(Color.BLACK)
            setHintTextColor(Color.parseColor("#9AA2A8"))
            isSingleLine = true
            setPadding(0, dp(3), 0, dp(2))
        }
        loginBox.addView(loginInput)
        directAuthPanel.addView(loginBox)

        val passWrap = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = roundedBox(Color.parseColor("#F2F6F7"), 8, Color.parseColor("#E1EAEB"), 1)
            setPadding(dp(12), dp(6), dp(6), dp(6))
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(10)
            }
        }
        val passCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        passCol.addView(TextView(this).apply {
            text = "Пароль"
            textSize = 11.5f
            setTextColor(Color.parseColor("#6F757B"))
        })
        passInput = EditText(this).apply {
            hint = "Введите пароль"
            background = null
            textSize = 15f
            setTextColor(Color.BLACK)
            setHintTextColor(Color.parseColor("#9AA2A8"))
            isSingleLine = true
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            setPadding(0, dp(3), 0, dp(2))
        }
        passCol.addView(passInput)

        val togglePassBtn = ImageButton(this).apply {
            setImageResource(android.R.drawable.ic_menu_view)
            setColorFilter(Color.parseColor("#6F757B"))
            setBackgroundColor(Color.TRANSPARENT)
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
        directAuthPanel.addView(passWrap)

        errorCard = TextView(this).apply {
            visibility = View.GONE
            background = roundedBox(Color.parseColor("#FFF2F1"), 8, Color.parseColor("#FC685B"), 1)
            setTextColor(Color.parseColor("#C62828"))
            textSize = 13f
            setPadding(dp(10), dp(8), dp(10), dp(8))
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(10)
            }
        }
        directAuthPanel.addView(errorCard)

        loginBtn = Button(this).apply {
            text = "Войти"
            textSize = 15.5f
            isAllCaps = false
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(Color.WHITE)
            background = roundedBox(Color.parseColor("#00AFC6"), 22, Color.parseColor("#00AFC6"), 0)
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(44)).apply {
                bottomMargin = dp(10)
            }
            setOnClickListener {
                performPasswordLogin(loginInput.text.toString().trim(), passInput.text.toString())
            }
        }
        directAuthPanel.addView(loginBtn)

        val actionRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
        }
        val sudirBtn = Button(this).apply {
            text = "permkrai.ru"
            textSize = 12.5f
            isAllCaps = false
            setTextColor(Color.parseColor("#00AFC6"))
            background = roundedBox(Color.parseColor("#EAF8FA"), 18, Color.parseColor("#B5E8F0"), 1)
            layoutParams = LinearLayout.LayoutParams(0, dp(38), 1f).apply { marginEnd = dp(6) }
            setOnClickListener {
                oauthLauncher.launch(Intent(this@LoginActivity, EsiaLoginActivity::class.java).apply {
                    putExtra("oauth_mode", "sudir")
                })
            }
        }
        val regBtn = Button(this).apply {
            text = "Регистрация"
            textSize = 12.5f
            isAllCaps = false
            setTextColor(purple)
            background = roundedBox(Color.parseColor("#F3EEFB"), 18, Color.parseColor("#D5C4F3"), 1)
            layoutParams = LinearLayout.LayoutParams(0, dp(38), 1f).apply { marginStart = dp(6) }
            setOnClickListener {
                registrationLauncher.launch(Intent(this@LoginActivity, RegistrationActivity::class.java))
            }
        }
        actionRow.addView(sudirBtn)
        actionRow.addView(regBtn)
        directAuthPanel.addView(actionRow)

        toggleDirectBtn.setOnClickListener {
            directAuthPanel.visibility = if (directAuthPanel.visibility == View.VISIBLE) View.GONE else View.VISIBLE
        }
        content.addView(directAuthPanel)

        content.addView(View(this).apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
        })

        content.addView(TextView(this).apply {
            text = "Версия ${BuildConfig.VERSION_NAME}"
            textSize = 13.5f
            setTextColor(Color.parseColor("#333333"))
            gravity = Gravity.CENTER
            setPadding(dp(8), dp(10), dp(8), dp(4))
        })

        content.addView(TextView(this).apply {
            text = "Политика конфиденциальности"
            textSize = 13.5f
            setTextColor(Color.parseColor("#333333"))
            paintFlags = paintFlags or Paint.UNDERLINE_TEXT_FLAG
            gravity = Gravity.CENTER
            setPadding(dp(8), dp(4), dp(8), dp(4))
            setOnClickListener {
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(EposApiClient.TERMS_URL))) }
            }
        })

        content.addView(TextView(this).apply {
            text = "Написать в техподдержку"
            textSize = 13.5f
            setTextColor(Color.parseColor("#333333"))
            paintFlags = paintFlags or Paint.UNDERLINE_TEXT_FLAG
            gravity = Gravity.CENTER
            setPadding(dp(8), dp(4), dp(8), dp(8))
            setOnClickListener {
                AlertDialog.Builder(this@LoginActivity)
                    .setTitle("Техподдержка ЭПОС")
                    .setMessage(
                        "Войдите через кнопку «ВХОД ЧЕРЕЗ ЕСИА» с подтверждённой учётной записью Госуслуг (ЕСИА).\n\n" +
                            "Если привязка ещё не настроена или нужен вход по логину/паролю — откройте «Вход по логину / Регистрация»."
                    )
                    .setPositiveButton("Закрыть", null)
                    .show()
            }
        })

        progressOverlay = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            visibility = View.GONE
            setBackgroundColor(Color.parseColor("#E6FFFFFF"))
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
            )
            addView(ProgressBar(this@LoginActivity).apply {
                layoutParams = LinearLayout.LayoutParams(dp(42), dp(42)).apply { bottomMargin = dp(12) }
            })
            addView(TextView(this@LoginActivity).apply {
                text = "Авторизация в ЭПОС..."
                setTextColor(Color.parseColor("#333333"))
                textSize = 15f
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
        errorCard.visibility = View.GONE
        progressOverlay.visibility = View.VISIBLE
        loginBtn.isEnabled = false

        scope.launch {
            val outcome = EposApiClient.loginWithPassword(this@LoginActivity, login, password)
            progressOverlay.visibility = View.GONE
            loginBtn.isEnabled = true
            if (outcome.success) {
                openMainActivity()
            } else {
                showError(outcome.message)
            }
        }
    }

    private fun showError(msg: String) {
        errorCard.text = msg
        errorCard.visibility = View.VISIBLE
    }

    private fun openMainActivity() {
        startActivity(Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK
        })
        finish()
    }

    private fun roundedBox(fill: Int, radiusDp: Int, strokeColor: Int, strokeDp: Int): GradientDrawable =
        GradientDrawable().apply {
            setColor(fill)
            cornerRadius = dp(radiusDp).toFloat()
            if (strokeDp > 0) setStroke(dp(strokeDp), strokeColor)
        }

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }
}
