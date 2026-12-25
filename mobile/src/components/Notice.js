import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts } from '../theme';

const SHOWN_MS = 3600;
const hosts = new Set(); // one for the app, and one in what covers it

/** Says something briefly at the top, where the keyboard never is. */
export const notify = (text) => hosts.forEach((show) => show({ text }));

export function NoticeHost() {
  const [notice, setNotice] = useState(null);
  const { top } = useSafeAreaInsets();

  useEffect(() => {
    hosts.add(setNotice);
    return () => { hosts.delete(setNotice); };
  }, []);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(null), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  if (!notice) return null;
  return (
    <View pointerEvents="none" style={[styles.place, { top: top + 8 }]}>
      <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice.text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  place: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },
  notice: {
    color: colors.text, fontFamily: fonts.text, fontSize: 15, textAlign: 'center',
    backgroundColor: colors.pressed, borderWidth: 1, borderColor: colors.line, borderRadius: 12,
    paddingHorizontal: 16, paddingVertical: 12, overflow: 'hidden',
  },
});
