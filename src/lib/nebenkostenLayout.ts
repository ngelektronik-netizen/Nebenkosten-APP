import { computeCostTable } from './calculations';
import type {
  Apartment,
  CostLineItem,
  DistributionKey,
  NebenkostenSectionId,
  QuarterlyPaymentRow,
  SettlementMode,
} from '../types/app';

export const DEFAULT_SECTION_ORDER: NebenkostenSectionId[] = [
  'apartments',
  'monthly',
  'quarterly',
  'settlement',
  'quarterlySettlement',
];

const VALID_SECTION_SET = new Set<string>(DEFAULT_SECTION_ORDER);

export function normalizeSectionOrder(
  order?: readonly string[] | null
): NebenkostenSectionId[] {
  const result: NebenkostenSectionId[] = [];
  const seen = new Set<NebenkostenSectionId>();

  if (Array.isArray(order)) {
    for (const raw of order) {
      if (VALID_SECTION_SET.has(raw)) {
        const id = raw as NebenkostenSectionId;
        if (!seen.has(id)) {
          seen.add(id);
          result.push(id);
        }
      }
    }
  }

  for (const id of DEFAULT_SECTION_ORDER) {
    if (!seen.has(id)) {
      result.push(id);
    }
  }

  return result;
}

export function moveSectionInOrder(
  order: readonly string[] | null | undefined,
  sectionId: NebenkostenSectionId,
  direction: 'up' | 'down'
): NebenkostenSectionId[] {
  const normalized = normalizeSectionOrder(order);
  const idx = normalized.indexOf(sectionId);
  if (idx === -1) return normalized;

  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= normalized.length) {
    return normalized;
  }

  const next = [...normalized];
  const temp = next[idx];
  next[idx] = next[targetIdx];
  next[targetIdx] = temp;
  return next;
}

export function formatDatumBis(dateStr?: string | null): string {
  const trimmed = (dateStr ?? '').trim();
  if (!trimmed) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return trimmed;
  return `${match[3]}.${match[2]}.${match[1]}`;
}

export function buildQuarterDueDates(year: number): string[] {
  return [
    `${year}-02-15`,
    `${year}-05-15`,
    `${year}-08-15`,
    `${year}-11-15`,
  ];
}

export function round2(n: number): number {
  return Math.round((n + (n >= 0 ? 1e-9 : -1e-9)) * 100) / 100;
}

export interface AufteilungInfo {
  value: number;
  isCustom: boolean;
  perUnit: number;
  unitLabel: string;
}

export function computeAufteilungInfo(
  item: CostLineItem,
  apartments: Apartment[],
  options?: {
    signedAmount?: number;
    personOverrides?: Record<string, number>;
    lang?: 'de' | 'tr';
  }
): AufteilungInfo {
  const baseAmount =
    options?.signedAmount !== undefined ? options.signedAmount : item.amount;
  const isCustom =
    typeof item.aufteilungAmount === 'number' &&
    Number.isFinite(item.aufteilungAmount);
  const value = isCustom
    ? round2(item.aufteilungAmount as number)
    : round2(baseAmount / 4);

  const lang = options?.lang ?? 'de';
  let totalWeight = 0;
  let unitLabel = '';

  if (item.distributionKey === 'm2') {
    totalWeight = apartments.reduce((s, a) => s + a.sqm, 0);
    unitLabel = '€/m²';
  } else if (item.distributionKey === 'kisi') {
    totalWeight = apartments.reduce(
      (s, a) => s + (options?.personOverrides?.[a.id] ?? a.persons),
      0
    );
    unitLabel = lang === 'de' ? '€/Pers.' : '€/Kişi';
  } else {
    totalWeight = apartments.reduce((s, a) => s + (a.units || 1), 0);
    unitLabel = lang === 'de' ? '€/Whg.' : '€/Daire';
  }

  const perUnit = totalWeight > 0 ? round2(Math.abs(value) / totalWeight) : 0;

  return { value, isCustom, perUnit, unitLabel };
}

export interface ComputedAufteilungShares {
  byItemId: Record<string, { aufteilung: AufteilungInfo; shares: Record<string, number> }>;
  totalAufteilung: number;
  apartmentTotals: Record<string, number>;
}

