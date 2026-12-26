import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { reconnectSooner } from '../src/platform/reconnect';

jest.mock('@react-native-community/netinfo', () => ({ __esModule: true, default: { addEventListener: jest.fn() } }));

const wifi = (ipAddress) => ({ type: 'wifi', isConnected: true, details: { ipAddress } });
const MOBILE = { type: 'cellular', isConnected: true, details: {} };
const NONE = { type: 'none', isConnected: false, details: null };

function setup() {
  jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: () => {} });
  const socket = { connected: true, active: true, connect: jest.fn() };
  socket.disconnect = jest.fn(() => socket);
  reconnectSooner(socket);
  return { socket, network: NetInfo.addEventListener.mock.lastCall[0] };
}
afterEach(() => jest.restoreAllMocks());

test('changing from Wi-Fi to mobile data reconnects at once and only once', () => {
  const { socket, network } = setup();
  network(wifi('10.0.0.2'));
  expect(socket.connect).not.toHaveBeenCalled();
  network(MOBILE);
  network(MOBILE);
  expect(socket.connect).toHaveBeenCalledTimes(1);
  network(NONE);
  network(wifi('10.0.0.2'));
  expect(socket.connect).toHaveBeenCalledTimes(2);
});

test('another address on the same kind of network is another network', () => {
  const { socket, network } = setup();
  network(wifi(undefined));
  network(wifi('10.0.0.2')); // it only arrived later
  expect(socket.connect).not.toHaveBeenCalled();
  network(wifi('192.168.1.9'));
  expect(socket.connect).toHaveBeenCalledTimes(1);
});

test('the same network coming back only reconnects what fell', () => {
  const { socket, network } = setup();
  network(wifi('10.0.0.2'));
  network(NONE);
  network(wifi('10.0.0.2'));
  expect(socket.connect).not.toHaveBeenCalled();
  network(NONE);
  socket.connected = false;
  network(wifi('10.0.0.2'));
  expect(socket.connect).toHaveBeenCalledTimes(1);
});

test('a phone put to sleep only connects again when the person is back', () => {
  const { socket, network } = setup();
  const front = AppState.addEventListener.mock.lastCall[1];
  network(wifi('10.0.0.2'));
  // The server ended it, so socket.io does not try again by itself.
  Object.assign(socket, { connected: false, active: false });
  AppState.currentState = 'background';
  network(MOBILE);
  network(NONE);
  network(MOBILE);
  expect(socket.connect).not.toHaveBeenCalled();
  AppState.currentState = 'active';
  front('active');
  expect(socket.connect).toHaveBeenCalledTimes(1);
});
