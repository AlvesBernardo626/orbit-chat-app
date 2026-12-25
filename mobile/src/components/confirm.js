import { Alert } from 'react-native';

/** Asks before something that cannot be undone. */
export function confirm({ title, text, action, onConfirm }) {
  Alert.alert(title, text, [
    { text: 'Cancelar', style: 'cancel' },
    { text: action, style: 'destructive', onPress: onConfirm },
  ], { cancelable: true });
}
