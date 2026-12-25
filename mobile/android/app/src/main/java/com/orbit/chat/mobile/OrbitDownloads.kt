package com.orbit.chat.mobile

import android.app.DownloadManager
import android.content.Context
import android.net.Uri
import android.os.Environment
import android.webkit.MimeTypeMap
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext

/** Saves files to Downloads through Android's own downloader, which goes on
 * with the app closed and shows a notification when it is done. */
class OrbitDownloads(context: ReactApplicationContext) : NativeOrbitDownloadsSpec(context) {

  override fun getName() = NAME

  override fun download(url: String, name: String, promise: Promise) {
    try {
      val fileName = safeName(name)
      val request = DownloadManager.Request(Uri.parse(url))
        .setTitle(fileName)
        .setMimeType(typeOf(fileName))
        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
        .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
      val manager = reactApplicationContext.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
      manager.enqueue(request)
      promise.resolve(null)
    } catch (e: Exception) {
      promise.reject("download_failed", e)
    }
  }

  // The name comes from whoever sent the file: it must not choose the folder.
  private fun safeName(name: String): String =
    name.replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}\\p{Cf}]"), "_").trimStart('.').takeLast(120).ifBlank { "arquivo" }

  // By what the person can see: a "photo.jpg" must not open as an app to install.
  private fun typeOf(name: String): String =
    MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase())
      ?: "application/octet-stream"

  companion object {
    const val NAME = "OrbitDownloads"
  }
}
