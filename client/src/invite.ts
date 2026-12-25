import type { LanAddressResponse } from '../../shared/types';
import { getServerUrl } from './config';

const LOCAL_HOSTNAMES = ['localhost', '127.0.0.1', '[::1]'];

export interface InviteLink {
  url: string;
  /** False when the link only works on this device (no network address found). */
  reachable: boolean;
}

/** Room code from an invite link (`?room=XXXX`), or null when absent or malformed. */
export function getInviteCode(): string | null {
  const code = new URLSearchParams(window.location.search).get('room')?.trim().toUpperCase() ?? '';
  return /^[A-Z0-9]{4}$/.test(code) ? code : null;
}

/** Reload to the entry page without the invite that led into the room. */
export function returnToEntryPage(): void {
  window.history.replaceState(null, '', window.location.pathname);
  window.location.reload();
}

/**
 * Link that opens the room on another device. `localhost` would point a phone at
 * itself, so it is replaced by this computer's network address.
 */
export async function resolveInviteLink(roomCode: string): Promise<InviteLink> {
  const url = new URL(window.location.origin);
  url.searchParams.set('room', roomCode);
  if (!LOCAL_HOSTNAMES.includes(url.hostname)) return { url: url.href, reachable: true };

  try {
    const res = await fetch(`${getServerUrl()}/api/lan-address`);
    const { address } = (await res.json()) as LanAddressResponse;
    if (res.ok && address) {
      url.hostname = address;
      return { url: url.href, reachable: true };
    }
  } catch {
    // fall through to the local link
  }
  return { url: url.href, reachable: false };
}
