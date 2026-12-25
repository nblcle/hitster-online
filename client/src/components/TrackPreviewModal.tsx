import { useRef, useState, useCallback, useEffect, type ChangeEvent } from 'react';
import type { Card, YearImportResult } from '../../../shared/types';
import { buildReleaseYearCsv } from '../../../shared/releaseYearCsv';
import { cardStreamUrl, fetchEmbedPreviewStream } from '../spotify';

function formatGenres(genres?: string[]): string {
  if (!genres?.length) return '—';
  return genres
    .slice(0, 2)
    .map((g) => g.replace(/-/g, ' '))
    .join(', ');
}

// Stay well below Socket.io's 1 MB message limit, which would drop the connection
const MAX_CSV_BYTES = 500_000;

function downloadReleaseYears(cards: Card[]): void {
  // Excel expects ';' in locales that use a decimal comma (e.g. German), ',' elsewhere
  const delimiter = (1.1).toLocaleString().includes(',') ? ';' : ',';
  const blob = new Blob([buildReleaseYearCsv(cards, delimiter)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'hitster-erscheinungsjahre.csv';
  link.click();
  URL.revokeObjectURL(url);
}

function describeImport({ updated, unknownTracks, invalidRows }: YearImportResult): string {
  const parts = [`${updated} ${updated === 1 ? 'Erscheinungsjahr' : 'Erscheinungsjahre'} aktualisiert.`];
  if (invalidRows.length > 0) {
    const shown = invalidRows.slice(0, 10).join(', ');
    parts.push(`Übersprungene Zeilen ohne gültige Track-ID und Jahr: ${shown}${invalidRows.length > 10 ? ', …' : ''}.`);
  }
  if (unknownTracks > 0) {
    parts.push(`${unknownTracks} ${unknownTracks === 1 ? 'Song' : 'Songs'} ignoriert, da nicht in dieser Liste.`);
  }
  return parts.join(' ');
}

interface TrackPreviewModalProps {
  cards: Card[];
  onClose: () => void;
  onImportYears: (csv: string) => void;
  importResult: YearImportResult | null;
  importError: string | null;
}

export default function TrackPreviewModal({
  cards,
  onClose,
  onImportYears,
  importResult,
  importError,
}: TrackPreviewModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const resolvedStreams = useRef(new Map<string, string>());
  const [activeTrackId, setActiveTrackId] = useState<string | null>(null);
  const [loadingTrackId, setLoadingTrackId] = useState<string | null>(null);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const hasGenres = cards.some((c) => c.genres && c.genres.length > 0);

  const stopPlayback = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    setActiveTrackId(null);
    setLoadingTrackId(null);
  }, []);

  const playStream = useCallback((trackId: string, stream: string) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.src = stream;
    audio.load();
    void audio
      .play()
      .then(() => {
        setActiveTrackId(trackId);
        setResolveError(null);
      })
      .catch(() => {
        setActiveTrackId(null);
        setResolveError('Wiedergabe blockiert — klick noch einmal auf Play.');
      });
  }, []);

  const resolveStreamUrl = useCallback(async (card: Card): Promise<string | null> => {
    const fromApi = cardStreamUrl(card);
    if (fromApi) return fromApi;

    const cached = resolvedStreams.current.get(card.trackId);
    if (cached) return cached;

    const fromEmbed = await fetchEmbedPreviewStream(card.trackId);
    if (fromEmbed) {
      resolvedStreams.current.set(card.trackId, fromEmbed);
    }
    return fromEmbed;
  }, []);

  const playCard = useCallback(
    async (card: Card) => {
      setResolveError(null);
      setLoadingTrackId(card.trackId);

      try {
        const stream = await resolveStreamUrl(card);
        if (!stream) {
          setResolveError(`Keine Hörprobe für „${card.title}“ verfügbar.`);
          setActiveTrackId(null);
          return;
        }
        playStream(card.trackId, stream);
      } catch {
        setResolveError(`Hörprobe für „${card.title}“ konnte nicht geladen werden.`);
        setActiveTrackId(null);
      } finally {
        setLoadingTrackId(null);
      }
    },
    [playStream, resolveStreamUrl],
  );

  const handleClose = useCallback(() => {
    stopPlayback();
    onClose();
  }, [onClose, stopPlayback]);

  const togglePlay = useCallback(
    (card: Card) => {
      if (activeTrackId === card.trackId && !loadingTrackId) {
        stopPlayback();
        return;
      }
      void playCard(card);
    },
    [activeTrackId, loadingTrackId, playCard, stopPlayback],
  );

  const handleFile = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const input = e.target;
      const file = input.files?.[0];
      if (!file) return;
      setFileError(null);
      if (file.size > MAX_CSV_BYTES) {
        setFileError('Die Datei ist zu groß. Lade die CSV hoch, die du aus dieser Liste exportiert hast.');
      } else {
        try {
          onImportYears(await file.text());
        } catch {
          setFileError('Die Datei konnte nicht gelesen werden.');
        }
      }
      input.value = ''; // lets the same file be picked again after another edit
    },
    [onImportYears],
  );

  const cardsKey = cards.map((c) => c.trackId).join(',');
  const cardsRef = useRef(cards);
  cardsRef.current = cards;

  // Keyed on track IDs so that correcting years does not restart playback
  useEffect(() => {
    if (!cardsKey) return;
    const current = cardsRef.current;
    const first =
      current.find((c) => cardStreamUrl(c) !== null) ?? current[0];
    void playCard(first);
    return () => stopPlayback();
  }, [cardsKey, playCard, stopPlayback]);

  const yearError = fileError ?? importError;

  return (
    <div className="modal-overlay" onClick={handleClose} data-testid="track-preview-modal">
      <div
        className={`modal-box track-preview-modal${hasGenres ? ' track-preview-modal--with-genre' : ''}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="track-preview-header">
          <span className="track-preview-heading">Song-Vorschau</span>
          <span className="track-preview-count">{cards.length} Songs</span>
        </div>
        {resolveError && (
          <p className="track-preview-error" role="alert">
            {resolveError}
          </p>
        )}
        {yearError ? (
          <p className="track-preview-error" role="alert" data-testid="year-import-error">
            {yearError}
          </p>
        ) : (
          importResult && (
            <p className="track-preview-notice" role="status" data-testid="year-import-result">
              {describeImport(importResult)}
            </p>
          )
        )}
        <div className="track-preview-body">
          <div className="track-preview-colhead" aria-hidden="true">
            <span className="track-preview-colhead-cell" />
            <span className="track-preview-colhead-cell">Jahr</span>
            <span className="track-preview-colhead-cell">Titel</span>
            <span className="track-preview-colhead-cell">Interpret</span>
            {hasGenres && <span className="track-preview-colhead-cell track-preview-colhead-genre">Genre</span>}
            <span className="track-preview-colhead-cell" />
          </div>
          <div className="track-preview-list">
            {cards.map((card) => {
              const isActive = activeTrackId === card.trackId;
              const isLoading = loadingTrackId === card.trackId;
              const playLabel = isLoading
                ? `${card.title} wird geladen`
                : isActive
                  ? `${card.title} pausieren`
                  : `${card.title} abspielen`;

              return (
                <div key={card.trackId} className="track-preview-row">
                  {card.albumArt ? (
                    <img src={card.albumArt} alt="" className="track-preview-art" />
                  ) : (
                    <div className="track-preview-art track-preview-art--placeholder" aria-hidden />
                  )}
                  <span className="track-preview-year" title={String(card.releaseYear)}>
                    {card.releaseYear}
                  </span>
                  <span className="track-preview-title" title={card.title}>
                    {card.title}
                  </span>
                  <span className="track-preview-artist" title={card.artist}>
                    {card.artist}
                  </span>
                  {hasGenres && (
                    <span
                      className="track-preview-genre-cell"
                      title={formatGenres(card.genres)}
                      data-testid="track-preview-genre-cell"
                    >
                      {formatGenres(card.genres)}
                    </span>
                  )}
                  <button
                    type="button"
                    className={`track-preview-play-btn is-spotify${isActive ? ' is-playing' : ''}${isLoading ? ' is-loading' : ''}`}
                    onClick={() => togglePlay(card)}
                    disabled={isLoading}
                    aria-label={playLabel}
                    aria-pressed={isActive}
                    data-testid={`track-preview-play-${card.trackId}`}
                  >
                    {isLoading ? '…' : isActive ? '❚❚' : '▶'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
        <div className="track-preview-footer">
          <button type="button" className="track-preview-close-btn" onClick={handleClose}>
            Schließen
          </button>
          <button
            type="button"
            className="track-preview-csv-btn"
            onClick={() => downloadReleaseYears(cards)}
            data-testid="export-years-btn"
          >
            Jahre exportieren (CSV)
          </button>
          <button
            type="button"
            className="track-preview-csv-btn"
            onClick={() => fileInputRef.current?.click()}
          >
            Korrigierte CSV hochladen
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            hidden
            onChange={(e) => void handleFile(e)}
            data-testid="import-years-input"
          />
        </div>
        <audio
          ref={audioRef}
          className="track-preview-audio-hidden"
          onEnded={stopPlayback}
          onError={stopPlayback}
          preload="none"
        />
      </div>
    </div>
  );
}
