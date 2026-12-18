import type {
  NrwHoliday,
  SchoolHolidayPeriod,
  WasteEvent,
  WasteType,
} from '../types/app';

export const MONTH_NAMES_TR = [
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
];

export const MONTH_NAMES_DE = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
];

export const WEEKDAYS_SHORT = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
export const WEEKDAYS_SHORT_TR = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
export const WEEKDAYS_SHORT_DE = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

export const WASTE_TYPE_META: Record<
  WasteType,
  {
    label: string;
    labelTr: string;
    labelDe: string;
    shortLabel: string;
    shortLabelTr: string;
    shortLabelDe: string;
    bg: string;
    text: string;
    border: string;
    dot: string;
  }
> = {
  restmuell: {
    label: 'Restmüll (Schwarz)',
    labelTr: 'Evsel Atık (Siyah)',
    labelDe: 'Restmüll (Schwarz)',
    shortLabel: 'Restmüll',
    shortLabelTr: 'Evsel',
    shortLabelDe: 'Restmüll',
    bg: '#1e293b',
    text: '#ffffff',
    border: '#0f172a',
    dot: '#334155',
  },
  biotonne: {
    label: 'Biotonne (Braun)',
    labelTr: 'Biyolojik Atık (Kahverengi)',
    labelDe: 'Biotonne (Braun)',
    shortLabel: 'Bio',
    shortLabelTr: 'Biyo',
    shortLabelDe: 'Bio',
    bg: '#78350f',
    text: '#ffffff',
    border: '#451a03',
    dot: '#92400e',
  },
  papiertonne: {
    label: 'Papiertonne (Grün)',
    labelTr: 'Kağıt Atık (Yeşil)',
    labelDe: 'Papiertonne (Grün)',
    shortLabel: 'Papier',
    shortLabelTr: 'Kağıt',
    shortLabelDe: 'Papier',
    bg: '#15803d',
    text: '#ffffff',
    border: '#166534',
    dot: '#16a34a',
  },
  gelber_sack: {
    label: 'Gelber Sack / Tonne',
    labelTr: 'Sarı Poşet / Kutu',
    labelDe: 'Gelber Sack / Tonne',
    shortLabel: 'Gelb',
    shortLabelTr: 'Sarı',
    shortLabelDe: 'Gelb',
    bg: '#facc15',
    text: '#0f172a',
    border: '#eab308',
    dot: '#eab308',
  },
  schadstoff: {
    label: 'Schadstoff / Sperrmüll',
    labelTr: 'Tehlikeli / Hacimli Atık',
    labelDe: 'Schadstoff / Sperrmüll',
    shortLabel: 'Sonder',
    shortLabelTr: 'Özel',
    shortLabelDe: 'Sonder',
    bg: '#b91c1c',
    text: '#ffffff',
    border: '#991b1b',
    dot: '#dc2626',
  },
};

export function getWasteTypeLabel(type: WasteType, lang: 'tr' | 'de'): string {
  const m = WASTE_TYPE_META[type];
  return lang === 'de' ? m.labelDe : m.labelTr;
}

export function getWasteTypeShortLabel(type: WasteType, lang: 'tr' | 'de'): string {
  const m = WASTE_TYPE_META[type];
  return lang === 'de' ? m.shortLabelDe : m.shortLabelTr;
}

function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(date: Date, days: number): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  copy.setDate(copy.getDate() + days);
  return copy;
}

// Anonymous Gregorian Easter algorithm
function getEasterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3 = March, 4 = April
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

export function getNrwFeiertage(year: number): NrwHoliday[] {
  const easter = getEasterSunday(year);
  return [
    { date: `${year}-01-01`, name: 'Neujahrstag' },
    { date: toIsoDate(addDays(easter, -2)), name: 'Karfreitag' },
    { date: toIsoDate(addDays(easter, 1)), name: 'Ostermontag' },
    { date: `${year}-05-01`, name: 'Tag der Arbeit' },
    { date: toIsoDate(addDays(easter, 39)), name: 'Christi Himmelfahrt' },
    { date: toIsoDate(addDays(easter, 50)), name: 'Pfingstmontag' },
    { date: toIsoDate(addDays(easter, 60)), name: 'Fronleichnam' },
    { date: `${year}-10-03`, name: 'Tag der Deutschen Einheit' },
    { date: `${year}-11-01`, name: 'Allerheiligen' },
    { date: `${year}-12-25`, name: '1. Weihnachtstag' },
    { date: `${year}-12-26`, name: '2. Weihnachtstag' },
  ];
}

