package tech.arvakreasidigital.nexmus

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.net.Uri
import android.provider.OpenableColumns
import android.widget.ImageView
import java.io.File
import java.io.FileOutputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.min

data class CustomAvatarUploadResult(
    val ok: Boolean,
    val avatarValue: String? = null,
    val message: String
)

/**
 * Manages the 4 official ARVA NEXMUS Tech Avatar presets (Siera, Arka, Lyra, Nova)
 * plus custom user-uploaded images with proportional 1:1 center-crop and size limits.
 */
object AvatarManager {

    const val DEFAULT_AVATAR = "Siera"
    val PRESET_NAMES = listOf("Siera", "Arka", "Lyra", "Nova")
    const val CUSTOM_PREFIX = "custom:"

    // Proportional custom upload limits
    private const val MAX_UPLOAD_BYTES = 5L * 1024L * 1024L // 5 MB raw file limit
    private const val MIN_IMAGE_DIMENSION = 96              // Min 96x96 px for crispness
    private const val OUTPUT_SQUARE_PX = 512                // Normalized 512x512 px square
    private const val OUTPUT_JPEG_QUALITY = 88

    private val bitmapCache = ConcurrentHashMap<String, Bitmap>()

    fun isCustomAvatar(avatarValue: String?): Boolean {
        return avatarValue?.startsWith(CUSTOM_PREFIX) == true
    }

    fun getDisplayName(avatarValue: String?): String {
        val v = avatarValue?.trim().orEmpty()
        return when {
            v.isEmpty() -> DEFAULT_AVATAR
            isCustomAvatar(v) -> "Foto sendiri"
            PRESET_NAMES.any { it.equals(v, ignoreCase = true) } ->
                PRESET_NAMES.first { it.equals(v, ignoreCase = true) }
            else -> DEFAULT_AVATAR
        }
    }

    fun bindCircularAvatar(imageView: ImageView, context: Context, avatarValue: String?) {
        val bmp = loadCircularBitmap(context, avatarValue)
        imageView.setImageBitmap(bmp)
    }

    fun loadCircularBitmap(context: Context, avatarValue: String?): Bitmap {
        val normalized = avatarValue?.trim()?.ifEmpty { DEFAULT_AVATAR } ?: DEFAULT_AVATAR
        bitmapCache[normalized]?.let { if (!it.isRecycled) return it }

        val rawBitmap = if (isCustomAvatar(normalized)) {
            val fileName = normalized.removePrefix(CUSTOM_PREFIX)
            val file = File(getAvatarDir(context), fileName)
            if (file.exists()) {
                runCatching { BitmapFactory.decodeFile(file.absolutePath) }.getOrNull()
            } else null
        } else {
            loadPresetBitmap(context, normalized)
        }

        val circular = if (rawBitmap != null) {
            toCircularBitmap(rawBitmap).also {
                if (it !== rawBitmap) rawBitmap.recycle()
            }
        } else {
            createFallbackTechAvatar(normalized)
        }

        bitmapCache[normalized] = circular
        return circular
    }

    /**
     * Imports a user-selected image URI, enforces proportional size limits (max 5 MB, min 96x96 px),
     * center-crops 1:1, resizes to 512x512 px, and saves permanently into app-private storage.
     */
    fun importCustomImage(context: Context, uri: Uri): CustomAvatarUploadResult {
        return try {
            // 1. Check raw file size when available
            val fileSize = queryFileSize(context, uri)
            if (fileSize != null && fileSize > MAX_UPLOAD_BYTES) {
                return CustomAvatarUploadResult(
                    ok = false,
                    message = "Ukuran gambar terlalu besar. Pilih gambar maksimal 5 MB."
                )
            }

            // 2. Inspect image bounds without loading full bitmap into RAM
            val boundsOpts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            context.contentResolver.openInputStream(uri)?.use { stream ->
                BitmapFactory.decodeStream(stream, null, boundsOpts)
            } ?: return CustomAvatarUploadResult(false, message = "Gambar tidak dapat dibaca.")

            val srcW = boundsOpts.outWidth
            val srcH = boundsOpts.outHeight
            if (srcW <= 0 || srcH <= 0) {
                return CustomAvatarUploadResult(false, message = "Format gambar tidak didukung. Gunakan JPG, PNG, atau WebP.")
            }
            if (srcW < MIN_IMAGE_DIMENSION || srcH < MIN_IMAGE_DIMENSION) {
                return CustomAvatarUploadResult(
                    ok = false,
                    message = "Resolusi gambar terlalu kecil. Minimal ${MIN_IMAGE_DIMENSION}×${MIN_IMAGE_DIMENSION} piksel."
                )
            }

            // 3. Downsample proportionally while decoding to avoid OOM
            var sampleSize = 1
            while ((srcW / sampleSize) > OUTPUT_SQUARE_PX * 2 && (srcH / sampleSize) > OUTPUT_SQUARE_PX * 2) {
                sampleSize *= 2
            }
            val decodeOpts = BitmapFactory.Options().apply { inSampleSize = sampleSize }
            val decoded = context.contentResolver.openInputStream(uri)?.use { stream ->
                BitmapFactory.decodeStream(stream, null, decodeOpts)
            } ?: return CustomAvatarUploadResult(false, message = "Gagal memproses gambar.")

            // 4. Center-crop 1:1 square proportionally & scale to 512x512
            val side = min(decoded.width, decoded.height)
            val xOff = (decoded.width - side) / 2
            val yOff = (decoded.height - side) / 2
            val cropped = Bitmap.createBitmap(decoded, xOff, yOff, side, side)
            if (cropped !== decoded) decoded.recycle()

            val scaled = if (side != OUTPUT_SQUARE_PX) {
                Bitmap.createScaledBitmap(cropped, OUTPUT_SQUARE_PX, OUTPUT_SQUARE_PX, true).also {
                    if (it !== cropped) cropped.recycle()
                }
            } else {
                cropped
            }

            // 5. Save compressed JPEG to app-private directory
            val dir = getAvatarDir(context)
            val fileName = "ava_${UUID.randomUUID().toString().take(12)}.jpg"
            val targetFile = File(dir, fileName)
            FileOutputStream(targetFile).use { fos ->
                scaled.compress(Bitmap.CompressFormat.JPEG, OUTPUT_JPEG_QUALITY, fos)
            }
            scaled.recycle()

            val avatarVal = "$CUSTOM_PREFIX$fileName"
            bitmapCache.remove(avatarVal)
            CustomAvatarUploadResult(
                ok = true,
                avatarValue = avatarVal,
                message = "Foto avatar berhasil diunggah."
            )
        } catch (_: OutOfMemoryError) {
            CustomAvatarUploadResult(false, message = "Gambar terlalu besar untuk diproses. Pilih gambar yang lebih ringan.")
        } catch (_: Exception) {
            CustomAvatarUploadResult(false, message = "Gagal mengunggah foto avatar. Coba gambar lain.")
        }
    }

