import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '../components/Button';
import { Field } from '../components/Field';
import { FormScreen } from '../components/FormScreen';
import { Header } from '../components/Header';
import { useApp } from '../state/AppContext';
import { useSubmit } from '../state/useSubmit';
import { colors } from '../theme';

/** Asks for the password; the code itself is then shown by RecoveryCodeScreen. */
export function NewCodeScreen({ navigation }) {
  const { session } = useApp();
  const [password, setPassword] = useState('');
  const { busy, error, submit } = useSubmit(() => session.createRecoveryCode(password), {
    invalid_credentials: 'Senha incorreta.',
    other: 'Não foi possível gerar o código. Tente novamente.',
  });
  return (
    <SafeAreaView style={styles.screen}>
      <Header title="Código de recuperação" onBack={() => navigation.goBack()} />
      <FormScreen
        intro="O código permite criar uma nova senha se você esquecer a atual. Gerar um novo cancela o anterior."
        error={error}
      >
        <Field
          label="Sua senha atual"
          value={password}
          onChange={setPassword}
          secret
          autoComplete="current-password"
          onSubmitEditing={() => password && submit()}
        />
        <Button label="Gerar código" onPress={submit} busy={busy} disabled={!password} />
      </FormScreen>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({ screen: { flex: 1, backgroundColor: colors.surface } });
