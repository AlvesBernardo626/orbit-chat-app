package com.orbit.chat.mobile

import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInstaller
import android.net.Uri
import android.provider.Settings
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.core.content.IntentCompat
import androidx.core.content.pm.PackageInfoCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicReference

/** Downloads a new version of the app and hands it to Android's installer. */
class OrbitUpdates(private val context: ReactApplicationContext) : NativeOrbitUpdatesSpec(context) {
  private val worker = Executors.newSingleThreadExecutor()
  private val file = File(File(context.cacheDir, "update"), "Orbit.apk")
  private val installing = AtomicReference<Promise?>()
  @Volatile private var session = -1 // the last one; what is said of others comes late

  /** Android tells how the installation goes; only it can send this. */
  private val results = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = installerSaid(intent)
  }

  override fun getName() = NAME

  override fun initialize() {
    super.initialize()
    ContextCompat.registerReceiver(context, results, IntentFilter(RESULT), ContextCompat.RECEIVER_NOT_EXPORTED)
    worker.execute { file.delete() } // already installed, or left halfway
  }

  override fun invalidate() {
    context.unregisterReceiver(results)
    worker.shutdownNow()
    super.invalidate()
  }

  override fun current() = Arguments.createMap().apply {
    val info = context.packageManager.getPackageInfo(context.packageName, 0)
    putString("version", info.versionName)
    putDouble("versionCode", PackageInfoCompat.getLongVersionCode(info).toDouble())
  }

  override fun download(url: String, size: Double, sha256: String, promise: Promise) = worker.execute {
    val problem = try {
      fetch(url, size.toLong(), sha256)
    } catch (e: IOException) {
      Log.w(NAME, "download", e)
      if (hasSpaceFor(size.toLong())) "network" else "space"
    }
    if (problem == null) return@execute promise.resolve(null)
    file.delete()
    promise.reject(problem, "the update was not downloaded: $problem")
  }

  private fun hasSpaceFor(size: Long) = context.cacheDir.usableSpace > size * 2

  /** Null when the file is whole, or what is wrong. */
  private fun fetch(url: String, size: Long, sha256: String): String? {
    file.parentFile?.mkdirs()
    file.delete()
    if (!hasSpaceFor(size)) return "space"
    val connection = URL(url).openConnection() as HttpURLConnection
    connection.connectTimeout = TIMEOUT_MS
    connection.readTimeout = TIMEOUT_MS
    try {
      if (connection.responseCode != HttpURLConnection.HTTP_OK) return "network"
      val digest = MessageDigest.getInstance("SHA-256")
      var received = 0L
      var told = 0L
      connection.inputStream.use { from ->
        file.outputStream().use { to ->
          val buffer = ByteArray(64 * 1024)
          while (true) {
            val count = from.read(buffer)
            if (count < 0) break
            received += count
            if (received > size) return "damaged"
            digest.update(buffer, 0, count)
            to.write(buffer, 0, count)
            val percent = received * 100 / size
            if (percent != told) {
              told = percent
              emitOnProgress(percent / 100.0)
            }
          }
        }
      }
      val hash = digest.digest().joinToString("") { "%02x".format(it) }
      return if (received == size && hash == sha256) null else "damaged"
    } finally {
      connection.disconnect()
    }
  }

  override fun mayInstall() = context.packageManager.canRequestPackageInstalls()

  override fun askToInstall() {
    val page = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
    try {
      context.startActivity(page.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (e: ActivityNotFoundException) {
      Log.w(NAME, "no page to allow installing", e)
      context.startActivity(Intent(Settings.ACTION_SECURITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
  }

  override fun install(promise: Promise) = worker.execute {
    ended("cancelled") // another one, left without an answer
    installing.set(promise)
    try {
      val installer = context.packageManager.packageInstaller
      installer.mySessions.forEach { installer.abandonSession(it.sessionId) }
      val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
      params.setAppPackageName(context.packageName) // anything else is refused
      params.setSize(file.length())
      val id = installer.createSession(params)
      session = id
      installer.openSession(id).use { opened ->
        opened.openWrite("Orbit", 0, file.length()).use { to ->
          file.inputStream().use { it.copyTo(to) }
          opened.fsync(to)
        }
        // Mutable: Android adds the answer to it.
        val answer = Intent(RESULT).setPackage(context.packageName)
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (android.os.Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
        opened.commit(PendingIntent.getBroadcast(context, id, answer, flags).intentSender)
      }
    } catch (e: Exception) {
      Log.w(NAME, "install", e)
      ended("refused")
    }
  }

  private fun installerSaid(intent: Intent) {
    if (intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1) != session) return
    when (val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
      PackageInstaller.STATUS_PENDING_USER_ACTION -> {
        val question = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java)
        val screen = context.currentActivity
        if (question == null || screen == null) ended("cancelled") else screen.startActivity(question)
      }
      PackageInstaller.STATUS_SUCCESS -> Unit
      PackageInstaller.STATUS_FAILURE_ABORTED -> ended("cancelled")
      else -> {
        Log.w(NAME, "installer: $status ${intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)}")
        ended("refused")
      }
    }
  }

  private fun ended(how: String) {
    installing.getAndSet(null)?.reject(how, "the update was not installed: $how")
  }

  companion object {
    const val NAME = "OrbitUpdates"
    private const val RESULT = "com.orbit.chat.mobile.UPDATE_RESULT"
    private const val TIMEOUT_MS = 30_000
  }
}
