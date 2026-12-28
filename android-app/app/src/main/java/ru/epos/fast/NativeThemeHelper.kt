package ru.epos.fast

import android.app.Activity
import android.content.Context
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.drawable.ClipDrawable
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.LayerDrawable
import android.graphics.drawable.RippleDrawable
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.ImageView
import android.widget.ProgressBar
import androidx.appcompat.app.AlertDialog
import androidx.core.content.ContextCompat
import androidx.core.graphics.drawable.DrawableCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

data class NativePalette(
    val uiStyle: String,
    val isGuofeng: Boolean,
    val isDark: Boolean,
    val bg: Int,
    val heroCardBg: Int,
    val heroCardBorder: Int,
    val surface: Int,
    val surfaceHigh: Int,
    val primary: Int,
    val onPrimary: Int,
    val primaryContainer: Int,
    val onPrimaryContainer: Int,
    val secondaryContainer: Int,
    val onSecondaryContainer: Int,
    val onSurface: Int,
    val onSurfaceVariant: Int,
    val muted: Int,
    val outline: Int,
    val wavyColor: Int,
    val badgeBg: Int,
    val badgeStroke: Int,
    val badgeIcon: Int,
    val heroTitleColor: Int,
    val heroSubColor: Int,
    val errorBg: Int,
    val errorBorder: Int,
    val errorText: Int,
    val overlayScrim: Int,
    val goldAccent: Int,
)

object NativeThemeHelper {

    fun dp(context: Context, value: Int): Int =
        (value * context.resources.displayMetrics.density).toInt()

    fun dpF(context: Context, value: Float): Float =
        value * context.resources.displayMetrics.density

    private fun isSystemNightMode(context: Context): Boolean {
        val uiMode = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
        return uiMode == Configuration.UI_MODE_NIGHT_YES
    }

    fun resolve(context: Context): NativePalette {
        val rawStyle = runCatching { RustCore.getStringPref(context, "uiStyle", "pixel") }
            .getOrDefault("pixel")
        val uiStyle = MarkNotificationHelper.normalizeStyle(rawStyle)
        if (uiStyle == "guofeng") {
            return guofengPalette()
        }
        val themeMode = runCatching { RustCore.getStringPref(context, "themeMode", "auto") }
            .getOrDefault("auto")
        val isDark = when (themeMode) {
            "dark" -> true
            "light" -> false
            else -> isSystemNightMode(context)
        }
        val seed = runCatching { RustCore.getStringPref(context, "pixelSeed", "blue") }
            .getOrDefault("blue")
        return pixelPalette(seed, isDark)
    }

    private fun guofengPalette(): NativePalette {
        val gold = Color.parseColor("#E8C872")
        val goldBright = Color.parseColor("#F6DC9D")
        return NativePalette(
            uiStyle = "guofeng",
            isGuofeng = true,
            isDark = true,
            bg = Color.parseColor("#05082B"),
            heroCardBg = Color.parseColor("#091540"),
            heroCardBorder = gold,
            surface = Color.parseColor("#0D1B4E"),
            surfaceHigh = Color.parseColor("#071138"),
            primary = Color.parseColor("#1B2CC1"),
            onPrimary = goldBright,
            primaryContainer = Color.parseColor("#1A2F82"),
            onPrimaryContainer = goldBright,
            secondaryContainer = Color.parseColor("#0F205C"),
            onSecondaryContainer = Color.parseColor("#D8EBFF"),
            onSurface = Color.parseColor("#FAF2E1"),
            onSurfaceVariant = Color.parseColor("#D8EBFF"),
            muted = Color.parseColor("#8AC8D3"),
            outline = Color.argb(120, 232, 200, 114),
            wavyColor = gold,
            badgeBg = Color.parseColor("#132770"),
            badgeStroke = gold,
            badgeIcon = goldBright,
            heroTitleColor = Color.parseColor("#FAF2E1"),
            heroSubColor = goldBright,
            errorBg = Color.parseColor("#44141B"),
            errorBorder = Color.parseColor("#F87171"),
            errorText = Color.parseColor("#FECACA"),
            overlayScrim = Color.argb(236, 5, 8, 43),
            goldAccent = gold,
        )
    }

