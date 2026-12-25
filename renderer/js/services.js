// The desktop app's connection to the server and its calls, one of each.
import { createApi } from '../../shared/client/api.js';
import { createIceServers } from '../../shared/client/iceServers.js';
import { CallManager } from '../../shared/client/call.js';
import { GroupCallManager } from '../../shared/client/groupCall.js';
import { toast } from './ui.js';
import { captureScreen, tuneShare, getMicrophone, playVoice, trackSpeaking } from './platform.js';

const { socket, connection, emit, on } = createApi(io(window.orbit.serverUrl, { transports: ['websocket', 'polling'] }));
const iceServers = createIceServers(emit);

const platform = {
  emit, on, socket, toast,
  getIceServers: iceServers.get,
  rtc: { RTCPeerConnection, RTCSessionDescription, MediaStream },
  getMicrophone, captureScreen, tuneShare, playVoice, trackSpeaking,
};
const callManager = new CallManager(platform);
const groupCallManager = new GroupCallManager(platform);

export { socket, connection, emit, on, iceServers, callManager, groupCallManager };
