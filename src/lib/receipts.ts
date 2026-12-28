import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { db, OperationType, handleFirestoreError } from './firebase';
import { createArchivEntryFromDataUrl } from './archiv';
import { applyDocumentScannerPixels } from './presence';
import type { ReceiptDoc } from '../types/app';

const MAX_DIMENSION = 1280;
const MAX_DATA_URL_LENGTH = 700000; // comfortably under 750k rule & 1MB Firestore limit

export type CaptureScanMode = 'document' | 'photo';

const receiptCache = new Map<string, ReceiptDoc>();

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Bild konnte nicht geladen werden.'));
    img.src = src;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Datei konnte nicht gelesen werden.'));
    reader.readAsDataURL(file);
  });
}

const IMAGE_EXTENSION_RE = /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i;

export function isSupportedImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) return true;
  return IMAGE_EXTENSION_RE.test(file.name || '');
}

export function guessImageMimeType(fileName: string): string {
  const lower = (fileName || '').toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  if (lower.endsWith('.avif')) return 'image/avif';
  if (lower.endsWith('.heic')) return 'image/heic';
  if (lower.endsWith('.heif')) return 'image/heif';
  return 'image/jpeg';
}

/**
 * Compresses an uploaded/camera image file to a readable JPEG data URL
 * guaranteed to fit inside the Firestore receipt document limit.
 * When options.scanMode === 'document', applies a crisp document-scanner enhancement filter.
 */
export async function compressReceiptImage(
  file: File,
  options?: { scanMode?: CaptureScanMode }
): Promise<{ dataUrl: string; mimeType: 'image/jpeg' }> {
  if (!isSupportedImageFile(file)) {
    throw new Error('Lütfen geçerli bir resim dosyası seçin.');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawDataUrl);
  const scanMode = options?.scanMode ?? 'photo';

  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;

  if (Math.max(width, height) > MAX_DIMENSION) {
    const scale = MAX_DIMENSION / Math.max(width, height);
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas not supported.');
  }

  // Draw once (and optionally apply scanner filter) so resize retries stay fast
  const renderAt = (w: number, h: number, quality: number): string => {
    canvas.width = w;
    canvas.height = h;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    if (scanMode === 'document') {
      try {
        const imageData = ctx.getImageData(0, 0, w, h);
        applyDocumentScannerPixels(imageData.data);
        ctx.putImageData(imageData, 0, 0);
      } catch {
        // Fallback silently to unmodified image if canvas pixel access fails
      }
    }
    return canvas.toDataURL('image/jpeg', quality);
  };

  let quality = 0.78;
  let dataUrl = renderAt(width, height, quality);

  while (dataUrl.length > MAX_DATA_URL_LENGTH && quality > 0.36) {
    quality -= 0.12;
    dataUrl = renderAt(width, height, quality);
  }

  // If still oversized (extremely detailed large photo), downscale further
  while (dataUrl.length > MAX_DATA_URL_LENGTH && Math.max(width, height) > 640) {
    width = Math.max(1, Math.round(width * 0.8));
    height = Math.max(1, Math.round(height * 0.8));
    dataUrl = renderAt(width, height, 0.55);
  }

  if (dataUrl.length > MAX_DATA_URL_LENGTH) {
    throw new Error('Fotoğraf boyutu küçültülemedi. Daha küçük bir fotoğraf seçin.');
  }

  return { dataUrl, mimeType: 'image/jpeg' };
}

export async function uploadReceiptPhoto(params: {
  source: 'kasse' | 'nebenkosten';
  refId: string;
  label: string;
  file: File;
  userId: string;
  existingReceiptId?: string;
  scanMode?: CaptureScanMode;
}): Promise<string> {
  const scanMode: CaptureScanMode = params.scanMode ?? 'document';
  const { dataUrl, mimeType } = await compressReceiptImage(params.file, { scanMode });
  const receiptId =
    params.existingReceiptId && /^[a-zA-Z0-9_-]{1,128}$/.test(params.existingReceiptId)
      ? params.existingReceiptId
      : `r_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const safeRefId =
    params.refId && /^[a-zA-Z0-9_-]{1,128}$/.test(params.refId)
      ? params.refId
      : receiptId;
  const safeLabel = (params.label || 'Rechnung').trim().slice(0, 200);

  const payload: ReceiptDoc = {
    id: receiptId,
    source: params.source,
    refId: safeRefId,
    label: safeLabel,
    imageDataUrl: dataUrl,
    mimeType,
    createdBy: params.userId,
  };

  try {
    await setDoc(doc(db, 'receipts', receiptId), {
      ...payload,
      createdAt: serverTimestamp(),
    });
    receiptCache.set(receiptId, payload);

    // Automatically mirror every captured Nebenkosten / Kasse photo into the numbered Archiv
    try {
      await createArchivEntryFromDataUrl({
        source: params.source,
        refId: safeRefId,
        receiptId,
        label: safeLabel,
        dataUrl,
        mimeType,
        userId: params.userId,
        fileExt: scanMode === 'document' ? 'pdf' : 'jpg',
      });
    } catch (archErr) {
      console.warn('Auto-archive skipped:', archErr);
    }

    return receiptId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `receipts/${receiptId}`);
  }
}

export async function fetchReceiptPhoto(
  receiptId: string
): Promise<ReceiptDoc | null> {
  if (!receiptId) return null;
  const cached = receiptCache.get(receiptId);
  if (cached) return cached;

  try {
    const snap = await getDoc(doc(db, 'receipts', receiptId));
    if (!snap.exists()) return null;
    const data = snap.data() as ReceiptDoc;
    receiptCache.set(receiptId, data);
    return data;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `receipts/${receiptId}`);
  }
}

export async function deleteReceiptPhoto(receiptId: string): Promise<void> {
  if (!receiptId) return;
  try {
    await deleteDoc(doc(db, 'receipts', receiptId));
    receiptCache.delete(receiptId);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `receipts/${receiptId}`);
  }
}
