import { io, type Socket } from 'socket.io-client';

const SOCKET_URL = import.meta.env.VITE_API_URL || undefined;

/**
 * Shared Socket.IO client instance.
 * Connects lazily when a page subscribes to real-time updates;
 * in dev mode, relative `/socket.io` traffic is proxied to the Express server via Vite.
 */
export const socket: Socket = io(SOCKET_URL, {
  withCredentials: true,
  autoConnect: false,
});

export function getSocket(): Socket {
  return socket;
}
