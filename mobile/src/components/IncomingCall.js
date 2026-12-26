import { useEffect } from 'react';
import { Keyboard, Modal, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../state/AppContext';
import { useStore } from '../state/useStore';
import { colors, fonts } from '../theme';
import { Avatar } from './Avatar';
import { CallButton } from './CallButton';
import { NoticeHost } from './Notice';

/** Someone is calling: covers whatever is open until it is answered or not. */
export function IncomingCall({ onAnswered }) {
  const { calls, alerts } = useApp();
  const { phase, entity, from } = useStore(calls);
  const { top, bottom } = useSafeAreaInsets();
  const { answering } = useStore(alerts); // from its notification
  const ringing = phase === 'ringing' && !answering;
  useEffect(() => { if (ringing) Keyboard.dismiss(); }, [ringing]);
  if (!ringing) return null;

  async function answer() {
    if (await calls.accept()) onAnswered();
  }

  return (
    // Going back is not an answer: the call goes on ringing.
    <Modal visible animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={() => {}}>
      <View style={[styles.screen, { paddingTop: top + 48, paddingBottom: bottom + 48 }]}>
        <View style={styles.who}>
          <Avatar entity={entity} size={132} behind={colors.void} />
          <Text accessibilityRole="header" numberOfLines={2} style={styles.name}>{entity.name || entity.username}</Text>
          <Text style={styles.about}>{from ? `${from.username} iniciou uma chamada em grupo` : 'Chamada de voz'}</Text>
        </View>
        <View style={styles.buttons}>
          <CallButton icon="hangUp" look="end" label="Recusar" caption="Recusar" onPress={calls.decline} />
          <CallButton icon="phone" look="answer" label="Atender" caption="Atender" onPress={answer} />
        </View>
      </View>
      <NoticeHost />
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.void, justifyContent: 'space-between', paddingHorizontal: 24 },
  who: { alignItems: 'center', gap: 16 },
  name: { color: colors.text, fontFamily: fonts.title, fontSize: 32, textAlign: 'center' },
  about: { color: colors.textSoft, fontFamily: fonts.text, fontSize: 17, textAlign: 'center' },
  buttons: { flexDirection: 'row', justifyContent: 'space-evenly' },
});
