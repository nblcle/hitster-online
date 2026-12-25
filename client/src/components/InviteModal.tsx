import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { resolveInviteLink, type InviteLink } from '../invite';

interface InviteModalProps {
  roomCode: string;
  onClose: () => void;
}

export default function InviteModal({ roomCode, onClose }: InviteModalProps) {
  const [link, setLink] = useState<InviteLink | null>(null);

  useEffect(() => {
    let cancelled = false;
    void resolveInviteLink(roomCode).then((resolved) => {
      if (!cancelled) setLink(resolved);
    });
    return () => { cancelled = true; };
  }, [roomCode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-box invite-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="invite-title"
        data-testid="invite-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-title" id="invite-title">Mitspieler einladen</div>
        <div className="invite-qr">
          {link && (
            <QRCodeSVG value={link.url} size={232} marginSize={4} title={`QR-Code für Raum ${roomCode}`} />
          )}
        </div>
        <div className="invite-code">{roomCode}</div>
        <p className="invite-hint">Mit der Handykamera scannen, Namen eingeben, mitspielen.</p>
        {link && <div className="invite-url" data-testid="invite-url">{link.url}</div>}
        {link && !link.reachable && (
          <div className="err-msg" role="alert">
            Keine Netzwerkadresse gefunden. Dieser Link funktioniert nur auf diesem Gerät.
          </div>
        )}
        <button className="btn btn-create" onClick={onClose} data-testid="invite-close-btn" autoFocus>
          Weiter zur Lobby
        </button>
      </div>
    </div>
  );
}
