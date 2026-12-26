import { ActivityIndicator, Modal, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CallView } from '../screens/CallScreen';
import { useApp } from '../state/AppContext';
import { useStore } from '../state/useStore';
import { colors, fonts } from '../theme';
import { Button } from './Button';
import { NoticeHost } from './Notice';

/** A call was answered without unlocking the phone: whoever holds it may talk,
 * and see nothing else. The rest of the app stays as it was, underneath. */
export function LockedCover() {
  const { alerts, calls } = useApp();
  const { locked, answering } = useStore(alerts);
  const { phase } = useStore(calls);
  if (!locked) return null;
  const talking = phase === 'calling' || phase === 'connected';
  return (
    // Going back would uncover what is underneath.
    <Modal visible animationType="none" statusBarTranslucent navigationBarTranslucent onShow={alerts.covered} onRequestClose={() => {}}>
      {talking ? <CallView focused locked /> : (
        <SafeAreaView style={styles.screen}>
          <View style={styles.middle}>
            <Text style={styles.title}>Orbit</Text>
            {answering && (
              <>
                <ActivityIndicator color={colors.orbit} />
                <Text style={styles.about}>Conectando à chamada...</Text>
              </>
            )}
          </View>
          <Button kind="quiet" label="Desbloquear" onPress={alerts.askUnlock} />
        </SafeAreaView>
      )}
      <NoticeHost />
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 24, backgroundColor: colors.void },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20 },
  title: { color: colors.text, fontFamily: fonts.title, fontSize: 44 },
  about: { color: colors.textSoft, fontFamily: fonts.text, fontSize: 16 },
});
