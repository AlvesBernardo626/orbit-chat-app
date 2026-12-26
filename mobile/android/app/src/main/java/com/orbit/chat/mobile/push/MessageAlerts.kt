package com.orbit.chat.mobile.push

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import androidx.core.app.NotificationCompat
import com.orbit.chat.mobile.MainActivity
import com.orbit.chat.mobile.R

/** One notification for each conversation with something new. */
object MessageAlerts {
  const val CHANNEL = "messages"
  private const val ID = 73
  private const val QUIET_MS = 60_000L // a busy group would beep without end

  fun show(context: Context, kind: String, id: String, title: String, text: String) {
    if (MainActivity.inFront) return
    val tag = "$kind:$id"
    val sounds = context.getSharedPreferences("messageSounds", Context.MODE_PRIVATE)
    val now = System.currentTimeMillis()
    val quiet = now - sounds.getLong(tag, 0) in 0 until QUIET_MS
    if (!quiet) sounds.edit().putLong(tag, now).apply()
    createChannel(context)
    notifications(context).notify(
      tag, ID,
      NotificationCompat.Builder(context, CHANNEL)
        .setSmallIcon(R.drawable.ic_notification)
        .setColor(0xFF7B6EF6.toInt())
        .setContentTitle(title)
        .setContentText(text)
        .setCategory(NotificationCompat.CATEGORY_MESSAGE)
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .setSilent(quiet)
        .setAutoCancel(true)
        .setContentIntent(Openings.pending(context, Opening(Openings.CONVERSATION, kind, id)))
        .build(),
    )
  }

  fun clear(context: Context) {
    val all = notifications(context)
    all.activeNotifications.filter { it.id == ID }.forEach { all.cancel(it.tag, ID) }
    context.getSharedPreferences("messageSounds", Context.MODE_PRIVATE).edit().clear().apply()
  }

  fun allowed(context: Context): Boolean {
    createChannel(context)
    return notifications(context).getNotificationChannel(CHANNEL).importance != NotificationManager.IMPORTANCE_NONE
  }

  private fun createChannel(context: Context) = notifications(context).createNotificationChannel(
    NotificationChannel(CHANNEL, "Mensagens", NotificationManager.IMPORTANCE_HIGH),
  )

  private fun notifications(context: Context) = context.getSystemService(NotificationManager::class.java)
}
