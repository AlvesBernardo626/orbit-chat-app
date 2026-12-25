import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '../theme';
import { IconButton } from './IconButton';

const MAX = 200;
const STEP = 10;

/** How loud someone is: 0 to 2, shown as 0% to 200%. Buttons or a finger
 * along the line. */
export function VolumeControl({ volume, onChange }) {
  const [percent, setPercent] = useState(Math.round(volume * 100));
  const [width, setWidth] = useState(0);

  function change(wanted) {
    const next = Math.min(MAX, Math.max(0, wanted));
    if (next === percent) return;
    setPercent(next);
    onChange(next / 100);
  }
  const follow = ({ nativeEvent }) => {
    if (width) change(Math.round((nativeEvent.locationX / width) * (MAX / STEP)) * STEP);
  };

  return (
    <View style={styles.row}>
      <IconButton icon="minus" label="Diminuir o volume" disabled={percent === 0} onPress={() => change(percent - STEP)} />
      <View
        style={styles.touch}
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={follow}
        onResponderMove={follow}
      >
        <View pointerEvents="none" style={styles.line}>
          <View style={[styles.filled, { width: `${(percent / MAX) * 100}%` }]} />
        </View>
      </View>
      <IconButton icon="plus" label="Aumentar o volume" disabled={percent === MAX} onPress={() => change(percent + STEP)} />
      <Text accessibilityLiveRegion="polite" style={styles.percent}>{`${percent}%`}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingBottom: 12 },
  touch: { flex: 1, height: 48, justifyContent: 'center' },
  line: { height: 8, borderRadius: 4, backgroundColor: colors.line, overflow: 'hidden' },
  filled: { height: 8, borderRadius: 4, backgroundColor: colors.lilac },
  percent: { minWidth: 56, color: colors.text, fontFamily: fonts.strong, fontSize: 16, textAlign: 'right' },
});
