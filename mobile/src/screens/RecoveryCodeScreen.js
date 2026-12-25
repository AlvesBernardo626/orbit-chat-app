import { StyleSheet, Text } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { Button } from '../components/Button';
import { FormScreen } from '../components/FormScreen';
import { notify } from '../components/Notice';
import { useApp } from '../state/AppContext';
import { useStore } from '../state/useStore';
import { colors, fonts } from '../theme';

/** Stays until the person says the code is safe: it is shown only once. */
export function RecoveryCodeScreen() {
  const { session } = useApp();
  const { recoveryCode } = useStore(session);
  const copy = () => {
    Clipboard.setString(recoveryCode);
    notify('Código copiado');
  };
  return (
    <FormScreen
      title="Guarde seu código"
      intro="Com ele você cria uma nova senha se esquecer a atual. Ele não será mostrado de novo, e quem tiver o código pode trocar sua senha."
    >
      <Text selectable style={styles.code}>{recoveryCode}</Text>
      <Button kind="quiet" label="Copiar" onPress={copy} />
      <Button label="Já guardei" onPress={session.dismissRecoveryCode} />
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  code: {
    color: colors.text, fontFamily: fonts.strong, fontSize: 20, textAlign: 'center', letterSpacing: 1,
    backgroundColor: colors.raised, borderRadius: 12, paddingVertical: 18, paddingHorizontal: 8,
  },
});
