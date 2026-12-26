import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '../theme';
import { Icon } from './Icon';

const LOOKS = {
  plain: { button: { backgroundColor: colors.pressed }, icon: colors.text },
  off: { button: { backgroundColor: colors.text }, icon: colors.void },
  end: { button: { backgroundColor: colors.danger }, icon: '#fff' },
  answer: { button: { backgroundColor: '#1f8f63' }, icon: '#fff' },
};

/** A round button of a call, with its name under it. look: see LOOKS. */
export function CallButton({ icon, label, caption, look = 'plain', disabled = false, onPress }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.place, (pressed || disabled) && styles.faded]}
    >
      <View style={[styles.button, LOOKS[look].button]}><Icon name={icon} size={28} color={LOOKS[look].icon} /></View>
      <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={styles.caption}>{caption}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  place: { flex: 1, alignItems: 'center', gap: 6, maxWidth: 88 },
  button: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
  faded: { opacity: 0.45 },
  caption: { color: colors.textSoft, fontFamily: fonts.text, fontSize: 13 },
});