export function computeQuarterlyAufteilungTable(
  items: CostLineItem[],
  apartments: Apartment[],
  options?: {
    personOverrides?: Record<string, number>;
    lang?: 'de' | 'tr';
  }
): ComputedAufteilungShares {
  const effectiveItems: CostLineItem[] = items.map((item) => {
    const info = computeAufteilungInfo(item, apartments, {
      personOverrides: options?.personOverrides,
      lang: options?.lang,
    });
    return {
      ...item,
      amount: info.value,
    };
  });

  const calc = computeCostTable(effectiveItems, apartments, options?.personOverrides);
  const byItemId: ComputedAufteilungShares['byItemId'] = {};
  let totalAufteilung = 0;

  items.forEach((item, idx) => {
    const aufteilung = computeAufteilungInfo(item, apartments, {
      personOverrides: options?.personOverrides,
      lang: options?.lang,
    });
    const shares = calc.rows[idx]?.shares ?? {};
    totalAufteilung = round2(totalAufteilung + aufteilung.value);
    byItemId[item.id] = {
      aufteilung,
      shares,
    };
  });

  return {
    byItemId,
    totalAufteilung,
    apartmentTotals: calc.apartmentTotals,
  };
}

export function getSummaryDueDate(items: CostLineItem[]): string {
  const dates = items
    .map((item) => (item.dueDate ?? '').trim())
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  return dates[0] ?? '';
}

export function buildDefaultQuarterlySettlementItems(
  quarterlyItems: CostLineItem[],
  defaultMode: SettlementMode = 'guthaben'
): CostLineItem[] {
  if (!Array.isArray(quarterlyItems) || quarterlyItems.length === 0) {
    return [];
  }

  return quarterlyItems.map((item) => ({
    id: `qs_${item.id}`,
    label: item.label,
    amount: round2(Math.abs(item.amount) / 4),
    distributionKey: item.distributionKey,
    settlementType: item.settlementType ?? defaultMode,
  }));
}

export function buildDefaultQuarterlyPaymentRows(
  year: number,
  quarterlyItems: CostLineItem[]
): QuarterlyPaymentRow[] {
  const dueDate = `${year}-02-15`;
  const sourceItems =
    Array.isArray(quarterlyItems) && quarterlyItems.length > 0
      ? quarterlyItems.filter((item) => item.amount > 0)
      : [];

  if (sourceItems.length === 0) {
    return [
      {
        id: `qp_${year}_1`,
        label: 'Haushaltgebühr',
        dueDate,
        amount: 0,
        distributionKey: 'kisi',
      },
    ];
  }

  return sourceItems.map((item, idx) => ({
    id: `qp_${item.id}_${idx + 1}`,
    label: item.label,
    dueDate,
    amount: round2(Math.abs(item.amount) / 4),
    distributionKey: item.distributionKey,
  }));
}

export function buildQ1ToQ4PaymentRows(
  year: number,
  label: string,
  annualAmount: number,
  distributionKey: DistributionKey
): QuarterlyPaymentRow[] {
  const quarterAmount = round2(Math.abs(annualAmount) / 4);
  const dates = buildQuarterDueDates(year);
  return dates.map((dueDate, idx) => ({
    id: `qp_q${idx + 1}_${year}`,
    label: `${label} (Q${idx + 1})`,
    dueDate,
    amount: quarterAmount,
    distributionKey,
  }));
}

export interface ComputedQuarterlyPaymentRow {
  payment: QuarterlyPaymentRow;
  shares: Record<string, number>;
}

export interface ComputedQuarterlyPaymentsTable {
  rows: ComputedQuarterlyPaymentRow[];
  totalAmount: number;
  apartmentTotals: Record<string, number>;
}

export function computeQuarterlyPaymentsTable(
  rows: QuarterlyPaymentRow[],
  apartments: Apartment[],
  personOverrides?: Record<string, number>
): ComputedQuarterlyPaymentsTable {
  const asCostItems: CostLineItem[] = rows.map((row) => ({
    id: row.id,
    label: row.label,
    amount: row.amount,
    distributionKey: row.distributionKey,
    receiptId: row.receiptId,
  }));

  const calc = computeCostTable(asCostItems, apartments, personOverrides);

  return {
    rows: rows.map((payment, idx) => ({
      payment,
      shares: calc.rows[idx]?.shares ?? {},
    })),
    totalAmount: calc.totalAmount,
    apartmentTotals: calc.apartmentTotals,
  };
}
