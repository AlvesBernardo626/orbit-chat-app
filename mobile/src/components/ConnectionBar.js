import { StyleSheet, Text } from 'react-native';
import { useConnected } from '../state/usePresence';
import { colors, fonts } from '../theme';

/** Says the connection dropped; what is on screen stays there meanwhile. */
export function ConnectionBar() {
  if (useConnected()) return null;
  return <Text accessibilityLiveRegion="polite" style={styles.bar}>Reconectando...</Text>;
}

const styles = StyleSheet.create({
  bar: {
    color: colors.away, backgroundColor: colors.raised, fontFamily: fonts.strong, fontSize: 14,
    textAlign: 'center', paddingVertical: 6,
  },
});
