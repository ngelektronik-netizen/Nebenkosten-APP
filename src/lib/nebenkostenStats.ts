import type {
  Apartment,
  ArchivDoc,
  ConsumptionMetrics,
  CostLineItem,
  NebenkostenYearData,
} from '../types/app';
import { resolveYearApartments } from './calculations';

export type StatUtilityKey = 'gas' | 'abwasser' | 'hauptwasser' | 'strom';
export type StatUnit = 'eur' | 'kwh' | 'm3';
export type StatBasis =
  | 'total'
  | 'per_unit'
  | 'per_person'
  | 'per_sqm'
  | `apt:${string}`;

export interface MeterDerivedConsumption {
  gasKwh?: number;
  wasserM3?: number;
  abwasserM3?: number;
  stromKwh?: number;
  sources: Partial<Record<StatUtilityKey, string>>;
}

export interface YearStatRow {
  year: number;
  values: Record<StatUtilityKey, number | null>;
  rawAnnualEur: Record<StatUtilityKey, number>;
  rawConsumption: Record<StatUtilityKey, number | null>;
  deltas: Record<StatUtilityKey, number | null>;
  deltaPcts: Record<StatUtilityKey, number | null>;
  totalSelected: number | null;
  totalDelta: number | null;
  totalDeltaPct: number | null;
}

export interface MeterReadingSummary {
  latest: ArchivDoc | null;
  previousYearLatest: ArchivDoc | null;
  previousReading: ArchivDoc | null;
  deltaFromPrevious: number | null;
  allDocs: ArchivDoc[];
}

export function classifyUtilityLabel(label: string): StatUtilityKey | null {
  const norm = label
    .toLowerCase()
    .replace(/ä/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/ü/g, 'u')
    .replace(/ß/g, 'ss')
    .trim();

  if (!norm) return null;
  if (norm.includes('abwasser') || norm.includes('schmutzwasser') || norm.includes('niederschlag') || norm.includes('atik su')) {
    return 'abwasser';
  }
  if (norm.includes('hauptwasser') || norm.includes('frischwasser') || norm.includes('trinkwasser') || norm.includes('kaltwasser') || (norm.includes('wasser') && !norm.includes('abwasser')) || norm.includes('ana su')) {
    return 'hauptwasser';
  }
  if (norm.includes('gas') || norm.includes('heiz') || norm.includes('belkaw') || norm.includes('dogalgaz')) {
    return 'gas';
  }
  if (norm.includes('treppenhaus') || norm.includes('strom') || norm.includes('allgemeinstrom') || norm.includes('elektrik')) {
    return 'strom';
  }
  return null;
}

function getBasisScale(
  basis: StatBasis,
  apartments: Apartment[],
  distributionHint?: 'daire' | 'm2' | 'kisi'
): number {
  if (!apartments.length) return 1;
  const totalUnits = apartments.reduce((s, a) => s + Math.max(a.units || 1, 1), 0) || apartments.length;
  const totalPersons = apartments.reduce((s, a) => s + Math.max(a.persons || 0, 0), 0) || 1;
  const totalSqm = apartments.reduce((s, a) => s + Math.max(a.sqm || 0, 0), 0) || 1;

  if (basis === 'total') return 1;
  if (basis === 'per_unit') return 1 / totalUnits;
  if (basis === 'per_person') return 1 / totalPersons;
  if (basis === 'per_sqm') return 1 / totalSqm;

  if (basis.startsWith('apt:')) {
    const aptId = basis.slice(4);
    const apt = apartments.find((a) => a.id === aptId);
    if (!apt) return 0;
    if (distributionHint === 'm2') return (apt.sqm || 0) / totalSqm;
    if (distributionHint === 'kisi') return (apt.persons || 0) / totalPersons;
    return Math.max(apt.units || 1, 1) / totalUnits;
  }
  return 1;
}

function sumCategoryAnnualEur(
  yearData: NebenkostenYearData,
  utility: StatUtilityKey,
  basis: StatBasis,
  apartments: Apartment[]
): { annualTotal: number; scaled: number } {
  let annualTotal = 0;
  let scaled = 0;

  const accumulate = (items: CostLineItem[], multiplier: number) => {
    for (const item of items) {
      if (classifyUtilityLabel(item.label) !== utility) continue;
      const amt = Number.isFinite(item.amount) ? item.amount : 0;
      const annual = amt * multiplier;
      annualTotal += annual;
      scaled += annual * getBasisScale(basis, apartments, item.distributionKey);
    }
  };

  accumulate(yearData.monthlyItems || [], 12);
  accumulate(yearData.quarterlyItems || [], 4);

  return {
    annualTotal: Math.round(annualTotal * 100) / 100,
    scaled: Math.round(scaled * 100) / 100,
  };
}

