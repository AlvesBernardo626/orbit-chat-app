package com.orbit.chat.mobile

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.VibrationEffect
import android.os.Vibrator
import android.util.Log

/** Rings like the phone does: at its ringing volume, silent when it is. */
class CallRinger(private val context: Context) {
  private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  @Suppress("DEPRECATION")
  private val vibrator = context.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
  private val attributes = AudioAttributes.Builder()
    .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
    .build()
  private val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
    .setAudioAttributes(attributes)
    .setOnAudioFocusChangeListener {}
    .build()
  private var player: MediaPlayer? = null

  fun start() {
    stop()
    if (audio.mode == AudioManager.MODE_IN_CALL) return // would ring in the person's ear
    if (audio.ringerMode != AudioManager.RINGER_MODE_SILENT) {
      @Suppress("DEPRECATION")
      vibrator.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 1000, 1000), 0), attributes)
    }
    audio.requestAudioFocus(focus)
    val ringing = MediaPlayer()
    player = ringing
    try {
      ringing.setAudioAttributes(attributes)
      context.resources.openRawResourceFd(R.raw.ringtone).use { ringing.setDataSource(it) }
      ringing.isLooping = true
      ringing.prepare()
      ringing.start()
    } catch (e: Exception) {
      Log.w("OrbitCalls", "no ringtone", e) // it still vibrates and shows the call
    }
  }

  fun stop() {
    vibrator.cancel()
    player?.release()
    player = null
    audio.abandonAudioFocusRequest(focus)
  }
}
