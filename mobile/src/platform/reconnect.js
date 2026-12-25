// Android freezes timers in the background, so waiting for socket.io to try
// again can take long after the person is back. And a connection opened on
// one network is dead on the next, long before socket.io notices.
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';

export function reconnectSooner(socket) {
  const reconnect = () => socket.disconnect().connect();
  const retry = () => { if (!socket.connected) reconnect(); };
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
    if (before && (!sameType || (before.address && before.address !== network.address))) reconnect();
    else if (cameBack) retry();
  });
}
