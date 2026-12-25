package com.orbit.chat.mobile

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager

/** Where a call is heard, and stepping aside for regular phone calls.
 * Everything here runs on the main thread. */
class CallAudio(
  context: Context,
  private val onDevices: (List<Device>) -> Unit,
  private val onHold: (Boolean) -> Unit,
) {
  data class Device(val id: String, val kind: String, val name: String)

  private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private val main = Handler(Looper.getMainLooper())
  private var running = false
  private var held = false
  private var route = ""

  // Lets music pause during the call and go on after it.
  private val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
    .setAudioAttributes(
      AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build(),
    )
    // Losing it is not a reason to go quiet: a video in another app takes it too.
    .setOnAudioFocusChangeListener {}
    .build()

  private val proximity = (context.getSystemService(Context.POWER_SERVICE) as PowerManager).let { power ->
    if (power.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) {
      power.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "orbit:ear").apply { setReferenceCounted(false) }
    } else null
  }

  private val deviceChanges = object : AudioDeviceCallback() {
    override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>) = onDevices(devices())
    override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>) = onDevices(devices())
  }

  private val watchPhoneCalls = object : Runnable {
    override fun run() {
      val onThePhone = audio.mode == AudioManager.MODE_IN_CALL
      if (onThePhone != held) {
        held = onThePhone
        if (!held) {
          takeOver()
          setRoute(route)
        }
        onHold(held)
      }
      main.postDelayed(this, 1000)
    }
  }

  fun start() {
    if (running) return
    running = true
    held = false
    route = ""
    takeOver()
    // Tells right away about the devices that are already there.
    audio.registerAudioDeviceCallback(deviceChanges, main)
    main.post(watchPhoneCalls)
  }

  fun stop() {
    if (!running) return
    running = false
    main.removeCallbacks(watchPhoneCalls)
    audio.unregisterAudioDeviceCallback(deviceChanges)
    proximity?.release()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) audio.clearCommunicationDevice() else useBeforeAndroid12("")
    audio.mode = AudioManager.MODE_NORMAL
    audio.abandonAudioFocusRequest(focus)
  }

  fun setRoute(id: String) {
    if (!running) return
    val device = found().find { it.id.toString() == id } ?: return
    route = id
    val kind = kindOf(device)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) audio.setCommunicationDevice(device) else useBeforeAndroid12(kind)
    if (kind == "earpiece") proximity?.acquire()
    else proximity?.release(PowerManager.RELEASE_FLAG_WAIT_FOR_NO_PROXIMITY)
  }

  private fun takeOver() {
    audio.mode = AudioManager.MODE_IN_COMMUNICATION
    audio.requestAudioFocus(focus)
  }

  private fun devices() = found().map { Device(it.id.toString(), kindOf(it), it.productName.toString()) }

  private fun found(): List<AudioDeviceInfo> {
    val all = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) audio.availableCommunicationDevices
    else audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).toList()
    return all.filter { kindOf(it).isNotEmpty() }
  }

  private fun kindOf(device: AudioDeviceInfo) = when (device.type) {
    AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "speaker"
    AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> "earpiece"
    AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET -> "wired"
    AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_HEARING_AID -> "bluetooth"
    else -> ""
  }

  @Suppress("DEPRECATION")
  private fun useBeforeAndroid12(kind: String) {
    audio.isSpeakerphoneOn = kind == "speaker"
    if (kind == "bluetooth") {
      audio.startBluetoothSco()
      audio.isBluetoothScoOn = true
    } else if (audio.isBluetoothScoOn) {
      audio.isBluetoothScoOn = false
      audio.stopBluetoothSco()
    }
  }
}
