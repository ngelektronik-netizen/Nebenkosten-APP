import type { PresenceRecord } from '../types/app';

export const PRESENCE_TTL_MS = 180_000; // 3 minutes
export const PRESENCE_HEARTBEAT_MS = 60_000; // 60 seconds

/**
 * Extracts epoch milliseconds from a Firestore Timestamp, Date, number, or plain seconds object.
 */
export function getPresenceTimestampMs(lastSeenAt: unknown): number | null {
  if (!lastSeenAt) return null;
  if (typeof lastSeenAt === 'number' && Number.isFinite(lastSeenAt)) {
    return lastSeenAt;
  }
  if (lastSeenAt instanceof Date) {
    const ms = lastSeenAt.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof lastSeenAt === 'object') {
    const obj = lastSeenAt as { toMillis?: () => number; toDate?: () => Date; seconds?: number };
    if (typeof obj.toMillis === 'function') {
      const ms = obj.toMillis();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof obj.toDate === 'function') {
      const ms = obj.toDate().getTime();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds)) {
      return obj.seconds * 1000;
    }
  }
  return null;
}

/**
 * Returns true if the presence record marks the user online and was updated within ttlMs.
 */
export function isPresenceOnline(
  record: PresenceRecord,
  nowMs: number = Date.now(),
  ttlMs: number = PRESENCE_TTL_MS
): boolean {
  if (!record || record.online !== true) return false;
  const lastMs = getPresenceTimestampMs(record.lastSeenAt);
  if (lastMs === null) return false;
  const age = nowMs - lastMs;
  // Allow slight future clock skew (up to 60s) from serverTimestamp vs local clock
  return age >= -60_000 && age <= ttlMs;
}

/**
 * Returns deduplicated list of currently online users, sorted admins first then alphabetically.
 */
export function filterOnlineUsers(
  records: PresenceRecord[],
  nowMs: number = Date.now(),
  ttlMs: number = PRESENCE_TTL_MS
): PresenceRecord[] {
  const byUid = new Map<string, PresenceRecord>();
  for (const rec of records) {
    if (!rec?.uid) continue;
    if (!isPresenceOnline(rec, nowMs, ttlMs)) continue;
    const prev = byUid.get(rec.uid);
    if (!prev) {
      byUid.set(rec.uid, rec);
    } else {
      const prevMs = getPresenceTimestampMs(prev.lastSeenAt) ?? 0;
      const nextMs = getPresenceTimestampMs(rec.lastSeenAt) ?? 0;
      if (nextMs >= prevMs) {
        byUid.set(rec.uid, rec);
      }
    }
  }

  return Array.from(byUid.values()).sort((a, b) => {
    if (a.role !== b.role) {
      return a.role === 'admin' ? -1 : 1;
    }
    return (a.displayName || '').localeCompare(b.displayName || '', 'de');
  });
}

/**
 * Pure RGBA pixel filter transforming a camera photo of a document/invoice into a crisp,
 * high-contrast scanner-style page (white background, sharp dark ink) suitable for PDF archiving.
 */
export function applyDocumentScannerPixels(data: Uint8ClampedArray): void {
  const len = data.length;
  if (len === 0) return;

  // First pass: estimate 95th percentile luminance to normalize dim paper backgrounds to crisp white
  const hist = new Uint32Array(256);
  for (let i = 0; i < len; i += 4) {
    const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    hist[lum]++;
  }
  const totalPixels = len / 4;
  let cumulative = 0;
  let paperWhite = 235;
  for (let l = 0; l < 256; l++) {
    cumulative += hist[l];
    if (cumulative >= totalPixels * 0.88) {
      paperWhite = Math.max(150, l);
      break;
    }
  }
  let blackPoint = 25;
  cumulative = 0;
  for (let l = 0; l < 256; l++) {
    cumulative += hist[l];
    if (cumulative >= totalPixels * 0.04) {
      blackPoint = Math.min(paperWhite - 40, l);
      break;
    }
  }

  const span = Math.max(40, paperWhite - blackPoint);

  // Second pass: stretch levels, boost contrast slightly, lightly desaturate for clean scan look
  for (let i = 0; i < len; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;

    // Normalize paper white to 255 and dark ink toward 0
    let norm = (lum - blackPoint) / span;
    if (norm < 0) norm = 0;
    if (norm > 1) norm = 1;

    // S-curve contrast boost favoring bright clean paper
    const scannedLum =
      norm > 0.72
        ? 255 * Math.min(1, 0.82 + (norm - 0.72) * 0.72)
        : 255 * Math.pow(norm, 1.25);

    const safeLum = lum > 1 ? lum : 1;
    const ratio = scannedLum / safeLum;

    // Retain 28% of original color so stamps/signatures stay subtly legible while paper is pure white
    const satMix = 0.28;
    const cr = Math.min(255, Math.max(0, r * ratio));
    const cg = Math.min(255, Math.max(0, g * ratio));
    const cb = Math.min(255, Math.max(0, b * ratio));

    data[i] = Math.round(scannedLum * (1 - satMix) + cr * satMix);
    data[i + 1] = Math.round(scannedLum * (1 - satMix) + cg * satMix);
    data[i + 2] = Math.round(scannedLum * (1 - satMix) + cb * satMix);
  }
}
