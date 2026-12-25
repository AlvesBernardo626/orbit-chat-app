// The phone app's single connection to the server.
import { io } from 'socket.io-client';
import { createApi } from '@shared/api';
import { SERVER_URL } from '../../shared/constants';

const { socket, connection, emit, on } = createApi(io(SERVER_URL, { transports: ['websocket'] }));

export { socket, connection, emit, on };
