import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { jsPDF } from 'jspdf';
import { db, OperationType, handleFirestoreError } from './firebase';
import type { ArchivDoc, ArchivSource, MeterUnit } from '../types/app';

function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function sanitizeFileName(name: string): string {
  return name
    .replace(/[^a-zA-Z0-9_\-.]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 140);
}

export function sourceDisplayLabel(source: ArchivSource): string {
  if (source === 'nebenkosten') return 'Nebenkosten';
  if (source === 'kasse') return 'Kasse';
  if (source === 'meter_gas') return 'Zähler: Gas';
  if (source === 'meter_wasser') return 'Zähler: Wasser';
  if (source === 'meter_strom') return 'Zähler: Treppenhaus Strom';
  return 'Archiv / Sonstiges';
}

function formatArchiveNumber(year: number, seq: number): string {
  return `ARCH-${year}-${String(seq).padStart(4, '0')}`;
}

async function getNextSequenceForYear(year: number): Promise<number> {
  try {
    const snap = await getDocs(
      query(collection(db, 'archivDocs'), orderBy('seq', 'desc'), limit(200))
    );
    let maxSeq = 0;
    snap.docs.forEach((d) => {
      const data = d.data() as Partial<ArchivDoc>;
      if (data.year === year && typeof data.seq === 'number' && data.seq > maxSeq) {
        maxSeq = data.seq;
      }
    });
    return maxSeq + 1;
  } catch {
    return 1;
  }
}

export async function createArchivEntryFromDataUrl(params: {
  source: ArchivSource;
  refId: string;
  receiptId?: string;
  label: string;
  date?: string;
  year?: number;
  meterValue?: number;
  meterUnit?: MeterUnit;
  dataUrl: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  userId: string;
  fileExt?: 'pdf' | 'jpg';
}): Promise<ArchivDoc> {
  const dateStr =
    params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : todayIso();
  const year =
    params.year && params.year >= 2000 && params.year <= 2100
      ? params.year
      : parseInt(dateStr.slice(0, 4), 10) || new Date().getFullYear();

  const seq = await getNextSequenceForYear(year);
  const archiveNumber = formatArchiveNumber(year, seq);
  const id = `arch_${year}_${String(seq).padStart(4, '0')}_${Date.now().toString(36)}`;
  const safeRefId =
    params.refId && /^[a-zA-Z0-9_-]{1,128}$/.test(params.refId)
      ? params.refId
      : id;
  const safeReceiptId =
    params.receiptId && /^[a-zA-Z0-9_-]{1,128}$/.test(params.receiptId)
      ? params.receiptId
      : undefined;
  const cleanLabel = (params.label || `Rechnung ${archiveNumber}`).trim().slice(0, 200);
  const ext = params.fileExt === 'jpg' ? 'jpg' : 'pdf';
  const fileName = sanitizeFileName(`${archiveNumber}_${cleanLabel}.${ext}`);
  const validMeterValue =
    typeof params.meterValue === 'number' &&
    Number.isFinite(params.meterValue) &&
    params.meterValue >= 0 &&
    params.meterValue <= 10000000
      ? Math.round(params.meterValue * 1000) / 1000
      : undefined;
  const validMeterUnit: MeterUnit | undefined =
    params.meterUnit === 'kWh' || params.meterUnit === 'm3' || params.meterUnit === ''
      ? params.meterUnit
      : undefined;

  const entry: ArchivDoc = {
    id,
    archiveNumber,
    seq,
    year,
    source: params.source,
    refId: safeRefId,
    ...(safeReceiptId ? { receiptId: safeReceiptId } : {}),
    label: cleanLabel,
    date: dateStr,
    ...(validMeterValue !== undefined ? { meterValue: validMeterValue } : {}),
    ...(validMeterUnit !== undefined ? { meterUnit: validMeterUnit } : {}),
    imageDataUrl: params.dataUrl,
    mimeType: params.mimeType,
    fileName,
    createdBy: params.userId,
  };

  try {
    await setDoc(doc(db, 'archivDocs', id), {
      ...entry,
      createdAt: serverTimestamp(),
    });
    return entry;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `archivDocs/${id}`);
  }
}

export async function updateArchivDocMeta(
  entry: ArchivDoc,
  updates: {
    label: string;
    date: string;
    year: number;
    meterValue?: number;
    meterUnit?: MeterUnit;
  }
): Promise<void> {
  const cleanLabel = updates.label.trim().slice(0, 200) || entry.archiveNumber;
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(updates.date) ? updates.date : entry.date;
  const ext = entry.fileName.toLowerCase().endsWith('.jpg') || entry.fileName.toLowerCase().endsWith('.jpeg') ? 'jpg' : 'pdf';
  const fileName = sanitizeFileName(`${entry.archiveNumber}_${cleanLabel}.${ext}`);
  const payload: Record<string, unknown> = {
    label: cleanLabel,
    date: cleanDate,
    year: updates.year,
    fileName,
  };
  if (
    typeof updates.meterValue === 'number' &&
    Number.isFinite(updates.meterValue) &&
    updates.meterValue >= 0 &&
    updates.meterValue <= 10000000
  ) {
    payload.meterValue = Math.round(updates.meterValue * 1000) / 1000;
  }
  if (
    updates.meterUnit === 'kWh' ||
    updates.meterUnit === 'm3' ||
    updates.meterUnit === ''
  ) {
    payload.meterUnit = updates.meterUnit;
  }
  try {
    await updateDoc(doc(db, 'archivDocs', entry.id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `archivDocs/${entry.id}`);
  }
}

export async function deleteArchivDoc(docId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'archivDocs', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `archivDocs/${docId}`);
  }
}

