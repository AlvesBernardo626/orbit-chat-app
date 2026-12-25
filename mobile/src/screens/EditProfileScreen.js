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

const BAD_NUMBER = 'O número deve ter de 1 a 4 algarismos.';

export function EditProfileScreen({ navigation }) {
  const { account } = useApp();
  const [before] = useState(() => account.get().me);
  const [username, setUsername] = useState(before.username);
  const [tag, setTag] = useState(before.tag);
  const [statusMessage, setStatusMessage] = useState(before.statusMessage || '');
  const wanted = { username: username.trim(), tag: tag.trim(), statusMessage: statusMessage.trim() };
  const changed = Object.keys(wanted).some((field) => wanted[field] !== (before[field] || ''));

  const { busy, error, submit } = useSubmit(async () => {
    if (!/^\d{1,4}$/.test(wanted.tag)) throw new Error('invalid_tag');
    await account.saveProfile(wanted);
    navigation.goBack();
  }, {
    invalid_tag: BAD_NUMBER,
    username_taken: 'Esse nome de usuário já está em uso por outra pessoa.',
    other: 'Não foi possível salvar o perfil',
  });

  return (
    <SafeAreaView style={styles.screen}>
      <Header title="Editar perfil" onBack={() => navigation.goBack()} />
      <FormScreen intro="Seus amigos te adicionam com o nome e o número. Você entra no Orbit com o nome novo." error={error}>
        <Field label="Nome de usuário" value={username} onChange={setUsername} maxLength={24} autoComplete="off" />
        <Field label="Número" value={tag} onChange={setTag} maxLength={4} keyboardType="number-pad" autoComplete="off" />
        <Field
          label="Mensagem de status"
          value={statusMessage}
          onChange={setStatusMessage}
          maxLength={140}
          placeholder="O que você está fazendo..."
          autoCapitalize="sentences"
          autoCorrect
          multiline
        />
        <Button label="Salvar" onPress={submit} busy={busy} disabled={!changed || !wanted.username} />
      </FormScreen>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({ screen: { flex: 1, backgroundColor: colors.surface } });
