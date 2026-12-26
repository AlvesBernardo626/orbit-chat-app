import { StyleSheet, Text, View } from 'react-native';
import { useApp } from '../state/AppContext';
import { useStore } from '../state/useStore';
import { colors, fonts } from '../theme';
import { Button } from './Button';
import { Sheet } from './Sheet';

/** A new version of the app, from the offer to Android's own installer. */
export function UpdateSheet() {
  const { updates, alerts } = useApp();
  const { phase, asking, version, size, progress, problem } = useStore(updates);
  const { locked, answering } = useStore(alerts);
  const percent = `${Math.floor(progress * 100)}%`;
  return (
    <Sheet visible={asking && phase !== 'none' && !locked && !answering} onClose={updates.later}>
      <View style={styles.content}>
        <Text accessibilityRole="header" style={styles.title}>{`Orbit ${version}`}</Text>
        {phase === 'offered' && (
          <>
            <Text style={styles.text}>Tem uma versão nova. Suas conversas e seu login continuam aqui.</Text>
            <Button label={`Baixar e instalar (${Math.round(size / 1_000_000)} MB)`} onPress={updates.accept} />
          </>
        )}
        {phase === 'downloading' && (
          <>
            <Text accessibilityRole="progressbar" accessibilityValue={{ text: percent }} style={styles.text}>{`Baixando... ${percent}`}</Text>
            <View style={styles.track}><View style={[styles.done, { width: percent }]} /></View>
          </>
        )}
        {phase === 'ready' && (
          <>
            <Text style={styles.text}>Já foi baixada. O Android vai pedir sua confirmação.</Text>
            <Button label="Instalar" onPress={updates.accept} />
          </>
        )}
        {phase === 'failed' && (
          <>
            <Text accessibilityLiveRegion="polite" style={styles.text}>{problem}</Text>
            <Button label="Tentar de novo" onPress={updates.accept} />
          </>
        )}
        <Button kind="link" label={phase === 'downloading' ? 'Continuar usando o Orbit' : 'Depois'} onPress={updates.later} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  content: { gap: 14, paddingHorizontal: 16, paddingTop: 8 },
  title: { color: colors.text, fontFamily: fonts.title, fontSize: 24 },
  text: { color: colors.text, fontFamily: fonts.text, fontSize: 16, lineHeight: 22 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: colors.pressed },
  done: { height: 6, backgroundColor: colors.orbit },
});
