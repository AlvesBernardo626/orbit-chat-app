import { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { MOBILE_PRESETS } from '@shared/shareQuality';
import { usagePerMinute } from '../platform/shareChoice';
import { useApp } from '../state/AppContext';
import { colors, fonts } from '../theme';
import { Sheet } from './Sheet';

const QUALITIES = [
  { quality: 'smooth', label: 'Jogos e vídeos', icon: 'play' },
  { quality: 'sharp', label: 'Texto nítido', icon: 'text' },
  { quality: 'light', label: 'Internet lenta', icon: 'slow' },
];

/** Asks for the quality; choosing one goes on to Android's own question. */
export function ShareSheet({ visible, viewers, onClose }) {
  const { calls } = useApp();
  const [first, setFirst] = useState(null);
  useEffect(() => {
    if (!visible) return undefined;
    let open = true;
    calls.shareOptions().then((options) => { if (open) setFirst(options); });
    return () => { open = false; setFirst(null); };
  }, [calls, visible]);

  return (
    <Sheet
      visible={visible && !!first}
      title="Transmitir a tela"
      actions={QUALITIES.map(({ quality, label, icon }) => ({
        label, icon, selected: quality === first?.quality, onPress: () => calls.shareScreen(quality),
      }))}
      onClose={onClose}
    >
      {first?.mobileData && (
        <Text style={styles.note}>
          {`Você está nos dados móveis. Transmitir gasta cerca de ${usagePerMinute(first.quality)} MB por minuto para cada pessoa que assiste.`}
        </Text>
      )}
      {viewers > MOBILE_PRESETS.fullQualityViewers && (
        <Text style={styles.note}>{`Com mais de ${MOBILE_PRESETS.fullQualityViewers} pessoas assistindo, a imagem perde qualidade.`}</Text>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  note: { color: colors.text, fontFamily: fonts.text, fontSize: 15, lineHeight: 21, paddingHorizontal: 16, paddingBottom: 10 },
});
