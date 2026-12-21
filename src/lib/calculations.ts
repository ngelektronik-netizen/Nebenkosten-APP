import type {
  Apartment,
  CostLineItem,
  DistributionKey,
  NebenkostenYearData,
  SettlementMode,
} from '../types/app';

export function resolveYearApartments(
  apartments: Apartment[],
  yearData?: Pick<NebenkostenYearData, 'personCounts'> | null
): Apartment[] {
  const overrides = yearData?.personCounts;
  if (!overrides) return apartments;
  return apartments.map((apt) => {
    const val = overrides[apt.id];
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      return { ...apt, persons: val };
    }
    return apt;
  });
}

export function extractPersonCountsMap(apartments: Apartment[]): Record<string, number> {
  const map: Record<string, number> = {};
  for (const apt of apartments) {
    map[apt.id] = Math.max(0, Math.round(apt.persons || 0));
  }
  return map;
}

export function moveApartmentOrder(
  apartments: Apartment[],
  fromIndex: number,
  toIndex: number
): Apartment[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= apartments.length ||
    toIndex >= apartments.length ||
    fromIndex === toIndex
  ) {
    return apartments;
  }
  const next = [...apartments];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function formatEur(value: number): string {
  return new Intl.NumberFormat('de-DE', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatSignedEur(value: number): string {
  const abs = Math.abs(value);
  const formatted = formatEur(abs);
  if (value > 0.004) return `+${formatted}`;
  if (value < -0.004) return `−${formatted}`;
  return formatted;
}

export function formatNumber(value: number, decimals = 2): string {
  return new Intl.NumberFormat('de-DE', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function getDistributionLabel(
  key: DistributionKey,
  lang: 'tr' | 'de' = 'tr'
): string {
  if (lang === 'de') {
    switch (key) {
      case 'daire':
        return 'Pro Wohnung';
      case 'm2':
        return 'Nach m²';
      case 'kisi':
        return 'Nach Personen';
    }
  }
  switch (key) {
    case 'daire':
      return 'Daire Başı';
    case 'm2':
      return 'Metrekare (m²)';
    case 'kisi':
      return 'Kişi Sayısı';
  }
}

export function distributeAmount(
  amount: number,
  key: DistributionKey,
  apartments: Apartment[],
  personOverrides?: Record<string, number>
): Record<string, number> {
  const shares: Record<string, number> = {};
  if (apartments.length === 0) return shares;

  const weights = apartments.map((apt) => {
    if (key === 'm2') return Math.max(0, apt.sqm);
    if (key === 'kisi') {
      const p = personOverrides?.[apt.id] ?? apt.persons;
      return Math.max(0, p);
    }
    return Math.max(0, apt.units || 1);
  });

  const totalWeight = weights.reduce((acc, w) => acc + w, 0);

  if (totalWeight <= 0) {
    const equal = amount / apartments.length;
    apartments.forEach((apt) => {
      shares[apt.id] = Math.round(equal * 100) / 100;
    });
    return shares;
  }

  apartments.forEach((apt, idx) => {
    const raw = (amount * weights[idx]) / totalWeight;
    shares[apt.id] = Math.round(raw * 100) / 100;
  });

  return shares;
}

export interface ComputedTableRow {
  item: CostLineItem;
  shares: Record<string, number>;
  annualTotal: number;
  settlementType?: SettlementMode;
  signedAmount: number;
}

export interface ComputeCostTableOptions {
  signedSettlement?: boolean;
  defaultSettlementMode?: SettlementMode;
}

export function computeCostTable(
  items: CostLineItem[],
  apartments: Apartment[],
  personOverrides?: Record<string, number>,
  options?: ComputeCostTableOptions
) {
  const isSigned = Boolean(options?.signedSettlement);
  const fallbackMode: SettlementMode = options?.defaultSettlementMode ?? 'guthaben';

  const rows: ComputedTableRow[] = items.map((item) => {
    const rowType: SettlementMode | undefined = isSigned
      ? item.settlementType ?? fallbackMode
      : undefined;
    const sign = isSigned ? (rowType === 'nachzahlung' ? -1 : 1) : 1;
    const effectiveAmount = Math.abs(item.amount) * sign;
    const rawAmount = isSigned ? effectiveAmount : item.amount;

    return {
      item,
      settlementType: rowType,
      signedAmount: Math.round(rawAmount * 100) / 100,
      shares: distributeAmount(
        rawAmount,
        item.distributionKey,
        apartments,
        personOverrides
      ),
      annualTotal: Math.round(rawAmount * 12 * 100) / 100,
    };
  });

  const totalAmount =
    Math.round(rows.reduce((sum, r) => sum + r.signedAmount, 0) * 100) / 100;

  const apartmentTotals: Record<string, number> = {};
  apartments.forEach((apt) => {
    const sum = rows.reduce((acc, r) => acc + (r.shares[apt.id] ?? 0), 0);
    apartmentTotals[apt.id] = Math.round(sum * 100) / 100;
  });

  const totalAnnual =
    Math.round(rows.reduce((sum, r) => sum + r.annualTotal, 0) * 100) / 100;

  return {
    rows,
    totalAmount,
    apartmentTotals,
    totalAnnual,
  };
}
