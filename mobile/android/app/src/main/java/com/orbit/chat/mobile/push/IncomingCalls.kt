package com.orbit.chat.mobile.push

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioManager
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import com.orbit.chat.mobile.MainActivity
import com.orbit.chat.mobile.OrbitAlerts
import com.orbit.chat.mobile.R
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/** @param kind "direct", `id` being who calls, or "group"
 * @param ticket lets this phone decline without logging in; the app itself
 * has none when it hears of the call from its own connection */
data class IncomingCall(val kind: String, val id: String, val title: String, val text: String, var ticket: String? = null) {
  fun sameAs(other: IncomingCall) = kind == other.kind && id == other.id
}

/** The notification of someone calling, which rings by itself: it goes on
 * even if Android freezes the app. Only used from the main thread. */
object IncomingCalls {
  /** The app, while it is the one ringing. */
  interface App { fun onDecline() }

  const val CHANNEL = "incoming"
  private const val ID = 72
  private const val KIND = "orbit.kind"
  private const val WHO = "orbit.id"
  private const val TICKET = "orbit.ticket"
  private const val RING_MS = 45_000L // as long as callers wait

  var onChange: (() -> Unit)? = null
  private var app: App? = null
  private var call: IncomingCall? = null
  private var until = 0L
  /** Tickets of calls that ended: alerts may arrive in another order. */
  private val over = ArrayDeque<String>()
  private val main = Handler(Looper.getMainLooper())

  /** The one shown at this moment. */
  fun current() = call?.takeIf { SystemClock.elapsedRealtime() < until }

  fun arrived(context: Context, new: IncomingCall, ageMs: Long) {
    if (new.ticket in over) return
    val shown = current()
    if (shown != null && shown.sameAs(new) && app != null) { shown.ticket = new.ticket; return }
    if (app != null || MainActivity.inFront) return
    // The clocks of the phone and of Google may differ.
    show(context, new, RING_MS - ageMs.coerceIn(0, RING_MS - 5_000))
  }

  fun over(context: Context, kind: String, id: String, ticket: String?) {
    remember(ticket)
    val shown = call ?: leftRinging(context) ?: return
    if (if (shown.ticket != null) shown.ticket == ticket else shown.kind == kind && shown.id == id) clear(context)
  }

  /** The call of a notification from before Android closed the app: it goes on
   * ringing without us. */
  private fun leftRinging(context: Context): IncomingCall? {
    val about = notifications(context).activeNotifications.firstOrNull { it.id == ID }?.notification?.extras ?: return null
    return IncomingCall(about.getString(KIND) ?: return null, about.getString(WHO) ?: return null, "", "", about.getString(TICKET))
  }

  /** The app heard of a call by itself. False if it has to make the sound:
   * it is on the screen, or may not show notifications. */
  fun ring(context: Context, new: IncomingCall, ringing: App): Boolean {
    app = ringing
    if (MainActivity.inFront || !allowed(context)) {
      clear(context)
      return false
    }
    if (current()?.sameAs(new) != true) show(context, new, RING_MS)
    return true
  }

  /** The app no longer rings, whatever the reason. */
  fun stop(context: Context) {
    app = null
    remember(call?.ticket)
    clear(context)
  }

  fun answered(context: Context) = clear(context)

  /** @param done called once the server knows */
  fun decline(context: Context, ticket: String?, done: () -> Unit = {}) {
    val ringing = app
    remember(ticket)
    clear(context)
    if (ringing != null) ringing.onDecline()
    if (ringing != null || ticket == null) return done()
    val server = OrbitAlerts.serverUrl(context) ?: return done()
    thread {
      try {
        (URL("$server/calls/decline").openConnection() as HttpURLConnection).run {
          requestMethod = "POST"
          connectTimeout = 4_000
          readTimeout = 4_000
          doOutput = true
          setRequestProperty("Content-Type", "application/json")
          outputStream.use { it.write("""{"ticket":"$ticket"}""".toByteArray()) }
          responseCode
          disconnect()
        }
      } catch (e: Exception) {
        Log.w("OrbitAlerts", "the caller was not told", e) // they stop waiting by themselves
      }
      done()
    }
  }

