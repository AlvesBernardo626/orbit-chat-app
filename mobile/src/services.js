// The phone app's single connection to the server, and what is built on it.
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { io } from 'socket.io-client';
import { createApi } from '@shared/api';
import { RELEASES_URL, SERVER_URL } from '@server';
import NativeOrbitAlerts from '../specs/NativeOrbitAlerts';
import NativeOrbitCalls from '../specs/NativeOrbitCalls';
import NativeOrbitPrefs from '../specs/NativeOrbitPrefs';
import NativeOrbitUpdates from '../specs/NativeOrbitUpdates';
import { notify } from './components/Notice';
import { createCallPlatform } from './platform/calls';
import { uploadFile } from './platform/files';
import { askMicrophone, mayRecord } from './platform/permissions';
import { reconnectSooner } from './platform/reconnect';
import { secureStore } from './platform/secureStore';
import { createShareChoice } from './platform/shareChoice';
import { createServices } from './state/createServices';

// `media: 'url'`: get addresses of photos instead of the photos themselves.
const api = createApi(io(SERVER_URL, { transports: ['websocket'], auth: { media: 'url' } }));
reconnectSooner(api.socket);

const share = { quality: null }; // set by callStore just before each capture

export const services = createServices({
  api, store: secureStore, uploadFile, notify, askMicrophone, mayRecord,
  share, shareChoice: createShareChoice(NativeOrbitPrefs, NetInfo),
  callPlatform: createCallPlatform(NativeOrbitPrefs, share), native: NativeOrbitCalls, prefs: NativeOrbitPrefs,
  nativeAlerts: NativeOrbitAlerts, appState: AppState, serverUrl: SERVER_URL,
  nativeUpdates: NativeOrbitUpdates, fetch, releasesUrl: RELEASES_URL,
});
