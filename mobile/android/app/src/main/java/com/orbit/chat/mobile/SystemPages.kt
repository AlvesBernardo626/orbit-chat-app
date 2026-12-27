package com.orbit.chat.mobile

import android.content.ActivityNotFoundException
import android.content.Intent
import com.facebook.react.bridge.ReactApplicationContext

/** Opens a page of Android's over Orbit, so that going back returns here. By
 * themselves these pages would join Settings if it is already open somewhere,
 * and Android could show what was there instead.
 * @throws ActivityNotFoundException if this phone has no such page */
fun ReactApplicationContext.openPage(page: Intent) {
  currentActivity?.startActivity(page) ?: startActivity(page.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
}
