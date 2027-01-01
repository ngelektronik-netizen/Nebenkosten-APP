export const SELECTED_YEAR_STORAGE_KEY = 'nebenkosten_selected_year_v1';
export const ACTIVE_TAB_STORAGE_KEY = 'nebenkosten_active_tab_v1';

const MIN_VALID_YEAR = 2020;
const MAX_VALID_YEAR = 2100;
const BASE_YEARS = [2024, 2025, 2026, 2027] as const;

export function getCurrentCalendarYear(now: Date = new Date()): number {
  const yr = now.getFullYear();
  if (!Number.isFinite(yr)) return 2027;
  return Math.max(2026, Math.min(MAX_VALID_YEAR, yr));
}

export function getDefaultYears(now: Date = new Date()): number[] {
  const current = getCurrentCalendarYear(now);
  const set = new Set<number>(BASE_YEARS);
  const start = BASE_YEARS[BASE_YEARS.length - 1];
  for (let yr = start; yr <= current; yr++) {
    set.add(yr);
  }
  return Array.from(set).sort((a, b) => a - b);
}

export function parseStoredYear(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!/^\d{4}$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed < MIN_VALID_YEAR || parsed > MAX_VALID_YEAR) {
    return null;
  }
  return parsed;
}

export function resolveInitialSelectedYear(
  storedValue: string | null | undefined,
  now: Date = new Date()
): number {
  const parsed = parseStoredYear(storedValue);
  if (parsed !== null) return parsed;
  return getCurrentCalendarYear(now);
}

export function resolveFallbackSelectedYear(
  currentYear: number,
  availableYears: number[],
  now: Date = new Date()
): number {
  if (availableYears.includes(currentYear)) return currentYear;
  const currentCal = getCurrentCalendarYear(now);
  if (availableYears.includes(currentCal)) return currentCal;
  if (availableYears.length > 0) {
    return availableYears[availableYears.length - 1];
  }
  return currentCal;
}

export function resolveInitialActiveTab<T extends string>(
  storedValue: string | null | undefined,
  validTabs: readonly T[],
  fallback: T
): T {
  if (!storedValue) return fallback;
  return (validTabs as readonly string[]).includes(storedValue)
    ? (storedValue as T)
    : fallback;
}
