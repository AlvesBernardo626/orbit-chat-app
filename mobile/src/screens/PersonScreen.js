import { useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '../components/Button';
import { Header } from '../components/Header';
import { notify } from '../components/Notice';
import { PersonCard } from '../components/PersonCard';
import { confirm } from '../components/confirm';
import { useApp } from '../state/AppContext';
import { REQUEST_ERRORS, relationWith } from '../state/friendship';
import { openCall } from '../state/openCall';
import { useStore } from '../state/useStore';
import { useSubmit } from '../state/useSubmit';
import { colors, fonts } from '../theme';

export function PersonScreen({ navigation, route }) {
  const { id } = route.params;
  const { account, calls } = useApp();
  const known = useStore(account);
  // Ending the friendship may make them unknown; the profile stays open.
  const [atFirst] = useState(() => account.person(id));
  const person = account.person(id) || atFirst;
  const back = () => navigation.goBack();
  const add = useSubmit(() => account.addFriend(`${person.username}#${person.tag}`), REQUEST_ERRORS);

  if (!person) {
    return (
      <SafeAreaView style={styles.screen}>
        <Header onBack={back} />
        <Text style={styles.text}>Este perfil não está mais disponível.</Text>
      </SafeAreaView>
    );
  }
  const relation = relationWith(id, known);
  const answer = (accept) => account
    .respond(known.incoming.find((p) => p.id === id).friendshipId, accept)
    .catch(() => notify('Não foi possível responder ao pedido'));
  const call = async () => { if (await calls.callFriend(person)) openCall(navigation); };
  const remove = () => confirm({
    title: 'Remover amigo',
    text: `Remover ${person.username} dos seus amigos? Vocês deixam de poder trocar mensagens.`,
    action: 'Remover',
    onConfirm: () => account.removeFriend(id).catch(() => notify('Não foi possível remover')),
  });

  return (
    <SafeAreaView style={styles.screen}>
      <Header title="Perfil" onBack={back} />
      <ScrollView contentContainerStyle={styles.content}>
        <PersonCard person={person} />
        {relation === 'friend' && (
          <>
            <Button label="Mensagem" onPress={() => navigation.popTo('Chat', { key: `dm:${id}` })} />
            <Button kind="quiet" label="Ligar" onPress={call} />
            <Button kind="quiet" label="Remover amigo" onPress={remove} />
          </>
        )}
        {relation === 'none' && <Button label="Adicionar amigo" busy={add.busy} onPress={add.submit} />}
        {add.error && <Text accessibilityLiveRegion="polite" style={styles.error}>{add.error}</Text>}
        {relation === 'outgoing' && <Text style={styles.text}>Pedido de amizade enviado</Text>}
        {relation === 'incoming' && (
          <>
            <Button label="Aceitar pedido" onPress={() => answer(true)} />
            <Button kind="quiet" label="Recusar pedido" onPress={() => answer(false)} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  content: { padding: 16, gap: 14 },
  text: { color: colors.textSoft, fontFamily: fonts.text, fontSize: 16, textAlign: 'center', padding: 12 },
  error: { color: colors.dangerText, fontFamily: fonts.text, fontSize: 15, textAlign: 'center' },
});
