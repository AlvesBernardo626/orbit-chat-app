import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '../theme';
import { Avatar } from './Avatar';
import { Icon } from './Icon';

/** People to tick. `chosen` is a list of ids. */
export function PeoplePicker({ people, chosen, onToggle }) {
  return people.map((p) => {
    const checked = chosen.includes(p.id);
    return (
      <Pressable
        key={p.id}
        accessibilityRole="checkbox"
        accessibilityLabel={`Escolher ${p.username}`}
        accessibilityState={{ checked }}
        onPress={() => onToggle(p.id)}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <Avatar entity={p} size={40} />
        <Text numberOfLines={1} style={styles.name}>{p.username}<Text style={styles.tag}>#{p.tag}</Text></Text>
        <View style={[styles.box, checked && styles.checked]}>{checked && <Icon name="check" size={18} color="#fff" />}</View>
      </Pressable>
    );
  });
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 56, paddingHorizontal: 8, borderRadius: 12 },
  pressed: { backgroundColor: colors.raised },
  name: { flex: 1, color: colors.text, fontFamily: fonts.text, fontSize: 16 },
  tag: { color: colors.textSoft },
  box: { width: 26, height: 26, borderRadius: 8, borderWidth: 2, borderColor: colors.textSoft, alignItems: 'center', justifyContent: 'center' },
  checked: { backgroundColor: colors.orbit, borderColor: colors.orbit },
});
