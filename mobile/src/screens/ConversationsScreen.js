import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatDayTime } from '@shared/labels';
import { Avatar } from '../components/Avatar';
import { ConnectionBar } from '../components/ConnectionBar';
import { Icon } from '../components/Icon';
import { IconButton } from '../components/IconButton';
import { ScreenTitle } from '../components/ScreenTitle';
import { useApp } from '../state/AppContext';
import { conversationRows } from '../state/conversations';
import { useStore } from '../state/useStore';
import { colors, fonts } from '../theme';

export function ConversationsScreen({ navigation }) {
  const { account, chat, calls } = useApp();
  const call = useStore(calls);
  const inCall = ({ entity, isGroup }) => (isGroup && entity.activeCallMemberIds?.length > 0) || (call.entity?.id === entity.id && call.phase !== 'idle');
  const people = useStore(account);
  const { conversations } = useStore(chat);
  const [search, setSearch] = useState('');
  const rows = useMemo(() => (people.me ? conversationRows(people, conversations, search) : []), [people, conversations, search]);
  const alone = people.friends.length === 0 && people.groups.length === 0;

  return (
    <SafeAreaView edges={['top']} style={styles.screen}>
      <ScreenTitle title="Conversas">
        <IconButton icon="groupAdd" label="Novo grupo" onPress={() => navigation.navigate('NovoGrupo')} />
      </ScreenTitle>
      <ConnectionBar />
      <View style={styles.search}>
        <Icon name="search" size={20} color={colors.textSoft} />
        <TextInput
          accessibilityLabel="Buscar conversa"
          placeholder="Buscar conversa"
          placeholderTextColor={colors.textSoft}
          cursorColor={colors.lilac}
          value={search}
          onChangeText={setSearch}
          autoCorrect={false}
          style={styles.searchInput}
        />
      </View>
      <FlatList
        data={rows}
        keyExtractor={(row) => row.key}
        renderItem={({ item }) => <Row row={item} inCall={inCall(item)} onPress={() => navigation.navigate('Chat', { key: item.key })} />}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.list}
        ListEmptyComponent={(
          <Text style={styles.empty}>
            {alone ? 'Adicione amigos para começar a conversar.' : 'Nenhuma conversa encontrada.'}
          </Text>
        )}
      />
    </SafeAreaView>
  );
}

function Row({ row, inCall, onPress }) {
  const { entity, isGroup, name, line, at, unread, mentioned } = row;
  const label = [
    name,
    inCall && 'em chamada',
    unread > 0 && (unread === 1 ? '1 não lida' : `${unread} não lidas`),
    mentioned && 'mencionaram você',
  ].filter(Boolean).join(', ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <Avatar entity={entity} size={52} showStatus={!isGroup} />
      <View style={styles.info}>
        <View style={styles.line}>
          <Text numberOfLines={1} style={[styles.name, unread > 0 && styles.nameUnread]}>{name}</Text>
          {at > 0 && <Text style={styles.time}>{formatDayTime(at)}</Text>}
        </View>
        <View style={styles.line}>
          <Text numberOfLines={1} style={[styles.preview, unread > 0 && styles.previewUnread, inCall && styles.inCall]}>
            {inCall ? 'Em chamada' : line}
          </Text>
          {unread > 0 && (
            <Text style={[styles.badge, mentioned && styles.badgeMention]}>
              {mentioned ? '@ ' : ''}{unread > 99 ? '99+' : unread}
            </Text>
          )}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginVertical: 8, paddingHorizontal: 14,
    backgroundColor: colors.raised, borderRadius: 14,
  },
  searchInput: { flex: 1, minHeight: 46, paddingVertical: 8, color: colors.text, fontFamily: fonts.text, fontSize: 16 },
  list: { paddingHorizontal: 8, paddingBottom: 16 },
  empty: { color: colors.textSoft, fontFamily: fonts.text, fontSize: 16, textAlign: 'center', padding: 32 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14 },
  pressed: { backgroundColor: colors.raised },
  info: { flex: 1, gap: 2 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { flex: 1, color: colors.text, fontFamily: fonts.text, fontSize: 17 },
  nameUnread: { fontFamily: fonts.strong },
  time: { color: colors.textSoft, fontFamily: fonts.text, fontSize: 13 },
  preview: { flex: 1, color: colors.textSoft, fontFamily: fonts.text, fontSize: 15 },
  previewUnread: { color: colors.text },
  inCall: { color: colors.ok },
  badge: {
    color: '#fff', backgroundColor: colors.orbit, fontFamily: fonts.strong, fontSize: 13, textAlign: 'center',
    minWidth: 24, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 12, overflow: 'hidden',
  },
  badgeMention: { backgroundColor: colors.lilac, color: colors.void },
});
