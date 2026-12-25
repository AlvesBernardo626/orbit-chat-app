// What the screens read and act on, over one connection to the server.
import { createCalls } from '@shared/calls';
import { createChatStore } from '@shared/chatStore';
import { createIceServers } from '@shared/iceServers';
import { createAccountStore } from './accountStore';
import { createCallStore } from './callStore';
import { createComposerStore } from './composerStore';
import { createSession } from './session';

/** callPlatform, native, prefs, askMicrophone: this phone's part of a call. */
export function createServices({ api, store, uploadFile, callPlatform, native, prefs, askMicrophone, notify }) {
  const session = createSession({ ...api, store });
  const account = createAccountStore(api);
  const chat = createChatStore({ emit: api.emit, on: api.on, getMyId: () => account.get().me?.id });
  const composer = createComposerStore({
    chat,
    upload: (file, onProgress) => uploadFile(file, { token: session.getToken(), onProgress }),
  });

  const iceServers = createIceServers(api.emit);
  const everyCall = createCalls({
    ...callPlatform, emit: api.emit, on: api.on, socket: api.socket, toast: notify, getIceServers: iceServers.get,
  });
  const calls = createCallStore({ calls: everyCall, native, prefs, account, askMicrophone, notify });

  session.onSignedIn((response) => {
    account.apply(response);
    iceServers.start(response.iceServers);
    // Back after losing the server, which on a phone is mostly a change of network.
    everyCall.restored({ restart: true });
    chat.load().catch(() => {}); // lost with the connection: comes back with it
  });
  session.onLeaving(calls.hangUp);
  session.onSignedOut(() => {
    iceServers.stop();
    chat.reset();
    composer.reset();
    account.reset();
  });
  return { api, session, account, chat, composer, calls };
}
