import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SECTION_ORDER,
  buildDefaultQuarterlyPaymentRows,
  buildDefaultQuarterlySettlementItems,
  buildQ1ToQ4PaymentRows,
  computeAufteilungInfo,
  computeQuarterlyAufteilungTable,
  computeQuarterlyPaymentsTable,
  formatDatumBis,
  getSummaryDueDate,
  moveSectionInOrder,
  normalizeSectionOrder,
} from './nebenkostenLayout.ts';
import type { Apartment, CostLineItem } from '../types/app.ts';

const apartments: Apartment[] = [
  { id: 'nihat', name: 'Nihat', sqm: 66.25, persons: 5, units: 1, accentColor: '#1d4ed8' },
  { id: 'mevlut', name: 'Mevlüt', sqm: 51.14, persons: 5, units: 1, accentColor: '#047857' },
  { id: 'emre', name: 'Emre', sqm: 66.25, persons: 3, units: 1, accentColor: '#b45309' },
];

const quarterlyItems: CostLineItem[] = [
  { id: 'haushaltgebuehr', label: 'Haushaltgebühr', amount: 534.3, distributionKey: 'kisi' },
  { id: 'papiertonne', label: 'Papiertonne 240 L', amount: 0, distributionKey: 'daire' },
  { id: 'restmuell120', label: 'Restmüll 120 L', amount: 202.8, distributionKey: 'daire' },
];

