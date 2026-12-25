import type { Card, YearImportResult } from '../../../shared/types';
import { parseReleaseYearCsv } from '../../../shared/releaseYearCsv';

/** Replace release years with the room's corrections, keyed by trackId. */
export function applyReleaseYears(cards: Card[], years: ReadonlyMap<string, number>): Card[] {
  return cards.map((card) => {
    const releaseYear = years.get(card.trackId);
    return releaseYear === undefined || releaseYear === card.releaseYear
      ? card
      : { ...card, releaseYear };
  });
}

/** Parse an uploaded CSV against the previewed cards. Throws when the file is unusable. */
export function importReleaseYears(
  cards: Card[],
  csv: string,
): { cards: Card[]; years: Map<string, number>; result: YearImportResult } {
  const parsed = parseReleaseYearCsv(csv);
  const knownIds = new Set(cards.map((c) => c.trackId));
  const years = new Map([...parsed.years].filter(([trackId]) => knownIds.has(trackId)));
  const corrected = applyReleaseYears(cards, years);

  return {
    cards: corrected,
    years,
    result: {
      updated: corrected.filter((card, i) => card !== cards[i]).length,
      unknownTracks: parsed.years.size - years.size,
      invalidRows: parsed.invalidRows,
    },
  };
}
