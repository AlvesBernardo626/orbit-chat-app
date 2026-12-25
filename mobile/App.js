import { useCallback, useEffect, useState } from 'react';
import { StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { NoticeHost } from './src/components/Notice';
import { AuthScreens } from './src/screens/AuthScreens';
import { RecoveryCodeScreen } from './src/screens/RecoveryCodeScreen';
import { StartScreen } from './src/screens/StartScreen';
import { services } from './src/services';
import { AppContext } from './src/state/AppContext';
import { useStore } from './src/state/useStore';
import { colors, fonts } from './src/theme';

export default function App() {
  const { phase, recoveryCode } = useStore(services.session);
  const [reached, setReached] = useState(false);
  const onReached = useCallback(() => setReached(true), []);
  useEffect(() => { services.session.start(); }, []);

  let screen;
  if (!reached || phase === 'starting') screen = <StartScreen socket={services.api.socket} onReady={onReached} />;
  else if (phase === 'signedOut') screen = <AuthScreens />;
  else if (recoveryCode) screen = <RecoveryCodeScreen />;
  else screen = <Home />;

  return (
    <SafeAreaProvider>
      <StatusBar barStyle="light-content" />
      <AppContext.Provider value={services}>
        <SafeAreaView style={styles.app}>{screen}</SafeAreaView>
        <NoticeHost />
      </AppContext.Provider>
    </SafeAreaProvider>
  );
}

function Home() {
  return (
    <View style={styles.home}>
      <Text style={styles.title}>Orbit</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  app: { flex: 1, backgroundColor: colors.surface },
  home: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.text, fontFamily: fonts.title, fontSize: 44 },
});
