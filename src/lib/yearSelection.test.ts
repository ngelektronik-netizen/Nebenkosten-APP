import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getCurrentCalendarYear,
  getDefaultYears,
  parseStoredYear,
  resolveFallbackSelectedYear,
  resolveInitialActiveTab,
  resolveInitialSelectedYear,
} from './yearSelection.ts';

test('getCurrentCalendarYear returns current year (2027+) instead of hardcoded 2026', () => {
  assert.equal(getCurrentCalendarYear(new Date('2027-01-01T12:00:00Z')), 2027);
  assert.equal(getCurrentCalendarYear(new Date('2028-06-15T12:00:00Z')), 2028);
  assert.equal(getCurrentCalendarYear(new Date('2024-03-10T12:00:00Z')), 2026);
});

test('getDefaultYears always includes current calendar year', () => {
  assert.deepEqual(getDefaultYears(new Date('2027-01-01T00:00:00Z')), [
    2024, 2025, 2026, 2027,
  ]);
  assert.deepEqual(getDefaultYears(new Date('2028-02-01T00:00:00Z')), [
    2024, 2025, 2026, 2027, 2028,
  ]);
});

test('parseStoredYear validates strict 4-digit year range', () => {
  assert.equal(parseStoredYear('2027'), 2027);
  assert.equal(parseStoredYear(' 2025 '), 2025);
  assert.equal(parseStoredYear(''), null);
  assert.equal(parseStoredYear('abc'), null);
  assert.equal(parseStoredYear('1999'), null);
  assert.equal(parseStoredYear('2101'), null);
  assert.equal(parseStoredYear('2027x'), null);
});

test('resolveInitialSelectedYear prefers stored year and otherwise uses current calendar year', () => {
  const jan2027 = new Date('2027-01-01T10:00:00Z');
  assert.equal(resolveInitialSelectedYear(null, jan2027), 2027);
  assert.equal(resolveInitialSelectedYear('invalid', jan2027), 2027);
  assert.equal(resolveInitialSelectedYear('2026', jan2027), 2026);
  assert.equal(resolveInitialSelectedYear('2028', jan2027), 2028);
});

test('resolveFallbackSelectedYear preserves valid year and prefers current calendar year when missing', () => {
  const jan2027 = new Date('2027-01-01T10:00:00Z');
  assert.equal(resolveFallbackSelectedYear(2027, [2024, 2025, 2026, 2027], jan2027), 2027);
  assert.equal(resolveFallbackSelectedYear(2025, [2024, 2025, 2026, 2027], jan2027), 2025);
  assert.equal(resolveFallbackSelectedYear(2023, [2024, 2025, 2026, 2027, 2028], jan2027), 2027);
  assert.equal(resolveFallbackSelectedYear(2027, [2024, 2025, 2026], jan2027), 2026);
  assert.equal(resolveFallbackSelectedYear(2027, [], jan2027), 2027);
});

test('resolveInitialActiveTab restores valid saved tab or falls back', () => {
  const tabs = ['nebenkosten', 'waste', 'kasse', 'archiv', 'info', 'members'] as const;
  assert.equal(resolveInitialActiveTab('waste', tabs, 'nebenkosten'), 'waste');
  assert.equal(resolveInitialActiveTab('archiv', tabs, 'nebenkosten'), 'archiv');
  assert.equal(resolveInitialActiveTab('unknown', tabs, 'nebenkosten'), 'nebenkosten');
  assert.equal(resolveInitialActiveTab(null, tabs, 'nebenkosten'), 'nebenkosten');
});
