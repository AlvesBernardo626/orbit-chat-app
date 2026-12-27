import { Alert, Linking, PermissionsAndroid, Platform } from 'react-native';

/** Shows a question; answers whether the person agreed. */
const agree = (title, text, no, yes) => new Promise((resolve) => {
  Alert.alert(title, text, [
    { text: no, style: 'cancel', onPress: () => resolve(false) },
    { text: yes, onPress: () => resolve(true) },
  ], { cancelable: true, onDismiss: () => resolve(false) });
});

/** Says what it is for, then lets Android ask. */
export async function askPermission({ permission, title, text }) {
  if (await PermissionsAndroid.check(permission)) return true;
  if (!await agree(title, text, 'Agora não', 'Continuar')) return false;
  const answer = await PermissionsAndroid.request(permission);
  if (answer === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN
    && await agree(title, 'O Android não pergunta mais sobre isso. Você pode permitir nas configurações do Orbit.', 'Agora não', 'Abrir configurações')) {
    Linking.openSettings().catch(() => {});
  }
  return answer === PermissionsAndroid.RESULTS.GRANTED;
}

/** Only the first time someone comes in; calls work without it. */
export async function askNotificationsOnce(prefs) {
  if (Platform.Version < 33 || prefs.get('asked:notifications')) return;
  prefs.set('asked:notifications', 'yes');
  await askPermission({
    permission: PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
    title: 'Notificações',
    text: 'O Orbit avisa quando alguém liga ou escreve, mesmo com o app fechado.',
  });
}

export const mayRecord = () => PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);

export const askMicrophone = () => askPermission({
  permission: PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
  title: 'Microfone',
  text: 'O Orbit usa o microfone para seus amigos ouvirem você, só durante as chamadas.',
});
