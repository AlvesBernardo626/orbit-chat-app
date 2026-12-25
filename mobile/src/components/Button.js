import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';
import { colors, fonts } from '../theme';

/** kind: 'primary' | 'quiet' | 'danger' | 'link' */
export function Button({ label, onPress, kind = 'primary', busy = false, disabled = false, style }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy, disabled: disabled || busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [styles.base, styles[kind], (disabled || pressed) && styles.faded, style]}
    >
      {busy ? <ActivityIndicator color={colors.text} /> : <Text style={[styles.text, styles[`${kind}Text`]]}>{label}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { minHeight: 48, borderRadius: 12, paddingHorizontal: 18, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' },
  primary: { backgroundColor: colors.orbit },
  quiet: { backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.line },
  danger: { backgroundColor: colors.danger },
  link: { paddingHorizontal: 8 },
  faded: { opacity: 0.5 },
  text: { color: colors.text, fontFamily: fonts.strong, fontSize: 16, textAlign: 'center' },
  linkText: { color: colors.lilac, fontSize: 15 },
});
