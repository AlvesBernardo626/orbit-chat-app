import EventEmitter from 'node:events';
import NetInfo from '@react-native-community/netinfo';
import { StartScreen } from '../src/screens/StartScreen';
import { act, show } from './helpers/screen';

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { addEventListener: jest.fn() },
}));

let setInternet;
let socket;
let screen;
const onReady = jest.fn();

beforeEach(() => {
  onReady.mockClear();
  NetInfo.addEventListener.mockImplementation((listener) => {
    setInternet = (isConnected) => act(async () => listener({ isConnected }));
    return () => {};
  });
  socket = Object.assign(new EventEmitter(), { connected: false });
});
afterEach(() => screen.close());

const connect = () => act(async () => { socket.connected = true; socket.emit('connect'); });

test('says the server is waking up while there is no connection', async () => {
  screen = await show(<StartScreen socket={socket} onReady={onReady} />);
  expect(screen.text()).toContain('Acordando o servidor...');
  expect(onReady).not.toHaveBeenCalled();
});

test('says so when the phone has no internet, and keeps trying', async () => {
  screen = await show(<StartScreen socket={socket} onReady={onReady} />);
  await setInternet(false);
  expect(screen.text()).toContain('Sem internet. Tentando de novo...');
  await setInternet(true);
  expect(screen.text()).toContain('Acordando o servidor...');
  await connect();
  expect(onReady).toHaveBeenCalledTimes(1);
});

test('moves on as soon as the server answers', async () => {
  screen = await show(<StartScreen socket={socket} onReady={onReady} />);
  await connect();
  await connect();
  expect(onReady).toHaveBeenCalledTimes(1);
});

test('moves on when the server had already answered', async () => {
  socket.connected = true;
  screen = await show(<StartScreen socket={socket} onReady={onReady} />);
  expect(onReady).toHaveBeenCalledTimes(1);
});
