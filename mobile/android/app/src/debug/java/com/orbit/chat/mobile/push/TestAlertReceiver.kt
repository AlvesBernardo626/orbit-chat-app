package com.orbit.chat.mobile.push

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Stands in for Google in the checks, only in the test version of the app:
 * delivers what `adb shell am broadcast` brings. Other apps can't use it. */
class TestAlertReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val extras = intent.extras ?: return
    receiveAlert(context.applicationContext, extras.keySet().associateWith { extras.getString(it).orEmpty() }, 0)
  }
}
