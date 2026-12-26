package com.orbit.chat.mobile

import com.oney.WebRTCModule.EglUtils
import com.oney.WebRTCModule.webrtcutils.H264AndSoftwareVideoDecoderFactory
import com.oney.WebRTCModule.webrtcutils.H264AndSoftwareVideoEncoderFactory
import org.webrtc.SoftwareVideoDecoderFactory
import org.webrtc.SoftwareVideoEncoderFactory
import org.webrtc.VideoCodecInfo
import org.webrtc.VideoCodecStatus
import org.webrtc.VideoDecoder
import org.webrtc.VideoDecoderFactory
import org.webrtc.VideoEncoder
import org.webrtc.VideoEncoderFactory
import org.webrtc.VideoFrame

/**
 * The library's encoders, with the phone's own one sending the size it is told to.
 */
class VideoEncoders : VideoEncoderFactory {
  // Only when first used: WebRTC is not loaded yet when the app starts.
  private val encoders: VideoEncoderFactory by lazy {
    EglUtils.getRootEglBaseContext()?.let { H264AndSoftwareVideoEncoderFactory(it) } ?: SoftwareVideoEncoderFactory()
  }

  override fun getSupportedCodecs(): Array<VideoCodecInfo> = encoders.supportedCodecs

  override fun createEncoder(info: VideoCodecInfo): VideoEncoder? {
    val encoder = encoders.createEncoder(info) ?: return null
    // The ones in software live outside Java, and shrink the image themselves.
    return if (info.name.equals("H264", ignoreCase = true)) ShrinkingEncoder(encoder) else encoder
  }
}

/** The library's decoders as they are: it only takes the encoders along with them. */
class VideoDecoders : VideoDecoderFactory {
  private val decoders: VideoDecoderFactory by lazy {
    EglUtils.getRootEglBaseContext()?.let { H264AndSoftwareVideoDecoderFactory(it) } ?: SoftwareVideoDecoderFactory()
  }

  override fun getSupportedCodecs(): Array<VideoCodecInfo> = decoders.supportedCodecs

  override fun createDecoder(info: VideoCodecInfo): VideoDecoder? = decoders.createDecoder(info)
}

/**
 * The phone's encoder follows the size of each frame and ignores a smaller one
 * asked for, as when many people watch. So frames reach it already shrunk.
 */
private class ShrinkingEncoder(private val encoder: VideoEncoder) : VideoEncoder {
  private var width = 0
  private var height = 0

  override fun initEncode(settings: VideoEncoder.Settings, callback: VideoEncoder.Callback): VideoCodecStatus {
    width = settings.width
    height = settings.height
    return encoder.initEncode(settings, callback)
  }

  override fun encode(frame: VideoFrame, info: VideoEncoder.EncodeInfo): VideoCodecStatus {
    val whole = frame.buffer
    if (whole.width == width && whole.height == height) return encoder.encode(frame, info)
    val shrunk = VideoFrame(whole.cropAndScale(0, 0, whole.width, whole.height, width, height), frame.rotation, frame.timestampNs)
    try {
      return encoder.encode(shrunk, info)
    } finally {
      shrunk.release()
    }
  }

  // Everything else as it is. Kotlin's `by` would leave out the methods that have a default.
  override fun createNative(webrtcEnvRef: Long): Long = encoder.createNative(webrtcEnvRef)
  override fun isHardwareEncoder(): Boolean = encoder.isHardwareEncoder
  override fun release(): VideoCodecStatus = encoder.release()
  override fun setRateAllocation(allocation: VideoEncoder.BitrateAllocation, framerate: Int): VideoCodecStatus =
    encoder.setRateAllocation(allocation, framerate)
  override fun setRates(parameters: VideoEncoder.RateControlParameters): VideoCodecStatus = encoder.setRates(parameters)
  override fun getScalingSettings(): VideoEncoder.ScalingSettings = encoder.scalingSettings
  override fun getResolutionBitrateLimits(): Array<VideoEncoder.ResolutionBitrateLimits> = encoder.resolutionBitrateLimits
  override fun getImplementationName(): String = encoder.implementationName
  override fun getEncoderInfo(): VideoEncoder.EncoderInfo = encoder.encoderInfo
}
