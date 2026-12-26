package com.orbit.chat.mobile

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

/** The app's own native parts. */
class OrbitPackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
    when (name) {
      OrbitAlerts.NAME -> OrbitAlerts(reactContext)
      OrbitCalls.NAME -> OrbitCalls(reactContext)
      OrbitDownloads.NAME -> OrbitDownloads(reactContext)
      OrbitImages.NAME -> OrbitImages(reactContext)
      OrbitPrefs.NAME -> OrbitPrefs(reactContext)
      OrbitUpdates.NAME -> OrbitUpdates(reactContext)
      else -> null
    }

  override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
    listOf(
      OrbitAlerts.NAME, OrbitCalls.NAME, OrbitDownloads.NAME, OrbitImages.NAME, OrbitPrefs.NAME, OrbitUpdates.NAME,
    ).associateWith { name ->
      ReactModuleInfo(
        name = name,
        className = name,
        canOverrideExistingModule = false,
        needsEagerInit = false,
        isCxxModule = false,
        isTurboModule = true,
      )
    }
  }
}
