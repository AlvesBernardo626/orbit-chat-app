// The desktop app's connection to the server and its calls, one of each.
import { createApi } from '../../shared/client/api.js';
import { createIceServers } from '../../shared/client/iceServers.js';
import { createCalls } from '../../shared/client/calls.js';
import { toast } from './ui.js';
import { captureScreen, tuneShare, getMicrophone, playVoice, trackSpeaking } from './platform.js';

const { socket, connection, emit, on } = createApi(io(window.orbit.serverUrl, { transports: ['websocket', 'polling'] }));
const iceServers = createIceServers(emit);

const platform = {
  emit, on, socket, toast,
  getIceServers: iceServers.get,
  rtc: { RTCPeerConnection, RTCSessionDescription, MediaStream },
  getMicrophone, captureScreen, tuneShare, playVoice, trackSpeaking,
  shareFailed: 'Não foi possível compartilhar a tela. Tente sem o som do computador.',
  onShareEnded: () => toast('A transmissão da sua tela foi encerrada'),
};
const calls = createCalls(platform);
const { direct: callManager, group: groupCallManager } = calls;

export { socket, connection, emit, on, iceServers, calls, callManager, groupCallManager };
