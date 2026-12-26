import { mediaDevices } from 'react-native-webrtc';
import { createCallPlatform } from '../src/platform/calls';
import { captureScreen, getMicrophone } from '../src/platform/media';

jest.mock('react-native-webrtc', () => ({
  mediaDevices: { getUserMedia: jest.fn(), getDisplayMedia: jest.fn() },
}));

// The shapes react-native-webrtc 155 really rejects with on Android.
test('refusing the microphone is reported like on the desktop', async () => {
  mediaDevices.getUserMedia.mockRejectedValue({ name: 'SecurityError', message: 'Permission denied.' });
  await expect(getMicrophone()).rejects.toMatchObject({ name: 'NotAllowedError' });
});

test('refusing the screen capture is reported like on the desktop', async () => {
  mediaDevices.getDisplayMedia.mockRejectedValue({ name: 'Error', message: 'NotAllowedError' });
  await expect(captureScreen()).rejects.toMatchObject({ name: 'NotAllowedError' });
});

test('other failures are not mistaken for a refusal', async () => {
  mediaDevices.getDisplayMedia.mockRejectedValue({ name: 'Error', message: 'AbortError' });
  await expect(captureScreen()).rejects.toMatchObject({ name: 'AbortError' });
});

const screenOf = () => {
  const track = { stop: jest.fn(), release: jest.fn() };
  return { track, stream: { getTracks: () => [track] } };
};

test('the whole screen is captured, no larger than the chosen quality', async () => {
  mediaDevices.getDisplayMedia.mockResolvedValue(screenOf().stream);
  const asked = () => mediaDevices.getDisplayMedia.mock.lastCall[0].android;
  await captureScreen('light', { width: 1080, height: 2340 });
  expect(asked()).toEqual({ createConfigForDefaultDisplay: true, resolutionScale: 480 / 1080 });
  await captureScreen('smooth', { width: 1080, height: 2340 });
  expect(asked().resolutionScale).toBeCloseTo(720 / 1080);
  await captureScreen('smooth', { width: 1600, height: 720 });
  expect(asked().resolutionScale).toBe(1);
});

test('stopping the screen releases it, so Android stops showing it is shared', async () => {
  const { track, stream } = screenOf();
  mediaDevices.getDisplayMedia.mockResolvedValue(stream);
  (await captureScreen('smooth')).getTracks()[0].stop();
  expect(track.release).toHaveBeenCalled();
});

test('a call captures and sends with the quality chosen for this share', async () => {
  mediaDevices.getDisplayMedia.mockResolvedValue(screenOf().stream);
  const share = { quality: 'sharp' };
  const platform = createCallPlatform({ get: () => null }, share);
  const sent = {};
  const sender = { getParameters: () => ({ encodings: [sent] }), setParameters: async () => {} };
  await platform.tuneShare(sender, null, 1);
  expect(sent).toEqual({ maxBitrate: 2_000_000, maxFramerate: 15 });
  share.quality = 'light';
  await platform.captureScreen();
  await platform.tuneShare(sender, null, 1);
  expect(sent).toEqual({ maxBitrate: 800_000, maxFramerate: 20 });
});

test('stopping the microphone releases it', async () => {
  const track = { stop: jest.fn(), release: jest.fn() };
  mediaDevices.getUserMedia.mockResolvedValue({ getTracks: () => [track] });
  const { stop } = track;
  const [microphone] = (await getMicrophone()).getTracks();
  microphone.stop();
  expect(stop).toHaveBeenCalled();
  expect(track.release).toHaveBeenCalled(); // stopping alone leaves Android recording
});

test('a voice can be silenced and turned up, starting as it was left', () => {
  const track = { enabled: true, _setVolume: jest.fn() };
  const stream = { getAudioTracks: () => [track] };
  const prefs = { get: (key) => (key === 'volume:bia' ? '1.5' : null) };
  const voice = createCallPlatform(prefs).playVoice('bia', stream, { muted: true });
  expect(track.enabled).toBe(false);
  expect(track._setVolume).toHaveBeenLastCalledWith(1.5);
  voice.setMuted(false);
  voice.setVolume(0.2);
  expect(track.enabled).toBe(true);
  expect(track._setVolume).toHaveBeenLastCalledWith(0.2);
  createCallPlatform(prefs).playVoice('caio', stream, { muted: false });
  expect(track._setVolume).toHaveBeenLastCalledWith(1);
});
