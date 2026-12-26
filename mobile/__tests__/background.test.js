import { watchBackground } from '../src/platform/background';
import { createFakeApi } from './helpers/fakeApi';
import { createFakeAppState } from './helpers/fakeAlerts';

function setup() {
  const api = createFakeApi();
  const appState = createFakeAppState();
  const heard = { calls: null, signedIn: null, signedOut: null };
  let phase = 'idle';
  watchBackground({
    emit: api.emit, appState,
    calls: { get: () => ({ phase }), subscribe: (handler) => { heard.calls = handler; } },
    session: { onSignedIn: (handler) => { heard.signedIn = handler; }, onSignedOut: (handler) => { heard.signedOut = handler; } },
  });
  return {
    appState, heard, callIs: (next) => { phase = next; heard.calls(); },
    told: () => api.asked('app:background').map(({ background }) => background),
  };
}

test('leaving the screen is told at once, and coming back too', () => {
  const { appState, heard, told } = setup();
  heard.signedIn();
  expect(told()).toEqual([]);
  appState.become('background');
  expect(told()).toEqual([true]);
  appState.become('active');
  expect(told()).toEqual([true, false]);
});

test('during a call it is only told once the call ends', () => {
  const { appState, heard, callIs, told } = setup();
  heard.signedIn();
  callIs('connected');
  appState.become('background');
  expect(told()).toEqual([]);
  callIs('idle');
  expect(told()).toEqual([true]);
  callIs('ringing');
  expect(told()).toEqual([true, false]);
});

test('a connection that comes back in the background is told again', () => {
  const { appState, heard, told } = setup();
  heard.signedIn();
  appState.become('background');
  heard.signedIn();
  expect(told()).toEqual([true, true]);
});

test('nothing is told while signed out', () => {
  const { appState, heard, told } = setup();
  appState.become('background');
  appState.become('active');
  heard.signedIn();
  heard.signedOut();
  appState.become('background');
  expect(told()).toEqual([]);
});
