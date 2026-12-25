import { DiagnosticsScreen } from '../src/screens/DiagnosticsScreen';
import { captureScreen, getMicrophone } from '../src/platform/media';
import { show } from './helpers/screen';

jest.mock('react-native-webrtc', () => ({ RTCView: () => null, RTCPeerConnection: jest.fn() }));
jest.mock('../src/platform/media', () => ({ getMicrophone: jest.fn(), captureScreen: jest.fn() }));

const refusal = () => Object.assign(new Error('no'), { name: 'NotAllowedError' });

test('refusing the microphone shows a message', async () => {
  getMicrophone.mockRejectedValue(refusal());
  const screen = await show(<DiagnosticsScreen />);
  await screen.press('Começar teste');
  expect(screen.text()).toContain('Você não permitiu usar o microfone.');
  await screen.close();
});

test('refusing the screen shows a message and releases the microphone', async () => {
  const mic = { stop: jest.fn() };
  getMicrophone.mockResolvedValue({ getTracks: () => [mic] });
  captureScreen.mockRejectedValue(refusal());
  const screen = await show(<DiagnosticsScreen />);
  await screen.press('Começar teste');
  expect(screen.text()).toContain('Você não permitiu transmitir a tela.');
  expect(mic.stop).toHaveBeenCalled();
  await screen.close();
});
