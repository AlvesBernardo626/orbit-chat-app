// The desktop app's single connection to the server.
import { createApi } from '../../shared/client/api.js';
import { createIceServers } from '../../shared/client/iceServers.js';

const { socket, connection, emit, on } = createApi(io(window.orbit.serverUrl, { transports: ['websocket', 'polling'] }));
const iceServers = createIceServers(emit);

export { socket, connection, emit, on, iceServers };
