import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useState, useEffect, useCallback, useRef } from 'react';
const AVATAR_COLORS = [
    '#4ade80', '#a78bfa', '#fbbf24', '#f87171',
    '#60a5fa', '#fb923c', '#c084fc', '#34d399', '#f472b6',
];
function avatarColor(name) {
    let sum = 0;
    for (let i = 0; i < name.length; i++)
        sum += name.charCodeAt(i);
    return AVATAR_COLORS[sum % AVATAR_COLORS.length];
}
function statusBadgeClass(status) {
    if (status === 'lobby')
        return 'badge-lobby';
    if (status === 'round_active')
        return 'badge-active';
    return 'badge-over';
}
function statusBadgeText(status) {
    if (status === 'lobby')
        return 'LOBBY';
    if (status === 'round_active')
        return 'LIVE';
    return 'BEENDET';
}
function isRoomJoinable(status) {
    return status === 'lobby' || status === 'round_ended' || status === 'round_active';
}
export default function EntryPage({ onConnectAndCreateRoom, onConnectAndJoinRoom, serverUrl, inviteCode, serverError, roomJoined, }) {
    const [displayName, setDisplayName] = useState(() => sessionStorage.getItem('hitster_display_name') ?? '');
    const [nameError, setNameError] = useState(false);
    const [joinTopic, setJoinTopic] = useState('');
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [rooms, setRooms] = useState([]);
    const [roomsLoading, setRoomsLoading] = useState(true);
    const [roomsLoaded, setRoomsLoaded] = useState(false);
    const [connecting, setConnecting] = useState(false);
    const topicInputRef = useRef(null);
    const nameInputRef = useRef(null);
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
                const data = await res.json();
                setRooms(data);
                setRoomsLoaded(true);
            }
        }
        catch {
            // ignore network errors — keep showing old data
        }
        finally {
            setRoomsLoading(false);
        }
    }, [serverUrl]);
    useEffect(() => {
        void fetchRooms();
        const interval = setInterval(() => { void fetchRooms(); }, 2000);
        return () => clearInterval(interval);
    }, [fetchRooms]);
    function handleNameChange(v) {
        setDisplayName(v);
        sessionStorage.setItem('hitster_display_name', v);
        setNameError(false);
    }
    function handleCreateClick() {
        if (!playerName)
            return;
        setShowCreateModal(true);
        setTimeout(() => topicInputRef.current?.focus(), 50);
    }
    function handleJoinRoom(roomCode) {
        if (!playerName) {
            setNameError(true);
            nameInputRef.current?.focus();
            return;
        }
        if (connecting)
            return;
        setConnecting(true);
        onConnectAndJoinRoom(playerName, roomCode);
    }
    function handleCreateSubmit() {
        if (!playerName || !joinTopic.trim())
            return;
        setConnecting(true);
        onConnectAndCreateRoom(playerName, joinTopic.trim());
        setShowCreateModal(false);
        setJoinTopic('');
    }
    const invitedRoom = rooms.find(r => r.code === inviteCode);
    // Until the list has loaded, the server decides whether the room exists
    const inviteValid = !roomsLoaded || (!!invitedRoom && isRoomJoinable(invitedRoom.status));
    const openRoomCount = rooms.filter(r => r.status !== 'game_over').length;
    return (_jsxs("div", { className: "entry-root", children: [_jsx("div", { className: "scanlines" }), _jsxs("header", { className: "entry-header", children: [_jsxs("div", { className: "logo", children: ["HITSTER", _jsx("span", { className: "cursor-blink" })] }), _jsxs("div", { className: "live-dot", children: [_jsx("span", { className: "dot-pulse" }), "LIVE"] })] }), _jsxs("div", { className: "entry-split", children: [_jsxs("div", { className: "form-col", children: [_jsxs("div", { className: "hero-title", children: ["HIT", _jsx("span", { className: "hero-title-green", children: "STER" })] }), _jsx("div", { className: "hero-sub", children: "Bau deinen Zeitstrahl. Errate das Jahrzehnt. Wer zuerst genug Songs hat, gewinnt." }), inviteCode && (_jsx("div", { className: `invite-banner${inviteValid ? '' : ' invalid'}`, "data-testid": "invite-banner", children: inviteValid ? (_jsxs(_Fragment, { children: ["Einladung in Raum ", _jsx("strong", { children: inviteCode }), invitedRoom && _jsxs(_Fragment, { children: [" \u00B7 ", invitedRoom.topic] })] })) : (_jsxs(_Fragment, { children: ["Raum ", _jsx("strong", { children: inviteCode }), " gibt es nicht mehr."] })) })), _jsxs("div", { className: "field", children: [_jsxs("div", { className: "field-label", children: [_jsx("span", { className: "req-dot" }), "Name"] }), _jsx("input", { ref: nameInputRef, className: `form-input${playerName ? ' valid' : ''}${nameError ? ' err' : ''}`, type: "text", placeholder: "Dein Name", autoComplete: "nickname", "data-testid": "name-input", maxLength: 24, value: displayName, onChange: e => handleNameChange(e.target.value), onKeyDown: e => {
                                            if (e.key === 'Enter' && inviteCode && inviteValid)
                                                handleJoinRoom(inviteCode);
                                        } }), nameError && (_jsx("div", { className: "err-msg", children: "Gib zuerst deinen Namen ein" })), _jsxs("div", { className: "preview-row", children: [_jsx("div", { className: "pr-label", children: "Angezeigt als" }), _jsx("div", { className: "pr-ava", style: playerName ? {
                                                    background: avatarColor(playerName) + '22',
                                                    borderColor: avatarColor(playerName),
                                                    color: avatarColor(playerName),
                                                } : {}, children: playerName ? playerName[0].toUpperCase() : '?' }), _jsx("div", { className: "pr-name", children: playerName || '—' })] })] }), _jsx("hr", { className: "form-divider" }), inviteCode && inviteValid && (_jsx("button", { className: "btn btn-join invite-join-btn", disabled: !playerName || connecting, onClick: () => handleJoinRoom(inviteCode), "data-testid": "invite-join-btn", children: connecting ? '⏳ Verbinde…' : `▶ Raum ${inviteCode} beitreten` })), _jsx("button", { className: "btn btn-create", disabled: !playerName || connecting, onClick: handleCreateClick, children: connecting ? '⏳ Verbinde…' : '⊕ Raum erstellen' }), serverError && (_jsx("div", { className: "server-error-msg", role: "alert", children: serverError }))] }), _jsxs("div", { className: "rooms-col", children: [_jsxs("div", { className: "rooms-header", children: [_jsx("div", { className: "rooms-title", children: "Aktive R\u00E4ume" }), _jsx("div", { className: "rooms-count", children: roomsLoading ? 'Lädt…' : `${openRoomCount} ${openRoomCount === 1 ? 'Raum' : 'Räume'} offen` })] }), !roomsLoading && rooms.length === 0 && (_jsxs("div", { className: "no-rooms", children: [_jsx("div", { className: "no-rooms-icon", children: "\uD83C\uDFAE" }), _jsxs("div", { className: "no-rooms-text", children: ["Noch keine R\u00E4ume.", _jsx("br", {}), "Erstelle den ersten!"] })] })), rooms.map(room => (_jsxs("div", { className: `room-card${room.status === 'lobby' ? ' lobby' : ''}${room.status === 'game_over' ? ' over' : ''}`, "data-testid": isRoomJoinable(room.status) ? 'room-card-joinable' : undefined, role: isRoomJoinable(room.status) ? 'button' : undefined, tabIndex: isRoomJoinable(room.status) ? 0 : undefined, onClick: () => {
                                    if (isRoomJoinable(room.status))
                                        handleJoinRoom(room.code);
                                }, onKeyDown: (e) => {
                                    if (isRoomJoinable(room.status) &&
                                        (e.key === 'Enter' || e.key === ' ')) {
                                        e.preventDefault();
                                        handleJoinRoom(room.code);
                                    }
                                }, style: { cursor: isRoomJoinable(room.status) ? 'pointer' : 'default' }, title: isRoomJoinable(room.status)
                                    ? room.status === 'round_active'
                                        ? 'Klicken zum Zuschauen'
                                        : 'Klicken zum Beitreten'
                                    : undefined, children: [_jsxs("div", { className: "rc-top", children: [_jsxs("div", { children: [_jsx("div", { className: "rc-code", children: room.code }), _jsx("div", { className: "rc-topic", children: room.topic }), room.genre && _jsx("div", { className: "rc-genre", children: room.genre })] }), _jsx("div", { className: `status-badge ${statusBadgeClass(room.status)}`, children: statusBadgeText(room.status) })] }), _jsx("div", { className: "rc-players", children: Array.from({ length: room.playerCount }, (_, i) => {
                                            const initial = room.leaderName ? room.leaderName[0].toUpperCase() : '?';
                                            const col = avatarColor(room.leaderName ?? String(i));
                                            return (_jsxs("div", { className: "player-chip", children: [_jsx("div", { className: "chip-ava", style: { background: col + '22', border: `1px solid ${col}`, color: col }, children: i === 0 && room.leaderName ? room.leaderName[0].toUpperCase() : initial }), i === 0 && room.leaderName ? room.leaderName : `S${i + 1}`] }, i));
                                        }) }), _jsx("div", { className: "rc-progress", children: room.roundNumber && room.leaderCards !== undefined && room.cardsToWin ? (_jsxs(_Fragment, { children: [_jsxs("div", { className: "rp-label", children: ["Runde ", room.roundNumber, " \u00B7 Fortschritt"] }), _jsxs("div", { className: "rp-leader", children: [room.leaderName, " \u2014 ", room.leaderCards, " / ", room.cardsToWin, " Karten"] }), _jsx("div", { className: "rp-bar-wrap", children: _jsx("div", { className: "rp-bar", style: { width: `${(room.leaderCards / room.cardsToWin) * 100}%` } }) })] })) : (_jsxs(_Fragment, { children: [_jsx("div", { className: "rp-label", children: "Wartet auf Start" }), _jsxs("div", { className: "rp-waiting", children: [room.playerCount, " Spieler in der Lobby"] })] })) }), isRoomJoinable(room.status) && (_jsx("div", { className: "rc-join-hint", children: room.status === 'round_active' ? 'ZUSCHAUEN' : 'BEITRETEN' }))] }, room.code)))] })] }), showCreateModal && (_jsx("div", { className: "modal-overlay", onClick: () => setShowCreateModal(false), children: _jsxs("div", { className: "modal-box", onClick: e => e.stopPropagation(), children: [_jsx("div", { className: "modal-title", children: "Raum erstellen" }), _jsxs("div", { className: "field", children: [_jsx("div", { className: "field-label", children: "Thema / Motto" }), _jsx("input", { ref: topicInputRef, className: "form-input", type: "text", placeholder: "z. B. 90er-Abend, Pop-Klassiker\u2026", maxLength: 40, value: joinTopic, onChange: e => setJoinTopic(e.target.value), onKeyDown: e => e.key === 'Enter' && handleCreateSubmit() })] }), _jsxs("div", { className: "modal-actions", children: [_jsx("button", { className: "btn btn-create", disabled: !joinTopic.trim(), onClick: handleCreateSubmit, children: "\u2295 Erstellen" }), _jsx("button", { className: "btn-cancel", onClick: () => setShowCreateModal(false), children: "Abbrechen" })] })] }) }))] }));
}
