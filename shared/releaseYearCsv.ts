// CSV format for correcting release years: the client exports it, the server parses the upload.
import type { Card } from './types';

const HEADER = ['track_id', 'titel', 'interpret', 'erscheinungsjahr'] as const;
/** The second name is from files exported before the UI was translated. */
const YEAR_COLUMNS = ['erscheinungsjahr', 'release_year'];
const MIN_YEAR = 1000;

export type CsvDelimiter = ',' | ';';

export interface ParsedReleaseYears {
  years: Map<string, number>; // trackId → release year
  /** Spreadsheet row numbers (header = 1) whose track ID or year is missing or invalid. */
  invalidRows: number[];
}

function csvCell(value: string, delimiter: CsvDelimiter): string {
  // Spreadsheets run cells starting with these as formulas; song titles must stay text
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /["\r\n]/.test(safe) || safe.includes(delimiter) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildReleaseYearCsv(cards: Card[], delimiter: CsvDelimiter): string {
  const rows = cards.map((c) => [c.trackId, c.title, c.artist, String(c.releaseYear)]);
  const lines = [[...HEADER], ...rows].map((row) =>
    row.map((cell) => csvCell(cell, delimiter)).join(delimiter),
  );
  // Excel only reads the file as UTF-8 when it starts with a BOM
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

function parseRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (ch === '"' && cell === '') {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) rows.push([...row, cell]);
  return rows;
}

/** Accepts a year (1983) or a full date (1983-05-01, 01.05.1983), since spreadsheets reformat dates. */
function parseYear(value: string): number | null {
  const match =
    value.match(/^(\d{4})(?:[-/.]\d{1,2}){0,2}$/) ?? value.match(/^\d{1,2}[-/.]\d{1,2}[-/.](\d{4})$/);
  if (!match) return null;
  const year = Number(match[1]);
  return year >= MIN_YEAR && year <= new Date().getFullYear() + 1 ? year : null;
}

/** Throws when the file has no usable header; individual bad rows are reported instead. */
export function parseReleaseYearCsv(csv: string): ParsedReleaseYears {
  const text = csv.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const headerLine = text.split('\n', 1)[0];
  const delimiter = [';', '\t'].find((d) => headerLine.includes(d)) ?? ',';

  const [header = [], ...rows] = parseRows(text, delimiter);
  const columns = header.map((name) => name.trim().toLowerCase());
  const idColumn = columns.indexOf('track_id');
  const yearColumn = columns.findIndex((name) => YEAR_COLUMNS.includes(name));
  if (idColumn === -1 || yearColumn === -1) {
    throw new Error('Die CSV braucht die Spalten „track_id“ und „erscheinungsjahr“. Exportiere die Playlist, um eine Vorlage zu bekommen.');
  }

  const years = new Map<string, number>();
  const invalidRows: number[] = [];
  rows.forEach((row, index) => {
    if (row.every((cell) => cell.trim() === '')) return;
    const trackId = (row[idColumn] ?? '').trim();
    const year = parseYear((row[yearColumn] ?? '').trim());
    if (!trackId || year === null) invalidRows.push(index + 2);
    else years.set(trackId, year);
  });
  return { years, invalidRows };
}
