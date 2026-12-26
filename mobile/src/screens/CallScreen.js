import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Avatar } from '../components/Avatar';
import { Button } from '../components/Button';
import { CallButton } from '../components/CallButton';
import { ConnectionBar } from '../components/ConnectionBar';
import { Icon } from '../components/Icon';
import { IconButton } from '../components/IconButton';
import { SharedScreen } from '../components/SharedScreen';
import { ShareSheet } from '../components/ShareSheet';
import { Sheet } from '../components/Sheet';
import { VolumeControl } from '../components/VolumeControl';
import { useApp } from '../state/AppContext';
import { closeCall } from '../state/openCall';
import { useAppInFront } from '../state/usePresence';
import { useCallTime } from '../state/useCallTime';
import { useStore } from '../state/useStore';
import { colors, fonts } from '../theme';

const LOOK_EVERY_MS = 200;

const ROUTES = {
  speaker: { icon: 'speaker', name: () => 'Viva-voz' },
  earpiece: { icon: 'phone', name: () => 'Ouvido' },
  wired: { icon: 'headset', name: () => 'Fone com fio' },
  bluetooth: { icon: 'bluetooth', name: (route) => route.name || 'Bluetooth' },
};
const isBuiltIn = ({ kind }) => kind === 'speaker' || kind === 'earpiece';

const isGoing = ({ phase }) => phase === 'calling' || phase === 'connected';

export function CallScreen({ navigation, route }) {
  const going = isGoing(useStore(useApp().calls));
  const focused = useIsFocused();
  useEffect(() => { if (!going) closeCall(navigation, route); }, [going, navigation, route]);
  return <CallView navigation={navigation} focused={focused} />;
}

/** The call itself. locked: over a locked phone, where it leads nowhere else. */
export function CallView({ navigation, focused, locked = false }) {
  const { calls, account, alerts } = useApp();
  const call = useStore(calls);
  const { phase, kind, entity, people, held, connectedAt, screens } = call;
  const { me } = useStore(account);
  const time = useCallTime(connectedAt);
  const [louder, setLouder] = useState(null); // whose volume is being changed
  const appInFront = useAppInFront();
  const watching = focused && appInFront;

  if (!isGoing(call)) return null;

  const connected = phase === 'connected';
  let about = 'Chamando...';
  if (held) about = 'Em espera por causa de outra ligação';
  else if (connected) about = time;
  const coming = people.filter((p) => p.sharing && p.id !== me.id && !screens.some((s) => s.id === p.id));

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        {locked ? <View style={styles.balance} /> : <IconButton icon="back" label="Voltar" onPress={() => navigation.goBack()} />}
        <View style={styles.title}>
          <Text accessibilityRole="header" numberOfLines={1} style={styles.name}>{entity.name || entity.username}</Text>
          <Text style={[styles.about, held && styles.held]}>{about}</Text>
        </View>
        {connected && kind === 'direct' && !locked
          ? <IconButton icon="groupAdd" label="Adicionar pessoas" onPress={() => navigation.navigate('NovoGrupo', { fromCall: true })} />
          : <View style={styles.balance} />}
      </View>
      <ConnectionBar />

      <ScrollView contentContainerStyle={styles.people}>
        {call.shareCut && (
          <View style={styles.cut}>
            <Text style={styles.notice}>O Android encerrou a transmissão da sua tela. A chamada continua.</Text>
            <Button kind="quiet" label="Entendi" onPress={calls.dismissShareCut} />
          </View>
        )}
        {screens.map(({ id, user, url }) => (
          <View key={id} style={styles.shared}>
            <SharedScreen
              url={url}
              label={locked ? undefined : `Ver a tela de ${user.username} inteira`}
              onPress={locked ? undefined : () => navigation.navigate('Tela', { id })}
              style={styles.image}
            />
            <Text numberOfLines={1} style={styles.notice}>{`Tela de ${user.username}`}</Text>
          </View>
        ))}
        <View style={styles.grid}>
          {people.map((p) => (
            <Person
              key={p.id}
              person={p}
              mine={p.id === me.id}
              size={people.length > 4 || screens.length ? 76 : 112}
              watching={watching && connected}
              onPress={() => setLouder(p)}
            />
          ))}
        </View>
        {call.sharing && <Text style={styles.notice}>Você está transmitindo a tela</Text>}
        {coming.map(({ id, user }) => (
          <Text key={id} style={styles.notice}>{`${user.username} está transmitindo a tela`}</Text>
        ))}
        {connected && people.length === 1 && <Text style={styles.notice}>Esperando o pessoal</Text>}
      </ScrollView>

      {locked && <Button kind="link" label="Desbloquear" onPress={alerts.askUnlock} />}
      <Controls call={call} locked={locked} />
      <Sheet visible={!!louder} title={louder && `Volume de ${louder.user.username}`} onClose={() => setLouder(null)}>
        {louder && <VolumeControl volume={calls.volumeOf(louder.id)} onChange={(volume) => calls.setVolume(louder.id, volume)} />}
      </Sheet>
    </SafeAreaView>
  );
}

/** Whether they are talking, looked up only while someone can see it. */
function useSpeaking(id, watching) {
  const { calls } = useApp();
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => {
    if (!watching) return undefined;
    const timer = setInterval(() => setSpeaking(calls.isSpeaking(id)), LOOK_EVERY_MS);
    return () => { clearInterval(timer); setSpeaking(false); };
  }, [calls, id, watching]);
  return speaking;
}

