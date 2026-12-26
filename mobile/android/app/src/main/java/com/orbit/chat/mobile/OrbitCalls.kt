package com.orbit.chat.mobile

import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.PowerManager
import android.view.WindowManager
import androidx.core.app.NotificationCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.common.LifecycleState
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext

/** What a call needs from the phone besides the connection itself. */
class OrbitCalls(private val context: ReactApplicationContext) :
  NativeOrbitCallsSpec(context), OrbitCallService.Listener {

  private val ringer = CallRinger(context)
  private val audio = CallAudio(
    context,
    onDevices = { devices ->
      emitOnRoutes(Arguments.createMap().apply {
        putArray("routes", Arguments.createArray().apply {
          devices.forEach { device ->
            pushMap(Arguments.createMap().apply {
              putString("id", device.id)
              putString("kind", device.kind)
              putString("name", device.name)
            })
          }
        })
      })
    },
    onHold = { emitOnHold(it) },
  )
  private val wakeLock = (context.getSystemService(Context.POWER_SERVICE) as PowerManager)
    .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "orbit:call").apply { setReferenceCounted(false) }
  private var taskId: Int? = null
  private var starting: Promise? = null
  private var inCall = false
  private var ringing = false

  override fun getName() = NAME

  override fun start(title: String, promise: Promise) = onMain {
    starting?.reject("call_over", "replaced by another call")
    starting = promise
    OrbitCallService.listener = this
    inCall = true
    stayAwake()
    OrbitCallService.prepareSharing(context)
    try {
      OrbitCallService.start(context, title)
    } catch (e: Exception) {
      onStarted(e)
    }
  }

  override fun onStarted(problem: Exception?) {
    val promise = starting
    starting = null
    if (problem == null && inCall) {
      audio.start()
      promise?.resolve(null)
    } else {
      end()
      promise?.reject("no_service", problem)
    }
  }

  override fun update(title: String, muted: Boolean, connectedAt: Double, sharing: Boolean) = onMain {
    if (inCall) OrbitCallService.update(context, OrbitCallService.Shown(title, muted, connectedAt.toLong(), sharing))
  }

  override fun stop() = onMain { end() }

  private fun end() {
    inCall = false
    audio.stop()
    OrbitCallService.stop(context)
    stayAwake()
  }

  override fun setRoute(id: String) = onMain { audio.setRoute(id) }

  override fun onAction(action: String) = emitOnAction(action)

  override fun ring(title: String, text: String) = onMain {
    ringing = true
    stayAwake()
    ringer.start()
    if (context.lifecycleState != LifecycleState.RESUMED) {
      notifications.createNotificationChannel(
        NotificationChannel(INCOMING, "Chamadas recebidas", NotificationManager.IMPORTANCE_HIGH).apply {
          setSound(null, null) // the ringer takes care of both
          enableVibration(false)
        },
      )
      notifications.notify(
        INCOMING_ID,
        NotificationCompat.Builder(context, INCOMING)
          .setSmallIcon(R.drawable.ic_notification)
          .setContentTitle(title)
          .setContentText(text)
          .setCategory(NotificationCompat.CATEGORY_CALL)
          .setPriority(NotificationCompat.PRIORITY_HIGH)
          .setOngoing(true)
          .setContentIntent(OrbitCallService.openApp(context))
          .build(),
      )
    }
  }

  override fun stopRinging() = onMain {
    ringing = false
    ringer.stop()
    notifications.cancel(INCOMING_ID)
    stayAwake()
  }

  override fun keepScreenOn(on: Boolean) = onMain {
    val window = context.currentActivity?.window
    if (on) window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    else window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
  }

  private val notifications get() = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

  /** React Native stops its timers when the app leaves the screen, unless a
   * task like this is running; calls depend on them to notice lost
   * connections and to stop ringing. */
  @SuppressLint("WakelockTimeout")
  private fun stayAwake() {
    val needed = inCall || ringing
    val tasks = HeadlessJsTaskContext.getInstance(context)
    if (needed && taskId == null) {
      wakeLock.acquire()
      taskId = tasks.startTask(HeadlessJsTaskConfig("OrbitCall", Arguments.createMap(), 0, true))
    } else if (!needed) {
      taskId?.let { tasks.finishTask(it) }
      taskId = null
      wakeLock.release()
    }
  }

  override fun invalidate() {
    onMain {
      ringing = false
      ringer.stop()
      notifications.cancel(INCOMING_ID)
      end()
    }
    super.invalidate()
  }

  private fun onMain(work: () -> Unit) {
    UiThreadUtil.runOnUiThread { work() }
  }

  companion object {
    const val NAME = "OrbitCalls"
    private const val INCOMING = "incoming"
    private const val INCOMING_ID = 72
  }
}