function getImageDimensions(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () =>
      resolve({
        width: img.naturalWidth || img.width || 800,
        height: img.naturalHeight || img.height || 1000,
      });
    img.onerror = () => reject(new Error('Bild konnte nicht für PDF gelesen werden.'));
    img.src = dataUrl;
  });
}

function pdfImageFormat(mimeType: string): 'JPEG' | 'PNG' | 'WEBP' {
  if (mimeType === 'image/png') return 'PNG';
  if (mimeType === 'image/webp') return 'WEBP';
  return 'JPEG';
}

async function addArchivPageToPdf(pdf: jsPDF, entry: ArchivDoc, buildingAddress: string) {
  const pageW = pdf.internal.pageSize.getWidth(); // 210mm
  const pageH = pdf.internal.pageSize.getHeight(); // 297mm
  const margin = 12;

  // Header box
  pdf.setFillColor(19, 28, 45);
  pdf.rect(margin, margin, pageW - margin * 2, 22, 'F');

  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13);
  pdf.text(`${entry.archiveNumber}`, margin + 4, margin + 8.5);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  const meterSuffix =
    typeof entry.meterValue === 'number'
      ? `  |  Stand: ${entry.meterValue} ${entry.meterUnit === 'm3' ? 'm³' : entry.meterUnit || ''}`.trimEnd()
      : '';
  pdf.text(
    `${buildingAddress}  |  ${sourceDisplayLabel(entry.source)}  |  Datum: ${entry.date}${meterSuffix}`,
    margin + 4,
    margin + 15.5
  );

  // Label line
  pdf.setTextColor(30, 41, 59);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10.5);
  pdf.text(entry.label || entry.archiveNumber, margin, margin + 31, {
    maxWidth: pageW - margin * 2,
  });

  // Separator line
  pdf.setDrawColor(203, 213, 225);
  pdf.setLineWidth(0.3);
  pdf.line(margin, margin + 34.5, pageW - margin, margin + 34.5);

  // Image placement preserving aspect ratio
  const dims = await getImageDimensions(entry.imageDataUrl);
  const availW = pageW - margin * 2;
  const availH = pageH - margin - 46;
  const ratio = Math.min(availW / dims.width, availH / dims.height);
  const imgW = dims.width * ratio;
  const imgH = dims.height * ratio;
  const imgX = (pageW - imgW) / 2;
  const imgY = margin + 38;

  pdf.addImage(entry.imageDataUrl, pdfImageFormat(entry.mimeType), imgX, imgY, imgW, imgH);

  // Footer
  pdf.setTextColor(100, 116, 139);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.text(
    `Nebenkosten_App Archiv · ${entry.archiveNumber} · ${entry.fileName}`,
    margin,
    pageH - 5
  );
}

export async function generateArchivPdf(
  entry: ArchivDoc,
  buildingAddress = 'Pastor-Löh-Str. 37, Burscheid'
): Promise<jsPDF> {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  await addArchivPageToPdf(pdf, entry, buildingAddress);
  return pdf;
}

export async function downloadArchivPdf(
  entry: ArchivDoc,
  buildingAddress = 'Pastor-Löh-Str. 37, Burscheid'
): Promise<void> {
  const pdf = await generateArchivPdf(entry, buildingAddress);
  const baseName = (entry.fileName || `${entry.archiveNumber}.pdf`).replace(/\.(jpe?g|png|webp)$/i, '.pdf');
  pdf.save(baseName.toLowerCase().endsWith('.pdf') ? baseName : `${baseName}.pdf`);
}

export function downloadArchivJpeg(entry: ArchivDoc): void {
  const link = document.createElement('a');
  link.href = entry.imageDataUrl;
  const baseName = (entry.fileName || `${entry.archiveNumber}.jpg`).replace(/\.pdf$/i, '.jpg');
  link.download = baseName.toLowerCase().endsWith('.jpg') || baseName.toLowerCase().endsWith('.jpeg')
    ? baseName
    : `${baseName}.jpg`;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export async function generateArchivPdfBlobUrl(
  entry: ArchivDoc,
  buildingAddress = 'Pastor-Löh-Str. 37, Burscheid'
): Promise<string> {
  const pdf = await generateArchivPdf(entry, buildingAddress);
  const blob = pdf.output('blob');
  return URL.createObjectURL(blob);
}

export async function downloadCombinedArchivPdf(
  entries: ArchivDoc[],
  title: string,
  buildingAddress = 'Pastor-Löh-Str. 37, Burscheid'
): Promise<void> {
  if (!entries.length) return;
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  for (let i = 0; i < entries.length; i++) {
    if (i > 0) pdf.addPage();
    await addArchivPageToPdf(pdf, entries[i], buildingAddress);
  }
  const safeName = sanitizeFileName(`${title}.pdf`);
  pdf.save(safeName);
}
