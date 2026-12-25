import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useApp } from './AppContext';

/** Whether the app is in front of the person, not in the background or locked. */
export function useAppInFront() {
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => listener.remove();
  }, []);
  return active;
}

export function useConnected() {
  const { socket } = useApp().api;
  const [connected, setConnected] = useState(socket.connected);
  useEffect(() => {
    const read = () => setConnected(socket.connected);
    socket.on('connect', read);
    socket.on('disconnect', read);
    read();
    return () => {
      socket.off('connect', read);
      socket.off('disconnect', read);
    };
  }, [socket]);
  return connected;
}
