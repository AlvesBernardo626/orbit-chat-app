// What the screens read and act on, over one connection to the server.
import { createChatStore } from '@shared/chatStore';
import { createAccountStore } from './accountStore';
import { createComposerStore } from './composerStore';
import { createSession } from './session';

export function createServices({ api, store, uploadFile }) {
  const session = createSession({ ...api, store });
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
  return { api, session, account, chat, composer };
}
