import { Pressable, StyleSheet, View } from 'react-native';
import { RTCView } from 'react-native-webrtc';

/** A screen someone shares, whole and never cut.
 * onSize: told { width, height } when the image arrives and when it turns. */
export function SharedScreen({ url, label, onPress, onSize, style }) {
  const image = (
    <RTCView
      streamURL={url}
      objectFit="contain"
      style={StyleSheet.absoluteFill}
      onDimensionsChange={onSize && (({ nativeEvent: { width, height } }) => { if (width && height) onSize({ width, height }); })}
    />
  );
  if (!onPress) return <View accessible accessibilityRole="image" accessibilityLabel={label} style={style}>{image}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={style}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>{image}</View>
    </Pressable>
  );
}
