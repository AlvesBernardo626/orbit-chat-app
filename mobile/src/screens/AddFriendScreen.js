import { useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '../components/Button';
import { Field } from '../components/Field';
import { FormScreen } from '../components/FormScreen';
import { Header } from '../components/Header';
import { useApp } from '../state/AppContext';
import { REQUEST_ERRORS } from '../state/friendship';
import { useStore } from '../state/useStore';
import { useSubmit } from '../state/useSubmit';
import { colors, fonts } from '../theme';

export function AddFriendScreen({ navigation }) {
  const { account } = useApp();
  const { me } = useStore(account);
  const [wanted, setWanted] = useState('');
  const [sentTo, setSentTo] = useState(null);
  const { busy, error, submit } = useSubmit(async () => {
    setSentTo(null);
    setSentTo(await account.addFriend(wanted));
    setWanted('');
  }, REQUEST_ERRORS);

  return (
    <SafeAreaView style={styles.screen}>
      <Header title="Adicionar amigo" onBack={() => navigation.goBack()} />
      <FormScreen intro="Digite o nome e o número da pessoa, como aparecem no perfil dela." error={error}>
        <Field
          label="Nome e número"
          value={wanted}
          onChange={setWanted}
          placeholder="usuario#0000"
          maxLength={29}
          autoComplete="off"
          onSubmitEditing={() => wanted.trim() && submit()}
        />
        <Button label="Enviar pedido" onPress={submit} busy={busy} disabled={!wanted.trim()} />
        {sentTo && <Text accessibilityLiveRegion="polite" style={styles.sent}>Pedido enviado para {`${sentTo.username}#${sentTo.tag}`}</Text>}
        <Text selectable style={styles.mine}>Para alguém te adicionar, passe o seu: {`${me.username}#${me.tag}`}</Text>
      </FormScreen>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  sent: { color: colors.ok, fontFamily: fonts.strong, fontSize: 15 },
  mine: { color: colors.textSoft, fontFamily: fonts.text, fontSize: 15, lineHeight: 22 },
});
