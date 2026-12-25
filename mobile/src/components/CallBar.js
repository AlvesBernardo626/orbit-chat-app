import { Pressable, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../state/AppContext';
import { useCallTime } from '../state/useCallTime';
import { useStore } from '../state/useStore';
import { colors, fonts } from '../theme';
import { Icon } from './Icon';

/** Above every other screen while there is a call: the way back to it. */
export function CallBar({ onPress }) {
  const { phase, kind, entity, micMuted, connectedAt } = useStore(useApp().calls);
  const { top } = useSafeAreaInsets();
  const time = useCallTime(connectedAt);
  if (phase !== 'calling' && phase !== 'connected') return null;
  const name = entity.name || entity.username;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Voltar para a chamada ${kind === 'group' ? 'de' : 'com'} ${name}`}
      onPress={onPress}
      style={({ pressed }) => [styles.bar, { paddingTop: top + 8 }, pressed && styles.pressed]}
    >
      <Icon name={micMuted ? 'micOff' : 'phone'} size={20} color="#fff" />
      <Text numberOfLines={1} style={styles.name}>{name}</Text>
      <Text style={styles.time}>{time || 'Chamando...'}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingHorizontal: 20, paddingBottom: 10,
    backgroundColor: colors.orbit,
  },
  pressed: { opacity: 0.8 },
  name: { flex: 1, color: '#fff', fontFamily: fonts.strong, fontSize: 16 },
  time: { color: '#fff', fontFamily: fonts.text, fontSize: 15 },
});