    private fun pixelPalette(seed: String, isDark: Boolean): NativePalette {
        if (isDark) {
            return when (seed) {
                "sage" -> NativePalette(
                    uiStyle = "pixel",
                    isGuofeng = false,
                    isDark = true,
                    bg = Color.parseColor("#101512"),
                    heroCardBg = Color.parseColor("#163C24"),
                    heroCardBorder = Color.argb(46, 154, 215, 163),
                    surface = Color.parseColor("#1C241F"),
                    surfaceHigh = Color.parseColor("#26312A"),
                    primary = Color.parseColor("#9AD7A3"),
                    onPrimary = Color.parseColor("#063818"),
                    primaryContainer = Color.parseColor("#1F4E2D"),
                    onPrimaryContainer = Color.parseColor("#C4F1C9"),
                    secondaryContainer = Color.parseColor("#26312A"),
                    onSecondaryContainer = Color.parseColor("#D3E7D8"),
                    onSurface = Color.parseColor("#E4EFE7"),
                    onSurfaceVariant = Color.parseColor("#BBD0C1"),
                    muted = Color.parseColor("#869B8D"),
                    outline = Color.argb(34, 215, 238, 222),
                    wavyColor = Color.parseColor("#87C391"),
                    badgeBg = Color.parseColor("#9AD7A3"),
                    badgeStroke = Color.TRANSPARENT,
                    badgeIcon = Color.parseColor("#063818"),
                    heroTitleColor = Color.parseColor("#E9F6EC"),
                    heroSubColor = Color.parseColor("#BBD0C1"),
                    errorBg = Color.parseColor("#3F1819"),
                    errorBorder = Color.parseColor("#F87171"),
                    errorText = Color.parseColor("#FCA5A5"),
                    overlayScrim = Color.argb(236, 16, 21, 18),
                    goldAccent = Color.parseColor("#9AD7A3"),
                )
                "terracotta" -> NativePalette(
                    uiStyle = "pixel",
                    isGuofeng = false,
                    isDark = true,
                    bg = Color.parseColor("#181110"),
                    heroCardBg = Color.parseColor("#592418"),
                    heroCardBorder = Color.argb(48, 255, 180, 162),
                    surface = Color.parseColor("#291E1C"),
                    surfaceHigh = Color.parseColor("#352724"),
                    primary = Color.parseColor("#FFB4A2"),
                    onPrimary = Color.parseColor("#5D190A"),
                    primaryContainer = Color.parseColor("#7C2D1C"),
                    onPrimaryContainer = Color.parseColor("#FFDAD2"),
                    secondaryContainer = Color.parseColor("#352724"),
                    onSecondaryContainer = Color.parseColor("#F5DDD8"),
                    onSurface = Color.parseColor("#F4E6E3"),
                    onSurfaceVariant = Color.parseColor("#D8C1BC"),
                    muted = Color.parseColor("#A98E88"),
                    outline = Color.argb(34, 248, 222, 216),
                    wavyColor = Color.parseColor("#E59B88"),
                    badgeBg = Color.parseColor("#FFB4A2"),
                    badgeStroke = Color.TRANSPARENT,
                    badgeIcon = Color.parseColor("#5D190A"),
                    heroTitleColor = Color.parseColor("#FFF0EC"),
                    heroSubColor = Color.parseColor("#E6C8C1"),
                    errorBg = Color.parseColor("#471718"),
                    errorBorder = Color.parseColor("#F87171"),
                    errorText = Color.parseColor("#FCA5A5"),
                    overlayScrim = Color.argb(236, 24, 17, 16),
                    goldAccent = Color.parseColor("#FFB4A2"),
                )
                "violet" -> NativePalette(
                    uiStyle = "pixel",
                    isGuofeng = false,
                    isDark = true,
                    bg = Color.parseColor("#121318"),
                    heroCardBg = Color.parseColor("#392766"),
                    heroCardBorder = Color.argb(48, 208, 188, 255),
                    surface = Color.parseColor("#1E1F26"),
                    surfaceHigh = Color.parseColor("#2A2B36"),
                    primary = Color.parseColor("#D0BCFF"),
                    onPrimary = Color.parseColor("#371E72"),
                    primaryContainer = Color.parseColor("#4F378B"),
                    onPrimaryContainer = Color.parseColor("#EADDFF"),
                    secondaryContainer = Color.parseColor("#2A2B36"),
                    onSecondaryContainer = Color.parseColor("#E5DDF7"),
                    onSurface = Color.parseColor("#ECE8F6"),
                    onSurfaceVariant = Color.parseColor("#C8C1D8"),
                    muted = Color.parseColor("#988FAD"),
                    outline = Color.argb(36, 232, 222, 248),
                    wavyColor = Color.parseColor("#B6A0EE"),
                    badgeBg = Color.parseColor("#D0BCFF"),
                    badgeStroke = Color.TRANSPARENT,
                    badgeIcon = Color.parseColor("#371E72"),
                    heroTitleColor = Color.parseColor("#F3EEFF"),
                    heroSubColor = Color.parseColor("#CFC7E2"),
                    errorBg = Color.parseColor("#41181F"),
                    errorBorder = Color.parseColor("#F87171"),
                    errorText = Color.parseColor("#FCA5A5"),
                    overlayScrim = Color.argb(236, 18, 19, 24),
                    goldAccent = Color.parseColor("#D0BCFF"),
                )
                else -> NativePalette(
                    uiStyle = "pixel",
                    isGuofeng = false,
                    isDark = true,
                    bg = Color.parseColor("#0F1115"),
                    heroCardBg = Color.parseColor("#093E73"),
                    heroCardBorder = Color.argb(56, 168, 199, 250),
                    surface = Color.parseColor("#1E1F26"),
                    surfaceHigh = Color.parseColor("#282A30"),
                    primary = Color.parseColor("#A8C7FA"),
                    onPrimary = Color.parseColor("#062E6F"),
                    primaryContainer = Color.parseColor("#223B6B"),
                    onPrimaryContainer = Color.parseColor("#D3E3FD"),
                    secondaryContainer = Color.parseColor("#282A30"),
                    onSecondaryContainer = Color.parseColor("#E6E8F0"),
                    onSurface = Color.parseColor("#E6E8F0"),
                    onSurfaceVariant = Color.parseColor("#BCC3D4"),
                    muted = Color.parseColor("#8E96AA"),
                    outline = Color.argb(36, 226, 232, 248),
                    wavyColor = Color.parseColor("#8CB4F2"),
                    badgeBg = Color.parseColor("#A8C7FA"),
                    badgeStroke = Color.TRANSPARENT,
                    badgeIcon = Color.parseColor("#062E6F"),
                    heroTitleColor = Color.parseColor("#F4F8FF"),
                    heroSubColor = Color.parseColor("#C7D9F6"),
                    errorBg = Color.parseColor("#3F171A"),
                    errorBorder = Color.parseColor("#F87171"),
                    errorText = Color.parseColor("#FCA5A5"),
                    overlayScrim = Color.argb(236, 15, 17, 21),
                    goldAccent = Color.parseColor("#A8C7FA"),
                )
            }
        }

        // Light Porcelain modes
        return when (seed) {
            "sage" -> NativePalette(
                uiStyle = "pixel",
                isGuofeng = false,
                isDark = false,
                bg = Color.parseColor("#F6FAF7"),
                heroCardBg = Color.parseColor("#C4F1C9"),
                heroCardBorder = Color.argb(34, 31, 109, 57),
                surface = Color.parseColor("#FFFFFF"),
                surfaceHigh = Color.parseColor("#E0ECE3"),
                primary = Color.parseColor("#1F6D39"),
                onPrimary = Color.WHITE,
                primaryContainer = Color.parseColor("#C4F1C9"),
                onPrimaryContainer = Color.parseColor("#042910"),
                secondaryContainer = Color.parseColor("#DCECE0"),
                onSecondaryContainer = Color.parseColor("#14281A"),
                onSurface = Color.parseColor("#142218"),
                onSurfaceVariant = Color.parseColor("#3D5343"),
                muted = Color.parseColor("#5C7062"),
                outline = Color.argb(30, 14, 42, 22),
                wavyColor = Color.parseColor("#1F6D39"),
                badgeBg = Color.parseColor("#1F6D39"),
                badgeStroke = Color.TRANSPARENT,
                badgeIcon = Color.WHITE,
                heroTitleColor = Color.parseColor("#062E13"),
                heroSubColor = Color.parseColor("#1C4B2B"),
                errorBg = Color.parseColor("#FEEBEC"),
                errorBorder = Color.parseColor("#DC2626"),
                errorText = Color.parseColor("#B42318"),
                overlayScrim = Color.argb(238, 246, 250, 247),
                goldAccent = Color.parseColor("#1F6D39"),
            )
            "terracotta" -> NativePalette(
                uiStyle = "pixel",
                isGuofeng = false,
                isDark = false,
                bg = Color.parseColor("#FFF8F6"),
                heroCardBg = Color.parseColor("#FFDAD2"),
                heroCardBorder = Color.argb(34, 161, 62, 39),
                surface = Color.parseColor("#FFFFFF"),
                surfaceHigh = Color.parseColor("#F6E2DD"),
                primary = Color.parseColor("#A13E27"),
                onPrimary = Color.WHITE,
                primaryContainer = Color.parseColor("#FFDAD2"),
                onPrimaryContainer = Color.parseColor("#3D0E04"),
                secondaryContainer = Color.parseColor("#F5E1DC"),
                onSecondaryContainer = Color.parseColor("#331B15"),
                onSurface = Color.parseColor("#241714"),
                onSurfaceVariant = Color.parseColor("#5E443E"),
                muted = Color.parseColor("#7B625C"),
                outline = Color.argb(30, 68, 22, 12),
                wavyColor = Color.parseColor("#A13E27"),
                badgeBg = Color.parseColor("#A13E27"),
                badgeStroke = Color.TRANSPARENT,
                badgeIcon = Color.WHITE,
                heroTitleColor = Color.parseColor("#3D0E04"),
                heroSubColor = Color.parseColor("#6B2A1B"),
                errorBg = Color.parseColor("#FEEBEC"),
                errorBorder = Color.parseColor("#DC2626"),
                errorText = Color.parseColor("#B42318"),
                overlayScrim = Color.argb(238, 255, 248, 246),
                goldAccent = Color.parseColor("#A13E27"),
            )
            "violet" -> NativePalette(
                uiStyle = "pixel",
                isGuofeng = false,
                isDark = false,
                bg = Color.parseColor("#FAF8FF"),
                heroCardBg = Color.parseColor("#E8DEF8"),
                heroCardBorder = Color.argb(34, 103, 80, 164),
                surface = Color.parseColor("#FFFFFF"),
                surfaceHigh = Color.parseColor("#EDE7F8"),
                primary = Color.parseColor("#6750A4"),
                onPrimary = Color.WHITE,
                primaryContainer = Color.parseColor("#E8DEF8"),
                onPrimaryContainer = Color.parseColor("#21005D"),
                secondaryContainer = Color.parseColor("#EAE3F8"),
                onSecondaryContainer = Color.parseColor("#221A35"),
                onSurface = Color.parseColor("#1E182B"),
                onSurfaceVariant = Color.parseColor("#4B425E"),
                muted = Color.parseColor("#6B637D"),
                outline = Color.argb(30, 45, 22, 88),
                wavyColor = Color.parseColor("#6750A4"),
                badgeBg = Color.parseColor("#6750A4"),
                badgeStroke = Color.TRANSPARENT,
                badgeIcon = Color.WHITE,
                heroTitleColor = Color.parseColor("#21005D"),
                heroSubColor = Color.parseColor("#4B357E"),
                errorBg = Color.parseColor("#FEEBEC"),
                errorBorder = Color.parseColor("#DC2626"),
                errorText = Color.parseColor("#B42318"),
                overlayScrim = Color.argb(238, 250, 248, 255),
                goldAccent = Color.parseColor("#6750A4"),
            )
            else -> NativePalette(
                uiStyle = "pixel",
                isGuofeng = false,
                isDark = false,
                bg = Color.parseColor("#F4F7FC"),
                heroCardBg = Color.parseColor("#D3E3FD"),
                heroCardBorder = Color.argb(36, 11, 87, 208),
                surface = Color.parseColor("#FFFFFF"),
                surfaceHigh = Color.parseColor("#E5ECF7"),
                primary = Color.parseColor("#0B57D0"),
                onPrimary = Color.WHITE,
                primaryContainer = Color.parseColor("#D3E3FD"),
                onPrimaryContainer = Color.parseColor("#041E49"),
                secondaryContainer = Color.parseColor("#E1E8F6"),
                onSecondaryContainer = Color.parseColor("#182338"),
                onSurface = Color.parseColor("#1A1C22"),
                onSurfaceVariant = Color.parseColor("#464C5B"),
                muted = Color.parseColor("#666E80"),
                outline = Color.argb(30, 22, 31, 52),
                wavyColor = Color.parseColor("#0B57D0"),
                badgeBg = Color.parseColor("#0B57D0"),
                badgeStroke = Color.TRANSPARENT,
                badgeIcon = Color.WHITE,
                heroTitleColor = Color.parseColor("#041E49"),
                heroSubColor = Color.parseColor("#1C3D75"),
                errorBg = Color.parseColor("#FEEBEC"),
                errorBorder = Color.parseColor("#DC2626"),
                errorText = Color.parseColor("#B42318"),
                overlayScrim = Color.argb(238, 244, 247, 252),
                goldAccent = Color.parseColor("#0B57D0"),
            )
        }
    }

