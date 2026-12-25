// The phone app's single connection to the server, and what is built on it.
import { io } from 'socket.io-client';
import { createApi } from '@shared/api';
import { createChatStore } from '@shared/chatStore';
import { SERVER_URL } from '@server';
import { uploadFile } from './platform/files';
import { reconnectSooner } from './platform/reconnect';
import { secureStore } from './platform/secureStore';
import { createAccountStore } from './state/accountStore';
import { createComposerStore } from './state/composerStore';
import { createSession } from './state/session';

// `media: 'url'`: get addresses of photos instead of the photos themselves.
const api = createApi(io(SERVER_URL, { transports: ['websocket'], auth: { media: 'url' } }));
reconnectSooner(api.socket);

const session = createSession({ ...api, store: secureStore });
const account = createAccountStore(api);
const chat = createChatStore({ emit: api.emit, on: api.on, getMyId: () => account.get().me?.id });
const composer = createComposerStore({
  chat,
  upload: (file, onProgress) => uploadFile(file, { token: session.getToken(), onProgress }),
});

session.onSignedIn((response) => {
  account.apply(response);
  chat.load().catch(() => {}); // lost with the connection: comes back with it
});
session.onSignedOut(() => {
  chat.reset();
  composer.reset();
  account.reset();
});

export { SERVER_URL };
export const services = { api, session, account, chat, composer };
