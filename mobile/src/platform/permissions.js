import { Alert, Linking, PermissionsAndroid } from 'react-native';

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

export const askMicrophone = () => askPermission({
  permission: PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
  title: 'Microfone',
  text: 'O Orbit usa o microfone para seus amigos ouvirem você, só durante as chamadas.',
});