describe('nebenkostenLayout helpers', () => {
  it('normalizes missing, duplicate, legacy quartalzahl, and unknown section ids', () => {
    const normalized = normalizeSectionOrder([
      'quartalzahl',
      'invalid_section',
      'quarterlySettlement',
      'quarterlySettlement',
      'monthly',
    ]);
    assert.deepEqual(normalized, [
      'quarterlySettlement',
      'monthly',
      'apartments',
      'quarterly',
      'settlement',
    ]);
    assert.deepEqual(DEFAULT_SECTION_ORDER, [
      'apartments',
      'monthly',
      'quarterly',
      'settlement',
      'quarterlySettlement',
    ]);
    assert.deepEqual(normalizeSectionOrder(undefined), DEFAULT_SECTION_ORDER);
  });

  it('moves sections up and down safely with boundary clamping', () => {
    const movedUp = moveSectionInOrder(DEFAULT_SECTION_ORDER, 'monthly', 'up');
    assert.equal(movedUp[0], 'monthly');
    assert.equal(movedUp[1], 'apartments');

    const clampedTop = moveSectionInOrder(DEFAULT_SECTION_ORDER, 'apartments', 'up');
    assert.deepEqual(clampedTop, DEFAULT_SECTION_ORDER);

    const clampedBottom = moveSectionInOrder(DEFAULT_SECTION_ORDER, 'quarterlySettlement', 'down');
    assert.deepEqual(clampedBottom, DEFAULT_SECTION_ORDER);
  });

  it('computes Aufteilung € default (÷ 4), custom override, and per-unit rates', () => {
    const autoKisi = computeAufteilungInfo(quarterlyItems[0], apartments, { lang: 'de' });
    assert.equal(autoKisi.value, 133.58);
    assert.equal(autoKisi.isCustom, false);
    assert.equal(autoKisi.unitLabel, '€/Pers.');
    assert.equal(autoKisi.perUnit, 10.28);

    const autoDaire = computeAufteilungInfo(quarterlyItems[2], apartments, { lang: 'tr' });
    assert.equal(autoDaire.value, 50.7);
    assert.equal(autoDaire.unitLabel, '€/Daire');
    assert.equal(autoDaire.perUnit, 16.9);

    const customSigned = computeAufteilungInfo(
      {
        id: 'qs_1',
        label: 'Haushaltgebühr',
        amount: 200,
        distributionKey: 'm2',
        aufteilungAmount: -75.5,
      },
      apartments,
      { signedAmount: -200, lang: 'de' }
    );
    assert.equal(customSigned.value, -75.5);
    assert.equal(customSigned.isCustom, true);
    assert.equal(customSigned.unitLabel, '€/m²');
    assert.equal(customSigned.perUnit, 0.41);
  });

  it('distributes 3-Monate apartment shares from Aufteilung € and picks earliest due date', () => {
    const items: CostLineItem[] = [
      { id: 'hg', label: 'Haushaltgebühr', amount: 534.3, distributionKey: 'kisi', dueDate: '2026-02-12' },
      { id: 'pt', label: 'Papiertonne 240 L', amount: 0, distributionKey: 'daire' },
      { id: 'rm120', label: 'Restmüll 120 L', amount: 202.8, distributionKey: 'daire', dueDate: '2026-05-15' },
      { id: 'rm240', label: 'Restmüll 240 L', amount: 405.6, distributionKey: 'daire', dueDate: '2026-02-12' },
    ];
    const calc = computeQuarterlyAufteilungTable(items, apartments, { lang: 'de' });
    assert.equal(calc.totalAufteilung, 285.68);
    assert.equal(calc.apartmentTotals.nihat, 102.08);
    assert.equal(calc.apartmentTotals.mevlut, 102.08);
    assert.equal(calc.apartmentTotals.emre, 81.53);
    assert.equal(calc.byItemId.hg.shares.nihat, 51.38);
    assert.equal(calc.byItemId.hg.shares.emre, 30.83);
    assert.equal(getSummaryDueDate(items), '2026-02-12');
    assert.equal(getSummaryDueDate(quarterlyItems), '');
  });

  it('formats YYYY-MM-DD dates as DD.MM.YYYY', () => {
    assert.equal(formatDatumBis('2026-05-15'), '15.05.2026');
    assert.equal(formatDatumBis(''), '—');
    assert.equal(formatDatumBis('15.05.2026'), '15.05.2026');
  });

  it('builds default quarterly settlement items preserving distribution keys', () => {
    const items = buildDefaultQuarterlySettlementItems(quarterlyItems, 'nachzahlung');
    assert.equal(items.length, 3);
    assert.equal(items[0].label, 'Haushaltgebühr');
    assert.equal(items[0].distributionKey, 'kisi');
    assert.equal(items[0].amount, 133.58);
    assert.equal(items[0].settlementType, 'nachzahlung');
  });

  it('builds default quarterly payment rows skipping zero amounts and computes shares', () => {
    const rows = buildDefaultQuarterlyPaymentRows(2026, quarterlyItems);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].label, 'Haushaltgebühr');
    assert.equal(rows[0].dueDate, '2026-02-15');
    assert.equal(rows[0].amount, 133.58);
    assert.equal(rows[1].label, 'Restmüll 120 L');
    assert.equal(rows[1].amount, 50.7);

    const table = computeQuarterlyPaymentsTable(rows, apartments);
    assert.equal(table.totalAmount, 184.28);
    // Haushaltgebühr (133.58, kisi: 5/13 for Nihat, 5/13 Mevlüt, 3/13 Emre) + Restmüll (50.70 / 3 = 16.90 each)
    assert.equal(table.rows[0].shares.nihat, 51.38);
    assert.equal(table.rows[0].shares.emre, 30.83);
    assert.equal(table.rows[1].shares.nihat, 16.9);
    assert.equal(table.apartmentTotals.nihat, 68.28);
    assert.equal(table.apartmentTotals.mevlut, 68.28);
    assert.equal(table.apartmentTotals.emre, 47.73);
  });

  it('builds Q1-Q4 installment rows with standard quarterly due dates', () => {
    const rows = buildQ1ToQ4PaymentRows(2027, 'Haushaltgebühr', 400, 'kisi');
    assert.equal(rows.length, 4);
    assert.deepEqual(
      rows.map((r) => r.dueDate),
      ['2027-02-15', '2027-05-15', '2027-08-15', '2027-11-15']
    );
    assert.ok(rows.every((r) => r.amount === 100 && r.distributionKey === 'kisi'));
  });
});
