import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '../theme';
import { Avatar } from './Avatar';

/** People to pick from while "@..." is being written. */
export function MentionList({ items, onPick }) {
  return (
    <ScrollView keyboardShouldPersistTaps="always" style={styles.list}>
      {items.map((item) => (
        <Pressable
          key={item.all ? 'all' : item.user.id}
          accessibilityRole="button"
          accessibilityLabel={`Mencionar ${item.label}`}
          onPress={() => onPick(item)}
          style={({ pressed }) => [styles.item, pressed && styles.pressed]}
        >
          {item.all ? <View style={styles.all}><Text style={styles.at}>@</Text></View> : <Avatar entity={item.user} size={34} />}
          <Text numberOfLines={1} style={styles.name}>{item.label}</Text>
          <Text numberOfLines={1} style={styles.sub}>{item.sub}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  list: { maxHeight: 220, backgroundColor: colors.raised, borderTopWidth: 1, borderTopColor: colors.line },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50, paddingHorizontal: 16 },
  pressed: { backgroundColor: colors.pressed },
  all: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.orbit },
  at: { color: '#fff', fontFamily: fonts.strong, fontSize: 16 },
  name: { flexShrink: 0, maxWidth: '55%', color: colors.text, fontFamily: fonts.strong, fontSize: 16 },
  sub: { flex: 1, color: colors.textSoft, fontFamily: fonts.text, fontSize: 13, textAlign: 'right' },
});
