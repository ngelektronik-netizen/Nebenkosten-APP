import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Apartment, NebenkostenYearData } from '../types/app';
import {
  computeCostTable,
  extractPersonCountsMap,
  moveApartmentOrder,
  resolveYearApartments,
} from './calculations';
import { buildYearlyStatistics } from './nebenkostenStats';

const baseApartments: Apartment[] = [
  { id: 'nihat', name: 'Nihat', sqm: 66.25, persons: 5, units: 1, accentColor: '#1d4ed8' },
  { id: 'mevlut', name: 'Mevlüt', sqm: 51.14, persons: 5, units: 1, accentColor: '#047857' },
  { id: 'emre', name: 'Emre', sqm: 66.25, persons: 3, units: 1, accentColor: '#b45309' },
];

describe('per-year person counts', () => {
  it('falls back to base apartment persons when yearData.personCounts is absent', () => {
    const resolved = resolveYearApartments(baseApartments, null);
    assert.deepEqual(
      resolved.map((a) => a.persons),
      [5, 5, 3]
    );
  });

  it('overrides only the specified year apartments without mutating base apartments', () => {
    const year2026 = resolveYearApartments(baseApartments, {
      personCounts: { nihat: 4, mevlut: 4, emre: 2 },
    });
    const year2027 = resolveYearApartments(baseApartments, {
      personCounts: { nihat: 5, mevlut: 3, emre: 4 },
    });

    assert.deepEqual(baseApartments.map((a) => a.persons), [5, 5, 3]);
    assert.deepEqual(year2026.map((a) => a.persons), [4, 4, 2]);
    assert.deepEqual(year2027.map((a) => a.persons), [5, 3, 4]);

    const waterItems = [
      { id: 'w', label: 'Hauptwasser', amount: 100, distributionKey: 'kisi' as const },
    ];
    const calc2026 = computeCostTable(waterItems, year2026);
    const calc2027 = computeCostTable(waterItems, year2027);

    assert.equal(calc2026.apartmentTotals.nihat, 40);
    assert.equal(calc2026.apartmentTotals.emre, 20);
    assert.equal(calc2027.apartmentTotals.mevlut, 25);
    assert.equal(calc2027.apartmentTotals.emre, 33.33);
  });

  it('extractPersonCountsMap clamps negatives and ignores invalid overrides', () => {
    const resolved = resolveYearApartments(baseApartments, {
      personCounts: { nihat: -2, mevlut: NaN, emre: 4 },
    });
    assert.deepEqual(resolved.map((a) => a.persons), [5, 5, 4]);
    assert.deepEqual(extractPersonCountsMap(resolved), {
      nihat: 5,
      mevlut: 5,
      emre: 4,
    });
  });

  it('buildYearlyStatistics uses each year own personCounts for per_person scaling', () => {
    const makeYear = (year: number, personCounts: Record<string, number>): NebenkostenYearData => ({
      year,
      monthlyItems: [{ id: 'w', label: 'Hauptwasser', amount: 100, distributionKey: 'kisi' }],
      quarterlyItems: [],
      settlementMode: 'guthaben',
      personCounts,
      settlementPersonOverrides: {},
      settlementItems: [],
      cellStyles: {},
    });

    const stats = buildYearlyStatistics({
      yearsData: [
        makeYear(2025, { nihat: 4, mevlut: 4, emre: 2 }), // total 10 -> 1200/10 = 120
        makeYear(2026, { nihat: 4, mevlut: 4, emre: 4 }), // total 12 -> 1200/12 = 100
      ],
      apartments: baseApartments,
      archivDocs: [],
      unit: 'eur',
      basis: 'per_person',
      activeUtilities: ['hauptwasser'],
    });

    assert.equal(stats[0].values.hauptwasser, 120);
    assert.equal(stats[1].values.hauptwasser, 100);
    assert.equal(stats[1].deltas.hauptwasser, -20);
  });

  it('reorders apartments safely to Wohnung 1: Emre, 2: Nihat, 3: Mevlüt', () => {
    const movedEmreFirst = moveApartmentOrder(baseApartments, 2, 0);
    assert.deepEqual(
      movedEmreFirst.map((a) => a.id),
      ['emre', 'nihat', 'mevlut']
    );
    // Out of bounds returns unchanged copy
    const unchanged = moveApartmentOrder(movedEmreFirst, 0, -1);
    assert.deepEqual(
      unchanged.map((a) => a.id),
      ['emre', 'nihat', 'mevlut']
    );
  });
});
