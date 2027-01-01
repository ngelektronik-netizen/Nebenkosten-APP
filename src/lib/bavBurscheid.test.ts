import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  convertBavTermineToDates,
  mapBavFractionToWaste,
  matchBavStreet,
  normalizeStreetName,
} from './bavBurscheid';

describe('bavBurscheid helpers', () => {
  it('normalizes German street names with house numbers and umlauts', () => {
    assert.equal(normalizeStreetName('Pastor-Löh-Str. 37'), 'pastorloehstr');
    assert.equal(normalizeStreetName('Pastor-Löh-Straße'), 'pastorloehstr');
    assert.equal(
      normalizeStreetName('Pastor-Löh-Str. 37, 51399 Burscheid'),
      'pastorloehstr'
    );
  });

  it('matches Pastor-Löh-Str. 37 to official BAV Pastor-Löh-Straße entry', () => {
    const streets = [
      { id: 3235798, name: 'Löh' },
      { id: 3235822, name: 'Pastor-Löh-Straße', plz: '51399' },
      { id: 3235823, name: 'Pastor-Wilhelm-Bruns-Weg' },
    ];
    const matched = matchBavStreet(streets, 'Pastor-Löh-Str. 37');
    assert.equal(matched?.id, 3235822);
    assert.equal(matched?.name, 'Pastor-Löh-Straße');
  });

  it('maps BAV waste fractions to app WasteType accurately', () => {
    assert.deepEqual(mapBavFractionToWaste('Restmülltonne'), { type: 'restmuell' });
    assert.deepEqual(mapBavFractionToWaste('Biotonne'), { type: 'biotonne' });
    assert.deepEqual(mapBavFractionToWaste('Papiertonne'), { type: 'papiertonne' });
    assert.deepEqual(mapBavFractionToWaste('Gelber Sack / Tonne'), {
      type: 'gelber_sack',
    });
    assert.deepEqual(mapBavFractionToWaste('Schadstoffmobil'), {
      type: 'schadstoff',
      customLabel: 'Schadstoff',
    });
    assert.deepEqual(mapBavFractionToWaste('Weihnachtsbaum'), {
      type: 'biotonne',
      customLabel: 'Weihnachtsbaum',
    });
    assert.equal(mapBavFractionToWaste('Aktion saubere Stadt'), null);
  });

  it('filters, deduplicates, and sorts official termine by year', () => {
    const fraktionen = [
      { id: 0, name: 'Restmülltonne' },
      { id: 8, name: 'Papiertonne' },
      { id: 12, name: 'Weihnachtsbaum' },
      { id: 15, name: 'Biotonne' },
    ];
    const termine = [
      { id: 1, datum: '2026-01-10', jahr: 2026, bezirk: { fraktionId: 12 } },
      { id: 2, datum: '2027-01-08', jahr: 2027, bezirk: { fraktionId: 15 } },
      { id: 3, datum: '2027-01-08', jahr: 2027, bezirk: { fraktionId: 15 } }, // duplicate
      { id: 4, datum: '2027-01-02', jahr: 2027, bezirk: { fraktionId: 0 } },
      { id: 5, datum: '2027-01-09', jahr: 2027, bezirk: { fraktionId: 12 } },
    ];
    const res = convertBavTermineToDates(termine, fraktionen, 2027);
    assert.deepEqual(res.availableYears, [2026, 2027]);
    assert.equal(res.dates.length, 3);
    assert.equal(res.dates[0].date, '2027-01-02');
    assert.equal(res.dates[0].type, 'restmuell');
    assert.equal(res.dates[1].date, '2027-01-08');
    assert.equal(res.dates[1].type, 'biotonne');
    assert.equal(res.dates[2].date, '2027-01-09');
    assert.equal(res.dates[2].label, 'Weihnachtsbaum');
  });

  it('includes all 87 verified 2027 Bezirk 10 PDF dates with key holidays and Schadstoffmobil', async () => {
    const { BAV_BURSCHEID_2027_BEZIRK_10 } = await import('./bavBurscheidOfficial2027');
    assert.equal(BAV_BURSCHEID_2027_BEZIRK_10.length, 87);
    assert.ok(BAV_BURSCHEID_2027_BEZIRK_10.some((d) => d.date === '2027-01-02' && d.type === 'restmuell'));
    assert.ok(BAV_BURSCHEID_2027_BEZIRK_10.some((d) => d.date === '2027-01-09' && d.label === 'Weihnachtsbaum'));
    const schadstoffDates = BAV_BURSCHEID_2027_BEZIRK_10
      .filter((d) => d.type === 'schadstoff')
      .map((d) => d.date);
    assert.deepEqual(schadstoffDates, [
      '2027-02-27',
      '2027-04-17',
      '2027-06-19',
      '2027-08-21',
      '2027-10-16',
      '2027-12-18',
    ]);
    assert.ok(BAV_BURSCHEID_2027_BEZIRK_10.some((d) => d.date === '2027-12-31' && d.type === 'gelber_sack'));
  });
});
