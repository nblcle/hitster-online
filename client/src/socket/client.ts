import { io, Socket } from 'socket.io-client';
import type { ServerToClientEvents, ClientToServerEvents } from '../../../shared/types';
import { getServerUrl } from '../config';

/** UUID v4. crypto.randomUUID() is missing on plain http:// LAN addresses, getRandomValues() is not. */
function createUuid(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

function getOrCreateSessionId(): string {
  let id = sessionStorage.getItem('hitster_session_id');
  if (!id) {
    id = createUuid();
    sessionStorage.setItem('hitster_session_id', id);
  }
  return id;
}

const sessionId = getOrCreateSessionId();
const displayName = sessionStorage.getItem('hitster_display_name') ?? '';

export const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(
  getServerUrl(),
  {
    auth: { sessionId, displayName },
    autoConnect: false,
  }
);
