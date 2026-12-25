import { useCallback, useState } from 'react';
import { StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { socket } from './src/services';
import { DiagnosticsScreen } from './src/screens/DiagnosticsScreen';
import { StartScreen } from './src/screens/StartScreen';
import { colors, fonts } from './src/theme';

export default function App() {
  const [ready, setReady] = useState(false);
  const onReady = useCallback(() => setReady(true), []);

  return (
    <SafeAreaProvider>
      <StatusBar barStyle="light-content" />
      <SafeAreaView style={styles.app}>
        {ready ? <Home /> : <StartScreen socket={socket} onReady={onReady} />}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function Home() {
  if (__DEV__) return <DiagnosticsScreen />;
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
