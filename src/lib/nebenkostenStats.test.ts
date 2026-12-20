import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildYearlyStatistics,
  classifyUtilityLabel,
  deriveConsumptionFromMeterPhotos,
  getMeterReadingSummary,
} from './nebenkostenStats';
import type { Apartment, ArchivDoc, NebenkostenYearData } from '../types/app';

const APARTMENTS: Apartment[] = [
  { id: 'apt1', name: 'Nihat', sqm: 100, persons: 4, units: 1, accentColor: '#2563eb' },
  { id: 'apt2', name: 'Mevlüt', sqm: 100, persons: 4, units: 1, accentColor: '#059669' },
];

function makeYear(
  year: number,
  gasMonthly: number,
  abwasserMonthly: number,
  wasserMonthly: number,
  consumptionMetrics?: NebenkostenYearData['consumptionMetrics']
): NebenkostenYearData {
  return {
    year,
    monthlyItems: [
      { id: 'g', label: 'Gas (Belkaw)', amount: gasMonthly, distributionKey: 'm2' },
      { id: 'a', label: 'Abwasser', amount: abwasserMonthly, distributionKey: 'kisi' },
      { id: 'w', label: 'Hauptwasser', amount: wasserMonthly, distributionKey: 'kisi' },
    ],
    quarterlyItems: [],
    settlementMode: 'guthaben',
    settlementPersonOverrides: {},
    settlementItems: [],
    consumptionMetrics,
    cellStyles: {},
  };
}

function makeMeterDoc(
  id: string,
  source: 'meter_gas' | 'meter_wasser' | 'meter_strom',
  year: number,
  date: string,
  meterValue: number,
  meterUnit: 'kWh' | 'm3'
): ArchivDoc {
  return {
    id,
    archiveNumber: `ARCH-${year}-0001`,
    seq: 1,
    year,
    source,
    refId: id,
    label: id,
    date,
    meterValue,
    meterUnit,
    imageDataUrl: 'data:image/jpeg;base64,aaaa',
    mimeType: 'image/jpeg',
    fileName: `${id}.pdf`,
    createdBy: 'admin1',
  };
}

test('classifyUtilityLabel maps German and Turkish utility names accurately', () => {
  assert.equal(classifyUtilityLabel('Abwasser Stadt Burscheid'), 'abwasser');
  assert.equal(classifyUtilityLabel('Hauptwasser'), 'hauptwasser');
  assert.equal(classifyUtilityLabel('Frischwasser'), 'hauptwasser');
  assert.equal(classifyUtilityLabel('Gas Abschlag Belkaw'), 'gas');
  assert.equal(classifyUtilityLabel('Treppenhaus Strom'), 'strom');
  assert.equal(classifyUtilityLabel('Müllgebühr Restmüll 120L'), null);
});

test('buildYearlyStatistics calculates annual Euro totals and YoY deltas', () => {
  const rows = buildYearlyStatistics({
    yearsData: [makeYear(2025, 200, 100, 50), makeYear(2026, 250, 110, 50)],
    apartments: APARTMENTS,
    archivDocs: [],
    unit: 'eur',
    basis: 'total',
    activeUtilities: ['gas', 'abwasser', 'hauptwasser'],
  });

  assert.equal(rows.length, 2);
  assert.equal(rows[0].values.gas, 2400);
  assert.equal(rows[1].values.gas, 3000);
  assert.equal(rows[1].deltas.gas, 600);
  assert.equal(rows[1].deltaPcts.gas, 25);
  assert.equal(rows[1].totalSelected, 4920);
  assert.equal(rows[0].totalSelected, 4200);
  assert.equal(rows[1].totalDelta, 720);
});

test('buildYearlyStatistics scales correctly per apartment, per person, and per sqm', () => {
  const yr = makeYear(2026, 100, 40, 20); // annual: gas=1200, abw=480, w=240
  const perUnit = buildYearlyStatistics({
    yearsData: [yr],
    apartments: APARTMENTS,
    archivDocs: [],
    unit: 'eur',
    basis: 'per_unit',
    activeUtilities: ['gas', 'abwasser', 'hauptwasser'],
  });
  assert.equal(perUnit[0].values.gas, 600);

  const perPerson = buildYearlyStatistics({
    yearsData: [yr],
    apartments: APARTMENTS,
    archivDocs: [],
    unit: 'eur',
    basis: 'per_person',
    activeUtilities: ['gas', 'abwasser', 'hauptwasser'],
  });
  assert.equal(perPerson[0].values.gas, 150);

  const perSqm = buildYearlyStatistics({
    yearsData: [yr],
    apartments: APARTMENTS,
    archivDocs: [],
    unit: 'eur',
    basis: 'per_sqm',
    activeUtilities: ['gas', 'abwasser', 'hauptwasser'],
  });
  assert.equal(perSqm[0].values.gas, 6);
});

test('deriveConsumptionFromMeterPhotos computes deltas between consecutive years', () => {
  const docs = [
    makeMeterDoc('g1', 'meter_gas', 2025, '2025-12-31', 10000, 'kWh'),
    makeMeterDoc('g2', 'meter_gas', 2026, '2026-12-20', 22500, 'kWh'),
    makeMeterDoc('w1', 'meter_wasser', 2025, '2025-12-31', 500, 'm3'),
    makeMeterDoc('w2', 'meter_wasser', 2026, '2026-12-20', 640, 'm3'),
  ];

  const derived = deriveConsumptionFromMeterPhotos(docs, 2026);
  assert.equal(derived.gasKwh, 12500);
  assert.equal(derived.wasserM3, 140);
  assert.equal(derived.abwasserM3, 140);

  const summary = getMeterReadingSummary(docs, 'meter_wasser', 2026);
  assert.equal(summary.latest?.id, 'w2');
  assert.equal(summary.previousYearLatest?.id, 'w1');
  assert.equal(summary.deltaFromPrevious, 140);

  const m3Rows = buildYearlyStatistics({
    yearsData: [makeYear(2026, 100, 50, 40)],
    apartments: APARTMENTS,
    archivDocs: docs,
    unit: 'm3',
    basis: 'per_person',
    activeUtilities: ['hauptwasser', 'abwasser'],
  });
  assert.equal(m3Rows[0].values.hauptwasser, 17.5);
  assert.equal(m3Rows[0].values.abwasser, 17.5);
});
