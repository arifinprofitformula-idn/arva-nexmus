package tech.arvakreasidigital.nexmus

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.util.AttributeSet
import android.view.View
import android.view.animation.DecelerateInterpolator
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * Lightweight decorative emerald-blue dotted orbital globe for the Midnight Navy connection panel.
 * Purely visual (hidden from TalkBack), animates in once on reveal and stops completely when idle/hidden.
 */
class OrbitalGlobeView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : View(context, attrs, defStyleAttr) {

    private data class DotPoint(
        val x: Float,
        val y: Float,
        val radius: Float,
        val baseAlpha: Float,
        val isEmerald: Boolean
    )

    private val spherePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val rimPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = resources.displayMetrics.density * 1.1f
        color = Color.parseColor("#7A4BB9E8")
    }
    private val orbitBackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = resources.displayMetrics.density * 0.9f
    }
    private val orbitFrontPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = resources.displayMetrics.density * 1.35f
    }
    private val dotPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val nodeGlowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val nodeCorePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
        color = Color.parseColor("#E5FFF9")
    }

    private val orbitRect = RectF()
    private val dots = ArrayList<DotPoint>(900)
    private var sphereRadius = 0f
    private var centerX = 0f
    private var centerY = 0f

    private var isConnectedVisual = false
    private var revealProgress = 1f
    private var hasAnimatedEntrance = false
    private var entranceAnimator: ValueAnimator? = null

    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        isFocusable = false
        isClickable = false
    }

    fun setConnected(connected: Boolean) {
        if (isConnectedVisual == connected) return
        isConnectedVisual = connected
        updateShaders()
        invalidate()
    }

    fun playEntranceOnce() {
        if (hasAnimatedEntrance) return
        hasAnimatedEntrance = true
        if (!ValueAnimator.areAnimatorsEnabled()) {
            revealProgress = 1f
            invalidate()
            return
        }
        entranceAnimator?.cancel()
        revealProgress = 0f
        entranceAnimator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 520L
            interpolator = DecelerateInterpolator(2.0f)
            addUpdateListener { anim ->
                revealProgress = anim.animatedValue as Float
                invalidate()
            }
            start()
        }
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        if (w <= 0 || h <= 0) return

        // Place globe toward right edge so left fade leaves clean breathing room for text
        sphereRadius = min(w * 0.43f, h * 0.42f)
        centerX = w * 0.62f
        centerY = h * 0.50f

        val rx = sphereRadius * 1.42f
        val ry = sphereRadius * 0.40f
        orbitRect.set(-rx, -ry, rx, ry)

        buildDots(sphereRadius)
        updateShaders()
    }

    private fun buildDots(r: Float) {
        dots.clear()
        val dp = resources.displayMetrics.density
        val steps = 22
        for (j in -steps..steps) {
            val lat = j * PI / (steps * 2.08)
            val cosLat = cos(lat)
            val sinLat = sin(lat)
            val count = (cosLat * 76).roundToInt().coerceAtLeast(1)
            for (i in 0 until count) {
                val lng = i * PI * 2.0 / count + 0.62
                val z = cosLat * cos(lng)
                if (z < 0.0) continue
                val x = (r * cosLat * sin(lng)).toFloat()
                val y = (r * sinLat).toFloat()
                val wave = sin(lng * 4.0 + lat * 5.0) +
                    cos(lng * 8.0 - lat * 3.0) +
                    sin(14.0 * lat - lng * 2.0)
                val alpha = ((if (wave > 0.05) 0.90 else 0.32) * (0.48 + z * 0.52)).toFloat()
                val rad = ((0.65 + z * 0.62) * dp).toFloat()
                val emerald = y < (-x * 0.38f)
                dots.add(DotPoint(x, y, rad, alpha, emerald))
            }
        }
    }

    private fun updateShaders() {
        if (sphereRadius <= 0f) return
        val c0 = if (isConnectedVisual) Color.parseColor("#07685B") else Color.parseColor("#24344D")
        val c1 = if (isConnectedVisual) Color.parseColor("#0D455E") else Color.parseColor("#18253A")
        val c2 = Color.parseColor("#0A1F42")

        spherePaint.shader = RadialGradient(
            sphereRadius * 0.50f,
            -sphereRadius * 0.55f,
            sphereRadius * 1.1f,
            intArrayOf(c0, c1, c2),
            floatArrayOf(0f, 0.55f, 1f),
            Shader.TileMode.CLAMP
        )

        val orbitStart = Color.TRANSPARENT
        val orbitMidBack = if (isConnectedVisual) Color.parseColor("#4400DFB0") else Color.parseColor("#2694A3B8")
        val orbitEndBack = if (isConnectedVisual) Color.parseColor("#6600DFB0") else Color.parseColor("#3394A3B8")
        orbitBackPaint.shader = LinearGradient(
            orbitRect.left, 0f, orbitRect.right, 0f,
            intArrayOf(orbitStart, orbitMidBack, orbitEndBack),
            floatArrayOf(0f, 0.42f, 1f),
            Shader.TileMode.CLAMP
        )

        val orbitMidFront = if (isConnectedVisual) Color.parseColor("#AA59E8EA") else Color.parseColor("#4D94A3B8")
        val orbitEndFront = if (isConnectedVisual) Color.parseColor("#CC59E8EA") else Color.parseColor("#6694A3B8")
        orbitFrontPaint.shader = LinearGradient(
            orbitRect.left, 0f, orbitRect.right, 0f,
            intArrayOf(orbitStart, orbitMidFront, orbitEndFront),
            floatArrayOf(0f, 0.40f, 1f),
            Shader.TileMode.CLAMP
        )
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        if (sphereRadius <= 0f || width <= 0 || height <= 0) return

        val baseStateAlpha = if (isConnectedVisual) 1.0f else 0.52f
        val animAlpha = (0.15f + 0.85f * revealProgress) * baseStateAlpha
        val animScale = 0.94f + 0.06f * revealProgress
        val animAngleDeg = -19.5f - (1f - revealProgress) * 6f

        canvas.save()
        canvas.translate(centerX, centerY)
        canvas.scale(animScale, animScale)
        canvas.rotate(animAngleDeg)

        // 1. Back half of single elliptical orbit ring
        orbitBackPaint.alpha = (255 * animAlpha).roundToInt().coerceIn(0, 255)
        canvas.drawArc(orbitRect, 180f, 180f, false, orbitBackPaint)

        // 2. Sphere base fill + soft rim
        spherePaint.alpha = (255 * animAlpha).roundToInt().coerceIn(0, 255)
        canvas.drawCircle(0f, 0f, sphereRadius, spherePaint)
        rimPaint.alpha = (120 * animAlpha).roundToInt().coerceIn(0, 255)
        canvas.drawCircle(0f, 0f, sphereRadius, rimPaint)

        // 3. Dotted network points with smooth left-side fade so left text always stays crystal clear
        val emeraldColor = if (isConnectedVisual) Color.parseColor("#46FFD5") else Color.parseColor("#94A3B8")
        val blueColor = if (isConnectedVisual) Color.parseColor("#50AAFF") else Color.parseColor("#64748B")

        for (i in 0 until dots.size) {
            val d = dots[i]
            val fadeFactor = ((d.x + sphereRadius * 0.95f) / (sphereRadius * 1.15f)).coerceIn(0f, 1f)
            if (fadeFactor <= 0.02f) continue
            dotPaint.color = if (d.isEmerald) emeraldColor else blueColor
            dotPaint.alpha = (255 * d.baseAlpha * fadeFactor * animAlpha).roundToInt().coerceIn(0, 255)
            canvas.drawCircle(d.x, d.y, d.radius, dotPaint)
        }

        // 4. Front half of single elliptical orbit ring
        orbitFrontPaint.alpha = (255 * animAlpha).roundToInt().coerceIn(0, 255)
        canvas.drawArc(orbitRect, 0f, 180f, false, orbitFrontPaint)

        // 5. Three subtle beacon nodes (emerald glow)
        if (isConnectedVisual) {
            val dp = resources.displayMetrics.density
            val nodes = arrayOf(
                floatArrayOf(-sphereRadius * 0.54f, sphereRadius * 0.30f),
                floatArrayOf(sphereRadius * 0.62f, -sphereRadius * 0.56f),
                floatArrayOf(sphereRadius * 0.20f, sphereRadius * 0.72f)
            )
            nodeGlowPaint.color = Color.parseColor("#48FFDC")
            for (n in nodes) {
                nodeGlowPaint.alpha = (85 * animAlpha).roundToInt().coerceIn(0, 255)
                canvas.drawCircle(n[0], n[1], 5.5f * dp, nodeGlowPaint)
                nodeCorePaint.alpha = (240 * animAlpha).roundToInt().coerceIn(0, 255)
                canvas.drawCircle(n[0], n[1], 2.2f * dp, nodeCorePaint)
            }
        }

        canvas.restore()
    }

    override fun onVisibilityChanged(changedView: View, visibility: Int) {
        super.onVisibilityChanged(changedView, visibility)
        if (visibility != VISIBLE) {
            entranceAnimator?.cancel()
            revealProgress = 1f
        }
    }

    override fun onDetachedFromWindow() {
        entranceAnimator?.cancel()
        entranceAnimator = null
        super.onDetachedFromWindow()
    }
}
