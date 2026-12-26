import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { pan, pinch, toggle, WHOLE } from '../state/zoom';

const STILL = 8; // a finger never stays in exactly the same place
const DOUBLE_TAP_MS = 300;

const middleOf = (points) => ({
  x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
  y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
});
const distance = ([a, b]) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));

/** Lets fingers bring what is inside closer. It must fill the screen.
 * onTap: one touch without moving. onTouch: any touch at all. */
export function Zoom({ children, onTap, onTouch }) {
  const [view, setView] = useState(WHOLE);
  const size = useRef(null);
  const fingers = useRef([]); // where they were
  const moved = useRef(false);
  const lastTap = useRef(0);

  const read = ({ nativeEvent }) => nativeEvent.touches.map(({ pageX, pageY }) => ({ x: pageX, y: pageY }));

  function begin(event) {
    fingers.current = read(event);
    moved.current = fingers.current.length > 1;
    onTouch?.();
  }

  function move(event) {
    const now = read(event).slice(0, 2);
    const before = fingers.current.slice(0, 2);
    if (!size.current || !now.length) return;
    if (now.length !== before.length) { // a finger came or went: start from here
      moved.current = true;
      fingers.current = now;
      return;
    }
    const [from, to] = [middleOf(before), middleOf(now)];
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    if (!moved.current && Math.hypot(dx, dy) < STILL) return;
    moved.current = true;
    fingers.current = now;
    setView((current) => {
      const dragged = pan(current, { dx, dy, size: size.current });
      if (now.length < 2) return dragged;
      return pinch(dragged, { fromDistance: distance(before), toDistance: distance(now), center: to, size: size.current });
    });
  }

  function end() {
    onTouch?.();
    if (moved.current) return;
    onTap?.();
    const time = Date.now();
    if (time - lastTap.current < DOUBLE_TAP_MS && size.current) {
      const center = middleOf(fingers.current);
      setView((current) => toggle(current, { center, size: size.current }));
      lastTap.current = 0;
    } else {
      lastTap.current = time;
    }
  }

  function measure({ nativeEvent: { layout: { width, height } } }) {
    if (size.current && (size.current.width !== width || size.current.height !== height)) setView(WHOLE); // it turned
    size.current = { width, height };
  }

  return (
    <View
      style={styles.fill}
      onLayout={measure}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={begin}
      onResponderMove={move}
      onResponderRelease={end}
    >
      <View
        testID="zoom"
        pointerEvents="none"
        style={[styles.fill, { transform: [{ translateX: view.x }, { translateY: view.y }, { scale: view.scale }] }]}
      >
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
