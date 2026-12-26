package com.orbit.chat.mobile

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.text.SpannableString
import android.text.Spanned
import android.text.style.ForegroundColorSpan
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/** Without it Android silences the microphone as soon as the app leaves the
 * screen. Its notification is also how the person knows it is still on. */
class OrbitCallService : Service() {
  data class Shown(
    val title: String,
    val muted: Boolean = false,
    val connectedAt: Long = 0,
    val sharing: Boolean = false,
  )

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (val action = intent?.action) {
      MUTE, STOP_SHARING, HANG_UP -> listener?.onAction(action)
      SHOW_AGAIN -> if (inFront) notifications(this).notify(ID, build(this)) else stopSelf()
      else -> begin()
    }
    return START_NOT_STICKY
  }

  // Android closes the app if a service it was asked to start never shows
  // its notification, so that comes first even when the call is already over.
  private fun begin() {
    try {
      val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0
      ServiceCompat.startForeground(this, ID, build(this), type)
      inFront = true
      listener?.onStarted(null)
    } catch (e: Exception) {
      listener?.onStarted(e)
      stopSelf()
      return
    }
    if (!wanted) stopSelf()
  }

  override fun onDestroy() {
    inFront = false
    super.onDestroy()
  }

  interface Listener {
    fun onStarted(problem: Exception?)
    fun onAction(action: String)
  }

  companion object {
    private const val ID = 71
    private const val CHANNEL = "call"
    private const val MUTE = "mute"
    private const val STOP_SHARING = "stopSharing"
    private const val HANG_UP = "hangUp"
    private const val SHOW_AGAIN = "showAgain"

    var listener: Listener? = null
    private var wanted = false
    private var inFront = false
    private var shown = Shown("")

    fun start(context: Context, title: String) {
      wanted = true
      shown = Shown(title)
      ContextCompat.startForegroundService(context, Intent(context, OrbitCallService::class.java))
    }

    fun update(context: Context, next: Shown) {
      if (next == shown) return
      shown = next
      if (inFront) notifications(context).notify(ID, build(context))
    }

    /** The library shows a second notification while the screen is captured,
     * which Android requires. Made here first, its channel makes no sound. */
    fun prepareSharing(context: Context) {
      notifications(context).createNotificationChannel(
        NotificationChannel(
          "OngoingConferenceChannel", context.getString(R.string.ongoing_notification_channel_name),
          NotificationManager.IMPORTANCE_LOW,
        ).apply { setShowBadge(false) },
      )
    }

    fun stop(context: Context) {
      wanted = false
      if (inFront) context.stopService(Intent(context, OrbitCallService::class.java))
    }

    private fun notifications(context: Context) =
      context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

    fun openApp(context: Context): PendingIntent = PendingIntent.getActivity(
      context, 0,
      Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      PendingIntent.FLAG_IMMUTABLE,
    )

    /** In a call notification the color of the text becomes the color of the
     * button. Without one, Samsung writes white on white in the dark theme;
     * on this one both white and black can be read. */
    private fun button(text: String) = SpannableString(text).apply {
      setSpan(ForegroundColorSpan(0xFF7062EC.toInt()), 0, length, Spanned.SPAN_INCLUSIVE_INCLUSIVE)
    }

    private fun build(context: Context): Notification {
      notifications(context).createNotificationChannel(
        NotificationChannel(CHANNEL, "Chamada em andamento", NotificationManager.IMPORTANCE_LOW),
      )
      fun tell(action: String) = PendingIntent.getService(
        context, 0, Intent(context, OrbitCallService::class.java).setAction(action), PendingIntent.FLAG_IMMUTABLE,
      )
      val talking = shown.connectedAt > 0
      return NotificationCompat.Builder(context, CHANNEL)
        .setSmallIcon(R.drawable.ic_notification)
        .setColor(0xFF7B6EF6.toInt())
        .setContentTitle(shown.title)
        .setContentText(
          when {
            !talking -> "Chamando..."
            shown.sharing && shown.muted -> "Transmitindo a tela, microfone silenciado"
            shown.sharing -> "Transmitindo a tela"
            shown.muted -> "Em chamada, microfone silenciado"
            else -> "Em chamada"
          },
        )
        .setCategory(NotificationCompat.CATEGORY_CALL)
        .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setSilent(true)
        .setShowWhen(talking)
        .setUsesChronometer(talking)
        .setWhen(if (talking) shown.connectedAt else System.currentTimeMillis())
        .setContentIntent(openApp(context))
        // Has its own "hang up", and Android doesn't fold it, buttons and all,
        // together with the library's notification.
        .setStyle(NotificationCompat.CallStyle.forOngoingCall(Person.Builder().setName(shown.title.ifBlank { "Orbit" }).build(), tell(HANG_UP)))
        .setDeleteIntent(tell(SHOW_AGAIN)) // recent versions let it be swiped away
        .apply {
          // Nothing to mute until someone answers.
          if (talking) addAction(0, button(if (shown.muted) "Ativar microfone" else "Silenciar"), tell(MUTE))
          if (shown.sharing) addAction(0, button("Parar"), tell(STOP_SHARING))
        }
        .build()
    }
  }
}