    fun deleteCustomFileIfUnused(context: Context, avatarValue: String?, remainingAccounts: List<MuseAccount>) {
        if (!isCustomAvatar(avatarValue)) return
        val stillUsed = remainingAccounts.any { it.avatar == avatarValue }
        if (stillUsed) return
        val fileName = avatarValue!!.removePrefix(CUSTOM_PREFIX)
        runCatching { File(getAvatarDir(context), fileName).delete() }
        bitmapCache.remove(avatarValue)
    }

    private fun getAvatarDir(context: Context): File {
        return File(context.filesDir, "avatars").apply { if (!exists()) mkdirs() }
    }

    private fun queryFileSize(context: Context, uri: Uri): Long? {
        return runCatching {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    val idx = c.getColumnIndex(OpenableColumns.SIZE)
                    if (idx >= 0 && !c.isNull(idx)) c.getLong(idx) else null
                } else null
            }
        }.getOrNull()
    }

    private fun loadPresetBitmap(context: Context, presetName: String): Bitmap? {
        val slug = presetName.lowercase()
        // 1. Try native drawable resource (avatar_siera, avatar_arka, avatar_lyra, avatar_nova)
        val resId = context.resources.getIdentifier("avatar_$slug", "drawable", context.packageName)
        if (resId != 0) {
            runCatching { BitmapFactory.decodeResource(context.resources, resId) }.getOrNull()?.let { return it }
        }
        // 2. Try bundled asset file (assets/avatars/<slug>.webp or .png)
        for (ext in listOf("webp", "png", "jpg")) {
            val bmp = runCatching {
                context.assets.open("avatars/$slug.$ext").use { BitmapFactory.decodeStream(it) }
            }.getOrNull()
            if (bmp != null) return bmp
        }
        return null
    }

    private fun toCircularBitmap(src: Bitmap): Bitmap {
        val size = min(src.width, src.height)
        val xOff = (src.width - size) / 2
        val yOff = (src.height - size) / 2
        val square = if (xOff == 0 && yOff == 0 && src.width == src.height) {
            src
        } else {
            Bitmap.createBitmap(src, xOff, yOff, size, size)
        }

        val out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            shader = BitmapShader(square, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP)
        }
        val r = size / 2f
        canvas.drawCircle(r, r, r, paint)
        if (square !== src) square.recycle()
        return out
    }

    /**
     * Clean branded fallback Tech Avatar rendered locally if raw WebP assets haven't been synced yet.
     */
    private fun createFallbackTechAvatar(name: String): Bitmap {
        val size = 256
        val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)
        val r = size / 2f

        val (cStart, cEnd, letter) = when (name.lowercase()) {
            "arka" -> Triple(Color.parseColor("#1D4ED8"), Color.parseColor("#00DFB0"), "A")
            "lyra" -> Triple(Color.parseColor("#0F766E"), Color.parseColor("#38BDF8"), "L")
            "nova" -> Triple(Color.parseColor("#312E81"), Color.parseColor("#2DD4BF"), "N")
            else -> Triple(Color.parseColor("#0B2545"), Color.parseColor("#00DFB0"), "S")
        }

        val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            shader = LinearGradient(0f, 0f, size.toFloat(), size.toFloat(), cStart, cEnd, Shader.TileMode.CLAMP)
        }
        canvas.drawCircle(r, r, r, bgPaint)

        val ringPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 4f
            color = Color.parseColor("#4DFFFFFF")
        }
        canvas.drawArc(RectF(24f, 54f, size - 24f, size - 54f), 0f, 360f, false, ringPaint)

        val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            textSize = 104f
            textAlign = Paint.Align.CENTER
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
        }
        val fm = textPaint.fontMetrics
        val baseline = r - (fm.ascent + fm.descent) / 2f
        canvas.drawText(letter, r, baseline, textPaint)
        return bmp
    }
}
