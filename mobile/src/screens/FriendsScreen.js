import { Pressable, SectionList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Avatar } from '../components/Avatar';
import { Button } from '../components/Button';
import { ConnectionBar } from '../components/ConnectionBar';
import { IconButton } from '../components/IconButton';
import { notify } from '../components/Notice';
import { ScreenTitle } from '../components/ScreenTitle';
import { useApp } from '../state/AppContext';
import { aboutLine } from '../state/conversations';
import { useStore } from '../state/useStore';
import { colors, fonts } from '../theme';

const byName = (a, b) => a.username.localeCompare(b.username, 'pt-BR');

export function FriendsScreen({ navigation }) {
  const { account } = useApp();
  const { friends, incoming, outgoing } = useStore(account);
  const online = friends.filter((f) => f.status !== 'offline').sort(byName);
  const offline = friends.filter((f) => f.status === 'offline').sort(byName);
  const sections = [
    { title: 'Pedidos recebidos', kind: 'incoming', data: incoming },
    { title: 'Pedidos enviados', kind: 'outgoing', data: outgoing },
    { title: `Online — ${online.length}`, kind: 'friend', data: online },
    { title: `Offline — ${offline.length}`, kind: 'friend', data: offline },
  ].filter((s) => s.data.length > 0);

  const respond = (person, accept) => account.respond(person.friendshipId, accept)
    .catch(() => notify('Não foi possível responder ao pedido'));
  const cancel = (person) => account.removeFriend(person.id)
    .catch(() => notify('Não foi possível cancelar o pedido'));

  function actions(person, kind) {
    const name = person.username;
    if (kind === 'incoming') {
      return (
        <>
          <IconButton icon="close" label={`Recusar ${name}`} color={colors.textSoft} onPress={() => respond(person, false)} />
          <IconButton icon="check" label={`Aceitar ${name}`} color={colors.ok} onPress={() => respond(person, true)} />
        </>
      );
    }
    if (kind === 'outgoing') {
      return <IconButton icon="close" label={`Cancelar pedido para ${name}`} color={colors.textSoft} onPress={() => cancel(person)} />;
    }
    return (
      <IconButton
        icon="chat"
        label={`Mensagem para ${name}`}
        color={colors.textSoft}
        onPress={() => navigation.navigate('Chat', { key: `dm:${person.id}` })}
      />
    );
  }

  const lines = {
    incoming: () => 'Quer ser seu amigo',
    outgoing: () => 'Pedido enviado, aguardando resposta',
    friend: (person) => aboutLine(person, false),
  };

  return (
    <SafeAreaView edges={['top']} style={styles.screen}>
      <ScreenTitle title="Amigos">
        <IconButton icon="plus" label="Adicionar amigo" onPress={() => navigation.navigate('AdicionarAmigo')} />
      </ScreenTitle>
      <ConnectionBar />
      <SectionList
        sections={sections}
        keyExtractor={(person) => person.id}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => <Text accessibilityRole="header" style={styles.section}>{section.title}</Text>}
        renderItem={({ item, section }) => (
          <View style={styles.row}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={item.username}
              accessibilityHint="Abre o perfil"
              onPress={() => navigation.navigate('Pessoa', { id: item.id })}
              style={({ pressed }) => [styles.person, pressed && styles.pressed]}
            >
              <Avatar entity={item} size={46} showStatus={section.kind === 'friend'} />
              <View style={styles.info}>
                <Text numberOfLines={1} style={styles.name}>{item.username}<Text style={styles.tag}>#{item.tag}</Text></Text>
                <Text numberOfLines={1} style={styles.line}>{lines[section.kind](item)}</Text>
              </View>
            </Pressable>
            {actions(item, section.kind)}
          </View>
        )}
        contentContainerStyle={styles.list}
        ListEmptyComponent={(
          <View style={styles.empty}>
            <Text style={styles.emptyText}>Você ainda não tem amigos aqui. Peça o nome e o número de alguém para adicionar.</Text>
            <Button label="Adicionar o primeiro" onPress={() => navigation.navigate('AdicionarAmigo')} />
          </View>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  list: { paddingHorizontal: 8, paddingBottom: 16 },
  section: { color: colors.textSoft, fontFamily: fonts.strong, fontSize: 14, paddingHorizontal: 12, paddingTop: 18, paddingBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center' },
  person: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14 },
  pressed: { backgroundColor: colors.raised },
  info: { flex: 1 },
  name: { color: colors.text, fontFamily: fonts.strong, fontSize: 16 },
  tag: { color: colors.textSoft, fontFamily: fonts.text },
  line: { color: colors.textSoft, fontFamily: fonts.text, fontSize: 15 },
  empty: { padding: 24, gap: 20 },
  emptyText: { color: colors.textSoft, fontFamily: fonts.text, fontSize: 16, lineHeight: 23, textAlign: 'center' },
});
