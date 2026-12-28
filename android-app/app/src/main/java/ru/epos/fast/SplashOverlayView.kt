package ru.epos.fast

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.view.animation.LinearInterpolator
import android.widget.FrameLayout
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.PI
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.random.Random

/**
 * Remote-configurable cold-launch splash overlay.
 *
 * Reads `splash/splash.json` and its images directly from the active Hot-UI OTA
 * bundle (`filesDir/ui_ota_active/splash/...`), falling back safely to APK
 * `assets/www/splash/...`. This lets future splash updates ship remotely via
 * the normal Hot-UI zip with zero APK reinstall.
 *
 * When `mode == "web"` and `webEntry` points to a local HTML file inside the
 * Hot-UI bundle, MainActivity mounts a WebView splash instead; this view still
 * provides the instant frame-0 background color underneath.
 */
@SuppressLint("ViewConstructor")
class SplashOverlayView(
    context: Context,
    val config: RemoteSplashConfig,
    private val otaManager: OtaUpdateManager,
    private val skipNativeRendering: Boolean = config.mode == "web",
) : FrameLayout(context) {

    data class WifiConfig(
        val enabled: Boolean,
        val layers: List<String>,
        val cycleMs: Long,
        val glowColor: Int,
    )

    data class SnowConfig(
        val enabled: Boolean,
        val count: Int,
        val minRadiusDp: Float,
        val maxRadiusDp: Float,
        val speed: Float,
        val drift: Float,
        val opacity: Float,
        val color: Int,
    )

    data class ExitConfig(
        val durationMs: Long,
        val scaleTo: Float,
    )

    data class RemoteSplashConfig(
        val mode: String,
        val webEntry: String,
        val bgColor: Int,
        val bgImage: String,
        val bgGravity: String,
        val logoImage: String,
        val logoWidthFraction: Float,
        val logoMinWidthDp: Float,
        val logoMaxWidthDp: Float,
        val logoTopFraction: Float,
        val logoGapTitleDp: Float,
        val titleImage: String,
        val titleImageWidthFraction: Float,
        val titleImageMinWidthDp: Float,
        val titleImageMaxWidthDp: Float,
        val title: String,
        val titleColor: Int,
        val titleSizeSp: Float,
        val titleLetterSpacing: Float,
        val subtitle: String,
        val subtitleColor: Int,
        val subtitleSizeSp: Float,
        val wifi: WifiConfig,
        val snow: SnowConfig,
        val minDisplayMs: Long,
        val maxHoldMs: Long,
        val exit: ExitConfig,
        val rawJson: String,
    ) {
        companion object {
            fun defaultConfig(): RemoteSplashConfig = RemoteSplashConfig(
                mode = "native",
                webEntry = "",
                bgColor = Color.parseColor("#000424"),
                bgImage = "splash/winter-bg.webp",
                bgGravity = "bottom",
                logoImage = "splash/bear-body.webp",
                logoWidthFraction = 0.295f,
                logoMinWidthDp = 112f,
                logoMaxWidthDp = 152f,
                logoTopFraction = 0.285f,
                logoGapTitleDp = 18f,
                titleImage = "splash/wordmark.webp",
                titleImageWidthFraction = 0.288f,
                titleImageMinWidthDp = 108f,
                titleImageMaxWidthDp = 148f,
                title = "ЭПОС",
                titleColor = Color.WHITE,
                titleSizeSp = 32f,
                titleLetterSpacing = 0.08f,
                subtitle = "",
                subtitleColor = Color.parseColor("#A8C7FA"),
                subtitleSizeSp = 13.5f,
                wifi = WifiConfig(
                    enabled = true,
                    layers = listOf(
                        "splash/wifi-arc-1.webp",
                        "splash/wifi-arc-2.webp",
                        "splash/wifi-arc-3.webp",
                    ),
                    cycleMs = 1600L,
                    glowColor = Color.parseColor("#00E5C8"),
                ),
                snow = SnowConfig(
                    enabled = true,
                    count = 58,
                    minRadiusDp = 0.7f,
                    maxRadiusDp = 2.3f,
                    speed = 1.0f,
                    drift = 1.0f,
                    opacity = 0.75f,
                    color = Color.WHITE,
                ),
                minDisplayMs = 1550L,
                maxHoldMs = 4500L,
                exit = ExitConfig(durationMs = 620L, scaleTo = 1.028f),
                rawJson = "{}",
            )

            private fun parseColorSafe(raw: String?, fallback: Int): Int {
                if (raw.isNullOrBlank()) return fallback
                return runCatching { Color.parseColor(raw.trim()) }.getOrDefault(fallback)
            }

            fun load(otaManager: OtaUpdateManager): RemoteSplashConfig {
                val defaults = defaultConfig()
                val rawBytes = otaManager.openSplashAssetBytes("splash/splash.json") ?: return defaults
                val rawText = runCatching { rawBytes.toString(Charsets.UTF_8) }.getOrNull()?.trim().orEmpty()
                if (rawText.isEmpty()) return defaults
                val obj = runCatching { JSONObject(rawText) }.getOrNull() ?: return defaults

                val wifiObj = obj.optJSONObject("wifi")
                val wifiLayers = mutableListOf<String>()
                val layersArr: JSONArray? = wifiObj?.optJSONArray("layers")
                if (layersArr != null) {
                    for (i in 0 until layersArr.length()) {
                        val s = layersArr.optString(i, "").trim()
                        if (s.isNotEmpty()) wifiLayers.add(s)
                    }
                }
                if (wifiLayers.isEmpty()) {
                    wifiLayers.addAll(defaults.wifi.layers)
                }

                val snowObj = obj.optJSONObject("snow")
                val exitObj = obj.optJSONObject("exit")

                return RemoteSplashConfig(
                    mode = obj.optString("mode", defaults.mode).trim().lowercase().ifBlank { "native" },
                    webEntry = obj.optString("webEntry", "").trim(),
                    bgColor = parseColorSafe(obj.optString("bgColor", ""), defaults.bgColor),
                    bgImage = obj.optString("bgImage", defaults.bgImage).trim(),
                    bgGravity = obj.optString("bgGravity", defaults.bgGravity).trim().lowercase().ifBlank { "bottom" },
                    logoImage = obj.optString("logoImage", defaults.logoImage).trim(),
                    logoWidthFraction = obj.optDouble("logoWidthFraction", defaults.logoWidthFraction.toDouble()).toFloat().coerceIn(0.16f, 0.72f),
                    logoMinWidthDp = obj.optDouble("logoMinWidthDp", defaults.logoMinWidthDp.toDouble()).toFloat().coerceIn(64f, 240f),
                    logoMaxWidthDp = obj.optDouble("logoMaxWidthDp", defaults.logoMaxWidthDp.toDouble()).toFloat().coerceIn(80f, 300f),
                    logoTopFraction = obj.optDouble("logoTopFraction", defaults.logoTopFraction.toDouble()).toFloat().coerceIn(0.08f, 0.60f),
                    logoGapTitleDp = obj.optDouble("logoGapTitleDp", defaults.logoGapTitleDp.toDouble()).toFloat().coerceIn(0f, 64f),
                    titleImage = obj.optString("titleImage", defaults.titleImage).trim(),
                    titleImageWidthFraction = obj.optDouble("titleImageWidthFraction", defaults.titleImageWidthFraction.toDouble()).toFloat().coerceIn(0.14f, 0.72f),
                    titleImageMinWidthDp = obj.optDouble("titleImageMinWidthDp", defaults.titleImageMinWidthDp.toDouble()).toFloat().coerceIn(60f, 240f),
                    titleImageMaxWidthDp = obj.optDouble("titleImageMaxWidthDp", defaults.titleImageMaxWidthDp.toDouble()).toFloat().coerceIn(80f, 300f),
                    title = obj.optString("title", defaults.title),
                    titleColor = parseColorSafe(obj.optString("titleColor", ""), defaults.titleColor),
                    titleSizeSp = obj.optDouble("titleSizeSp", defaults.titleSizeSp.toDouble()).toFloat().coerceIn(14f, 54f),
                    titleLetterSpacing = obj.optDouble("titleLetterSpacing", defaults.titleLetterSpacing.toDouble()).toFloat().coerceIn(-0.05f, 0.30f),
                    subtitle = obj.optString("subtitle", defaults.subtitle).trim(),
                    subtitleColor = parseColorSafe(obj.optString("subtitleColor", ""), defaults.subtitleColor),
                    subtitleSizeSp = obj.optDouble("subtitleSizeSp", defaults.subtitleSizeSp.toDouble()).toFloat().coerceIn(10f, 22f),
                    wifi = WifiConfig(
                        enabled = wifiObj?.optBoolean("enabled", defaults.wifi.enabled) ?: defaults.wifi.enabled,
                        layers = wifiLayers,
                        cycleMs = (wifiObj?.optLong("cycleMs", defaults.wifi.cycleMs) ?: defaults.wifi.cycleMs).coerceIn(650L, 4500L),
                        glowColor = parseColorSafe(wifiObj?.optString("glowColor", "") ?: "", defaults.wifi.glowColor),
                    ),
                    snow = SnowConfig(
                        enabled = snowObj?.optBoolean("enabled", defaults.snow.enabled) ?: defaults.snow.enabled,
                        count = (snowObj?.optInt("count", defaults.snow.count) ?: defaults.snow.count).coerceIn(0, 140),
                        minRadiusDp = (snowObj?.optDouble("minRadiusDp", defaults.snow.minRadiusDp.toDouble())?.toFloat() ?: defaults.snow.minRadiusDp).coerceIn(0.4f, 5f),
                        maxRadiusDp = (snowObj?.optDouble("maxRadiusDp", defaults.snow.maxRadiusDp.toDouble())?.toFloat() ?: defaults.snow.maxRadiusDp).coerceIn(0.8f, 8f),
                        speed = (snowObj?.optDouble("speed", defaults.snow.speed.toDouble())?.toFloat() ?: defaults.snow.speed).coerceIn(0.2f, 3.0f),
                        drift = (snowObj?.optDouble("drift", defaults.snow.drift.toDouble())?.toFloat() ?: defaults.snow.drift).coerceIn(0f, 3.0f),
                        opacity = (snowObj?.optDouble("opacity", defaults.snow.opacity.toDouble())?.toFloat() ?: defaults.snow.opacity).coerceIn(0.05f, 1.0f),
                        color = parseColorSafe(snowObj?.optString("color", "") ?: "", defaults.snow.color),
                    ),
                    minDisplayMs = obj.optLong("minDisplayMs", defaults.minDisplayMs).coerceIn(0L, 3500L),
                    maxHoldMs = obj.optLong("maxHoldMs", defaults.maxHoldMs).coerceIn(1500L, 8000L),
                    exit = ExitConfig(
                        durationMs = (exitObj?.optLong("durationMs", defaults.exit.durationMs) ?: defaults.exit.durationMs).coerceIn(180L, 1200L),
                        scaleTo = (exitObj?.optDouble("scaleTo", defaults.exit.scaleTo.toDouble())?.toFloat() ?: defaults.exit.scaleTo).coerceIn(0.95f, 1.15f),
                    ),
                    rawJson = rawText,
                )
            }
        }
    }

    private class Snowflake(
        var x: Float,
        var y: Float,
        val radiusPx: Float,
        val speedY: Float,
        val driftAmpPx: Float,
        val driftFreq: Float,
        val phase: Float,
        val alpha: Float,
        val isSoft: Boolean,
    )

    private val density: Float = resources.displayMetrics.density.coerceAtLeast(1f)
    private val scaledDensity: Float = resources.displayMetrics.scaledDensity.coerceAtLeast(density)
    private var topInsetPx = 0
    private var bottomInsetPx = 0

    private var bgBitmap: Bitmap? = null
    private var logoBitmap: Bitmap? = null
    private var titleBitmap: Bitmap? = null
    private val wifiBitmaps = mutableListOf<Bitmap>()

    private val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    private val logoPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    private val wifiPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    private val wifiGlowPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val titlePaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textAlign = Paint.Align.CENTER
        typeface = Typeface.create("sans-serif", Typeface.BOLD)
    }
    private val subPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textAlign = Paint.Align.CENTER
        typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
    }
    private val snowSpritePaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    private var snowSpriteBitmap: Bitmap? = null
    private val snowDstRect = RectF()

    private val bgSrcRect = Rect()
    private val bgDstRect = RectF()
    private val logoDstRect = RectF()
    private val titleDstRect = RectF()
    private var titleBaselineY = 0f
    private var subBaselineY = 0f
    private var wifiGlowCx = 0f
    private var wifiGlowCy = 0f
    private var wifiGlowRadius = 0f

    private val snowflakes = ArrayList<Snowflake>()
    private var lastFrameNs = 0L
    private var animElapsedSec = 0f
    private var wifiCyclePhase = 0f
    private var frameAnimator: ValueAnimator? = null
    private var animationsStopped = false
    var attachedAtUptimeMs: Long = 0L
        private set

    init {
        layoutParams = LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT,
        )
        setWillNotDraw(false)
        setBackgroundColor(config.bgColor)
        isClickable = true
        isFocusable = true

        if (!skipNativeRendering) {
            loadBitmaps()
            initSnowflakes()
            if (config.snow.enabled && snowflakes.isNotEmpty()) {
                snowSpriteBitmap = createSnowSprite()
            }
        }

        ViewCompat.setOnApplyWindowInsetsListener(this) { _, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            if (topInsetPx != bars.top || bottomInsetPx != bars.bottom) {
                topInsetPx = bars.top
                bottomInsetPx = bars.bottom
                if (width > 0 && height > 0) {
                    computeLayoutRects(width.toFloat(), height.toFloat())
                }
                invalidate()
            }
            insets
        }
    }

    private fun decodeAssetBitmap(
        relPath: String,
        preferRgb565: Boolean = false,
        maxWidthPx: Int = 0,
        maxHeightPx: Int = 0,
    ): Bitmap? {
        if (relPath.isBlank()) return null
        val bytes = otaManager.openSplashAssetBytes(relPath) ?: return null
        return runCatching {
            val opts = BitmapFactory.Options()
            if (preferRgb565) {
                opts.inPreferredConfig = Bitmap.Config.RGB_565
            }
            if (maxWidthPx > 0 && maxHeightPx > 0) {
                val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
                val srcW = bounds.outWidth
                val srcH = bounds.outHeight
                if (srcW > 0 && srcH > 0) {
                    var sample = 1
                    while (srcW / (sample * 2) >= maxWidthPx && srcH / (sample * 2) >= maxHeightPx) {
                        sample *= 2
                    }
                    opts.inSampleSize = sample
                }
            }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)
        }.getOrNull()
    }

    private fun loadBitmaps() {
        val dm = resources.displayMetrics
        val targetW = dm.widthPixels.coerceAtLeast(1)
        val targetH = dm.heightPixels.coerceAtLeast(1)
        bgBitmap = decodeAssetBitmap(
            relPath = config.bgImage,
            preferRgb565 = true,
            maxWidthPx = targetW,
            maxHeightPx = targetH,
        )
        logoBitmap = decodeAssetBitmap(config.logoImage)
        titleBitmap = decodeAssetBitmap(config.titleImage)
        if (config.wifi.enabled) {
            for (rel in config.wifi.layers) {
                val bmp = decodeAssetBitmap(rel)
                if (bmp != null) {
                    wifiBitmaps.add(bmp)
                }
            }
        }
    }

    private fun initSnowflakes() {
        snowflakes.clear()
        if (!config.snow.enabled || config.snow.count <= 0) return
        val rng = Random(20261226)
        val minR = dp(config.snow.minRadiusDp)
        val maxR = max(minR + dp(0.2f), dp(config.snow.maxRadiusDp))
        for (i in 0 until config.snow.count) {
            val depth = rng.nextFloat() // 0 = distant tiny, 1 = foreground fluffy
            val r = minR + (maxR - minR) * (depth * depth * 0.72f + depth * 0.28f)
            val speedY = (0.032f + depth * 0.088f) * config.snow.speed
            val driftAmp = dp(4f + depth * 12f) * config.snow.drift
            val driftFreq = 0.55f + rng.nextFloat() * 0.95f
            val alpha = (0.28f + depth * 0.62f) * config.snow.opacity
            snowflakes.add(
                Snowflake(
                    x = rng.nextFloat(),
                    y = rng.nextFloat(),
                    radiusPx = r,
                    speedY = speedY,
                    driftAmpPx = driftAmp,
                    driftFreq = driftFreq,
                    phase = rng.nextFloat() * (PI * 2.0).toFloat(),
                    alpha = alpha.coerceIn(0.08f, 1f),
                    isSoft = depth > 0.62f,
                )
            )
        }
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        attachedAtUptimeMs = SystemClock.uptimeMillis()
        ViewCompat.requestApplyInsets(this)
        if (!skipNativeRendering) {
            startAnimations()
        }
    }

    override fun onWindowVisibilityChanged(visibility: Int) {
        super.onWindowVisibilityChanged(visibility)
        if (skipNativeRendering || animationsStopped) return
        val anim = frameAnimator ?: return
        if (visibility == View.VISIBLE) {
            if (anim.isPaused) {
                lastFrameNs = SystemClock.elapsedRealtimeNanos()
                anim.resume()
            }
        } else {
            if (anim.isRunning && !anim.isPaused) {
                anim.pause()
            }
        }
    }

    override fun onDetachedFromWindow() {
        stopAnimations()
        recycleBitmaps()
        super.onDetachedFromWindow()
    }

    private fun recycleBitmaps() {
        bgBitmap?.takeUnless { it.isRecycled }?.recycle()
        bgBitmap = null
        logoBitmap?.takeUnless { it.isRecycled }?.recycle()
        logoBitmap = null
        titleBitmap?.takeUnless { it.isRecycled }?.recycle()
        titleBitmap = null
        for (b in wifiBitmaps) {
            if (!b.isRecycled) b.recycle()
        }
        wifiBitmaps.clear()
        snowSpriteBitmap?.takeUnless { it.isRecycled }?.recycle()
        snowSpriteBitmap = null
    }

    private fun createSnowSprite(): Bitmap {
        val sz = 32
        val bmp = Bitmap.createBitmap(sz, sz, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        val half = sz * 0.5f
        val base = config.snow.color
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            shader = RadialGradient(
                half,
                half,
                half,
                intArrayOf(
                    withAlpha(base, 1.0f),
                    withAlpha(base, 0.55f),
                    withAlpha(base, 0.0f),
                ),
                floatArrayOf(0f, 0.38f, 1f),
                Shader.TileMode.CLAMP,
            )
        }
        c.drawCircle(half, half, half, p)
        return bmp
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        if (w <= 0 || h <= 0) return
        computeLayoutRects(w.toFloat(), h.toFloat())
    }

    private fun computeLayoutRects(w: Float, h: Float) {
        if (skipNativeRendering) return
        // Full-bleed background bitmap preserving winter landscape at bottom edge
        bgBitmap?.takeUnless { it.isRecycled }?.let { bg ->
            val bw = bg.width.toFloat()
            val bh = bg.height.toFloat()
            val viewAspect = w / h
            val bmpAspect = bw / bh
            if (bmpAspect > viewAspect) {
                // Bitmap wider than screen: crop left/right equally, keep full height
                val cropW = (bh * viewAspect).toInt().coerceIn(1, bg.width)
                val sx = (bg.width - cropW) / 2
                bgSrcRect.set(sx, 0, sx + cropW, bg.height)
                bgDstRect.set(0f, 0f, w, h)
            } else {
                // Screen taller than bitmap (e.g. 20:9): anchor to bottom so hills & river stay full!
                val drawH = w / bmpAspect
                bgSrcRect.set(0, 0, bg.width, bg.height)
                val dstTop = when (config.bgGravity) {
                    "top" -> 0f
                    "center" -> (h - drawH) * 0.5f
                    else -> h - drawH
                }
                bgDstRect.set(0f, dstTop, w, dstTop + drawH)
            }
        }

        val cx = w * 0.5f
        val logoW = (w * config.logoWidthFraction)
            .coerceIn(dp(config.logoMinWidthDp), dp(config.logoMaxWidthDp))
        val logoAspect = logoBitmap?.let { it.height.toFloat() / it.width.toFloat().coerceAtLeast(1f) } ?: 1.0645f
        val logoH = logoW * logoAspect
        val logoTop = (h * config.logoTopFraction).coerceAtLeast(topInsetPx + dp(24f))
        logoDstRect.set(cx - logoW * 0.5f, logoTop, cx + logoW * 0.5f, logoTop + logoH)

        // Subtle turquoise glow centered behind the Wi-Fi pocket inside the bear silhouette
        wifiGlowCx = logoDstRect.left + logoDstRect.width() * 0.65f
        wifiGlowCy = logoDstRect.top + logoDstRect.height() * 0.49f
        wifiGlowRadius = logoDstRect.width() * 0.25f
        wifiGlowPaint.shader = RadialGradient(
            wifiGlowCx,
            wifiGlowCy,
            wifiGlowRadius.coerceAtLeast(1f),
            intArrayOf(withAlpha(config.wifi.glowColor, 0.28f), Color.TRANSPARENT),
            floatArrayOf(0f, 1f),
            Shader.TileMode.CLAMP,
        )

        val titleTop = logoDstRect.bottom + dp(config.logoGapTitleDp)
        val tb = titleBitmap?.takeUnless { it.isRecycled }
        if (tb != null) {
            val tw = (w * config.titleImageWidthFraction)
                .coerceIn(dp(config.titleImageMinWidthDp), dp(config.titleImageMaxWidthDp))
            val th = tw * (tb.height.toFloat() / tb.width.toFloat().coerceAtLeast(1f))
            titleDstRect.set(cx - tw * 0.5f, titleTop, cx + tw * 0.5f, titleTop + th)
            subBaselineY = titleDstRect.bottom + dp(22f)
        } else {
            textPaint.color = config.titleColor
            textPaint.textSize = config.titleSizeSp * scaledDensity
            textPaint.letterSpacing = config.titleLetterSpacing
            val fm = textPaint.fontMetrics
            titleBaselineY = titleTop - fm.ascent
            subBaselineY = titleBaselineY + fm.descent + dp(18f)
        }

        subPaint.color = config.subtitleColor
        subPaint.textSize = config.subtitleSizeSp * scaledDensity
    }

    private fun startAnimations() {
        if (skipNativeRendering || frameAnimator != null || animationsStopped) return
        if (!ValueAnimator.areAnimatorsEnabled()) {
            // Accessibility reduced motion: show complete logo with all 3 Wi-Fi arcs visible
            wifiCyclePhase = 0.62f
            invalidate()
            return
        }
        lastFrameNs = SystemClock.elapsedRealtimeNanos()
        frameAnimator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 1000L
            repeatCount = ValueAnimator.INFINITE
            interpolator = LinearInterpolator()
            addUpdateListener {
                val nowNs = SystemClock.elapsedRealtimeNanos()
                val dtSec = ((nowNs - lastFrameNs) / 1_000_000_000.0).toFloat().coerceIn(0f, 0.05f)
                lastFrameNs = nowNs
                animElapsedSec += dtSec

                val cycleSec = (config.wifi.cycleMs / 1000f).coerceAtLeast(0.65f)
                wifiCyclePhase = (animElapsedSec % cycleSec) / cycleSec

                if (config.snow.enabled && snowflakes.isNotEmpty()) {
                    for (f in snowflakes) {
                        f.y += f.speedY * dtSec
                        if (f.y > 1.04f) {
                            f.y = -0.04f
                            f.x = ((f.x + 0.37f) % 1.0f)
                        }
                    }
                }
                invalidate()
            }
            start()
        }
    }

    fun freezeForSmoothExit() {
        stopAnimations()
        invalidate()
    }

    fun prepareHardwareLayerForExit() {
        stopAnimations()
        setLayerType(View.LAYER_TYPE_HARDWARE, null)
        invalidate()
    }

    fun releaseHardwareLayer() {
        if (layerType != View.LAYER_TYPE_NONE) {
            setLayerType(View.LAYER_TYPE_NONE, null)
        }
    }

    fun stopAnimations() {
        if (animationsStopped) return
        animationsStopped = true
        frameAnimator?.removeAllUpdateListeners()
        frameAnimator?.cancel()
        frameAnimator = null
    }

    override fun onDraw(canvas: Canvas) {
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return

        canvas.drawColor(config.bgColor)
        if (skipNativeRendering) return

        // 1. Background landscape (anchored to bottom so snowy hills/river never clip)
        bgBitmap?.takeUnless { it.isRecycled }?.let { bg ->
            canvas.drawBitmap(bg, bgSrcRect, bgDstRect, bgPaint)
        }

        // 2. Soft falling parallax snow behind the emblem (so bear stays crystal sharp)
        val sprite = snowSpriteBitmap?.takeUnless { it.isRecycled }
        if (config.snow.enabled && snowflakes.isNotEmpty() && sprite != null) {
            for (f in snowflakes) {
                if (f.isSoft) continue
                val sx = f.x * w + sin(animElapsedSec * f.driftFreq + f.phase) * f.driftAmpPx
                val sy = f.y * h
                val outerR = f.radiusPx * 1.45f
                snowDstRect.set(sx - outerR, sy - outerR, sx + outerR, sy + outerR)
                snowSpritePaint.alpha = (f.alpha * 0.85f * 255f).toInt().coerceIn(0, 255)
                canvas.drawBitmap(sprite, null, snowDstRect, snowSpritePaint)
            }
        }

        // 3. Soft cyan pulse glow inside the Wi-Fi pocket while arcs are lit
        if (config.wifi.enabled && wifiBitmaps.isNotEmpty() && wifiGlowRadius > 0f) {
            val arc1A = computeWifiArcAlpha(wifiCyclePhase, 0)
            val arc3A = computeWifiArcAlpha(wifiCyclePhase, min(2, wifiBitmaps.size - 1))
            val glowStrength = (arc1A * 0.45f + arc3A * 0.55f).coerceIn(0f, 1f)
            if (glowStrength > 0.02f) {
                wifiGlowPaint.alpha = (glowStrength * 255f).toInt().coerceIn(0, 255)
                canvas.drawCircle(wifiGlowCx, wifiGlowCy, wifiGlowRadius, wifiGlowPaint)
            }
        }

        // 4. Exact gradient bear + white laptop
        logoBitmap?.takeUnless { it.isRecycled }?.let { logo ->
            canvas.drawBitmap(logo, null, logoDstRect, logoPaint)
        }

        // 5. Sequential 1 -> 2 -> 3 animated turquoise Wi-Fi arcs (exact pixel registration)
        if (config.wifi.enabled && wifiBitmaps.isNotEmpty()) {
            for (i in wifiBitmaps.indices) {
                val bmp = wifiBitmaps[i]
                if (bmp.isRecycled) continue
                val a = computeWifiArcAlpha(wifiCyclePhase, i)
                if (a > 0.01f) {
                    wifiPaint.alpha = (a * 255f).toInt().coerceIn(0, 255)
                    canvas.drawBitmap(bmp, null, logoDstRect, wifiPaint)
                }
            }
        }

        // 6. Exact ЭПОС wordmark (image or live text fallback for future remote edits)
        val tb = titleBitmap?.takeUnless { it.isRecycled }
        if (tb != null) {
            canvas.drawBitmap(tb, null, titleDstRect, titlePaint)
        } else if (config.title.isNotEmpty()) {
            canvas.drawText(config.title, w * 0.5f, titleBaselineY, textPaint)
        }

        if (config.subtitle.isNotEmpty()) {
            canvas.drawText(config.subtitle, w * 0.5f, subBaselineY, subPaint)
        }

        // 7. Foreground larger soft snow flakes drifting gently across the whole scene
        if (config.snow.enabled && snowflakes.isNotEmpty() && sprite != null) {
            for (f in snowflakes) {
                if (!f.isSoft) continue
                val sx = f.x * w + sin(animElapsedSec * f.driftFreq + f.phase) * f.driftAmpPx
                val sy = f.y * h
                val outerR = f.radiusPx * 2.4f
                snowDstRect.set(sx - outerR, sy - outerR, sx + outerR, sy + outerR)
                snowSpritePaint.alpha = (f.alpha * 255f).toInt().coerceIn(0, 255)
                canvas.drawBitmap(sprite, null, snowDstRect, snowSpritePaint)
            }
        }
    }

    /**
     * Smooth 1 -> 2 -> 3 Wi-Fi bar reveal:
     *   - Arc 0 (smallest) lights up first
     *   - Arc 1 (middle) follows cleanly
     *   - Arc 2 (outer) completes the wave
     *   - All 3 hold briefly, then fade out softly to repeat.
     */
    private fun computeWifiArcAlpha(phaseRaw: Float, index: Int): Float {
        val t = ((phaseRaw % 1f) + 1f) % 1f
        val startIn = when (index) {
            0 -> 0.03f
            1 -> 0.19f
            else -> 0.35f
        }
        val endIn = startIn + 0.16f
        val startOut = 0.74f + index * 0.02f
        val endOut = startOut + 0.16f

        return when {
            t < startIn -> 0f
            t < endIn -> smoothStep((t - startIn) / (endIn - startIn))
            t < startOut -> 1f
            t < endOut -> 1f - smoothStep((t - startOut) / (endOut - startOut))
            else -> 0f
        }
    }

    private fun smoothStep(x: Float): Float {
        val c = x.coerceIn(0f, 1f)
        return c * c * (3f - 2f * c)
    }

    private fun dp(v: Float): Float = v * density

    private fun withAlpha(color: Int, fraction: Float): Int {
        val a = (Color.alpha(color) * fraction.coerceIn(0f, 1f) + 0.5f).toInt().coerceIn(0, 255)
        return Color.argb(a, Color.red(color), Color.green(color), Color.blue(color))
    }
}
