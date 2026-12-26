// Development only: proves that this phone can send its microphone and screen,
// by calling itself. Numbers also go to the log, to be read over USB.
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { RTCPeerConnection, RTCView } from 'react-native-webrtc';
import NativeOrbitCalls from '../../specs/NativeOrbitCalls';
import { nextRoute } from '../platform/audioRoutes';
import { captureScreen, getMicrophone } from '../platform/media';
import { colors, fonts } from '../theme';

async function getOrExplain(get, refused) {
  try {
    return await get();
  } catch (err) {
    throw new Error(err.name === 'NotAllowedError' ? refused : `Falhou: ${err.name} ${err.message}`);
  }
}

async function startLoop(streams, onScreen) {
  const sender = new RTCPeerConnection({});
  const receiver = new RTCPeerConnection({});
  const link = (from, to) => from.addEventListener('icecandidate', ({ candidate }) => {
    if (candidate) to.addIceCandidate(candidate);
  });
  link(sender, receiver);
  link(receiver, sender);
  receiver.addEventListener('track', ({ track, streams: [stream] }) => {
    if (track.kind === 'video') onScreen(stream);
  });
  streams.forEach((stream) => stream.getTracks().forEach((track) => sender.addTrack(track, stream)));
  // Candidates start flowing at setLocalDescription, and are only accepted by a
  // side that already has its remote description.
  const offer = await sender.createOffer();
  await receiver.setRemoteDescription(offer);
  const answer = await receiver.createAnswer();
  await sender.setLocalDescription(offer);
  await sender.setRemoteDescription(answer);
  await receiver.setLocalDescription(answer);
  return { receiver, close: () => { sender.close(); receiver.close(); } };
}

async function readNumbers(receiver) {
  const numbers = { audio: 0, video: 0, fps: 0, size: '' };
  (await receiver.getStats()).forEach((stat) => {
    if (stat.type !== 'inbound-rtp') return;
    numbers[stat.kind] = stat.bytesReceived;
    if (stat.kind === 'video') {
      numbers.fps = Math.round(stat.framesPerSecond || 0);
      numbers.size = `${stat.frameWidth}x${stat.frameHeight}`;
    }
  });
  return numbers;
}

export function DiagnosticsScreen() {
  const [message, setMessage] = useState('');
  const [screenUrl, setScreenUrl] = useState(null);
  const [numbers, setNumbers] = useState(null);
  const stopTest = useRef(() => {});

  useEffect(() => () => stopTest.current(), []);

  /** background: only the microphone, with the service that keeps calls alive. */
  async function start({ background = false } = {}) {
    const streams = [];
    let loop;
    let timer;
    let routes = null;
    let route = '';
    const listeners = background ? [
      NativeOrbitCalls.onRoutes(({ routes: now }) => {
        route = nextRoute(routes, now, route);
        routes = now;
        NativeOrbitCalls.setRoute(route);
        console.log('orbit-diagnostico saídas', JSON.stringify(now), route);
      }),
      NativeOrbitCalls.onAction((action) => {
        console.log('orbit-diagnostico botão', action);
        if (action === 'hangUp') stopTest.current();
      }),
      NativeOrbitCalls.onHold((held) => console.log('orbit-diagnostico ligação comum', held)),
    ] : [];
    const stop = () => {
      clearInterval(timer);
      listeners.forEach((listener) => listener.remove());
      if (background) NativeOrbitCalls.stop();
      if (loop) loop.close();
      streams.forEach((stream) => stream.getTracks().forEach((track) => track.stop()));
      setScreenUrl(null);
      setNumbers(null);
      stopTest.current = () => {};
    };
    stopTest.current = stop;
    setMessage('');
    try {
      streams.push(await getOrExplain(getMicrophone, 'Você não permitiu usar o microfone.'));
      if (background) {
        await NativeOrbitCalls.start('Teste');
        NativeOrbitCalls.update('Teste', false, Date.now(), false);
      } else {
        const screen = await getOrExplain(captureScreen, 'Você não permitiu transmitir a tela.');
        streams.push(screen);
        screen.getVideoTracks()[0].addEventListener('ended', () => {
          stop();
          setMessage('O Android encerrou a transmissão.');
        });
      }
      loop = await startLoop(streams, (stream) => setScreenUrl(stream.toURL()));
    } catch (err) {
      stop();
      setMessage(err.message);
      return;
    }
    let seconds = 0;
    let last = { audio: 0, video: 0 };
    timer = setInterval(async () => {
      const now = await readNumbers(loop.receiver);
      seconds += 1;
      const shown = { ...now, seconds, audio: now.audio - last.audio, video: now.video - last.video };
      last = now;
      setNumbers(shown);
      console.log('orbit-diagnostico', JSON.stringify(shown));
    }, 1000);
  }

  const running = numbers || screenUrl;
  const label = running ? 'Parar teste' : 'Começar teste';
  return (
    <View style={styles.screen}>
      <Text style={styles.title}>Diagnóstico</Text>
      <Text style={styles.text}>
        Transmite o microfone e a tela deste celular para ele mesmo.
      </Text>
      <Pressable style={styles.button} accessibilityLabel={label} onPress={running ? () => stopTest.current() : () => start()}>
        <Text style={styles.buttonText}>{label}</Text>
      </Pressable>
      {running ? null : (
        <Pressable style={styles.button} accessibilityLabel="Testar serviço" onPress={() => start({ background: true })}>
          <Text style={styles.buttonText}>Testar serviço</Text>
        </Pressable>
      )}
      {message ? <Text style={styles.strong}>{message}</Text> : null}
      {numbers ? (
        <Text style={styles.strong}>
          {`Há ${numbers.seconds} s\nÁudio: ${numbers.audio} bytes/s\nVídeo: ${numbers.video} bytes/s\n`
            + `${numbers.fps} quadros/s em ${numbers.size}`}
        </Text>
      ) : null}
      {screenUrl ? <RTCView style={styles.preview} streamURL={screenUrl} objectFit="contain" /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 20, gap: 16 },
  title: { color: colors.text, fontFamily: fonts.title, fontSize: 28 },
  text: { color: colors.textSoft, fontFamily: fonts.text, fontSize: 16 },
  strong: { color: colors.text, fontFamily: fonts.strong, fontSize: 16 },
  button: { backgroundColor: colors.orbit, borderRadius: 12, padding: 16, alignItems: 'center' },
  buttonText: { color: colors.text, fontFamily: fonts.strong, fontSize: 16 },
  preview: { flex: 1, backgroundColor: colors.raised },
});
