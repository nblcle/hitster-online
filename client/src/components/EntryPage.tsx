import { useState, useEffect, useCallback, useRef } from 'react';
import type { Room, RoomSummary } from '../../../shared/types';

interface EntryPageProps {
  onConnectAndCreateRoom: (displayName: string, topic: string) => void;
  onConnectAndJoinRoom: (displayName: string, roomCode: string) => void;
  serverUrl?: string;
  /** Room code from a scanned QR code / invite link */
  inviteCode?: string | null;
  serverError?: string | null;
  roomJoined?: Room | null;
}

const AVATAR_COLORS = [
  '#4ade80', '#a78bfa', '#fbbf24', '#f87171',
  '#60a5fa', '#fb923c', '#c084fc', '#34d399', '#f472b6',
];

function avatarColor(name: string): string {
  let sum = 0;
  for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i);
  return AVATAR_COLORS[sum % AVATAR_COLORS.length];
}

function statusBadgeClass(status: string): string {
  if (status === 'lobby') return 'badge-lobby';
  if (status === 'round_active') return 'badge-active';
  return 'badge-over';
}

function statusBadgeText(status: string): string {
  if (status === 'lobby') return 'LOBBY';
  if (status === 'round_active') return 'LIVE';
  return 'BEENDET';
}

function isRoomJoinable(status: string): boolean {
  return status === 'lobby' || status === 'round_ended' || status === 'round_active';
}

