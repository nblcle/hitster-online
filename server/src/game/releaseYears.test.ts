import type { Card } from '@shared/types';
import { buildReleaseYearCsv, parseReleaseYearCsv } from '@shared/releaseYearCsv';
import { applyReleaseYears, importReleaseYears } from './releaseYears';

function card(trackId: string, releaseYear: number, title = 'Song', artist = 'Artist'): Card {
  return { trackId, title, artist, releaseYear, previewUrl: '', albumArt: '' };
}

describe('release year CSV', () => {
  it.each([',', ';'] as const)('round-trips awkward titles with "%s" as delimiter', (delimiter) => {
    const cards = [
      card('a', 1982, 'Hello, "World"; again', 'A, B'),
      card('b', 1983, 'Миллион алых роз'),
      card('c', 1984, 'Two\nlines'),
    ];
    const { years, invalidRows } = parseReleaseYearCsv(buildReleaseYearCsv(cards, delimiter));
    expect([...years]).toEqual([['a', 1982], ['b', 1983], ['c', 1984]]);
    expect(invalidRows).toEqual([]);
  });

  it('exports titles that look like formulas as text', () => {
    expect(buildReleaseYearCsv([card('a', 2000, '=1+1')], ',')).toContain("a,'=1+1,Artist,2000");
  });

  it('accepts full dates and reordered columns', () => {
    const csv = 'Release_Year;track_id\r\n1983-05-01;a\r\n01.05.1984;b\r\n1985-06;c\r\n5/1/1986;d\r\n';
    expect([...parseReleaseYearCsv(csv).years]).toEqual([['a', 1983], ['b', 1984], ['c', 1985], ['d', 1986]]);
  });

  it('reports spreadsheet row numbers for bad rows and ignores blank ones', () => {
    const csv = 'track_id,release_year\na,1990\nb,\n,\nc,abc\nd,9999\n,1990\n';
    const { years, invalidRows } = parseReleaseYearCsv(csv);
    expect([...years]).toEqual([['a', 1990]]);
    expect(invalidRows).toEqual([3, 5, 6, 7]);
  });

  it.each(['', 'title,artist\nx,y'])('throws when required columns are missing (%j)', (csv) => {
    expect(() => parseReleaseYearCsv(csv)).toThrow('track_id');
  });
});

describe('importReleaseYears', () => {
  it('corrects matching cards and summarises the rest', () => {
    const cards = [card('a', 2018), card('b', 1990), card('c', 2000)];
    const { cards: corrected, years, result } = importReleaseYears(
      cards,
      'track_id,release_year\na,1986\nb,1990\nc,?\nother,1970\n',
    );
    expect(corrected.map((c) => c.releaseYear)).toEqual([1986, 1990, 2000]);
    expect([...years.keys()]).toEqual(['a', 'b']);
    expect(result).toEqual({ updated: 1, unknownTracks: 1, invalidRows: [4] });
    expect(cards[0].releaseYear).toBe(2018);
  });
});

describe('applyReleaseYears', () => {
  it('leaves cards without a correction untouched', () => {
    const cards = [card('a', 2018), card('b', 1990)];
    const corrected = applyReleaseYears(cards, new Map([['a', 1986]]));
    expect(corrected[0].releaseYear).toBe(1986);
    expect(corrected[1]).toBe(cards[1]);
  });
});