function Person({ person: { id, user, muted }, mine, size, watching, onPress }) {
  const speaking = useSpeaking(id, watching && !muted);
  const name = `${user.username || 'Alguém'}${mine ? ' (você)' : ''}`;
  const state = (muted && ', com o microfone desligado') || (speaking && ', falando') || '';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name + state}
      accessibilityHint={mine ? undefined : 'Muda o volume'}
      disabled={mine}
      onPress={onPress}
      style={({ pressed }) => [styles.person, { width: size + 44 }, pressed && styles.pressed]}
    >
      <View style={[styles.ring, { borderRadius: size }, speaking && styles.speaking]}>
        <Avatar entity={user} size={size} />
        {muted && <View style={styles.muted}><Icon name="micOff" size={18} color="#fff" /></View>}
      </View>
      <Text numberOfLines={1} style={styles.personName}>{name}</Text>
    </Pressable>
  );
}

function Controls({ call: { phase, people, micMuted, deafened, routes, route, sharing }, locked }) {
  const { calls } = useApp();
  const [choosing, setChoosing] = useState(false);
  const [sharingSoon, setSharingSoon] = useState(false);
  const current = routes.find((r) => r.id === route) || routes[0];
  const look = ROUTES[current ? current.kind : 'speaker'];
  const nameOf = (r) => ROUTES[r.kind].name(r);
  const connected = phase === 'connected';
  const onlyBuiltIn = routes.every(isBuiltIn);
  const spoken = current && (isBuiltIn(current) ? nameOf(current).toLowerCase() : nameOf(current));

  function changeRoute() {
    if (onlyBuiltIn) calls.setRoute(routes.find((r) => r !== current).id);
    else setChoosing(true);
  }

  return (
    <View style={styles.controls}>
      <CallButton
        icon={micMuted ? 'micOff' : 'mic'}
        look={micMuted ? 'off' : 'plain'}
        label={micMuted ? 'Ativar microfone' : 'Silenciar microfone'}
        caption="Mic"
        disabled={!connected}
        onPress={calls.toggleMic}
      />
      <CallButton
        icon={deafened ? 'soundOff' : 'sound'}
        look={deafened ? 'off' : 'plain'}
        label={deafened ? 'Voltar a ouvir' : 'Ensurdecer'}
        caption="Ouvir"
        disabled={!connected}
        onPress={calls.toggleDeafen}
      />
      {/* Android ends what is shared when the phone is locked. */}
      {!locked && <CallButton
        icon={sharing ? 'screenOff' : 'screen'}
        look={sharing ? 'off' : 'plain'}
        label={sharing ? 'Parar de transmitir' : 'Transmitir a tela'}
        caption="Tela"
        disabled={!connected}
        onPress={() => (sharing ? calls.stopSharing() : setSharingSoon(true))}
      />}
      <CallButton
        icon={look.icon}
        label={current ? `Saída de som: ${spoken}` : 'Saída de som'}
        caption={current ? nameOf(current) : 'Som'}
        disabled={routes.length < 2}
        onPress={changeRoute}
      />
      <CallButton icon="hangUp" look="end" label="Sair da chamada" caption="Sair" onPress={calls.hangUp} />
      <Sheet
        visible={choosing}
        title="Saída de som"
        actions={routes.map((r) => ({
          label: nameOf(r), icon: ROUTES[r.kind].icon, selected: r === current, onPress: () => calls.setRoute(r.id),
        }))}
        onClose={() => setChoosing(false)}
      />
      <ShareSheet visible={sharingSoon && connected} viewers={people.length - 1} onClose={() => setSharingSoon(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.void },
  header: { flexDirection: 'row', alignItems: 'center', minHeight: 64, paddingHorizontal: 4 },
  title: { flex: 1, alignItems: 'center' },
  balance: { width: 48 },
  name: { color: colors.text, fontFamily: fonts.strong, fontSize: 19 },
  about: { color: colors.textSoft, fontFamily: fonts.text, fontSize: 15, textAlign: 'center' },
  held: { color: colors.away },
  people: { flexGrow: 1, justifyContent: 'center', gap: 16, padding: 16 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 12 },
  person: { alignItems: 'center', gap: 10, paddingVertical: 10, borderRadius: 16 },
  pressed: { backgroundColor: colors.panel },
  ring: { padding: 4, borderWidth: 3, borderColor: 'transparent' },
  speaking: { borderColor: colors.lilac },
  muted: {
    position: 'absolute', right: 0, bottom: 0, width: 32, height: 32, borderRadius: 16,
    alignItems: 'center', justifyContent: 'center', backgroundColor: colors.danger, borderWidth: 2, borderColor: colors.void,
  },
  personName: { color: colors.text, fontFamily: fonts.text, fontSize: 16 },
  cut: { gap: 12, padding: 16, borderRadius: 16, backgroundColor: colors.raised },
  shared: { gap: 8 },
  image: { width: '100%', aspectRatio: 16 / 9, borderRadius: 12, overflow: 'hidden', backgroundColor: '#000' },
  notice: { color: colors.textSoft, fontFamily: fonts.text, fontSize: 16, textAlign: 'center' },
  controls: { flexDirection: 'row', justifyContent: 'center', paddingHorizontal: 8, paddingTop: 12, paddingBottom: 20 },
});
