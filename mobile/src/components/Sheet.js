import { useEffect } from 'react';
import { Keyboard, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts } from '../theme';
import { Icon } from './Icon';

/** Actions that come up from the bottom of the screen.
 * actions: [{ label, icon, onPress, danger, selected }]; selected, when it
 * is one of a list to choose from. children go above them. */
export function Sheet({ visible, title, actions = [], onClose, children }) {
  const { bottom } = useSafeAreaInsets();
  // Android draws the keyboard over the sheet, and it would take the touches.
  useEffect(() => { if (visible) Keyboard.dismiss(); }, [visible]);
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <Pressable accessibilityLabel="Fechar" style={styles.shade} onPress={onClose} />
      <View style={[styles.sheet, { paddingBottom: bottom + 12 }]}>
        {title && <Text numberOfLines={2} style={styles.title}>{title}</Text>}
        {children}
        {actions.map(({ label, icon, onPress, danger, selected }) => (
          <Pressable
            key={label}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={selected === undefined ? undefined : { selected }}
            onPress={() => { onClose(); onPress(); }}
            style={({ pressed }) => [styles.action, pressed && styles.pressed]}
          >
            <Icon name={icon} color={danger ? colors.dangerText : colors.textSoft} />
            <Text style={[styles.label, danger && styles.danger]}>{label}</Text>
            {selected && <Icon name="check" color={colors.lilac} />}
          </Pressable>
        ))}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  shade: { flex: 1, backgroundColor: 'rgba(5, 4, 8, 0.6)' },
  sheet: { backgroundColor: colors.raised, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 12, paddingHorizontal: 8 },
  title: { color: colors.textSoft, fontFamily: fonts.text, fontSize: 14, paddingHorizontal: 16, paddingVertical: 8 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 52, paddingHorizontal: 16, borderRadius: 12 },
  pressed: { backgroundColor: colors.pressed },
  label: { flex: 1, color: colors.text, fontFamily: fonts.text, fontSize: 16 },
  danger: { color: colors.dangerText },
});
