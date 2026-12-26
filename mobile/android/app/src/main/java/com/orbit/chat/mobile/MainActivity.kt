package com.orbit.chat.mobile

import android.app.KeyguardManager
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultReactActivityDelegate
import com.orbit.chat.mobile.push.IncomingCalls
import com.orbit.chat.mobile.push.Openings
import java.lang.ref.WeakReference

class MainActivity : ReactActivity() {
  private var cover: View? = null

  // Screens can't be rebuilt from what Android saved; the app opens them again.
  override fun onCreate(savedInstanceState: Bundle?) {
    current = WeakReference(this)
    super.onCreate(null)
    // With something saved this is the app coming back, not a new tap.
    if (savedInstanceState == null) openedBy(intent)
  }

  override fun onNewIntent(intent: Intent) {
    openedBy(intent)
    super.onNewIntent(intent)
  }

  private fun openedBy(intent: Intent) {
    val opening = Openings.from(intent) ?: return
    if (opening.action == Openings.ANSWER) {
      setOverLock(true)
      if (getSystemService(KeyguardManager::class.java).isKeyguardLocked) cover()
      IncomingCalls.answered(applicationContext)
    }
    Openings.add(opening)
  }

  override fun onResume() {
    inFront = true
    super.onResume()
  }

  override fun onPause() {
    inFront = false
    super.onPause()
  }

  /** Hides what was open until JavaScript shows the call and nothing else. */
  private fun cover() {
    if (cover != null) return
    cover = View(this).apply { setBackgroundColor(getColor(R.color.void_background)) }
    addContentView(cover, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
  }

  fun uncover() {
    cover?.let { (it.parent as? ViewGroup)?.removeView(it) }
    cover = null
  }

  /** Whether the app may be seen without unlocking the phone, for a call. */
  fun setOverLock(on: Boolean) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      setShowWhenLocked(on)
      setTurnScreenOn(on)
    } else {
      @Suppress("DEPRECATION")
      val flags = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
      if (on) window.addFlags(flags) else window.clearFlags(flags)
    }
  }

  override fun getMainComponentName(): String = "Orbit"

  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName)

  companion object {
    private var current: WeakReference<MainActivity>? = null

    /** On the screen, with nothing else over it. */
    var inFront = false
      private set

    fun showOverLock() { current?.get()?.setOverLock(true) }
  }
}