export default function EntryPage({
  onConnectAndCreateRoom,
  onConnectAndJoinRoom,
  serverUrl,
  inviteCode,
  serverError,
  roomJoined,
}: EntryPageProps) {
  const [displayName, setDisplayName] = useState(() => sessionStorage.getItem('hitster_display_name') ?? '');
  const [nameError, setNameError] = useState(false);
  const [joinTopic, setJoinTopic] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(true);
  const [roomsLoaded, setRoomsLoaded] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const topicInputRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  // Clear connecting spinner when room is joined or an error arrives
  useEffect(() => {
    if (roomJoined || serverError) {
      setConnecting(false);
    }
  }, [roomJoined, serverError]);

  const playerName = displayName.trim();

  // Fetch rooms every 10s
  const fetchRooms = useCallback(async () => {
    const base = serverUrl ?? '';
    try {
      const res = await fetch(`${base}/rooms`);
      if (res.ok) {
        const data = await res.json() as RoomSummary[];
        setRooms(data);
        setRoomsLoaded(true);
      }
    } catch {
      // ignore network errors — keep showing old data
    } finally {
      setRoomsLoading(false);
    }
  }, [serverUrl]);

  useEffect(() => {
    void fetchRooms();
    const interval = setInterval(() => { void fetchRooms(); }, 2000);
    return () => clearInterval(interval);
  }, [fetchRooms]);

  function handleNameChange(v: string) {
    setDisplayName(v);
    sessionStorage.setItem('hitster_display_name', v);
    setNameError(false);
  }

  function handleCreateClick() {
    if (!playerName) return;
    setShowCreateModal(true);
    setTimeout(() => topicInputRef.current?.focus(), 50);
  }

  function handleJoinRoom(roomCode: string) {
    if (!playerName) {
      setNameError(true);
      nameInputRef.current?.focus();
      return;
    }
    if (connecting) return;
    setConnecting(true);
    onConnectAndJoinRoom(playerName, roomCode);
  }

  function handleCreateSubmit() {
    if (!playerName || !joinTopic.trim()) return;
    setConnecting(true);
    onConnectAndCreateRoom(playerName, joinTopic.trim());
    setShowCreateModal(false);
    setJoinTopic('');
  }

  const invitedRoom = rooms.find(r => r.code === inviteCode);
  // Until the list has loaded, the server decides whether the room exists
  const inviteValid = !roomsLoaded || (!!invitedRoom && isRoomJoinable(invitedRoom.status));

  const openRoomCount = rooms.filter(r => r.status !== 'game_over').length;

  return (
    <div className="entry-root">
      {/* Scanlines overlay */}
      <div className="scanlines" />

      {/* Header */}
      <header className="entry-header">
        <div className="logo">
          HITSTER
          <span className="cursor-blink" />
        </div>
        <div className="live-dot">
          <span className="dot-pulse" />
          LIVE
        </div>
      </header>

      {/* Split layout */}
      <div className="entry-split">
        {/* LEFT: Form */}
        <div className="form-col">
          <div className="hero-title">
            HIT<span className="hero-title-green">STER</span>
          </div>
          <div className="hero-sub">
            Bau deinen Zeitstrahl. Errate das Jahrzehnt. Wer zuerst genug Songs hat, gewinnt.
          </div>

          {inviteCode && (
            <div className={`invite-banner${inviteValid ? '' : ' invalid'}`} data-testid="invite-banner">
              {inviteValid ? (
                <>Einladung in Raum <strong>{inviteCode}</strong>{invitedRoom && <> · {invitedRoom.topic}</>}</>
              ) : (
                <>Raum <strong>{inviteCode}</strong> gibt es nicht mehr.</>
              )}
            </div>
          )}

          {/* Display name */}
          <div className="field">
            <div className="field-label">
              <span className="req-dot" />
              Name
            </div>
            <input
              ref={nameInputRef}
              className={`form-input${playerName ? ' valid' : ''}${nameError ? ' err' : ''}`}
              type="text"
              placeholder="Dein Name"
              autoComplete="nickname"
              data-testid="name-input"
              maxLength={24}
              value={displayName}
              onChange={e => handleNameChange(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && inviteCode && inviteValid) handleJoinRoom(inviteCode);
              }}
            />
            {nameError && (
              <div className="err-msg">Gib zuerst deinen Namen ein</div>
            )}
            <div className="preview-row">
              <div className="pr-label">Angezeigt als</div>
              <div
                className="pr-ava"
                style={playerName ? {
                  background: avatarColor(playerName) + '22',
                  borderColor: avatarColor(playerName),
                  color: avatarColor(playerName),
                } : {}}
              >
                {playerName ? playerName[0].toUpperCase() : '?'}
              </div>
              <div className="pr-name">{playerName || '—'}</div>
            </div>
          </div>

          <hr className="form-divider" />

          {inviteCode && inviteValid && (
            <button
              className="btn btn-join invite-join-btn"
              disabled={!playerName || connecting}
              onClick={() => handleJoinRoom(inviteCode)}
              data-testid="invite-join-btn"
            >
              {connecting ? '⏳ Verbinde…' : `▶ Raum ${inviteCode} beitreten`}
            </button>
          )}

          {/* Create button */}
          <button
            className="btn btn-create"
            disabled={!playerName || connecting}
            onClick={handleCreateClick}
          >
            {connecting ? '⏳ Verbinde…' : '⊕ Raum erstellen'}
          </button>

          {/* Server error banner */}
          {serverError && (
            <div className="server-error-msg" role="alert">
              {serverError}
            </div>
          )}

        </div>

        {/* RIGHT: Room Browser */}
        <div className="rooms-col">
          <div className="rooms-header">
            <div className="rooms-title">Aktive Räume</div>
            <div className="rooms-count">
              {roomsLoading ? 'Lädt…' : `${openRoomCount} ${openRoomCount === 1 ? 'Raum' : 'Räume'} offen`}
            </div>
          </div>

          {!roomsLoading && rooms.length === 0 && (
            <div className="no-rooms">
              <div className="no-rooms-icon">🎮</div>
              <div className="no-rooms-text">Noch keine Räume.<br />Erstelle den ersten!</div>
            </div>
          )}

          {rooms.map(room => (
            <div
              key={room.code}
              className={`room-card${room.status === 'lobby' ? ' lobby' : ''}${room.status === 'game_over' ? ' over' : ''}`}
              data-testid={isRoomJoinable(room.status) ? 'room-card-joinable' : undefined}
              role={isRoomJoinable(room.status) ? 'button' : undefined}
              tabIndex={isRoomJoinable(room.status) ? 0 : undefined}
              onClick={() => {
                if (isRoomJoinable(room.status)) handleJoinRoom(room.code);
              }}
              onKeyDown={(e) => {
                if (
                  isRoomJoinable(room.status) &&
                  (e.key === 'Enter' || e.key === ' ')
                ) {
                  e.preventDefault();
                  handleJoinRoom(room.code);
                }
              }}
              style={{ cursor: isRoomJoinable(room.status) ? 'pointer' : 'default' }}
              title={
                isRoomJoinable(room.status)
                  ? room.status === 'round_active'
                    ? 'Klicken zum Zuschauen'
                    : 'Klicken zum Beitreten'
                  : undefined
              }
            >
              <div className="rc-top">
                <div>
                  <div className="rc-code">{room.code}</div>
                  <div className="rc-topic">{room.topic}</div>
                  {room.genre && <div className="rc-genre">{room.genre}</div>}
                </div>
                <div className={`status-badge ${statusBadgeClass(room.status)}`}>
                  {statusBadgeText(room.status)}
                </div>
              </div>

              <div className="rc-players">
                {Array.from({ length: room.playerCount }, (_, i) => {
                  const initial = room.leaderName ? room.leaderName[0].toUpperCase() : '?';
                  const col = avatarColor(room.leaderName ?? String(i));
                  return (
                    <div key={i} className="player-chip">
                      <div
                        className="chip-ava"
                        style={{ background: col + '22', border: `1px solid ${col}`, color: col }}
                      >
                        {i === 0 && room.leaderName ? room.leaderName[0].toUpperCase() : initial}
                      </div>
                      {i === 0 && room.leaderName ? room.leaderName : `S${i + 1}`}
                    </div>
                  );
                })}
              </div>

              <div className="rc-progress">
                {room.roundNumber && room.leaderCards !== undefined && room.cardsToWin ? (
                  <>
                    <div className="rp-label">Runde {room.roundNumber} · Fortschritt</div>
                    <div className="rp-leader">
                      {room.leaderName} — {room.leaderCards} / {room.cardsToWin} Karten
                    </div>
                    <div className="rp-bar-wrap">
                      <div
                        className="rp-bar"
                        style={{ width: `${(room.leaderCards / room.cardsToWin) * 100}%` }}
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <div className="rp-label">Wartet auf Start</div>
                    <div className="rp-waiting">
                      {room.playerCount} Spieler in der Lobby
                    </div>
                  </>
                )}
              </div>

              {isRoomJoinable(room.status) && (
                <div className="rc-join-hint">
                  {room.status === 'round_active' ? 'ZUSCHAUEN' : 'BEITRETEN'}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Create Room Modal */}
      {showCreateModal && (
        <div className="modal-overlay" onClick={() => setShowCreateModal(false)}>
          <div className="modal-box" onClick={e => e.stopPropagation()}>
            <div className="modal-title">Raum erstellen</div>
            <div className="field">
              <div className="field-label">Thema / Motto</div>
              <input
                ref={topicInputRef}
                className="form-input"
                type="text"
                placeholder="z. B. 90er-Abend, Pop-Klassiker…"
                maxLength={40}
                value={joinTopic}
                onChange={e => setJoinTopic(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleCreateSubmit()}
              />
            </div>
            <div className="modal-actions">
              <button
                className="btn btn-create"
                disabled={!joinTopic.trim()}
                onClick={handleCreateSubmit}
              >
                ⊕ Erstellen
              </button>
              <button className="btn-cancel" onClick={() => setShowCreateModal(false)}>
                Abbrechen
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
