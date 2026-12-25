package com.orbit.chat.mobile

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.media.ExifInterface
import android.net.Uri
import android.util.Base64
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import java.io.ByteArrayOutputStream
import java.io.InputStream
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** Turns a chosen photo into what a profile or a group needs. */
class OrbitImages(context: ReactApplicationContext) : NativeOrbitImagesSpec(context) {

  override fun getName() = NAME

  override fun toDataUrl(uri: String, width: Double, height: Double, maxBytes: Double, promise: Promise) {
    try {
      val source = Uri.parse(uri)
      val animated = animatedType(source)
      if (animated == null) {
        promise.resolve(dataUrl("image/jpeg", shrink(source, width.toInt(), height.toInt())))
        return
      }
      // Drawing it again would keep only the first frame.
      val limit = maxBytes.toInt()
      val bytes = open(source).use { readUpTo(it, limit + 1) }
      if (bytes.size > limit) promise.reject("too_large", "too_large")
      else promise.resolve(dataUrl(animated, bytes))
    } catch (e: Exception) {
      promise.reject("invalid_image", e)
    } catch (e: OutOfMemoryError) {
      promise.reject("invalid_image", e)
    }
  }

  private fun open(uri: Uri): InputStream =
    reactApplicationContext.contentResolver.openInputStream(uri) ?: throw IllegalArgumentException("unreadable")

  private fun dataUrl(type: String, bytes: ByteArray) =
    "data:$type;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP)

  private fun readUpTo(input: InputStream, limit: Int): ByteArray {
    val out = ByteArrayOutputStream()
    val buffer = ByteArray(64 * 1024)
    while (out.size() < limit) {
      val read = input.read(buffer, 0, min(buffer.size, limit - out.size()))
      if (read < 0) break
      out.write(buffer, 0, read)
    }
    return out.toByteArray()
  }

  /** By the file's first bytes: names and declared types can be wrong. */
  private fun animatedType(uri: Uri): String? {
    val head = String(open(uri).use { readUpTo(it, 21) }, Charsets.ISO_8859_1)
    if (head.startsWith("GIF8")) return "image/gif"
    val extended = head.length > 20 && head.startsWith("RIFF") && head.substring(8, 16) == "WEBPVP8X"
    return if (extended && head[20].code and 0x02 != 0) "image/webp" else null
  }

  private fun shrink(uri: Uri, width: Int, height: Int): ByteArray {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    open(uri).use { BitmapFactory.decodeStream(it, null, bounds) }
    require(bounds.outWidth > 0 && bounds.outHeight > 0) { "not an image" }

    val turn = open(uri).use { rotation(it) }
    // Enough detail for either orientation, without loading a 50 MP photo.
    val options = BitmapFactory.Options().apply {
      inSampleSize = 1
      while (min(bounds.outWidth, bounds.outHeight) / (inSampleSize * 2) >= max(width, height)) inSampleSize *= 2
    }
    val decoded = open(uri).use { BitmapFactory.decodeStream(it, null, options) } ?: throw IllegalArgumentException("not an image")
    val upright = if (turn == 0f) decoded
      else Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, Matrix().apply { postRotate(turn) }, true)

    // Fills the frame and cuts what is left over; never enlarges.
    val scale = min(1f, max(width / upright.width.toFloat(), height / upright.height.toFloat()))
    val outWidth = max(1, min(width, (upright.width * scale).roundToInt()))
    val outHeight = max(1, min(height, (upright.height * scale).roundToInt()))
    val result = Bitmap.createBitmap(outWidth, outHeight, Bitmap.Config.ARGB_8888)
    Canvas(result).apply {
      drawColor(Color.WHITE) // JPEG has no transparency
      translate((outWidth - upright.width * scale) / 2, (outHeight - upright.height * scale) / 2)
      scale(scale, scale)
      drawBitmap(upright, 0f, 0f, Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG))
    }
    return ByteArrayOutputStream().also { result.compress(Bitmap.CompressFormat.JPEG, 88, it) }.toByteArray()
  }

  private fun rotation(input: InputStream): Float =
    when (ExifInterface(input).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
      ExifInterface.ORIENTATION_ROTATE_90 -> 90f
      ExifInterface.ORIENTATION_ROTATE_180 -> 180f
      ExifInterface.ORIENTATION_ROTATE_270 -> 270f
      else -> 0f
    }

  companion object {
    const val NAME = "OrbitImages"
  }
}