    @Suppress("DEPRECATION")
    fun applySystemBars(activity: Activity, palette: NativePalette) {
        WindowCompat.setDecorFitsSystemWindows(activity.window, false)
        activity.window.statusBarColor = palette.bg
        activity.window.navigationBarColor = palette.bg
        WindowInsetsControllerCompat(activity.window, activity.window.decorView).apply {
            isAppearanceLightStatusBars = !palette.isDark
            isAppearanceLightNavigationBars = !palette.isDark
        }
    }

    fun roundedCard(
        context: Context,
        fill: Int,
        radiusDp: Float,
        strokeColor: Int = Color.TRANSPARENT,
        strokeDp: Float = 0f,
    ): GradientDrawable = GradientDrawable().apply {
        setColor(fill)
        cornerRadius = dpF(context, radiusDp)
        if (strokeDp > 0f && strokeColor != Color.TRANSPARENT) {
            setStroke(dpF(context, strokeDp).toInt().coerceAtLeast(1), strokeColor)
        }
    }

    fun heroCardBackground(context: Context, palette: NativePalette): Drawable {
        return if (palette.isGuofeng) {
            GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                intArrayOf(
                    Color.parseColor("#0D1E5A"),
                    Color.parseColor("#091540"),
                    Color.parseColor("#061033"),
                ),
            ).apply {
                cornerRadius = dpF(context, 20f)
                setStroke(dpF(context, 1.5f).toInt().coerceAtLeast(1), palette.heroCardBorder)
            }
        } else {
            roundedCard(
                context = context,
                fill = palette.heroCardBg,
                radiusDp = 32f,
                strokeColor = palette.heroCardBorder,
                strokeDp = 1f,
            )
        }
    }

    fun primaryButtonBackground(context: Context, palette: NativePalette): Drawable {
        val base: Drawable = if (palette.isGuofeng) {
            GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                intArrayOf(Color.parseColor("#253CD6"), Color.parseColor("#142480")),
            ).apply {
                cornerRadius = dpF(context, 14f)
                setStroke(dpF(context, 1.5f).toInt().coerceAtLeast(1), palette.goldAccent)
            }
        } else {
            GradientDrawable().apply {
                setColor(palette.primary)
                cornerRadius = dpF(context, 999f)
            }
        }
        val rippleColor = if (palette.isDark && !palette.isGuofeng) {
            Color.argb(46, 0, 0, 0)
        } else {
            Color.argb(56, 255, 255, 255)
        }
        return RippleDrawable(ColorStateList.valueOf(rippleColor), base, base)
    }

    fun secondaryButtonBackground(context: Context, palette: NativePalette): Drawable {
        val base: Drawable = if (palette.isGuofeng) {
            GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                intArrayOf(Color.parseColor("#10215E"), Color.parseColor("#091540")),
            ).apply {
                cornerRadius = dpF(context, 14f)
                setStroke(dpF(context, 1f).toInt().coerceAtLeast(1), palette.outline)
            }
        } else {
            GradientDrawable().apply {
                setColor(palette.secondaryContainer)
                cornerRadius = dpF(context, 999f)
                setStroke(dpF(context, 1f).toInt().coerceAtLeast(1), palette.outline)
            }
        }
        val rippleColor = if (palette.isDark) {
            Color.argb(40, 255, 255, 255)
        } else {
            Color.argb(30, 0, 0, 0)
        }
        return RippleDrawable(ColorStateList.valueOf(rippleColor), base, base)
    }

    fun inputBoxBackground(context: Context, palette: NativePalette): Drawable =
        roundedCard(
            context = context,
            fill = if (palette.isGuofeng) palette.surfaceHigh else palette.bg,
            radiusDp = if (palette.isGuofeng) 12f else 16f,
            strokeColor = palette.outline,
            strokeDp = 1f,
        )

    fun styleHorizontalProgress(context: Context, bar: ProgressBar, palette: NativePalette) {
        val track = GradientDrawable().apply {
            setColor(palette.surfaceHigh)
            cornerRadius = dpF(context, 999f)
        }
        val fill = GradientDrawable().apply {
            setColor(if (palette.isGuofeng) palette.goldAccent else palette.primary)
            cornerRadius = dpF(context, 999f)
        }
        val clipped = ClipDrawable(fill, Gravity.START, ClipDrawable.HORIZONTAL)
        val layers = LayerDrawable(arrayOf<Drawable>(track, clipped)).apply {
            setId(0, android.R.id.background)
            setId(1, android.R.id.progress)
        }
        bar.progressDrawable = layers
    }

    fun tintSpinner(bar: ProgressBar, palette: NativePalette) {
        val color = if (palette.isGuofeng) palette.goldAccent else palette.primary
        bar.indeterminateTintList = ColorStateList.valueOf(color)
    }

    fun tintedLogoDrawable(context: Context, tintColor: Int): Drawable? {
        val raw = ContextCompat.getDrawable(context, R.drawable.ic_logo)?.mutate() ?: return null
        val wrapped = DrawableCompat.wrap(raw)
        DrawableCompat.setTint(wrapped, tintColor)
        return wrapped
    }

    fun applyScallopedLogo(imageView: ImageView, palette: NativePalette, paddingDp: Int) {
        val ctx = imageView.context
        val pad = dp(ctx, paddingDp)
        imageView.background = ScallopedCookieDrawable(
            fillColor = palette.badgeBg,
            strokeColor = palette.badgeStroke,
            strokeWidthPx = if (palette.isGuofeng) dpF(ctx, 1.8f) else 0f,
            petals = 12,
        )
        imageView.setImageDrawable(tintedLogoDrawable(ctx, palette.badgeIcon))
        imageView.scaleType = ImageView.ScaleType.FIT_CENTER
        imageView.setPadding(pad, pad, pad, pad)
    }

    fun styleAlertDialog(context: Context, dialog: AlertDialog, palette: NativePalette) {
        dialog.window?.setBackgroundDrawable(
            roundedCard(
                context = context,
                fill = palette.surface,
                radiusDp = if (palette.isGuofeng) 18f else 28f,
                strokeColor = if (palette.isGuofeng) palette.heroCardBorder else palette.outline,
                strokeDp = if (palette.isGuofeng) 1.5f else 1f,
            ),
        )
        val titleId = context.resources.getIdentifier("alertTitle", "id", context.packageName)
            .takeIf { it != 0 }
            ?: androidx.appcompat.R.id.alertTitle
        dialog.findViewById<android.widget.TextView>(titleId)?.setTextColor(palette.onSurface)
        dialog.findViewById<android.widget.TextView>(android.R.id.message)?.setTextColor(palette.onSurfaceVariant)
        dialog.getButton(AlertDialog.BUTTON_POSITIVE)?.apply {
            isAllCaps = false
            setTextColor(if (palette.isGuofeng) palette.goldAccent else palette.primary)
        }
        dialog.getButton(AlertDialog.BUTTON_NEGATIVE)?.apply {
            isAllCaps = false
            setTextColor(palette.onSurfaceVariant)
        }
        dialog.getButton(AlertDialog.BUTTON_NEUTRAL)?.apply {
            isAllCaps = false
            setTextColor(palette.muted)
        }
    }

    fun styleDialogButton(btn: Button, isPrimary: Boolean, palette: NativePalette) {
        val ctx = btn.context
        btn.isAllCaps = false
        btn.stateListAnimator = null
        if (isPrimary) {
            btn.background = primaryButtonBackground(ctx, palette)
            btn.setTextColor(palette.onPrimary)
        } else {
            btn.background = secondaryButtonBackground(ctx, palette)
            btn.setTextColor(palette.onSecondaryContainer)
        }
    }

    /**
     * Smooth 12-petal Material 3 Expressive scalloped cookie shape.
     */
    class ScallopedCookieDrawable(
        private val fillColor: Int,
        private val strokeColor: Int = Color.TRANSPARENT,
        private val strokeWidthPx: Float = 0f,
        private val petals: Int = 12,
    ) : Drawable() {
        private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.FILL
            color = fillColor
        }
        private val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            color = strokeColor
            strokeWidth = strokeWidthPx
            strokeJoin = Paint.Join.ROUND
        }
        private val path = Path()
        private val cachedBounds = Rect()
        private var hasPath = false

        override fun onBoundsChange(bounds: Rect) {
            super.onBoundsChange(bounds)
            rebuildPath(bounds)
        }

        private fun rebuildPath(b: Rect) {
            cachedBounds.set(b)
            if (b.isEmpty) {
                path.reset()
                hasPath = false
                return
            }
            val cx = b.exactCenterX()
            val cy = b.exactCenterY()
            val halfStroke = if (strokeWidthPx > 0f && strokeColor != Color.TRANSPARENT) strokeWidthPx else 0f
            val baseR = (minOf(b.width(), b.height()) * 0.5f - halfStroke).coerceAtLeast(1f)
            val steps = 180
            path.reset()
            for (i in 0..steps) {
                val angle = (2.0 * PI * i) / steps
                val radius = baseR * (0.875 + 0.125 * cos(petals * angle)).toFloat()
                val x = cx + radius * cos(angle).toFloat()
                val y = cy + radius * sin(angle).toFloat()
                if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
            }
            path.close()
            hasPath = true
        }

        override fun draw(canvas: Canvas) {
            val b = bounds
            if (b.isEmpty) return
            if (!hasPath || cachedBounds != b) {
                rebuildPath(b)
            }
            if (!hasPath) return
            canvas.drawPath(path, fillPaint)
            val halfStroke = if (strokeWidthPx > 0f && strokeColor != Color.TRANSPARENT) strokeWidthPx else 0f
            if (halfStroke > 0f) {
                canvas.drawPath(path, strokePaint)
            }
        }

        override fun setAlpha(alpha: Int) {
            fillPaint.alpha = alpha
            strokePaint.alpha = alpha
            invalidateSelf()
        }

        override fun setColorFilter(colorFilter: ColorFilter?) {
            fillPaint.colorFilter = colorFilter
            strokePaint.colorFilter = colorFilter
            invalidateSelf()
        }

        @Deprecated("Deprecated in Java")
        override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
    }

    /**
     * Smooth Material 3 Expressive wavy horizontal divider.
     */
    class WavyDividerView(context: Context, color: Int) : View(context) {
        private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            this.color = color
            strokeWidth = dpF(context, 2.2f)
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
        }
        private val path = Path()
        private val amplitude = dpF(context, 2.8f)
        private val wavelength = dpF(context, 22f)
        private var hasPath = false

        override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
            super.onSizeChanged(w, h, oldw, oldh)
            rebuildPath(w, h)
        }

        private fun rebuildPath(wInt: Int, hInt: Int) {
            val w = wInt.toFloat()
            if (w <= 0f || hInt <= 0) {
                path.reset()
                hasPath = false
                return
            }
            val cy = hInt * 0.5f
            val pad = paint.strokeWidth
            path.reset()
            var x = pad
            val endX = (w - pad).coerceAtLeast(pad)
            val step = 2f
            var first = true
            while (x <= endX) {
                val y = cy + amplitude * sin((x - pad) * 2.0 * PI / wavelength).toFloat()
                if (first) {
                    path.moveTo(x, y)
                    first = false
                } else {
                    path.lineTo(x, y)
                }
                x += step
            }
            hasPath = true
        }

        override fun onDraw(canvas: Canvas) {
            super.onDraw(canvas)
            if (width <= 0 || height <= 0) return
            if (!hasPath) rebuildPath(width, height)
            if (hasPath) {
                canvas.drawPath(path, paint)
            }
        }
    }
}
