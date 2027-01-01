import type { WasteType } from '../types/app';

export const BAV_BURSCHEID_PORTAL_URL =
  'https://www.bavweb.de/Bergischer-Abfallwirtschaftsverband/Abfuhrkalender-Service/Burscheid/';

export const BAV_API_BASE = 'https://bav-abfallapp.regioit.de/abfall-app-bav/rest';
export const BAV_BURSCHEID_ORT_ID = 3235608; // Burscheid
export const BAV_DEFAULT_STREET_ID = 3235822; // Pastor-Löh-Straße, 51399 Burscheid

export interface BavOrt {
  id: number;
  name: string;
}

export interface BavStreet {
  id: number;
  name: string;
  plz?: string;
}

export interface BavFraction {
  id: number;
  name: string;
  farbeRgb?: string;
}

export interface BavTermin {
  id: number;
  datum: string; // YYYY-MM-DD
  jahr: number;
  info?: string | null;
  bezirk?: {
    id?: number;
    name?: string;
    fraktionId: number;
  };
}

export interface BavMappedDate {
  date: string;
  type: WasteType;
  label: string;
}

export interface BavScheduleResult {
  exactDatesFound: boolean;
  note: string;
  matchedStreet: string;
  availableYears: number[];
  restmuellWeekday: number;
  biotonneWeekday: number;
  gelberSackWeekday: number;
  papiertonneWeekday: number;
  specificDates: BavMappedDate[];
  sources: Array<{ url: string; title?: string }>;
  bavPortalUrl: string;
}

/**
 * Normalizes a German street name for resilient matching (strips house numbers,
 * normalizes "str." / "straße" / "strasse", umlauts, punctuation, and case).
 */
export function normalizeStreetName(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/,.*$/, '') // drop ", 51399 Burscheid" suffix if present
    .replace(/\b\d+[a-z]?(?:\s*[-/]\s*\d+[a-z]?)?\s*$/i, '') // drop trailing house number
    .replace(/ß/g, 'ss')
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/\bstrasse\b/g, 'str')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Matches a requested building address (e.g. "Pastor-Löh-Str. 37") against
 * BAV's street list for Burscheid.
 */
export function matchBavStreet(
  streets: BavStreet[],
  targetStreet?: string
): BavStreet | null {
  if (!streets.length) return null;
  const normTarget = normalizeStreetName(targetStreet || 'Pastor-Löh-Straße');
  if (!normTarget) return null;

  const exact = streets.find((s) => normalizeStreetName(s.name) === normTarget);
  if (exact) return exact;

  const startsWith = streets.find((s) => {
    const ns = normalizeStreetName(s.name);
    return ns.startsWith(normTarget) || normTarget.startsWith(ns);
  });
  return startsWith || null;
}

/**
 * Maps a BAV fraction name (e.g. "Restmülltonne", "Biotonne", "Papiertonne",
 * "Gelber Sack / Tonne", "Schadstoffmobil", "Weihnachtsbaum") into the app's WasteType.
 */
export function mapBavFractionToWaste(
  fractionName: string
): { type: WasteType; customLabel?: string } | null {
  const lower = (fractionName || '').toLowerCase();
  if (lower.includes('restmüll') || lower.includes('restmuell')) {
    return { type: 'restmuell' };
  }
  if (lower.includes('bio')) {
    return { type: 'biotonne' };
  }
  if (lower.includes('papier')) {
    return { type: 'papiertonne' };
  }
  if (lower.includes('gelb')) {
    return { type: 'gelber_sack' };
  }
  if (lower.includes('schadstoff') || lower.includes('sperrmüll') || lower.includes('sperrmuell')) {
    return { type: 'schadstoff', customLabel: 'Schadstoff' };
  }
  if (lower.includes('weihnachtsbaum')) {
    return { type: 'biotonne', customLabel: 'Weihnachtsbaum' };
  }
  return null;
}

function getIsoWeekday(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const day = dt.getUTCDay(); // 0=Sun..6=Sat
  return day === 0 ? 7 : day;
}

function mostCommonWeekday(dates: string[], fallback: number): number {
  if (dates.length === 0) return fallback;
  const counts = new Map<number, number>();
  for (const d of dates) {
    const wd = getIsoWeekday(d);
    if (wd >= 1 && wd <= 5) {
      counts.set(wd, (counts.get(wd) || 0) + 1);
    }
  }
  let best = fallback;
  let bestCount = -1;
  for (const [wd, c] of counts.entries()) {
    if (c > bestCount) {
      best = wd;
      bestCount = c;
    }
  }
  return best;
}

/**
 * Filters, deduplicates, and sorts BAV termine records for a specific calendar year.
 */
