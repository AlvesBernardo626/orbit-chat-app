// The limits of a share, through the library's own parameters: Android refuses
// the whole request when one name is not written its way.
import RTCRtpSendParameters from 'react-native-webrtc/lib/commonjs/RTCRtpSendParameters';
import { MOBILE_PRESETS, tuneShareSenders } from '@shared/shareQuality';

const NATIVE = ['DISABLED', 'MAINTAIN_FRAMERATE', 'MAINTAIN_RESOLUTION', 'BALANCED'];

/** What the library and Android do with the parameters of a sender. */
function createSender() {
  const native = { transactionId: '1', codecs: [], headerExtensions: [], rtcp: { cname: '', reducedSize: true }, encodings: [{ active: true }] };
  let params = new RTCRtpSendParameters(native);
  return {
    native,
    getParameters: () => params,
    async setParameters(wanted) {
      const sent = JSON.parse(JSON.stringify(wanted));
      if (sent.degradationPreference && !NATIVE.includes(sent.degradationPreference)) {
        throw new Error(`No enum constant DegradationPreference.${sent.degradationPreference}`);
      }
      Object.assign(native, sent);
      params = new RTCRtpSendParameters(native);
    },
  };
}

test('each quality reaches Android with its limits', async () => {
  const video = createSender();
  const audio = createSender();
  await tuneShareSenders(MOBILE_PRESETS, 'sharp', video, audio, 1);
  expect(video.native.encodings).toEqual([{ active: true, maxBitrate: 2_000_000, maxFramerate: 15 }]);
  expect(video.native.degradationPreference).toBe('MAINTAIN_RESOLUTION');
  expect(audio.native.encodings).toEqual([{ active: true, maxBitrate: 128_000 }]);
});

test('the limits follow how many are watching', async () => {
  const video = createSender();
  await tuneShareSenders(MOBILE_PRESETS, 'smooth', video, null, 5);
  expect(video.native.encodings).toEqual([{ active: true, maxBitrate: 1_000_000, maxFramerate: 15, scaleResolutionDownBy: 2 }]);
  await tuneShareSenders(MOBILE_PRESETS, 'smooth', video, null, 2);
  expect(video.native.encodings).toEqual([{ active: true, maxBitrate: 2_500_000, maxFramerate: 30 }]);
});
