// Android freezes timers in the background, so waiting for socket.io to try
// again can take long after the person is back. And a connection opened on
// one network is dead on the next, long before socket.io notices.
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';

export function reconnectSooner(socket) {
  const reconnect = () => socket.disconnect().connect();
  const retry = () => { if (!socket.connected) reconnect(); };
  // Left aside by the server in the background, where alerts take its place:
  // it only comes back with the person. See background.js.
  const asleep = () => !socket.active && AppState.currentState !== 'active';
  AppState.addEventListener('change', (state) => { if (state === 'active') retry(); });

  let online = true;
  let network = null; // the last one there was: { type, address }
  NetInfo.addEventListener(({ isConnected, type, details }) => {
    const cameBack = isConnected && !online;
    online = !!isConnected;
    if (!online) return;
    const before = network;
    const address = details?.ipAddress;
    const sameType = before && before.type === type;
    network = { type, address: address || (sameType ? before.address : undefined) };
    if (asleep()) return;
    if (before && (!sameType || (before.address && before.address !== network.address))) reconnect();
    else if (cameBack) retry();
  });
}
