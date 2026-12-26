import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Pressable, StyleSheet, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Clipboard from '@react-native-clipboard/clipboard';
import { continues, dayKey, previewText } from '@shared/chatText';
import { Avatar } from '../components/Avatar';
import { Button } from '../components/Button';
import { Composer } from '../components/Composer';
import { ConnectionBar } from '../components/ConnectionBar';
import { Icon } from '../components/Icon';
import { IconButton } from '../components/IconButton';
import { MessageRow } from '../components/MessageRow';
import { notify } from '../components/Notice';
import { Sheet } from '../components/Sheet';
import { useApp } from '../state/AppContext';
import { openCall } from '../state/openCall';
import { aboutLine, conversationWith } from '../state/conversations';
import { fileUrl } from '../platform/files';
import { useAppInFront } from '../state/usePresence';
import { useStore } from '../state/useStore';
import { colors, fonts } from '../theme';

// Someone this close to the newest message is following the conversation;
// further up they are reading the past and must not be pulled down.
const FOLLOWING = { minIndexForVisible: 0, autoscrollToTopThreshold: 120 };

const idOf = (row) => row.message.id;

export function ChatScreen({ navigation, route }) {
  const { key } = route.params;
  const { account, chat } = useApp();
  const known = useStore(account);
  const { entity, isGroup, people } = useMemo(() => conversationWith(key, known), [key, known]);

  // Deleted by whoever made it, here or on another device.
  const wasThere = useRef(false);
  useEffect(() => {
    if (entity) wasThere.current = true;
    else if (isGroup && wasThere.current) {
      notify('Este grupo foi excluído');
      navigation.popToTop();
    }
  }, [entity, isGroup, navigation]);

  if (!entity) {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.header}><IconButton icon="back" label="Voltar" onPress={() => navigation.goBack()} /></View>
        <Text style={styles.notice}>Esta conversa não está mais disponível.</Text>
      </SafeAreaView>
    );
  }
  const name = isGroup ? entity.name : entity.username;
  return (
    <SafeAreaView style={styles.screen}>
      <Viewing conversationKey={key} chat={chat} />
      <View style={styles.header}>
        <IconButton icon="back" label="Voltar" onPress={() => navigation.goBack()} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Ver ${name}`}
          onPress={() => navigation.navigate(isGroup ? 'Grupo' : 'Pessoa', { id: entity.id })}
          style={({ pressed }) => [styles.who, pressed && styles.pressed]}
        >
          <Avatar entity={entity} size={40} showStatus={!isGroup} />
          <View style={styles.headerText}>
            <Text numberOfLines={1} style={styles.name}>{name}</Text>
            <Text numberOfLines={1} style={styles.about}>{aboutLine(entity, isGroup)}</Text>
          </View>
        </Pressable>
        <CallEntry entity={entity} isGroup={isGroup} navigation={navigation} />
      </View>
      <ConnectionBar />
      <Conversation key={key} conversationKey={key} people={people} isGroup={isGroup} myId={known.me.id} navigation={navigation} />
    </SafeAreaView>
  );
}

/** Calls, joins who is already talking, or goes back to the call. */
function CallEntry({ entity, isGroup, navigation }) {
  const { calls } = useApp();
  const call = useStore(calls);
  const here = call.phase !== 'idle' && call.entity.id === entity.id;
  const talking = (isGroup && !here && entity.activeCallMemberIds?.length) || 0;

  async function enter() {
    if (await (isGroup ? calls.callGroup(entity) : calls.callFriend(entity))) openCall(navigation);
  }
  if (!talking) return <IconButton icon="phone" label={here ? 'Voltar para a chamada' : 'Ligar'} color={here ? colors.ok : colors.text} onPress={enter} />;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Entrar na chamada, ${talking === 1 ? '1 pessoa' : `${talking} pessoas`}`}
      onPress={enter}
      style={({ pressed }) => [styles.join, pressed && styles.joinPressed]}
    >
      <Icon name="phone" size={18} color="#fff" />
      <Text style={styles.joinText}>Entrar</Text>
      <Text style={styles.joinText}>{talking}</Text>
    </Pressable>
  );
}

/** A conversation only counts as read while it is really in front of the
 * person: not in the background, locked or under another screen. */
