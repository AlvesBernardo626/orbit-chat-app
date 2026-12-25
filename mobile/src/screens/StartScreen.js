import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { colors, fonts } from '../theme';

/** Shown until the server answers. It sleeps when nobody uses it, and waking
 * up can take a minute. */
export function StartScreen({ socket, onReady }) {
  const [offline, setOffline] = useState(false);
  const ready = useRef(false);

  useEffect(() => NetInfo.addEventListener(({ isConnected }) => setOffline(isConnected === false)), []);

  useEffect(() => {
    const finish = () => {
      if (ready.current) return;
      ready.current = true;
      onReady();
    };
    if (socket.connected) finish();
    socket.on('connect', finish);
    return () => { socket.off('connect', finish); };
  }, [socket, onReady]);

  return (
    <View style={styles.screen}>
      <Text style={styles.title}>Orbit</Text>
      <ActivityIndicator color={colors.orbit} />
      <Text style={styles.status}>
        {offline ? 'Sem internet. Tentando de novo...' : 'Acordando o servidor...'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20 },
  title: { color: colors.text, fontFamily: fonts.title, fontSize: 44 },
  status: { color: colors.textSoft, fontFamily: fonts.text, fontSize: 16 },
});