export const NRW_SCHULFERIEN: SchoolHolidayPeriod[] = [
  // 2024
  { name: 'Weihnachtsferien 23/24', start: '2024-01-01', end: '2024-01-05' },
  { name: 'Osterferien 2024', start: '2024-03-25', end: '2024-04-06' },
  { name: 'Pfingstferien 2024', start: '2024-05-21', end: '2024-05-21' },
  { name: 'Sommerferien 2024', start: '2024-07-08', end: '2024-08-20' },
  { name: 'Herbstferien 2024', start: '2024-10-14', end: '2024-10-26' },
  { name: 'Weihnachtsferien 24/25', start: '2024-12-23', end: '2024-12-31' },
  // 2025
  { name: 'Weihnachtsferien 24/25', start: '2025-01-01', end: '2025-01-06' },
  { name: 'Osterferien 2025', start: '2025-04-14', end: '2025-04-26' },
  { name: 'Pfingstferien 2025', start: '2025-06-10', end: '2025-06-10' },
  { name: 'Sommerferien 2025', start: '2025-07-14', end: '2025-08-26' },
  { name: 'Herbstferien 2025', start: '2025-10-13', end: '2025-10-25' },
  { name: 'Weihnachtsferien 25/26', start: '2025-12-22', end: '2025-12-31' },
  // 2026
  { name: 'Weihnachtsferien 25/26', start: '2026-01-01', end: '2026-01-06' },
  { name: 'Osterferien 2026', start: '2026-03-30', end: '2026-04-11' },
  { name: 'Pfingstferien 2026', start: '2026-05-26', end: '2026-05-26' },
  { name: 'Sommerferien 2026', start: '2026-07-20', end: '2026-09-01' },
  { name: 'Herbstferien 2026', start: '2026-10-17', end: '2026-10-31' },
  { name: 'Weihnachtsferien 26/27', start: '2026-12-23', end: '2026-12-31' },
  // 2027
  { name: 'Weihnachtsferien 26/27', start: '2027-01-01', end: '2027-01-06' },
  { name: 'Osterferien 2027', start: '2027-03-22', end: '2027-04-03' },
  { name: 'Pfingstferien 2027', start: '2027-05-18', end: '2027-05-18' },
  { name: 'Sommerferien 2027', start: '2027-07-19', end: '2027-08-31' },
  { name: 'Herbstferien 2027', start: '2027-10-23', end: '2027-11-06' },
  { name: 'Weihnachtsferien 27/28', start: '2027-12-24', end: '2027-12-31' },
  // 2028
  { name: 'Weihnachtsferien 27/28', start: '2028-01-01', end: '2028-01-08' },
  { name: 'Osterferien 2028', start: '2028-04-10', end: '2028-04-22' },
];

export function getSchoolHolidayForDate(dateStr: string): string | null {
  for (const period of NRW_SCHULFERIEN) {
    if (dateStr >= period.start && dateStr <= period.end) {
      return period.name;
    }
  }
  return null;
}

export function getIsoWeekInfo(dateStr: string): { week: number; weekKey: string } {
  const [y, m, d] = dateStr.split('-').map((n) => parseInt(n, 10));
  const date = new Date(Date.UTC(y, m - 1, d));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return {
    week,
    weekKey: String(week).padStart(2, '0'),
  };
}

export interface YearWeekInfo {
  week: number;
  weekKey: string;
  startStr: string;
  endStr: string;
  rangeLabel: string;
  isWinter: boolean;
}

