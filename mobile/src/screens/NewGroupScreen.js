import { useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '../components/Button';
import { Field } from '../components/Field';
import { FormScreen } from '../components/FormScreen';
import { Header } from '../components/Header';
import { PeoplePicker } from '../components/PeoplePicker';
import { useApp } from '../state/AppContext';
import { MAX_GROUP_MEMBERS, useChoice } from '../state/useChoice';
import { useStore } from '../state/useStore';
import { useSubmit } from '../state/useSubmit';
import { colors, fonts } from '../theme';

/** fromCall: who else to bring to the 1:1 call that is going on. */
export function NewGroupScreen({ navigation, route }) {
  const { account, calls } = useApp();
  const [caller] = useState(() => (route.params?.fromCall ? calls.get().entity : null));
  const { friends } = useStore(account);
  const [name, setName] = useState('');
  const { chosen, toggle } = useChoice(MAX_GROUP_MEMBERS - 1, caller ? [caller.id] : []); // the person is in it too
  const { busy, error, submit } = useSubmit(async () => {
    const group = await account.createGroup({ name: name.trim(), memberIds: chosen });
    if (caller && calls.makeGroup(group)) navigation.popTo('Chamada');
    else navigation.replace('Chat', { key: `group:${group.id}` });
  }, { other: 'Não foi possível criar o grupo' });

  return (
    <SafeAreaView style={styles.screen}>
      <Header title={caller ? 'Adicionar pessoas' : 'Novo grupo'} onBack={() => navigation.goBack()} />
      <FormScreen error={error}>
        <Field label="Nome do grupo" value={name} onChange={setName} placeholder="Novo grupo" maxLength={40} autoCapitalize="sentences" />
        <Text style={styles.label}>Quem participa</Text>
        {friends.length === 0 && <Text style={styles.empty}>Você ainda não tem amigos para adicionar.</Text>}
        <PeoplePicker people={friends} chosen={chosen} onToggle={toggle} />
        <Button label="Criar grupo" onPress={submit} busy={busy} disabled={chosen.length < (caller ? 2 : 1)} />
      </FormScreen>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  label: { color: colors.textSoft, fontFamily: fonts.strong, fontSize: 14, marginBottom: -8 },
  empty: { color: colors.textSoft, fontFamily: fonts.text, fontSize: 16 },
});
