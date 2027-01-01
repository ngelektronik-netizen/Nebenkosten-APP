import type {
  BuildingConfig,
  NebenkostenYearData,
  WasteCalendarYearData,
} from '../types/app';

export const DEFAULT_BUILDING_CONFIG: BuildingConfig = {
  address: 'Pastor-Löh-Str. 37',
  city: 'Burscheid',
  activeYear: Math.max(2026, new Date().getFullYear()),
  apartments: [
    {
      id: 'emre',
      name: 'Emre',
      sqm: 66.25,
      persons: 3,
      units: 1,
      accentColor: '#b45309',
    },
    {
      id: 'nihat',
      name: 'Nihat',
      sqm: 66.25,
      persons: 5,
      units: 1,
      accentColor: '#1d4ed8',
    },
    {
      id: 'mevlut',
      name: 'Mevlüt',
      sqm: 51.14,
      persons: 5,
      units: 1,
      accentColor: '#047857',
    },
  ],
  providers: [
    {
      id: 'twb',
      providerName: 'TWB',
      categoryLabel: 'Abwasser',
      bankName: 'Kreissparkasse',
      iban: 'DE89 3705 0299 0381 1161 76',
      kundennummer: '2000921506',
    },
    {
      id: 'belkaw',
      providerName: 'Belkaw',
      categoryLabel: 'Gas',
      bankName: 'Kreissparkasse',
      iban: 'DE58 3705 0299 0311 0000 90',
      kundennummer: '2001389877',
    },
    {
      id: 'stadtwerke',
      providerName: 'Stadtwerke',
      categoryLabel: 'Hauptwasser',
      bankName: 'Kreissparkasse',
      iban: 'DE37 3705 0299 0381 1033 38',
      kundennummer: '2000917262',
    },
  ],
};

export function createDefaultNebenkostenYear(year: number): NebenkostenYearData {
  return {
    year,
    monthlyItems: [
      {
        id: 'abwasser',
        label: 'Abwasser',
        amount: 174.0,
        distributionKey: 'daire',
      },
      {
        id: 'gas',
        label: 'Gas',
        amount: 974.0,
        distributionKey: 'm2',
      },
      {
        id: 'hauptwasser',
        label: 'Hauptwasser',
        amount: 100.0,
        distributionKey: 'kisi',
      },
    ],
    quarterlyItems: [
      {
        id: 'haushaltgebuehr',
        label: 'Haushaltgebühr',
        amount: 534.3,
        distributionKey: 'kisi',
      },
      {
        id: 'papiertonne',
        label: 'Papiertonne 240 L',
        amount: 0,
        distributionKey: 'daire',
      },
      {
        id: 'restmuell120',
        label: 'Restmüll 120 L',
        amount: 202.8,
        distributionKey: 'daire',
      },
      {
        id: 'restmuell240',
        label: 'Restmüll 240 L',
        amount: 405.6,
        distributionKey: 'daire',
      },
    ],
    settlementMode: 'guthaben',
    settlementPersonOverrides: {
      nihat: 5,
      mevlut: 4,
      emre: 4,
    },
    settlementItems: [
      {
        id: 's_abwasser',
        label: 'Abwasser',
        amount: 173.01,
        distributionKey: 'daire',
        settlementType: 'guthaben',
      },
      {
        id: 's_gas',
        label: 'Gas',
        amount: 5081.67,
        distributionKey: 'm2',
        settlementType: 'guthaben',
      },
      {
        id: 's_hauptwasser',
        label: 'Hauptwasser',
        amount: 213.15,
        distributionKey: 'kisi',
        settlementType: 'guthaben',
      },
    ],
    cellStyles: {
      'header:monthly': { bg: '#f8fafc', text: '#b91c1c' },
      'header:settlement': { bg: '#f8fafc', text: '#b91c1c' },
      'header:quarterly': { bg: '#ecfdf5', text: '#065f46' },
      'header:quartalzahl': { bg: '#14532d', text: '#ffffff' },
      'row:settlement:s_gas': { bg: '#fef08a', text: '#0f172a' },
    },
  };
}

export function createDefaultWasteAssignments(): Record<string, string> {
  const order = ['nihat', 'mevlut', 'emre'];
  const assignments: Record<string, string> = {};
  for (let m = 1; m <= 12; m++) {
    const key = String(m).padStart(2, '0');
    assignments[key] = order[(m - 1) % order.length];
  }
  return assignments;
}

export function createDefaultSnowAssignments(): Record<string, string> {
  const order = ['nihat', 'mevlut', 'emre'];
  const assignments: Record<string, string> = {};
  for (let w = 1; w <= 53; w++) {
    const key = String(w).padStart(2, '0');
    assignments[key] = order[(w - 1) % order.length];
  }
  return assignments;
}

export function createDefaultWasteCalendarYear(year: number): WasteCalendarYearData {
  return {
    year,
    monthlyAssignments: createDefaultWasteAssignments(),
    snowWeeklyAssignments: createDefaultSnowAssignments(),
    snowColor: '#0284c7',
    cellStyles: {},
    customHolidays: [],
    sourceLabel: 'Stadt Burscheid / BAV',
  };
}
