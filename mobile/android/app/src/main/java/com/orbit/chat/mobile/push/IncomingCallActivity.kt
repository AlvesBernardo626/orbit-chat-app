package com.orbit.chat.mobile.push

import android.app.Activity
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import android.widget.TextView
import com.orbit.chat.mobile.MainActivity
import com.orbit.chat.mobile.R

/** Someone calling while the phone is locked or its screen is off. The same
 * look as mobile/src/components/IncomingCall.js, without waiting for it. */
class IncomingCallActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      setShowWhenLocked(true)
      setTurnScreenOn(true)
    } else {
      @Suppress("DEPRECATION")
      window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
    }
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    setContentView(R.layout.incoming_call)
    fun font(view: Int, name: String) { findViewById<TextView>(view).typeface = Typeface.createFromAsset(assets, "fonts/$name.ttf") }
    font(R.id.title, "BricolageGrotesque-Bold")
    listOf(R.id.text, R.id.decline_label, R.id.answer_label).forEach { font(it, "DMSans-Regular") }
    findViewById<View>(R.id.decline).setOnClickListener { IncomingCalls.decline(applicationContext, IncomingCalls.current()?.ticket) }
    findViewById<View>(R.id.answer).setOnClickListener { answer() }
    IncomingCalls.onChange = ::show
    show()
  }

  private fun show() {
    val call = IncomingCalls.current() ?: return finishAndRemoveTask()
    findViewById<TextView>(R.id.title).text = call.title
    findViewById<TextView>(R.id.text).text = call.text
  }

  private fun answer() {
    val call = IncomingCalls.current() ?: return finishAndRemoveTask()
    MainActivity.showOverLock() // if it is already open behind the lock
    startActivity(Openings.intent(this, Opening(Openings.ANSWER, call.kind, call.id)))
  }

  override fun onDestroy() {
    if (IncomingCalls.onChange == ::show) IncomingCalls.onChange = null
    super.onDestroy()
  }
}
