// What the screens read and act on, over one connection to the server.
import { createCalls } from '@shared/calls';
import { createChatStore } from '@shared/chatStore';
import { createIceServers } from '@shared/iceServers';
import { watchBackground } from '../platform/background';
import { createAccountStore } from './accountStore';
import { createAlertStore } from './alertStore';
import { createCallStore } from './callStore';
import { createComposerStore } from './composerStore';
import { createUpdateStore } from './updateStore';
import { createSession } from './session';

/** callPlatform, native, prefs, askMicrophone, share, shareChoice: this phone's
 * part of a call. nativeAlerts, appState, serverUrl: of what happens around it.
 * nativeUpdates, fetch, releasesUrl: of new versions. */
export function createServices({
  api, store, uploadFile, callPlatform, native, prefs, askMicrophone, mayRecord, share, shareChoice, notify, nativeAlerts, appState, serverUrl,
  nativeUpdates, fetch, releasesUrl,
}) {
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
    onShareEnded: () => calls.shareEnded(),
    onScreenSound: (userId, track) => calls.screenSound(userId, track),
  });
  const calls = createCallStore({ calls: everyCall, native, prefs, account, askMicrophone, share, shareChoice, notify });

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
  // After what is above, so that whoever is signed in is known by then.
  watchBackground({ emit: api.emit, appState, calls, session });
  const alerts = createAlertStore({ emit: api.emit, native: nativeAlerts, calls, session, appState, notify, serverUrl, mayRecord });
  const updates = createUpdateStore({ native: nativeUpdates, fetch, calls, prefs, appState, releasesUrl });
  return { api, session, account, chat, composer, calls, alerts, updates };
}
