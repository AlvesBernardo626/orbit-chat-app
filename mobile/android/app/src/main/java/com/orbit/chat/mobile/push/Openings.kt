package com.orbit.chat.mobile.push

import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri

/** What a notification of ours asks the app to do as it opens. */
data class Opening(val action: String, val kind: String, val id: String)

/** Kept from the tap until JavaScript is there to take it, once. */
object Openings {
  const val ANSWER = "answer"
  const val CALL = "call"
  const val CONVERSATION = "conversation"

  // Another name for MainActivity that other apps can't open: only a tap on
  // something of ours may answer a call, which turns the microphone on.
  private const val DOOR = "com.orbit.chat.mobile.FromAlert"

  var listener: (() -> Unit)? = null
  private var waiting: Opening? = null

  fun intent(context: Context, opening: Opening): Intent = Intent(Intent.ACTION_VIEW)
    .setComponent(ComponentName(context.packageName, DOOR))
    .setData(Uri.Builder().scheme("orbit").authority(opening.action).appendPath(opening.kind).appendPath(opening.id).build())
    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

  fun pending(context: Context, opening: Opening): PendingIntent =
    PendingIntent.getActivity(context, 0, intent(context, opening), PendingIntent.FLAG_IMMUTABLE)

  /** Null if the app was opened in any other way, such as again from the
   * list of recent apps, which repeats the first intent. */
  fun from(intent: Intent): Opening? {
    if (intent.component?.className != DOOR) return null
    if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return null
    val data = intent.data ?: return null
    val (kind, id) = data.pathSegments.takeIf { it.size == 2 } ?: return null
    return Opening(data.authority ?: return null, kind, id)
  }

  fun add(opening: Opening) {
    waiting = opening
    listener?.invoke()
  }

  fun take(): Opening? = waiting.also { waiting = null }
}
