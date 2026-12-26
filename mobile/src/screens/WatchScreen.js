import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar } from '../components/Avatar';
import { IconButton } from '../components/IconButton';
import { SharedScreen } from '../components/SharedScreen';
import { Sheet } from '../components/Sheet';
import { VolumeControl } from '../components/VolumeControl';
import { Zoom } from '../components/Zoom';
import { useApp } from '../state/AppContext';
import { closeCall } from '../state/openCall';
import { useStore } from '../state/useStore';
import { colors, fonts } from '../theme';

const CONTROLS_MS = 3000;

/** The controls over what is watched: there on arriving, gone after a while
 * without touches. `kept` holds them, and so does a screen reader. */
function useControls(kept) {
  const [shown, setShown] = useState(true);
  const [reader, setReader] = useState(false);
  const timer = useRef(null);
  const stay = kept || reader;
  const wait = useCallback(() => {
    clearTimeout(timer.current);
    if (!stay) timer.current = setTimeout(() => setShown(false), CONTROLS_MS);
  }, [stay]);
  useEffect(() => { wait(); return () => clearTimeout(timer.current); }, [wait]);
  useEffect(() => {
    let here = true;
    AccessibilityInfo.isScreenReaderEnabled().then((on) => { if (here) setReader(on); }).catch(() => {});
    const listener = AccessibilityInfo.addEventListener('screenReaderChanged', setReader);
    return () => { here = false; listener.remove(); };
  }, []);
  return { shown: shown || stay, wait, toggle: () => setShown((now) => !now) };
}

/** One shared screen, as large as the phone allows. */
export function WatchScreen({ navigation, route }) {
  const { calls } = useApp();
  const { screens } = useStore(calls);
  const [chosen, setChosen] = useState(route.params.id);
  const [volume, setVolume] = useState(false);
  const controls = useControls(volume);
  const insets = useSafeAreaInsets();
  const current = screens.find((s) => s.id === chosen) || screens[0];
  const id = current?.id;

  useEffect(() => {
    if (id) setChosen(id);
    else closeCall(navigation, route);
  }, [id, navigation, route]);
  useEffect(() => {
    calls.keepScreenOn(true);
    return () => calls.keepScreenOn(false);
  }, [calls]);
  if (!current) return null;

  const { username } = current.user;
  const turn = ({ width, height }) => navigation.setOptions({ orientation: width > height ? 'landscape' : 'portrait' });

  return (
    <View style={styles.screen}>
      <Zoom key={id} onTap={controls.toggle} onTouch={controls.wait}>
        <SharedScreen url={current.url} label={`Tela de ${username}`} onSize={turn} style={styles.screen} />
      </Zoom>
      {controls.shown && (
        <View
          pointerEvents="box-none"
          style={[styles.bar, { paddingTop: insets.top + 4, paddingLeft: insets.left + 4, paddingRight: insets.right + 4 }]}
        >
          <IconButton icon="back" label="Voltar" onPress={() => navigation.goBack()} />
          {screens.length > 1 ? (
            <View pointerEvents="box-none" style={styles.names}>
              {screens.map((s) => (
                <Pressable
                  key={s.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Ver a tela de ${s.user.username}`}
                  accessibilityState={{ selected: s.id === id }}
                  onPress={() => { setChosen(s.id); controls.wait(); }}
                  style={[styles.name, s.id === id && styles.selected]}
                >
                  <Avatar entity={s.user} size={24} />
                  <Text numberOfLines={1} style={styles.nameText}>{s.user.username}</Text>
                </Pressable>
              ))}
            </View>
          ) : <Text numberOfLines={1} style={styles.title}>{`Tela de ${username}`}</Text>}
          <IconButton icon="speaker" label={`Volume da tela de ${username}`} onPress={() => setVolume(true)} />
        </View>
      )}
      <Sheet visible={volume} title={`Volume da tela de ${username}`} onClose={() => setVolume(false)}>
        <VolumeControl key={id} volume={calls.screenVolumeOf(id)} onChange={(next) => calls.setScreenVolume(id, next)} />
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  bar: {
    position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', paddingBottom: 4,
    backgroundColor: 'rgba(11, 10, 16, 0.75)',
  },
  title: { flex: 1, color: colors.text, fontFamily: fonts.strong, fontSize: 16, textAlign: 'center' },
  names: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  name: {
    flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, maxWidth: 180, paddingHorizontal: 12, borderRadius: 24,
    borderWidth: 1, borderColor: colors.line,
  },
  selected: { backgroundColor: colors.orbit, borderColor: colors.orbit },
  nameText: { flexShrink: 1, color: colors.text, fontFamily: fonts.text, fontSize: 15 },
});
