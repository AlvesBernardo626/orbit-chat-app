import { Pressable, StyleSheet } from 'react-native';
import { colors } from '../theme';
import { Icon } from './Icon';

export function IconButton({ icon, label, onPress, disabled = false, color = colors.text, style }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, style, (pressed || disabled) && styles.faded]}
    >
      <Icon name={icon} color={color} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  faded: { opacity: 0.45 },
});
