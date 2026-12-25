import { StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '../theme';
import { IconButton } from './IconButton';

/** The top of a screen that was opened from another one. */
export function Header({ title, onBack, children }) {
  return (
    <View style={styles.header}>
      <IconButton icon="back" label="Voltar" onPress={onBack} />
      {title && <Text accessibilityRole="header" numberOfLines={1} style={styles.title}>{title}</Text>}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 60, paddingRight: 8 },
  title: { flex: 1, color: colors.text, fontFamily: fonts.strong, fontSize: 18 },
});