export function getIsoWeeksOfYear(year: number): YearWeekInfo[] {
  const seen = new Map<string, YearWeekInfo>();
  const d = new Date(year, 0, 1);
  while (d.getFullYear() === year) {
    // Anchor on Mondays (or Jan 1 for the first week)
    const iso = toIsoDate(d);
    const { week, weekKey } = getIsoWeekInfo(iso);
    if (!seen.has(weekKey)) {
      const jsDay = d.getDay();
      const diffToMon = jsDay === 0 ? -6 : 1 - jsDay;
      const mon = addDays(d, diffToMon);
      const sun = addDays(mon, 6);
      const fmt = (dt: Date) =>
        `${String(dt.getDate()).padStart(2, '0')}.${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const mMonth = mon.getMonth() + 1;
      const sMonth = sun.getMonth() + 1;
      const isWinter =
        mMonth >= 11 || mMonth <= 3 || sMonth >= 11 || sMonth <= 3;
      seen.set(weekKey, {
        week,
        weekKey,
        startStr: toIsoDate(mon),
        endStr: toIsoDate(sun),
        rangeLabel: `${fmt(mon)}–${fmt(sun)}`,
        isWinter,
      });
    }
    d.setDate(d.getDate() + 1);
  }
  return Array.from(seen.values());
}

export function generateBurscheidScheduleEvents(
  year: number,
  options?: {
    restmuellWeekday?: number; // 1=Mon..5=Fri
    biotonneWeekday?: number;
    gelberSackWeekday?: number;
    papiertonneWeekday?: number;
  }
): WasteEvent[] {
  const restWeekday = options?.restmuellWeekday ?? 2; // Tuesday
  const bioWeekday = options?.biotonneWeekday ?? 2; // Tuesday (alternating)
  const gelbWeekday = options?.gelberSackWeekday ?? 4; // Thursday
  const papierWeekday = options?.papiertonneWeekday ?? 5; // Friday

  const holidays = new Set(getNrwFeiertage(year).map((h) => h.date));
  const events: WasteEvent[] = [];

  const shiftIfHoliday = (date: Date): string => {
    let d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    while (holidays.has(toIsoDate(d)) || d.getDay() === 0) {
      d = addDays(d, 1);
    }
    return toIsoDate(d);
  };

  const findFirstWeekday = (weekday: number, offsetWeeks = 0): Date => {
    const jan1 = new Date(year, 0, 1);
    const jsDay = jan1.getDay(); // 0=Sun..6=Sat
    const targetJsDay = weekday % 7;
    const diff = (targetJsDay - jsDay + 7) % 7;
    return addDays(jan1, diff + offsetWeeks * 7);
  };

  const pushInterval = (
    firstDate: Date,
    intervalDays: number,
    type: WasteType,
    label: string
  ) => {
    let cur = firstDate;
    while (cur.getFullYear() === year) {
      const adjusted = shiftIfHoliday(cur);
      if (adjusted.startsWith(`${year}-`)) {
        events.push({
          id: `${type}_${adjusted}`,
          date: adjusted,
          type,
          label,
        });
      }
      cur = addDays(cur, intervalDays);
    }
  };

  pushInterval(findFirstWeekday(restWeekday, 0), 14, 'restmuell', 'Restmüll');
  pushInterval(findFirstWeekday(bioWeekday, 1), 14, 'biotonne', 'Biotonne');
  pushInterval(findFirstWeekday(gelbWeekday, 0), 14, 'gelber_sack', 'Gelber Sack');
  pushInterval(findFirstWeekday(papierWeekday, 1), 28, 'papiertonne', 'Papiertonne 240L');

  return events.sort((a, b) => a.date.localeCompare(b.date));
}

export function parseBavIcsContent(icsText: string, filterYear?: number): WasteEvent[] {
  const unfolded = icsText.replace(/\r?\n[ \t]/g, '');
  const lines = unfolded.split(/\r?\n/);
  const events: WasteEvent[] = [];

  let inEvent = false;
  let dtStart = '';
  let summary = '';

  for (const line of lines) {
    if (line.startsWith('BEGIN:VEVENT')) {
      inEvent = true;
      dtStart = '';
      summary = '';
    } else if (line.startsWith('END:VEVENT')) {
      if (inEvent && dtStart && summary) {
        const match = dtStart.match(/(\d{4})(\d{2})(\d{2})/);
        if (match) {
          const isoDate = `${match[1]}-${match[2]}-${match[3]}`;
          const evYear = parseInt(match[1], 10);
          if (!filterYear || evYear === filterYear) {
            const lower = summary.toLowerCase();
            let type: WasteType = 'restmuell';
            let label = summary.trim();
            if (lower.includes('bio')) {
              type = 'biotonne';
              label = 'Biotonne';
            } else if (lower.includes('papier') || lower.includes('altpapier')) {
              type = 'papiertonne';
              label = 'Papiertonne';
            } else if (lower.includes('gelb') || lower.includes('wertstoff') || lower.includes('leichtverpack')) {
              type = 'gelber_sack';
              label = 'Gelber Sack / Tonne';
            } else if (lower.includes('schadstoff') || lower.includes('sperr')) {
              type = 'schadstoff';
              label = summary.trim();
            } else {
              type = 'restmuell';
              label = 'Restmüll';
            }
            events.push({
              id: `${type}_${isoDate}_${events.length}`,
              date: isoDate,
              type,
              label,
            });
          }
        }
      }
      inEvent = false;
    } else if (inEvent) {
      if (line.startsWith('DTSTART')) {
        const idx = line.indexOf(':');
        if (idx !== -1) dtStart = line.slice(idx + 1).trim();
      } else if (line.startsWith('SUMMARY')) {
        const idx = line.indexOf(':');
        if (idx !== -1) summary = line.slice(idx + 1).trim();
      }
    }
  }

  return events.sort((a, b) => a.date.localeCompare(b.date));
}
