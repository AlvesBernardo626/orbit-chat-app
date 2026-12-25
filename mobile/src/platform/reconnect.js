// Android freezes timers in the background, so waiting for socket.io to try
// again can take long after the person is back.
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';

export function reconnectSooner(socket) {
  const retry = () => {
    if (!socket.connected) socket.disconnect().connect();
  };
  AppState.addEventListener('change', (state) => { if (state === 'active') retry(); });
  let online = true;
  NetInfo.addEventListener(({ isConnected }) => {
    if (isConnected && !online) retry();
    online = !!isConnected;
  });
}
