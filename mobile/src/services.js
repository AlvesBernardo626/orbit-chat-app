// The phone app's single connection to the server, and what is built on it.
import { io } from 'socket.io-client';
import { createApi } from '@shared/api';
import { SERVER_URL } from '@server';
import NativeOrbitCalls from '../specs/NativeOrbitCalls';
import NativeOrbitPrefs from '../specs/NativeOrbitPrefs';
import { notify } from './components/Notice';
import { createCallPlatform } from './platform/calls';
import { uploadFile } from './platform/files';
import { askMicrophone } from './platform/permissions';
import { reconnectSooner } from './platform/reconnect';
import { secureStore } from './platform/secureStore';
import { createServices } from './state/createServices';

// `media: 'url'`: get addresses of photos instead of the photos themselves.
const api = createApi(io(SERVER_URL, { transports: ['websocket'], auth: { media: 'url' } }));
reconnectSooner(api.socket);

export const services = createServices({
  api, store: secureStore, uploadFile, notify, askMicrophone,
  callPlatform: createCallPlatform(NativeOrbitPrefs), native: NativeOrbitCalls, prefs: NativeOrbitPrefs,
});
