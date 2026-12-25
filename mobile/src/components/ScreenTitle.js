import { StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '../theme';

/** The name of a tab, with what can be done there. */
export function ScreenTitle({ title, children }) {
  return (
    <View style={styles.row}>
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 60, paddingLeft: 20, paddingRight: 8 },
  title: { flex: 1, color: colors.text, fontFamily: fonts.title, fontSize: 26 },
});