export function sortArchivByDateDesc(docs: ArchivDoc[]): ArchivDoc[] {
  return [...docs].sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return (b.seq || 0) - (a.seq || 0);
  });
}

export function getMeterReadingSummary(
  archivDocs: ArchivDoc[],
  source: 'meter_gas' | 'meter_wasser' | 'meter_strom',
  selectedYear: number
): MeterReadingSummary {
  const allDocs = sortArchivByDateDesc(
    archivDocs.filter((d) => d.source === source)
  );
  const withValue = allDocs.filter((d) => typeof d.meterValue === 'number' && Number.isFinite(d.meterValue));
  const latest = allDocs[0] ?? null;
  const previousYearLatest =
    allDocs.find((d) => d.year === selectedYear - 1) ??
    allDocs.find((d) => d.year < selectedYear) ??
    null;

  let previousReading: ArchivDoc | null = null;
  let deltaFromPrevious: number | null = null;

  if (withValue.length >= 2) {
    const newest = withValue[0];
    const older = withValue[1];
    previousReading = older;
    const diff = (newest.meterValue as number) - (older.meterValue as number);
    if (diff >= 0) {
      deltaFromPrevious = Math.round(diff * 1000) / 1000;
    }
  }

  return {
    latest,
    previousYearLatest,
    previousReading,
    deltaFromPrevious,
    allDocs,
  };
}

export function deriveConsumptionFromMeterPhotos(
  archivDocs: ArchivDoc[],
  year: number
): MeterDerivedConsumption {
  const result: MeterDerivedConsumption = { sources: {} };

  const computeDeltaForSource = (
    source: 'meter_gas' | 'meter_wasser' | 'meter_strom',
    expectedUnit?: 'kWh' | 'm3'
  ): { value: number; note: string } | null => {
    const docs = archivDocs
      .filter(
        (d) =>
          d.source === source &&
          typeof d.meterValue === 'number' &&
          Number.isFinite(d.meterValue) &&
          (!expectedUnit || !d.meterUnit || d.meterUnit === expectedUnit)
      )
      .sort((a, b) => a.date.localeCompare(b.date) || (a.seq || 0) - (b.seq || 0));

    if (docs.length < 2) return null;

    const currentYearDocs = docs.filter((d) => d.year === year);
    const prevYearDocs = docs.filter((d) => d.year < year);

    if (currentYearDocs.length > 0 && prevYearDocs.length > 0) {
      const endDoc = currentYearDocs[currentYearDocs.length - 1];
      const startDoc = prevYearDocs[prevYearDocs.length - 1];
      const diff = (endDoc.meterValue as number) - (startDoc.meterValue as number);
      if (diff >= 0) {
        return {
          value: Math.round(diff * 100) / 100,
          note: `${startDoc.date} → ${endDoc.date}`,
        };
      }
    }

    if (currentYearDocs.length >= 2) {
      const startDoc = currentYearDocs[0];
      const endDoc = currentYearDocs[currentYearDocs.length - 1];
      const diff = (endDoc.meterValue as number) - (startDoc.meterValue as number);
      if (diff >= 0) {
        return {
          value: Math.round(diff * 100) / 100,
          note: `${startDoc.date} → ${endDoc.date}`,
        };
      }
    }

    return null;
  };

  const gasDelta = computeDeltaForSource('meter_gas', 'kWh');
  if (gasDelta) {
    result.gasKwh = gasDelta.value;
    result.sources.gas = gasDelta.note;
  }

  const wasserDelta = computeDeltaForSource('meter_wasser', 'm3');
  if (wasserDelta) {
    result.wasserM3 = wasserDelta.value;
    result.abwasserM3 = wasserDelta.value; // standard DE: Abwasser tracks Frischwasser m³
    result.sources.hauptwasser = wasserDelta.note;
    result.sources.abwasser = wasserDelta.note;
  }

  const stromDelta = computeDeltaForSource('meter_strom', 'kWh');
  if (stromDelta) {
    result.stromKwh = stromDelta.value;
    result.sources.strom = stromDelta.note;
  }

  return result;
}

