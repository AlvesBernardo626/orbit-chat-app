// The login token, encrypted with a key that never leaves the phone's Keystore.
import * as Keychain from 'react-native-keychain';

const service = 'orbit-session';

export const secureStore = {
  async load() {
    const saved = await Keychain.getGenericPassword({ service });
    return saved ? saved.password : null;
  },
  async save(token) {
    await Keychain.setGenericPassword('orbit', token, {
      service, storage: Keychain.STORAGE_TYPE.AES_GCM_NO_AUTH,
    });
  },
  async clear() { await Keychain.resetGenericPassword({ service }); },
};
