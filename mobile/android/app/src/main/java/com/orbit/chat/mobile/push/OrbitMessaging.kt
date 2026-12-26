package com.orbit.chat.mobile.push

import android.content.Context
import android.os.Handler
import android.os.Looper
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import com.orbit.chat.mobile.OrbitAlerts
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit

/** What the server sends through Google while the app is closed: see
 * server/alerts.js. Everything here works without JavaScript. */
class OrbitMessaging : FirebaseMessagingService() {
  override fun onMessageReceived(message: RemoteMessage) {
    receiveAlert(applicationContext, message.data, System.currentTimeMillis() - message.sentTime)
  }

  override fun onRegistered(installationId: String) = OrbitAlerts.registered(installationId)
}

/** @param ageMs how long it took to arrive */
fun receiveAlert(context: Context, data: Map<String, String>, ageMs: Long) {
  if (!OrbitAlerts.wanted(context)) return
  val kind = data["kind"] ?: return
  val id = data["id"] ?: return
  // Android may close the app as soon as this returns.
  val work = FutureTask {
    when (data["type"]) {
      "call" -> IncomingCalls.arrived(context, IncomingCall(kind, id, data["title"].orEmpty(), data["text"].orEmpty(), data["ticket"]), ageMs)
      "callOver" -> IncomingCalls.over(context, kind, id, data["ticket"])
      "message" -> MessageAlerts.show(context, kind, id, data["title"].orEmpty(), data["text"].orEmpty())
    }
  }
  Handler(Looper.getMainLooper()).post(work)
  if (Looper.myLooper() != Looper.getMainLooper()) work.get(5, TimeUnit.SECONDS)
}
