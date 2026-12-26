package com.orbit.chat.mobile

import android.annotation.SuppressLint
import android.app.KeyguardManager
import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import android.util.Log
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.bridge.WritableMap
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailabilityLight
import com.google.android.gms.tasks.Task
import com.google.firebase.FirebaseApp
import com.google.firebase.installations.FirebaseInstallations
import com.google.firebase.messaging.FirebaseMessaging
import com.orbit.chat.mobile.push.IncomingCalls
import com.orbit.chat.mobile.push.MessageAlerts
import com.orbit.chat.mobile.push.Openings

/** Being told of calls and messages while closed, and what the app has to
 * know about how it was opened. The alerts themselves are in push/. */
class OrbitAlerts(private val context: ReactApplicationContext) : NativeOrbitAlertsSpec(context) {
  private val keyguard = context.getSystemService(KeyguardManager::class.java)
  private val screen = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      // Android may take a moment to lock after the screen goes off.
      emitOnLocked(intent.action == Intent.ACTION_SCREEN_OFF || keyguard.isKeyguardLocked)
    }
  }

  override fun getName() = NAME

  override fun initialize() {
    super.initialize()
    current = this
    Openings.listener = { emitOnOpening() }
    ContextCompat.registerReceiver(
      context, screen,
      IntentFilter(Intent.ACTION_USER_PRESENT).apply {
        addAction(Intent.ACTION_SCREEN_ON)
        addAction(Intent.ACTION_SCREEN_OFF)
      },
      ContextCompat.RECEIVER_NOT_EXPORTED,
    )
  }

  override fun invalidate() {
    if (current === this) {
      current = null
      Openings.listener = null
    }
    context.unregisterReceiver(screen)
    super.invalidate()
  }

  /** Without Firebase in this build, or Google Play in the phone, the app
   * goes on as it is, only without alerts. */
  override fun register(serverUrl: String, promise: Promise) {
    prefs(context).edit().putString(SERVER, serverUrl).putBoolean(WANTED, true).apply()
    if (!hasFirebase()) return promise.resolve(null)
    attempt("register", { FirebaseMessaging.getInstance().register().onSuccessTask { FirebaseInstallations.getInstance().id } }) {
      promise.resolve(it)
    }
  }

  /** Works without internet too: from here on what still arrives is ignored,
   * and Google is told when it can be. */
  override fun unregister(promise: Promise) {
    val kept = prefs(context)
    if (!kept.contains(WANTED)) return promise.resolve(null) // it never was
    kept.edit().putBoolean(WANTED, false).apply()
    if (!hasFirebase()) return promise.resolve(null)
    val forget = { FirebaseMessaging.getInstance().unregister().addOnSuccessListener { if (!wanted(context)) kept.edit().remove(WANTED).apply() } }
    attempt("unregister", forget) { promise.resolve(null) }
  }

  private fun hasFirebase() = FirebaseApp.getApps(context).isNotEmpty()

  private fun <T> attempt(what: String, start: () -> Task<T>, done: (T?) -> Unit) {
    try {
      start().addOnCompleteListener { task ->
        if (!task.isSuccessful) Log.w(NAME, "could not $what", task.exception)
        done(if (task.isSuccessful) task.result else null)
      }
    } catch (e: Exception) {
      Log.w(NAME, "could not $what", e)
      done(null)
    }
  }

  override fun takeOpening(): WritableMap? = Openings.take()?.let {
    Arguments.createMap().apply {
      putString("action", it.action)
      putString("kind", it.kind)
      putString("id", it.id)
    }
  }

  override fun isLocked(): Boolean = keyguard.isKeyguardLocked

  override fun askUnlock() {
    UiThreadUtil.runOnUiThread { context.currentActivity?.let { keyguard.requestDismissKeyguard(it, null) } }
  }

  override fun callOverLock(on: Boolean) {
    UiThreadUtil.runOnUiThread { (context.currentActivity as? MainActivity)?.run { setOverLock(on); uncover() } }
  }

  override fun getMissing(promise: Promise) {
    val notifications = NotificationManagerCompat.from(context)
    val allowed = notifications.areNotificationsEnabled()
    promise.resolve(Arguments.createArray().apply {
      if (!hasFirebase() || GoogleApiAvailabilityLight.getInstance().isGooglePlayServicesAvailable(context) != ConnectionResult.SUCCESS) pushString("google")
      if (!allowed) pushString("notifications")
      if (allowed && !IncomingCalls.allowed(context)) pushString("calls")
      if (allowed && !MessageAlerts.allowed(context)) pushString("messages")
      if (!notifications.canUseFullScreenIntent()) pushString("fullScreen")
      if (!context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName)) pushString("battery")
    })
  }

  @SuppressLint("BatteryLife") // a rule of the store; ringing at once is what this asks for
  override fun openSetting(name: String) {
    val app = Uri.parse("package:${context.packageName}")
    fun notifications(action: String, channel: String? = null) = Intent(action)
      .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName).putExtra(Settings.EXTRA_CHANNEL_ID, channel)
    val page = when (name) {
      "calls" -> notifications(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS, IncomingCalls.CHANNEL)
      "messages" -> notifications(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS, MessageAlerts.CHANNEL)
      "fullScreen" -> Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, app)
      "battery" -> Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, app)
      else -> notifications(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
    }
    // Not every maker kept every page.
    for (intent in listOf(page, Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app))) {
      try {
        return context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      } catch (e: ActivityNotFoundException) {
        Log.w(NAME, "no page for $name", e)
      }
    }
  }

  override fun clearMessages() = MessageAlerts.clear(context)

  companion object {
    const val NAME = "OrbitAlerts"
    private const val SERVER = "server"
    private const val WANTED = "wanted"
    private var current: OrbitAlerts? = null

    private fun prefs(context: Context) = context.getSharedPreferences("orbitAlerts", Context.MODE_PRIVATE)

    /** Whether someone is logged in here. */
    fun wanted(context: Context) = prefs(context).getBoolean(WANTED, false)

    /** Where to decline a call without JavaScript. */
    fun serverUrl(context: Context): String? = prefs(context).getString(SERVER, null)

    fun registered(id: String) { current?.emitOnRegistered(id) }
  }
}
