package com.orbit.chat.mobile

import android.content.Context
import com.facebook.react.bridge.ReactApplicationContext

/** Small choices kept on this phone, such as the volume of each friend. */
class OrbitPrefs(context: ReactApplicationContext) : NativeOrbitPrefsSpec(context) {
  private val prefs = context.getSharedPreferences("orbit", Context.MODE_PRIVATE)

  override fun getName() = NAME

  override fun get(key: String): String? = prefs.getString(key, null)

  // Android removes the key when the value is null.
  override fun set(key: String, value: String?) = prefs.edit().putString(key, value).apply()

  companion object {
    const val NAME = "OrbitPrefs"
  }
}