export function getUtilityConsumptionValue(
  yearData: NebenkostenYearData,
  utility: StatUtilityKey,
  unit: 'kwh' | 'm3',
  archivDocs: ArchivDoc[]
): number | null {
  const m: ConsumptionMetrics = yearData.consumptionMetrics || {};
  const derived = deriveConsumptionFromMeterPhotos(archivDocs, yearData.year);

  if (unit === 'kwh') {
    if (utility === 'gas') {
      if (typeof m.gasKwh === 'number' && Number.isFinite(m.gasKwh)) return m.gasKwh;
      return derived.gasKwh ?? null;
    }
    if (utility === 'strom') {
      if (typeof m.stromKwh === 'number' && Number.isFinite(m.stromKwh)) return m.stromKwh;
      return derived.stromKwh ?? null;
    }
    return null;
  }

  // unit === 'm3'
  if (utility === 'hauptwasser') {
    if (typeof m.wasserM3 === 'number' && Number.isFinite(m.wasserM3)) return m.wasserM3;
    return derived.wasserM3 ?? null;
  }
  if (utility === 'abwasser') {
    if (typeof m.abwasserM3 === 'number' && Number.isFinite(m.abwasserM3)) return m.abwasserM3;
    if (typeof m.wasserM3 === 'number' && Number.isFinite(m.wasserM3)) return m.wasserM3;
    return derived.abwasserM3 ?? null;
  }
  return null;
}

export function buildYearlyStatistics(params: {
  yearsData: NebenkostenYearData[];
  apartments: Apartment[];
  archivDocs: ArchivDoc[];
  unit: StatUnit;
  basis: StatBasis;
  activeUtilities: StatUtilityKey[];
}): YearStatRow[] {
  const { yearsData, apartments, archivDocs, unit, basis, activeUtilities } = params;
  const sorted = [...yearsData]
    .filter((y) => y && typeof y.year === 'number' && y.year >= 2020)
    .sort((a, b) => a.year - b.year);

  const keys: StatUtilityKey[] = ['gas', 'abwasser', 'hauptwasser', 'strom'];

  const rows: YearStatRow[] = sorted.map((yd) => {
    const yearApartments = resolveYearApartments(apartments, yd);
    const rawAnnualEur: Record<StatUtilityKey, number> = {
      gas: 0,
      abwasser: 0,
      hauptwasser: 0,
      strom: 0,
    };
    const rawConsumption: Record<StatUtilityKey, number | null> = {
      gas: null,
      abwasser: null,
      hauptwasser: null,
      strom: null,
    };
    const values: Record<StatUtilityKey, number | null> = {
      gas: null,
      abwasser: null,
      hauptwasser: null,
      strom: null,
    };

    for (const k of keys) {
      const eurStats = sumCategoryAnnualEur(yd, k, basis, yearApartments);
      rawAnnualEur[k] = eurStats.annualTotal;
      if (unit === 'eur') {
        values[k] = eurStats.scaled;
      } else {
        const rawCons = getUtilityConsumptionValue(yd, k, unit, archivDocs);
        rawConsumption[k] = rawCons;
        if (rawCons !== null) {
          const hint = k === 'abwasser' || k === 'hauptwasser' ? 'kisi' : 'm2';
          const scale = getBasisScale(basis, yearApartments, hint);
          values[k] = Math.round(rawCons * scale * 100) / 100;
        }
      }
    }

    const activeVals = activeUtilities
      .map((u) => values[u])
      .filter((v): v is number => v !== null && Number.isFinite(v));

    const totalSelected =
      activeVals.length > 0
        ? Math.round(activeVals.reduce((s, v) => s + v, 0) * 100) / 100
        : null;

    return {
      year: yd.year,
      values,
      rawAnnualEur,
      rawConsumption,
      deltas: { gas: null, abwasser: null, hauptwasser: null, strom: null },
      deltaPcts: { gas: null, abwasser: null, hauptwasser: null, strom: null },
      totalSelected,
      totalDelta: null,
      totalDeltaPct: null,
    };
  });

  for (let i = 1; i < rows.length; i++) {
    const prev = rows[i - 1];
    const curr = rows[i];
    for (const k of keys) {
      const pv = prev.values[k];
      const cv = curr.values[k];
      if (pv !== null && cv !== null) {
        const d = Math.round((cv - pv) * 100) / 100;
        curr.deltas[k] = d;
        curr.deltaPcts[k] = pv > 0 ? Math.round((d / pv) * 1000) / 10 : null;
      }
    }
    if (prev.totalSelected !== null && curr.totalSelected !== null) {
      const td = Math.round((curr.totalSelected - prev.totalSelected) * 100) / 100;
      curr.totalDelta = td;
      curr.totalDeltaPct =
        prev.totalSelected > 0 ? Math.round((td / prev.totalSelected) * 1000) / 10 : null;
    }
  }

  return rows;
}