function Viewing({ conversationKey, chat }) {
  const inFront = useAppInFront();
  const focused = useIsFocused();
  const viewing = inFront && focused ? conversationKey : null;
  useEffect(() => {
    chat.setViewing(viewing);
    return () => chat.setViewing(null);
  }, [chat, viewing]);
  return null;
}

function Conversation({ conversationKey: key, people, isGroup, myId, navigation }) {
  const { chat, composer, account } = useApp();
  const { conversations } = useStore(chat);
  useStore(composer);
  const messages = conversations[key] ? conversations[key].messages : null;
  const { sending } = composer.of(key);
  const [failed, setFailed] = useState(false);
  const [held, setHeld] = useState(null);
  const list = useRef(null);

  const load = useCallback(() => {
    setFailed(false);
    // Lost with the connection, it comes back with it.
    chat.open(key).catch((err) => { if (err.message !== 'disconnected') setFailed(true); });
  }, [chat, key]);
  useEffect(load, [load]);
  useEffect(() => () => composer.leave(key), [composer, key]);

  const openImage = useCallback(({ id, name, type }) => {
    navigation.navigate('Imagem', { url: fileUrl(id), name, type });
  }, [navigation]);

  // Newest first, because the list is drawn upside down.
  const rows = useMemo(() => {
    const all = [...(messages || []), ...sending];
    return all.map((message, i) => {
      const previous = all[i - 1];
      const newDay = !previous || dayKey(previous.createdAt) !== dayKey(message.createdAt);
      return { message, newDay, first: newDay || !continues(previous, message), sending: i >= all.length - sending.length };
    }).reverse();
  }, [messages, sending]);

  const actions = held ? [
    { label: 'Responder', icon: 'reply', onPress: () => composer.reply(key, held) },
    held.from === myId && { label: 'Editar', icon: 'edit', onPress: () => composer.edit(key, held) },
    !!held.text && { label: 'Copiar', icon: 'copy', onPress: () => Clipboard.setString(held.text) },
  ].filter(Boolean) : [];

  const renderItem = useCallback(({ item }) => (
    <MessageRow
      {...item}
      author={people.find((p) => p.id === item.message.from) || account.person(item.message.from)}
      people={people}
      isGroup={isGroup}
      myId={myId}
      onHold={item.sending ? undefined : setHeld}
      onOpenImage={openImage}
    />
  ), [people, account, isGroup, myId, openImage]);

  let body;
  if (failed && !messages) {
    body = (
      <View style={styles.middle}>
        <Text style={styles.notice}>Não foi possível carregar as mensagens.</Text>
        <Button kind="quiet" label="Tentar de novo" onPress={load} />
      </View>
    );
  } else if (!messages) {
    body = <View style={styles.middle}><ActivityIndicator color={colors.lilac} size="large" /></View>;
  } else if (rows.length === 0) {
    body = <View style={styles.middle}><Text style={styles.notice}>Nenhuma mensagem ainda. Diga oi!</Text></View>;
  } else {
    body = (
      <FlatList
        ref={list}
        inverted
        data={rows}
        keyExtractor={idOf}
        renderItem={renderItem}
        initialNumToRender={20}
        maintainVisibleContentPosition={FOLLOWING}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.list}
      />
    );
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.fill}>
      <View style={styles.fill}>{body}</View>
      <Composer
        conversationKey={key}
        people={people}
        isGroup={isGroup}
        onSent={() => list.current?.scrollToOffset({ offset: 0, animated: false })}
      />
      <Sheet visible={!!held} title={held ? previewText(held) : null} actions={actions} onClose={() => setHeld(null)} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  fill: { flex: 1 },
  header: {
    flexDirection: 'row', alignItems: 'center', minHeight: 60, paddingRight: 8,
    borderBottomWidth: 1, borderBottomColor: colors.line,
  },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderRadius: 12 },
  pressed: { backgroundColor: colors.raised },
  headerText: { flex: 1 },
  name: { color: colors.text, fontFamily: fonts.strong, fontSize: 17 },
  about: { color: colors.textSoft, fontFamily: fonts.text, fontSize: 14 },
  join: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 16, borderRadius: 24, backgroundColor: colors.orbit },
  joinPressed: { opacity: 0.7 },
  joinText: { color: '#fff', fontFamily: fonts.strong, fontSize: 15 },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 },
  notice: { color: colors.textSoft, fontFamily: fonts.text, fontSize: 16, textAlign: 'center', padding: 16 },
  list: { paddingVertical: 12 },
});
