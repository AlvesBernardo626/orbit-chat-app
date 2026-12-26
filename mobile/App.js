import { useCallback, useEffect, useState } from 'react';
import { StatusBar, StyleSheet } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { LockedCover } from './src/components/LockedCover';
import { NoticeHost } from './src/components/Notice';
import { UpdateSheet } from './src/components/UpdateSheet';
import { Navigation } from './src/Navigation';
import { AuthScreens } from './src/screens/AuthScreens';
import { RecoveryCodeScreen } from './src/screens/RecoveryCodeScreen';
import { StartScreen } from './src/screens/StartScreen';
import { services } from './src/services';
import { AppContext } from './src/state/AppContext';
import { useStore } from './src/state/useStore';
import { colors } from './src/theme';

export default function App() {
  const { phase, recoveryCode } = useStore(services.session);
  const [reached, setReached] = useState(false);
  const onReached = useCallback(() => setReached(true), []);
  useEffect(() => { services.session.start(); services.updates.check(); }, []);

  let screen;
  if (!reached || phase === 'starting') screen = <StartScreen socket={services.api.socket} onReady={onReached} />;
  else if (phase === 'signedOut') screen = <AuthScreens />;
  else if (recoveryCode) screen = <RecoveryCodeScreen />;

  return (
    <SafeAreaProvider style={styles.app}>
      <StatusBar barStyle="light-content" />
      <AppContext.Provider value={services}>
        {screen ? <SafeAreaView style={styles.app}>{screen}</SafeAreaView> : <Navigation />}
        <UpdateSheet />
        <LockedCover />
        <NoticeHost />
      </AppContext.Provider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  app: { flex: 1, backgroundColor: colors.surface },
});