  private fun remember(ticket: String?) {
    if (ticket == null || ticket in over) return
    over.addLast(ticket)
    if (over.size > 20) over.removeFirst()
  }

  private fun clear(context: Context) {
    call = null
    notifications(context).cancel(ID) // may have been shown before Android closed the app
    changed()
  }

  private fun changed() { onChange?.invoke() }

  private fun show(context: Context, new: IncomingCall, ringMs: Long) {
    call = new
    until = SystemClock.elapsedRealtime() + ringMs
    main.postDelayed(::changed, ringMs + 100)
    changed()
    createChannel(context)
    notifications(context).cancel(ID) // so that it rings from the start
    notifications(context).notify(ID, build(context, new, ringMs))
  }

  private fun notifications(context: Context) = context.getSystemService(NotificationManager::class.java)

  /** Whether a notification of a call would be seen, over what is open. */
  fun allowed(context: Context): Boolean {
    createChannel(context)
    return NotificationManagerCompat.from(context).areNotificationsEnabled() &&
      notifications(context).getNotificationChannel(CHANNEL).importance >= NotificationManager.IMPORTANCE_HIGH
  }

  private fun createChannel(context: Context) = notifications(context).createNotificationChannel(
    NotificationChannel(CHANNEL, "Chamadas recebidas", NotificationManager.IMPORTANCE_HIGH).apply {
      setSound(
        // By name: numbers change from one version to the next, and the channel stays.
        Uri.parse("android.resource://${context.packageName}/raw/ringtone"),
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build(),
      )
      enableVibration(true)
      vibrationPattern = longArrayOf(0, 1000, 1000)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    },
  )

  private fun build(context: Context, call: IncomingCall, ringMs: Long): Notification {
    fun open(action: String) = Openings.pending(context, Opening(action, call.kind, call.id))
    val decline = PendingIntent.getBroadcast(
      context, 0, Intent(context, DeclineReceiver::class.java).putExtra(DeclineReceiver.TICKET, call.ticket),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
    val fullScreen = PendingIntent.getActivity(
      context, 0, Intent(context, IncomingCallActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      PendingIntent.FLAG_IMMUTABLE,
    )
    val inPhoneCall = context.getSystemService(AudioManager::class.java).mode == AudioManager.MODE_IN_CALL
    return NotificationCompat.Builder(context, CHANNEL)
      .setSmallIcon(R.drawable.ic_notification)
      .setColor(0xFF7B6EF6.toInt())
      .setContentTitle(call.title)
      .setContentText(call.text)
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setOngoing(true)
      .setSilent(inPhoneCall) // would ring in the person's ear
      .setTimeoutAfter(ringMs)
      .addExtras(Bundle().apply {
        putString(KIND, call.kind)
        putString(WHO, call.id)
        putString(TICKET, call.ticket)
      })
      .setContentIntent(open(Openings.CALL))
      .setFullScreenIntent(fullScreen, true)
      .setStyle(
        NotificationCompat.CallStyle.forIncomingCall(
          Person.Builder().setName(call.title.ifBlank { "Orbit" }).setImportant(true).build(), decline, open(Openings.ANSWER),
        ).setAnswerButtonColorHint(context.getColor(R.color.answer)).setDeclineButtonColorHint(context.getColor(R.color.danger)),
      )
      .build().apply { if (!inPhoneCall) flags = flags or Notification.FLAG_INSISTENT }
  }
}

/** "Recusar" in the notification. */
class DeclineReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val pending = goAsync()
    IncomingCalls.decline(context.applicationContext, intent.getStringExtra(TICKET)) { pending.finish() }
  }

  companion object {
    const val TICKET = "ticket"
  }
}