export function convertBavTermineToDates(
  termine: BavTermin[],
  fraktionen: BavFraction[],
  year: number
): {
  dates: BavMappedDate[];
  availableYears: number[];
  restmuellWeekday: number;
  biotonneWeekday: number;
  gelberSackWeekday: number;
  papiertonneWeekday: number;
} {
  const fracMap = new Map<number, string>();
  for (const f of fraktionen) {
    fracMap.set(f.id, f.name);
  }

  const yearsSet = new Set<number>();
  const seen = new Set<string>();
  const dates: BavMappedDate[] = [];
  const byType: Record<WasteType, string[]> = {
    restmuell: [],
    biotonne: [],
    papiertonne: [],
    gelber_sack: [],
    schadstoff: [],
  };

  for (const t of termine) {
    if (typeof t.jahr === 'number') yearsSet.add(t.jahr);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t.datum || '')) continue;
    const itemYear = parseInt(t.datum.slice(0, 4), 10);
    yearsSet.add(itemYear);
    if (itemYear !== year) continue;

    const fraktionId = t.bezirk?.fraktionId;
    const fracName = typeof fraktionId === 'number' ? fracMap.get(fraktionId) || '' : '';
    const mapped = mapBavFractionToWaste(fracName);
    if (!mapped) continue;

    const label = mapped.customLabel || '';
    const key = `${t.datum}|${mapped.type}|${label}`;
    if (seen.has(key)) continue;
    seen.add(key);

    dates.push({
      date: t.datum,
      type: mapped.type,
      label,
    });
    if (!mapped.customLabel) {
      byType[mapped.type].push(t.datum);
    }
  }

  dates.sort((a, b) => a.date.localeCompare(b.date) || a.type.localeCompare(b.type));

  return {
    dates,
    availableYears: Array.from(yearsSet).sort((a, b) => a - b),
    restmuellWeekday: mostCommonWeekday(byType.restmuell, 5),
    biotonneWeekday: mostCommonWeekday(byType.biotonne, 5),
    gelberSackWeekday: mostCommonWeekday(byType.gelber_sack, 5),
    papiertonneWeekday: mostCommonWeekday(byType.papiertonne, 5),
  };
}

/**
 * Fetches official Burscheid waste collection dates directly from the BAV abfallNavi API
 * embedded on https://www.bavweb.de/Bergischer-Abfallwirtschaftsverband/Abfuhrkalender-Service/Burscheid/.
 */
export async function fetchOfficialBavBurscheidSchedule(
  year: number,
  street?: string
): Promise<BavScheduleResult> {
  const fetchJson = async <T,>(url: string): Promise<T> => {
    const resp = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(12000),
    });
    if (!resp.ok) {
      throw new Error(`BAV API HTTP ${resp.status}`);
    }
    return (await resp.json()) as T;
  };

  const [streets, fraktionen] = await Promise.all([
    fetchJson<BavStreet[]>(`${BAV_API_BASE}/orte/${BAV_BURSCHEID_ORT_ID}/strassen`),
    fetchJson<BavFraction[]>(`${BAV_API_BASE}/fraktionen`),
  ]);

  const matched = matchBavStreet(streets, street);
  const streetId = matched ? matched.id : BAV_DEFAULT_STREET_ID;
  const matchedName = matched ? matched.name : 'Pastor-Löh-Straße';

  const termine = await fetchJson<BavTermin[]>(
    `${BAV_API_BASE}/strassen/${streetId}/termine`
  );

  const converted = convertBavTermineToDates(termine, fraktionen, year);
  const exactDatesFound = converted.dates.length > 0;
  const yearsLabel = converted.availableYears.join(', ');

  const note = exactDatesFound
    ? `Offizielle BAV-Termine geladen: ${matchedName}, 51399 Burscheid (${converted.dates.length} Termine für ${year}).`
    : `Für ${year} sind beim BAV aktuell noch keine Termine veröffentlicht (verfügbar: ${yearsLabel || '–'}).`;

  return {
    exactDatesFound,
    note,
    matchedStreet: matchedName,
    availableYears: converted.availableYears,
    restmuellWeekday: converted.restmuellWeekday,
    biotonneWeekday: converted.biotonneWeekday,
    gelberSackWeekday: converted.gelberSackWeekday,
    papiertonneWeekday: converted.papiertonneWeekday,
    specificDates: converted.dates,
    sources: [
      {
        url: BAV_BURSCHEID_PORTAL_URL,
        title: `BAV Abfallkalender · ${matchedName}, Burscheid`,
      },
    ],
    bavPortalUrl: BAV_BURSCHEID_PORTAL_URL,
  };
}
