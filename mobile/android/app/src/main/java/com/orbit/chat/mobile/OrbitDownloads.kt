package com.orbit.chat.mobile

import android.app.DownloadManager
import android.content.Context
import android.net.Uri
import android.os.Environment
import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

/** Saves files to Downloads through Android's own downloader, which goes on
 * with the app closed and shows a notification when it is done. */
class OrbitDownloads(context: ReactApplicationContext) : NativeOrbitDownloadsSpec(context) {

  override fun getName() = NAME

  override fun download(url: String, name: String, type: String, promise: Promise) {
    try {
      val request = DownloadManager.Request(Uri.parse(url))
        .setTitle(name)
        .setMimeType(type)
        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
        .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, safeName(name))
      val manager = reactApplicationContext.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
      manager.enqueue(request)
      promise.resolve(null)
    } catch (e: Exception) {
      promise.reject("download_failed", e)
    }
  }

  // The name comes from whoever sent the file: it must not choose the folder.
  private fun safeName(name: String): String =
    name.replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), "_").trimStart('.').takeLast(120).ifBlank { "arquivo" }

  companion object {
    const val NAME = "OrbitDownloads"
  }
}

class OrbitPackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
    if (name == OrbitDownloads.NAME) OrbitDownloads(reactContext) else null

  override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
    mapOf(
      OrbitDownloads.NAME to ReactModuleInfo(
        name = OrbitDownloads.NAME,
        className = OrbitDownloads.NAME,
        canOverrideExistingModule = false,
        needsEagerInit = false,
        isCxxModule = false,
        isTurboModule = true,
      ),
    )
  }
}
