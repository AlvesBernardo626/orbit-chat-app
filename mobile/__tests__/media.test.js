import { mediaDevices } from 'react-native-webrtc';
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

test('the screen is captured no larger than the chosen quality', async () => {
  mediaDevices.getDisplayMedia.mockResolvedValue('stream');
  await captureScreen({ width: 1080, height: 2400 });
  const { android } = mediaDevices.getDisplayMedia.mock.lastCall[0];
  expect(android.resolutionScale * 1080).toBeCloseTo(720);
  await captureScreen({ width: 1600, height: 720 });
  expect(mediaDevices.getDisplayMedia.mock.lastCall[0].android.resolutionScale).toBe(1);
});
