import { createConnection } from './connection.js';

function createApi(socket) {
  const connection = createConnection(socket);

  function on(event, handler) {
    socket.on(event, handler);
    return () => socket.off(event, handler);
  }

  return { socket, connection, emit: connection.emit, on };
}

export { createApi };
