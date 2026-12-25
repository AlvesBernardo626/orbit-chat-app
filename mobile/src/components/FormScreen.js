import { KeyboardAvoidingView, ScrollView, StyleSheet, Text } from 'react-native';
import { colors, fonts } from '../theme';

/** A screen that scrolls, so the keyboard never covers the field in use. */
export function FormScreen({ title, intro, error, children }) {
  return (
    <KeyboardAvoidingView behavior="padding" style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {title && <Text style={styles.title}>{title}</Text>}
        {intro && <Text style={styles.intro}>{intro}</Text>}
        {children}
        {error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flexGrow: 1, padding: 24, gap: 16 },
  title: { color: colors.text, fontFamily: fonts.title, fontSize: 28 },
  intro: { color: colors.textSoft, fontFamily: fonts.text, fontSize: 16, lineHeight: 23 },
  error: { color: colors.dangerText, fontFamily: fonts.text, fontSize: 15, lineHeight: 21 },
});
