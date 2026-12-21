import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDocumentScannerPixels,
  filterOnlineUsers,
  getPresenceTimestampMs,
  isPresenceOnline,
  PRESENCE_TTL_MS,
} from './presence.ts';
import type { PresenceRecord } from '../types/app.ts';

test('getPresenceTimestampMs supports number, Date, seconds, and toMillis', () => {
  assert.equal(getPresenceTimestampMs(null), null);
  assert.equal(getPresenceTimestampMs(12345), 12345);
  const d = new Date('2026-01-01T12:00:00Z');
  assert.equal(getPresenceTimestampMs(d), d.getTime());
  assert.equal(getPresenceTimestampMs({ seconds: 100 }), 100_000);
  assert.equal(getPresenceTimestampMs({ toMillis: () => 555 }), 555);
  assert.equal(getPresenceTimestampMs({ toDate: () => d }), d.getTime());
});

test('isPresenceOnline checks online flag and TTL window', () => {
  const now = 1_000_000;
  const fresh: PresenceRecord = {
    uid: 'u1',
    displayName: 'Emre',
    apartmentId: 'apt-1',
    role: 'member',
    online: true,
    lastSeenAt: now - 30_000,
  };
  assert.equal(isPresenceOnline(fresh, now), true);

  const stale: PresenceRecord = { ...fresh, lastSeenAt: now - PRESENCE_TTL_MS - 1 };
  assert.equal(isPresenceOnline(stale, now), false);

  const offline: PresenceRecord = { ...fresh, online: false };
  assert.equal(isPresenceOnline(offline, now), false);

  const missingTs: PresenceRecord = { ...fresh, lastSeenAt: null };
  assert.equal(isPresenceOnline(missingTs, now), false);

  // Small future clock skew from serverTimestamp is tolerated
  const slightFuture: PresenceRecord = { ...fresh, lastSeenAt: now + 15_000 };
  assert.equal(isPresenceOnline(slightFuture, now), true);
});

test('filterOnlineUsers deduplicates by uid and sorts admins first then name', () => {
  const now = 1_000_000;
  const records: PresenceRecord[] = [
    { uid: 'm2', displayName: 'Mevlüt', apartmentId: 'apt-3', role: 'member', online: true, lastSeenAt: now - 10_000 },
    { uid: 'm1', displayName: 'Emre', apartmentId: 'apt-1', role: 'member', online: true, lastSeenAt: now - 5_000 },
    { uid: 'm1', displayName: 'Emre Alt', apartmentId: 'apt-1', role: 'member', online: true, lastSeenAt: now - 1_000 },
    { uid: 'a1', displayName: 'Nihat', apartmentId: 'apt-2', role: 'admin', online: true, lastSeenAt: now - 20_000 },
    { uid: 'stale', displayName: 'Old', apartmentId: 'apt-2', role: 'member', online: true, lastSeenAt: now - 500_000 },
  ];

  const online = filterOnlineUsers(records, now);
  assert.equal(online.length, 3);
  assert.equal(online[0].uid, 'a1');
  assert.equal(online[1].uid, 'm1');
  assert.equal(online[1].displayName, 'Emre Alt');
  assert.equal(online[2].uid, 'm2');
});

test('applyDocumentScannerPixels brightens dim paper and preserves dark text contrast', () => {
  // Create 10 pixels: 8 light gray paper (200,198,195), 2 dark ink (30,30,30)
  const buf = new Uint8ClampedArray(10 * 4);
  for (let i = 0; i < 8; i++) {
    buf[i * 4] = 200;
    buf[i * 4 + 1] = 198;
    buf[i * 4 + 2] = 195;
    buf[i * 4 + 3] = 255;
  }
  for (let i = 8; i < 10; i++) {
    buf[i * 4] = 30;
    buf[i * 4 + 1] = 30;
    buf[i * 4 + 2] = 30;
    buf[i * 4 + 3] = 255;
  }

  applyDocumentScannerPixels(buf);
  // Paper should become much brighter (near white)
  assert.ok(buf[0] >= 245, `expected paper R >= 245, got ${buf[0]}`);
  // Ink should remain dark
  assert.ok(buf[8 * 4] <= 25, `expected ink R <= 25, got ${buf[8 * 4]}`);
  // Alpha untouched
  assert.equal(buf[3], 255);
});
