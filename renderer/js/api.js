import { createConnection } from './connection.js';

const socket = io(window.orbit.serverUrl, { transports: ['websocket', 'polling'] });
const connection = createConnection(socket);
const { emit } = connection;

function on(event, handler) {
  socket.on(event, handler);
  return () => socket.off(event, handler);
}

export { socket, connection, emit, on };
