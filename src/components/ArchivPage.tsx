import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Download,
  Droplets,
  Edit3,
  Eye,
  FileDown,
  FileText,
  Flame,
  FolderArchive,
  Loader2,
  Maximize2,
  Palette,
  Save,
  Search,
  Trash2,
  Upload,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  ArchivDoc,
  ArchivSource,
  BuildingConfig,
  CellStyleOverride,
  MeterUnit,
} from '../types/app';
import type { Lang } from '../lib/i18n';
import { getMeterReadingSummary } from '../lib/nebenkostenStats';
import { compressReceiptImage, type CaptureScanMode } from '../lib/receipts';
import {
  createArchivEntryFromDataUrl,
  deleteArchivDoc,
  downloadArchivJpeg,
  downloadArchivPdf,
  downloadCombinedArchivPdf,
  updateArchivDocMeta,
} from '../lib/archiv';
import { ColorPopover } from './ColorPopover';
import { CameraScannerModal } from './CameraScannerModal';

interface ArchivPageProps {
  lang: Lang;
  userId: string;
  isAdmin: boolean;
  building: BuildingConfig;
  entries: ArchivDoc[];
  selectedYear: number;
  cellStyles?: Record<string, CellStyleOverride>;
  onSaveCellStyles?: (next: Record<string, CellStyleOverride>) => Promise<void>;
  onRefresh?: () => void;
  registerGlobalSave?: (handler: (() => Promise<boolean | void>) | null) => void;
}

function getTodayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const ArchivPage: React.FC<ArchivPageProps> = ({
  lang,
  userId,
  isAdmin,
  building,
  entries,
  selectedYear,
  cellStyles = {},
  onSaveCellStyles,
  onRefresh,
  registerGlobalSave,
}) => {
  const de = lang === 'de';
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const meterCameraRefs = useRef<Record<'meter_gas' | 'meter_wasser' | 'meter_strom', HTMLInputElement | null>>({
    meter_gas: null,
    meter_wasser: null,
    meter_strom: null,
  });
  const meterFileRefs = useRef<Record<'meter_gas' | 'meter_wasser' | 'meter_strom', HTMLInputElement | null>>({
    meter_gas: null,
    meter_wasser: null,
    meter_strom: null,
  });

  const [sourceFilter, setSourceFilter] = useState<'all' | 'meters' | ArchivSource>('all');
  const [yearFilter, setYearFilter] = useState<string>('all');
  const [searchText, setSearchText] = useState('');

  // Quick capture / upload metadata
  const [newLabel, setNewLabel] = useState('');
  const [newDate, setNewDate] = useState(getTodayIso());
  const [uploading, setUploading] = useState(false);
  const [uploadingMeter, setUploadingMeter] = useState<'meter_gas' | 'meter_wasser' | 'meter_strom' | null>(null);
  const [savingMeter, setSavingMeter] = useState<'meter_gas' | 'meter_wasser' | 'meter_strom' | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [meterFeedback, setMeterFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const hydratedMeterSigRef = useRef<Record<'meter_gas' | 'meter_wasser' | 'meter_strom', string>>({
    meter_gas: '',
    meter_wasser: '',
    meter_strom: '',
  });

  // Per-meter draft inputs (Gas defaults to m³)
  const [meterInputs, setMeterInputs] = useState<
    Record<'meter_gas' | 'meter_wasser' | 'meter_strom', { value: string; unit: MeterUnit; note: string; date: string }>
  >({
    meter_gas: { value: '', unit: 'm3', note: '', date: getTodayIso() },
    meter_wasser: { value: '', unit: 'm3', note: '', date: getTodayIso() },
    meter_strom: { value: '', unit: 'kWh', note: '', date: getTodayIso() },
  });
  const meterInputsRef = useRef(meterInputs);
  meterInputsRef.current = meterInputs;
  const entriesRef = useRef(entries);
  entriesRef.current = entries;

  // Live Camera Scanner Modal target
  const [cameraModalTarget, setCameraModalTarget] = useState<{
    kind: 'archiv' | 'meter_gas' | 'meter_wasser' | 'meter_strom';
    defaultMode: CaptureScanMode;
    title: string;
  } | null>(null);

  // Per-item PDF / image preview & hover magnification state
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadingAll, setDownloadingAll] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<ArchivDoc | null>(null);
  const [previewZoom, setPreviewZoom] = useState<number>(1);
  const [hoverPreview, setHoverPreview] = useState<{
    doc: ArchivDoc;
    x: number;
    y: number;
  } | null>(null);

  // Inline edit / delete confirm
  const [editingDoc, setEditingDoc] = useState<ArchivDoc | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editMeterValue, setEditMeterValue] = useState('');
  const [editMeterUnit, setEditMeterUnit] = useState<MeterUnit>('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDeleteMeterId, setConfirmDeleteMeterId] = useState<string | null>(null);

  // Color palette state
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [activeColorTarget, setActiveColorTarget] = useState<{
    key: string;
    label: string;
  } | null>(null);

  const getStyle = (key: string): React.CSSProperties => {
    const ov = cellStyles[key];
    if (!ov) return {};
    return {
      ...(ov.bg ? { backgroundColor: ov.bg } : {}),
      ...(ov.text ? { color: ov.text } : {}),
      ...(ov.border ? { borderColor: ov.border } : {}),
    };
  };

  const fullAddress = `${building.address}, ${building.city}`;

  const availableYears = useMemo(() => {
    const set = new Set<number>([selectedYear]);
    entries.forEach((e) => set.add(e.year));
    return Array.from(set).sort((a, b) => b - a);
  }, [entries, selectedYear]);

  const isMeterSource = (src: ArchivSource): boolean =>
    src === 'meter_gas' || src === 'meter_wasser' || src === 'meter_strom';

  const meterSummaries = useMemo(
    () => ({
      meter_gas: getMeterReadingSummary(entries, 'meter_gas', selectedYear),
      meter_wasser: getMeterReadingSummary(entries, 'meter_wasser', selectedYear),
      meter_strom: getMeterReadingSummary(entries, 'meter_strom', selectedYear),
    }),
    [entries, selectedYear]
  );

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return entries.filter((item) => {
      if (sourceFilter === 'meters') {
        if (!isMeterSource(item.source)) return false;
      } else if (sourceFilter !== 'all' && item.source !== sourceFilter) {
        return false;
      }
      if (yearFilter !== 'all' && String(item.year) !== yearFilter) return false;
      if (q) {
        const hay = `${item.archiveNumber} ${item.label} ${item.date} ${item.source} ${item.fileName} ${item.meterValue ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [entries, sourceFilter, yearFilter, searchText]);

  const sourceBadge = (source: ArchivSource) => {
    if (source === 'nebenkosten') {
      return {
        label: de ? 'Nebenkosten' : 'Yan Giderler',
        cls: 'bg-blue-50 text-blue-800 border-blue-200',
      };
    }
    if (source === 'kasse') {
      return {
        label: de ? 'Kasse' : 'Kasa',
        cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      };
    }
    if (source === 'meter_gas') {
      return {
        label: de ? 'Gas-Zähler' : 'Gaz Sayacı',
        cls: 'bg-orange-50 text-orange-900 border-orange-200',
      };
    }
    if (source === 'meter_wasser') {
      return {
        label: de ? 'Wasserzähler' : 'Su Sayacı',
        cls: 'bg-sky-50 text-sky-900 border-sky-200',
      };
    }
    if (source === 'meter_strom') {
      return {
        label: de ? 'Stromzähler' : 'Elektrik Sayacı',
        cls: 'bg-violet-50 text-violet-900 border-violet-200',
      };
    }
    return {
      label: de ? 'Archiv' : 'Arşiv',
      cls: 'bg-amber-50 text-amber-900 border-amber-200',
    };
  };

  const formatMeterUnit = (unit?: MeterUnit): string =>
    unit === 'm3' ? 'm³' : unit || '';

  const isJpgEntry = (entry: ArchivDoc): boolean => {
    const fn = (entry.fileName || '').toLowerCase();
    return fn.endsWith('.jpg') || fn.endsWith('.jpeg');
  };

  useEffect(() => {
    setPreviewZoom(1);
  }, [previewDoc]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && previewDoc) setPreviewDoc(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewDoc]);

  const handleThumbEnter = (e: React.MouseEvent, doc: ArchivDoc) => {
    if (window.matchMedia && !window.matchMedia('(hover: hover)').matches) return;
    setHoverPreview({ doc, x: e.clientX, y: e.clientY });
  };

  const handleThumbMove = (e: React.MouseEvent) => {
    setHoverPreview((prev) => (prev ? { ...prev, x: e.clientX, y: e.clientY } : null));
  };

  const handleThumbLeave = () => {
    setHoverPreview(null);
  };

  const extractMeterNoteFromLabel = (label: string): string => {
    const idx = label.indexOf(' – ');
    return idx >= 0 ? label.slice(idx + 3).trim() : '';
  };

  // Sync each meter card's draft inputs with the existing saved doc for the card's active year
  useEffect(() => {
    const keys: Array<'meter_gas' | 'meter_wasser' | 'meter_strom'> = [
      'meter_gas',
      'meter_wasser',
      'meter_strom',
    ];
    setMeterInputs((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const key of keys) {
        const currentDraft = prev[key];
        const targetYr = /^\d{4}-\d{2}-\d{2}$/.test(currentDraft.date)
          ? parseInt(currentDraft.date.slice(0, 4), 10)
          : selectedYear;
        const docForYear = entries.find((e) => e.source === key && e.year === targetYr);
        if (!docForYear) {
          if (hydratedMeterSigRef.current[key] !== '') {
            hydratedMeterSigRef.current[key] = '';
          }
          continue;
        }
        const sig = `${docForYear.id}|${docForYear.date}|${docForYear.meterValue ?? ''}|${docForYear.meterUnit ?? ''}|${docForYear.label}`;
        if (hydratedMeterSigRef.current[key] !== sig) {
          hydratedMeterSigRef.current[key] = sig;
          const fallbackUnit: MeterUnit =
            key === 'meter_strom' ? 'kWh' : 'm3';
          next[key] = {
            value:
              typeof docForYear.meterValue === 'number'
                ? String(docForYear.meterValue)
                : '',
            unit: docForYear.meterUnit || fallbackUnit,
            note: extractMeterNoteFromLabel(docForYear.label),
            date: docForYear.date,
          };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [entries, selectedYear]);

  const handleCaptureFile = async (
    file: File,
    scanMode: CaptureScanMode = 'document'
  ) => {
    if (!isAdmin) return;
    setUploading(true);
    setFeedback(null);
    try {
      const { dataUrl, mimeType } = await compressReceiptImage(file, { scanMode });
      const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(newDate) ? newDate : getTodayIso();
      const year = parseInt(dateStr.slice(0, 4), 10) || selectedYear;
      const labelToUse =
        newLabel.trim() ||
        (scanMode === 'document'
          ? de
            ? `Rechnung vom ${dateStr}`
            : `Fatura ${dateStr}`
          : de
            ? `Foto vom ${dateStr}`
            : `Fotoğraf ${dateStr}`);

      const created = await createArchivEntryFromDataUrl({
        source: 'archiv',
        refId: `arch_${Date.now()}`,
        label: labelToUse,
        date: dateStr,
        year,
        dataUrl,
        mimeType,
        userId,
        fileExt: scanMode === 'document' ? 'pdf' : 'jpg',
      });

      setNewLabel('');
      setFeedback({
        ok: true,
        text:
          scanMode === 'document'
            ? de
              ? `Als Scanner-PDF archiviert: ${created.archiveNumber}`
              : `Tarayıcı PDF olarak arşivlendi: ${created.archiveNumber}`
            : de
              ? `Als JPEG-Foto archiviert: ${created.archiveNumber}`
              : `JPEG fotoğraf olarak arşivlendi: ${created.archiveNumber}`,
      });
      if (onRefresh) onRefresh();
    } catch (err) {
      setFeedback({
        ok: false,
        text:
          err instanceof Error
            ? err.message
            : de
              ? 'Archivierung fehlgeschlagen.'
              : 'Arşivleme başarısız oldu.',
      });
    } finally {
      setUploading(false);
    }
  };

  const handleDownloadPdf = async (entry: ArchivDoc) => {
    setDownloadingId(entry.id);
    try {
      await downloadArchivPdf(entry, fullAddress);
    } catch (err) {
      setFeedback({
        ok: false,
        text:
          err instanceof Error
            ? err.message
            : de
              ? 'PDF konnte nicht erstellt werden.'
              : 'PDF oluşturulamadı.',
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadCombined = async () => {
    if (!filtered.length) return;
    setDownloadingAll(true);
    try {
      const title =
        yearFilter === 'all'
          ? `Archiv_Rechnungen_${sourceFilter}`
          : `Archiv_${yearFilter}_${sourceFilter}`;
      await downloadCombinedArchivPdf(filtered, title, fullAddress);
    } catch (err) {
      setFeedback({
        ok: false,
        text:
          err instanceof Error
            ? err.message
            : de
              ? 'Gesamt-PDF fehlgeschlagen.'
              : 'Toplu PDF oluşturulamadı.',
      });
    } finally {
      setDownloadingAll(false);
    }
  };

  const handleCaptureMeterFile = async (
    meterSource: 'meter_gas' | 'meter_wasser' | 'meter_strom',
    file: File,
    scanMode: CaptureScanMode = 'photo'
  ) => {
    if (!isAdmin) return;
    const cfg = meterInputs[meterSource];
    const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(cfg.date) ? cfg.date : getTodayIso();
    const year = parseInt(dateStr.slice(0, 4), 10) || selectedYear;
    const alreadyExists = entries.some(
      (e) => e.source === meterSource && e.year === year
    );
    if (alreadyExists) {
      setFeedback({
        ok: false,
        text: de
          ? `Pro Zähler und Jahr (${year}) ist nur 1 Foto erlaubt. Bitte zuerst das vorhandene Foto löschen.`
          : `Bu sayaç ve yıl (${year}) için sadece 1 fotoğraf eklenebilir. Önce mevcut fotoğrafı silin.`,
      });
      return;
    }

    setUploadingMeter(meterSource);
    setFeedback(null);
    const meterNameDe =
      meterSource === 'meter_gas'
        ? 'Gas-Zählerstand'
        : meterSource === 'meter_wasser'
          ? 'Wasser-Zählerstand'
          : 'Treppenhaus Strom-Zählerstand';
    const meterNameTr =
      meterSource === 'meter_gas'
        ? 'Gaz Sayacı'
        : meterSource === 'meter_wasser'
          ? 'Su Sayacı'
          : 'Merdiven Elektrik Sayacı';
    try {
      const { dataUrl, mimeType } = await compressReceiptImage(file, { scanMode });
      const parsedVal =
        cfg.value.trim() !== ''
          ? parseFloat(cfg.value.replace(',', '.'))
          : NaN;
      const meterValue =
        Number.isFinite(parsedVal) && parsedVal >= 0 && parsedVal <= 10000000
          ? Math.round(parsedVal * 1000) / 1000
          : undefined;
      const unitPart =
        meterValue !== undefined ? ` (${meterValue} ${formatMeterUnit(cfg.unit)})` : '';
      const notePart = cfg.note.trim() ? ` – ${cfg.note.trim()}` : '';
      const labelToUse = `${de ? meterNameDe : meterNameTr} ${dateStr}${unitPart}${notePart}`;

      const created = await createArchivEntryFromDataUrl({
        source: meterSource,
        refId: `${meterSource}_${Date.now()}`,
        label: labelToUse,
        date: dateStr,
        year,
        meterValue,
        meterUnit: cfg.unit,
        dataUrl,
        mimeType,
        userId,
        fileExt: scanMode === 'document' ? 'pdf' : 'jpg',
      });

      setMeterInputs((prev) => ({
        ...prev,
        [meterSource]: { ...prev[meterSource], value: '', note: '' },
      }));
      setFeedback({
        ok: true,
        text: de
          ? `${meterNameDe} gespeichert (${scanMode === 'document' ? 'PDF' : 'JPEG'}): ${created.archiveNumber}`
          : `${meterNameTr} kaydedildi (${scanMode === 'document' ? 'PDF' : 'JPEG'}): ${created.archiveNumber}`,
      });
      if (onRefresh) onRefresh();
    } catch (err) {
      setFeedback({
        ok: false,
        text:
          err instanceof Error
            ? err.message
            : de
              ? 'Zählerfoto konnte nicht gespeichert werden.'
              : 'Sayaç fotoğrafı kaydedilemedi.',
      });
    } finally {
      setUploadingMeter(null);
    }
  };

  const handleSaveMeterMeta = async (
    meterSource: 'meter_gas' | 'meter_wasser' | 'meter_strom',
    existingDoc: ArchivDoc
  ) => {
    if (!isAdmin) return;
    const cfg = meterInputs[meterSource];
    const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(cfg.date)
      ? cfg.date
      : existingDoc.date;
    const year = parseInt(dateStr.slice(0, 4), 10) || existingDoc.year;

    const collision = entries.some(
      (e) => e.id !== existingDoc.id && e.source === meterSource && e.year === year
    );
    if (collision) {
      setMeterFeedback({
        ok: false,
        text: de
          ? `Für ${year} existiert bereits ein Foto dieses Zählers (max. 1 Foto pro Jahr).`
          : `${year} yılı için bu sayaçta zaten 1 fotoğraf var (yıl başına en fazla 1 fotoğraf).`,
      });
      return;
    }

    const meterNameDe =
      meterSource === 'meter_gas'
        ? 'Gas-Zählerstand'
        : meterSource === 'meter_wasser'
          ? 'Wasser-Zählerstand'
          : 'Treppenhaus Strom-Zählerstand';
    const meterNameTr =
      meterSource === 'meter_gas'
        ? 'Gaz Sayacı'
        : meterSource === 'meter_wasser'
          ? 'Su Sayacı'
          : 'Merdiven Elektrik Sayacı';

    setSavingMeter(meterSource);
    setMeterFeedback(null);
    try {
      const parsedVal =
        cfg.value.trim() !== ''
          ? parseFloat(cfg.value.replace(',', '.'))
          : NaN;
      const meterValue =
        Number.isFinite(parsedVal) && parsedVal >= 0 && parsedVal <= 10000000
          ? Math.round(parsedVal * 1000) / 1000
          : undefined;
      const unitPart =
        meterValue !== undefined
          ? ` (${meterValue} ${formatMeterUnit(cfg.unit)})`
          : '';
      const notePart = cfg.note.trim() ? ` – ${cfg.note.trim()}` : '';
      const labelToUse = `${de ? meterNameDe : meterNameTr} ${dateStr}${unitPart}${notePart}`;

      await updateArchivDocMeta(existingDoc, {
        label: labelToUse,
        date: dateStr,
        year,
        meterUnit: cfg.unit,
        ...(meterValue !== undefined ? { meterValue } : {}),
      });

      hydratedMeterSigRef.current[meterSource] = `${existingDoc.id}|${dateStr}|${meterValue ?? existingDoc.meterValue ?? ''}|${cfg.unit}|${labelToUse}`;

      const unitLabel = formatMeterUnit(cfg.unit);
      setMeterFeedback({
        ok: true,
        text: de
          ? `Gespeichert: ${meterNameDe} (${meterValue !== undefined ? `${meterValue} ` : ''}${unitLabel})`
          : `Kaydedildi: ${meterNameTr} (${meterValue !== undefined ? `${meterValue} ` : ''}${unitLabel})`,
      });
      if (onRefresh) onRefresh();
    } catch (err) {
      setMeterFeedback({
        ok: false,
        text:
          err instanceof Error
            ? err.message
            : de
              ? 'Speichern fehlgeschlagen.'
              : 'Kaydetme başarısız oldu.',
      });
    } finally {
      setSavingMeter(null);
    }
  };

  // Register global top-header Speichern handler so editing Gas kWh -> m³ (or any meter field) saves cleanly from the header
  useEffect(() => {
    if (!registerGlobalSave) return;
    registerGlobalSave(async () => {
      if (!isAdmin) return false;
      const keys: Array<'meter_gas' | 'meter_wasser' | 'meter_strom'> = [
        'meter_gas',
        'meter_wasser',
        'meter_strom',
      ];
      let savedAny = false;
      for (const key of keys) {
        const draft = meterInputsRef.current[key];
        const targetYr = /^\d{4}-\d{2}-\d{2}$/.test(draft.date)
          ? parseInt(draft.date.slice(0, 4), 10)
          : selectedYear;
        const existingDoc = entriesRef.current.find(
          (e) => e.source === key && e.year === targetYr
        );
        if (!existingDoc) continue;
        const existingValStr =
          typeof existingDoc.meterValue === 'number' ? String(existingDoc.meterValue) : '';
        const existingNote = extractMeterNoteFromLabel(existingDoc.label);
        const existingUnit: MeterUnit =
          existingDoc.meterUnit || (key === 'meter_strom' ? 'kWh' : 'm3');
        const isDirty =
          draft.value.trim() !== existingValStr ||
          draft.unit !== existingUnit ||
          draft.date !== existingDoc.date ||
          draft.note.trim() !== existingNote;
        if (isDirty) {
          await handleSaveMeterMeta(key, existingDoc);
          savedAny = true;
        }
      }
      return savedAny;
    });
    return () => registerGlobalSave(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registerGlobalSave, isAdmin, selectedYear, de]);

  const handleSaveEdit = async () => {
    if (!editingDoc) return;
    const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(editDate)
      ? editDate
      : editingDoc.date;
    const year = parseInt(cleanDate.slice(0, 4), 10) || editingDoc.year;
    if (
      isMeterSource(editingDoc.source) &&
      entries.some(
        (e) =>
          e.id !== editingDoc.id &&
          e.source === editingDoc.source &&
          e.year === year
      )
    ) {
      setEditError(
        de
          ? `Für ${year} existiert bereits ein Foto dieses Zählers (max. 1 Foto pro Jahr).`
          : `${year} yılı için bu sayaçta zaten 1 fotoğraf var (yıl başına en fazla 1 fotoğraf).`
      );
      return;
    }
    setEditError(null);
    setSavingEdit(true);
    try {
      const parsedVal =
        editMeterValue.trim() !== ''
          ? parseFloat(editMeterValue.replace(',', '.'))
          : NaN;
      const isMeter = isMeterSource(editingDoc.source);
      const formattedUnit = formatMeterUnit(editMeterUnit);
      let nextLabel = editLabel.trim() || editingDoc.label;
      if (isMeter && formattedUnit) {
        // Keep unit text inside the label synchronized when switching kWh <-> m³
        nextLabel = nextLabel.replace(/\(([\d.,]+)\s*(kWh|m³|m3)\)/gi, `($1 ${formattedUnit})`);
      }
      await updateArchivDocMeta(editingDoc, {
        label: nextLabel,
        date: cleanDate,
        year,
        ...(isMeter ? { meterUnit: editMeterUnit } : {}),
        ...(Number.isFinite(parsedVal) && parsedVal >= 0
          ? { meterValue: parsedVal }
          : {}),
      });
      setEditingDoc(null);
      if (onRefresh) onRefresh();
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (entry: ArchivDoc) => {
    await deleteArchivDoc(entry.id);
    setConfirmDeleteId(null);
    setConfirmDeleteMeterId(null);
    if (previewDoc?.id === entry.id) setPreviewDoc(null);
    if (onRefresh) onRefresh();
  };

  return (
    <div className="space-y-5">
      {/* Hidden Camera & File Inputs */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleCaptureFile(f);
          e.target.value = '';
        }}
      />
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleCaptureFile(f);
          e.target.value = '';
        }}
      />

      {/* Header & Camera Capture Card */}
      <section
        className={`bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 ${
          paletteOpen ? 'ring-1 ring-amber-400 cursor-pointer' : ''
        }`}
        style={getStyle('archiv:header')}
        onClick={() => {
          if (paletteOpen && isAdmin) {
            setActiveColorTarget({
              key: 'archiv:header',
              label: de ? 'Archiv Kopfzeile' : 'Arşiv Başlık Alanı',
            });
          }
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <FolderArchive className="w-6 h-6 text-slate-800 shrink-0 mt-0.5" />
            <div>
              <h1 className="text-base sm:text-lg font-bold text-slate-900">
                {de ? 'Rechnungs-Archiv (Auto-PDF)' : 'Fatura Arşivi (Otomatik PDF)'}
              </h1>
              <p className="text-xs text-slate-500">
                {de
                  ? 'Alle Fotos aus Nebenkosten, Kasse und hier werden automatisch nummeriert (ARCH-YYYY-NNNN) und als A4-PDF abgelegt.'
                  : 'Nebenkosten, Kasa ve buradan çekilen tüm fatura fotoğrafları otomatik numaralandırılır ve A4 PDF olarak dosyalanır.'}
              </p>
            </div>
          </div>

          <div
            className="flex flex-wrap items-center gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            {isAdmin && onSaveCellStyles && (
              <button
                type="button"
                onClick={() => setPaletteOpen((v) => !v)}
                className={`p-1.5 rounded-lg border transition-colors ${
                  paletteOpen
                    ? 'bg-amber-100 border-amber-400 text-amber-900'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                }`}
                title={de ? 'Farbpalette' : 'Renk Paleti'}
              >
                <Palette className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              disabled={!filtered.length || downloadingAll}
              onClick={handleDownloadCombined}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-40"
            >
              {downloadingAll ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileDown className="w-3.5 h-3.5" />
              )}
              {de ? 'Gesamt-PDF' : 'Toplu PDF'} ({filtered.length})
            </button>
          </div>
        </div>

        {/* Admin Direct Camera → PDF Capture Bar */}
        {isAdmin && (
          <div
            className="bg-slate-50 border border-slate-200 rounded-xl p-3 sm:p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_150px_auto] gap-2.5 items-end">
              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-slate-700">
                  {de ? 'Bezeichnung / Rechnungsnotiz (optional)' : 'Fatura Açıklaması (isteğe bağlı)'}
                </span>
                <input
                  type="text"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder={
                    de
                      ? 'z. B. Belkaw Gasabrechnung, Handwerker...'
                      : 'Örn. Belkaw gaz faturası, tamirat...'
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-slate-700">
                  {de ? 'Datum' : 'Tarih'}
                </span>
                <input
                  type="date"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-900 font-mono-num"
                />
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() =>
                    setCameraModalTarget({
                      kind: 'archiv',
                      defaultMode: 'document',
                      title: de ? 'Rechnung scannen / Foto aufnehmen' : 'Fatura Tara / Fotoğraf Çek',
                    })
                  }
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-bold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50"
                >
                  {uploading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Camera className="w-4 h-4" />
                  )}
                  {de ? 'Kamera' : 'Kamera'}
                </button>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => uploadInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold bg-white border border-slate-300 text-slate-800 rounded-lg hover:bg-slate-100 disabled:opacity-50"
                  title={de ? 'Bild aus Galerie wählen' : 'Galeriden resim seç'}
                >
                  <Upload className="w-4 h-4" />
                  <span className="hidden sm:inline">
                    {de ? 'Datei' : 'Dosya'}
                  </span>
                </button>
              </div>
            </div>

            {feedback && (
              <div
                className={`px-3 py-2 rounded-lg text-xs font-semibold border ${
                  feedback.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                }`}
              >
                {feedback.text}
              </div>
            )}
          </div>
        )}

        {/* Filter & Search Bar */}
        <div
          className="flex flex-wrap items-center justify-between gap-2.5 pt-1"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: de ? 'Alle' : 'Tümü' },
                { id: 'meters', label: de ? 'Zähler (3)' : 'Sayaçlar (3)' },
                { id: 'nebenkosten', label: de ? 'Nebenkosten' : 'Yan Giderler' },
                { id: 'kasse', label: de ? 'Kasse' : 'Kasa' },
                { id: 'archiv', label: de ? 'Sonstige' : 'Diğer Arşiv' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSourceFilter(tab.id)}
                className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                  sourceFilter === tab.id
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}

            <select
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-800"
            >
              <option value="all">{de ? 'Alle Jahre' : 'Tüm Yıllar'}</option>
              {availableYears.map((yr) => (
                <option key={yr} value={String(yr)}>
                  {yr}
                </option>
              ))}
            </select>
          </div>

          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder={de ? 'Nr., Notiz oder Datum suchen...' : 'No, açıklama veya tarih ara...'}
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-900"
            />
          </div>
        </div>
      </section>

      {/* Dedicated 3-Part Meter Readings Section (Gas / Wasser / Treppenhaus Strom) */}
      <section
        aria-label={de ? 'Zählerstände Nachweis' : 'Sayaç Fotoğrafları'}
        className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4"
        style={getStyle('archiv:meters')}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              {de
                ? 'Zählerstände (Nachweis für nächstes Jahr)'
                : 'Sayaç Fotoğrafları (Gelecek Yıl Tüketim Kanıtı)'}
            </h2>
            <p className="text-xs text-slate-500">
              {de
                ? 'Fotografieren Sie Gas-, Wasser- und Treppenhaus-Stromzähler getrennt. Jeder Stand wird automatisch als PDF archiviert und für die Nebenkosten-Statistik ausgewertet.'
                : 'Gaz, su ve merdiven elektrik sayaçlarının fotoğrafını ayrı ayrı çekin. Her kayıt otomatik PDF olarak arşivlenir ve Nebenkosten istatistiklerine aktarılır.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSourceFilter(sourceFilter === 'meters' ? 'all' : 'meters')}
            className="text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100 whitespace-nowrap"
          >
            {sourceFilter === 'meters'
              ? de
                ? 'Alle Dokumente zeigen'
                : 'Tüm belgeleri göster'
              : de
                ? 'Alle Zählerfotos filtern'
                : 'Sayaç kayıtlarını filtrele'}
          </button>
        </div>

        {meterFeedback && (
          <div
            className={`px-3 py-2 rounded-lg text-xs font-semibold border ${
              meterFeedback.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            {meterFeedback.text}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {(
            [
              {
                key: 'meter_gas' as const,
                title: de ? 'Gas-Zähler' : 'Gaz Sayacı',
                subtitle: de ? 'Belkaw · Heizung & Gas' : 'Belkaw · Isınma & Gaz',
                Icon: Flame,
                accent: 'border-orange-200 bg-orange-50/40',
                iconCls: 'bg-orange-100 text-orange-700',
                btnCls: 'bg-orange-600 hover:bg-orange-700 text-white',
                units: [
                  { value: 'm3' as MeterUnit, label: 'm³' },
                  { value: 'kWh' as MeterUnit, label: 'kWh' },
                ],
              },
              {
                key: 'meter_wasser' as const,
                title: de ? 'Wasserzähler' : 'Su Sayacı',
                subtitle: de ? 'Hauptwasser & Abwasser' : 'Ana Su & Atık Su',
                Icon: Droplets,
                accent: 'border-sky-200 bg-sky-50/40',
                iconCls: 'bg-sky-100 text-sky-700',
                btnCls: 'bg-sky-600 hover:bg-sky-700 text-white',
                units: [{ value: 'm3' as MeterUnit, label: 'm³' }],
              },
              {
                key: 'meter_strom' as const,
                title: de ? 'Treppenhaus Strom' : 'Merdiven Elektriği',
                subtitle: de ? 'Allgemeinstrom Zähler' : 'Ortak Alan Elektrik Sayacı',
                Icon: Zap,
                accent: 'border-violet-200 bg-violet-50/40',
                iconCls: 'bg-violet-100 text-violet-700',
                btnCls: 'bg-violet-600 hover:bg-violet-700 text-white',
                units: [{ value: 'kWh' as MeterUnit, label: 'kWh' }],
              },
            ]
          ).map((meter) => {
            const summary = meterSummaries[meter.key];
            const draft = meterInputs[meter.key];
            const targetYear = /^\d{4}-\d{2}-\d{2}$/.test(draft.date)
              ? parseInt(draft.date.slice(0, 4), 10)
              : selectedYear;
            const existingForYear =
              entries.find((e) => e.source === meter.key && e.year === targetYear) ?? null;
            const isSlotFull = Boolean(existingForYear);
            const isConfirmDelMeter =
              Boolean(existingForYear) && confirmDeleteMeterId === existingForYear?.id;
            const isUploadingThis = uploadingMeter === meter.key;
            const MeterIcon = meter.Icon;
            return (
              <div
                key={meter.key}
                className={`rounded-xl border p-3.5 flex flex-col justify-between gap-3 ${meter.accent}`}
              >
                {/* Hidden per-meter camera & gallery inputs */}
                <input
                  ref={(el) => {
                    meterCameraRefs.current[meter.key] = el;
                  }}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleCaptureMeterFile(meter.key, f);
                    e.target.value = '';
                  }}
                />
                <input
                  ref={(el) => {
                    meterFileRefs.current[meter.key] = el;
                  }}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleCaptureMeterFile(meter.key, f);
                    e.target.value = '';
                  }}
                />

                <div className="space-y-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${meter.iconCls}`}>
                      <MeterIcon className="w-4.5 h-4.5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-slate-900 leading-tight truncate">
                        {meter.title}
                      </h3>
                      <p className="text-[11px] text-slate-500 truncate">
                        {meter.subtitle}
                      </p>
                    </div>
                    <span
                      className={`ml-auto text-[11px] font-mono-num font-semibold px-1.5 py-0.5 rounded border ${
                        isSlotFull
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-white border-slate-200 text-slate-600'
                      }`}
                      title={`${targetYear}: ${isSlotFull ? '1/1' : '0/1'}`}
                    >
                      {isSlotFull ? '1/1' : '0/1'}
                    </span>
                  </div>

                  {/* Active year photo thumbnail preview (max 1 photo per slot/year) */}
                  {existingForYear ? (
                    <button
                      type="button"
                      onClick={() => setPreviewDoc(existingForYear)}
                      onMouseEnter={(e) => handleThumbEnter(e, existingForYear)}
                      onMouseMove={handleThumbMove}
                      onMouseLeave={handleThumbLeave}
                      className="relative w-full h-28 rounded-lg overflow-hidden border border-slate-200 bg-white group text-left cursor-zoom-in"
                    >
                      <img
                        src={existingForYear.imageDataUrl}
                        alt={existingForYear.label}
                        className="w-full h-full object-cover group-hover:scale-[1.06] transition-transform duration-200"
                      />
                      <span className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded bg-slate-900/85 text-white text-[10px] font-mono-num font-semibold">
                        {existingForYear.date}
                        {typeof existingForYear.meterValue === 'number'
                          ? ` · ${existingForYear.meterValue} ${formatMeterUnit(existingForYear.meterUnit)}`
                          : ''}
                      </span>
                    </button>
                  ) : (
                    <div className="w-full h-28 rounded-lg border border-dashed border-slate-300 bg-white/70 flex flex-col items-center justify-center text-slate-400 gap-1 text-xs">
                      <Camera className="w-5 h-5" />
                      <span>
                        {de
                          ? `Noch kein Foto (${targetYear})`
                          : `${targetYear} için fotoğraf yok`}
                      </span>
                    </div>
                  )}

                  {/* YoY / Previous Reading Nachweis */}
                  <div className="text-[11px] bg-white/80 border border-slate-200/80 rounded-lg px-2.5 py-1.5 space-y-0.5 text-slate-700 font-mono-num">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-sans text-slate-500">
                        {de ? 'Letzter Stand:' : 'Son Okuma:'}
                      </span>
                      <span className="font-bold text-slate-900">
                        {summary.latest && typeof summary.latest.meterValue === 'number'
                          ? `${summary.latest.meterValue} ${formatMeterUnit(summary.latest.meterUnit)}`
                          : summary.latest
                            ? summary.latest.date
                            : '—'}
                      </span>
                    </div>
                    {summary.deltaFromPrevious !== null && summary.previousReading && (
                      <div className="flex items-center justify-between gap-2 text-emerald-800">
                        <span className="font-sans">
                          {de ? 'Verbrauch (Δ):' : 'Tüketim Farkı (Δ):'}
                        </span>
                        <span className="font-bold">
                          +{summary.deltaFromPrevious}{' '}
                          {formatMeterUnit(summary.latest?.meterUnit || summary.previousReading.meterUnit)}
                        </span>
                      </div>
                    )}
                    {summary.previousYearLatest && (
                      <div className="flex items-center justify-between gap-2 text-slate-500">
                        <span className="font-sans">
                          {de ? `Vorjahr (${summary.previousYearLatest.year}):` : `Önceki yıl (${summary.previousYearLatest.year}):`}
                        </span>
                        <span>
                          {typeof summary.previousYearLatest.meterValue === 'number'
                            ? `${summary.previousYearLatest.meterValue} ${formatMeterUnit(summary.previousYearLatest.meterUnit)}`
                            : summary.previousYearLatest.date}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Admin capture inputs */}
                {isAdmin && (
                  <div className="space-y-2 pt-1 border-t border-slate-200/70">
                    <div className="grid grid-cols-[1fr_72px] gap-1.5">
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        value={draft.value}
                        onChange={(e) =>
                          setMeterInputs((prev) => ({
                            ...prev,
                            [meter.key]: { ...prev[meter.key], value: e.target.value },
                          }))
                        }
                        placeholder={de ? 'Zählerstand (opt.)' : 'Sayaç değeri (ops.)'}
                        aria-label={`${meter.title} ${de ? 'Zählerstand' : 'Sayaç değeri'}`}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-900 font-mono-num"
                      />
                      <select
                        value={draft.unit}
                        onChange={(e) =>
                          setMeterInputs((prev) => ({
                            ...prev,
                            [meter.key]: {
                              ...prev[meter.key],
                              unit: e.target.value as MeterUnit,
                            },
                          }))
                        }
                        aria-label={`${meter.title} ${de ? 'Einheit' : 'Birim'}`}
                        className="px-1.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-900 font-semibold"
                      >
                        {meter.units.map((u) => (
                          <option key={u.value} value={u.value}>
                            {u.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="date"
                        value={draft.date}
                        onChange={(e) =>
                          setMeterInputs((prev) => ({
                            ...prev,
                            [meter.key]: { ...prev[meter.key], date: e.target.value },
                          }))
                        }
                        aria-label={`${meter.title} ${de ? 'Datum' : 'Tarih'}`}
                        className="px-2 py-1.5 text-[11px] border border-slate-300 rounded-lg bg-white text-slate-900 font-mono-num"
                      />
                      <input
                        type="text"
                        value={draft.note}
                        onChange={(e) =>
                          setMeterInputs((prev) => ({
                            ...prev,
                            [meter.key]: { ...prev[meter.key], note: e.target.value },
                          }))
                        }
                        placeholder={de ? 'Notiz (opt.)' : 'Not (ops.)'}
                        aria-label={`${meter.title} ${de ? 'Notiz' : 'Not'}`}
                        className="px-2 py-1.5 text-[11px] border border-slate-300 rounded-lg bg-white text-slate-900"
                      />
                    </div>

                    {isSlotFull && existingForYear && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                          <span className="font-medium">
                            {de
                              ? `1/1 Foto vorhanden (${targetYear}). Für ein neues Foto bitte zuerst löschen.`
                              : `1/1 fotoğraf mevcut (${targetYear}). Yeni fotoğraf için önce silin.`}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDeleteMeterId(
                                isConfirmDelMeter ? null : existingForYear.id
                              )
                            }
                            className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold"
                            title={de ? 'Löschen' : 'Sil'}
                          >
                            <Trash2 className="w-3 h-3" />
                            {de ? 'Löschen' : 'Sil'}
                          </button>
                        </div>

                        {isConfirmDelMeter && (
                          <div className="flex items-center justify-between gap-2 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5 text-[11px] text-rose-900">
                            <span>
                              {de ? 'Zählerfoto löschen?' : 'Sayaç fotoğrafı silinsin mi?'}
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteMeterId(null)}
                                className="px-2 py-0.5 rounded bg-white border border-slate-300 text-slate-700"
                              >
                                {de ? 'Nein' : 'Hayır'}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDelete(existingForYear)}
                                className="px-2 py-0.5 rounded bg-rose-600 text-white font-semibold"
                              >
                                {de ? 'Ja' : 'Evet'}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex items-center gap-1.5">
                      {isSlotFull && existingForYear && (
                        <button
                          type="button"
                          disabled={savingMeter === meter.key}
                          onClick={() => void handleSaveMeterMeta(meter.key, existingForYear)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"
                        >
                          {savingMeter === meter.key ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Save className="w-3.5 h-3.5" />
                          )}
                          {de ? 'Speichern' : 'Kaydet'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isSlotFull || isUploadingThis || uploading}
                        onClick={() =>
                          setCameraModalTarget({
                            kind: meter.key,
                            defaultMode: 'photo',
                            title: meter.title,
                          })
                        }
                        className={`${
                          isSlotFull ? 'px-2.5' : 'flex-1 px-3'
                        } inline-flex items-center justify-center gap-1.5 py-2 text-xs font-bold rounded-lg disabled:opacity-50 disabled:cursor-not-allowed ${meter.btnCls}`}
                      >
                        {isUploadingThis ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Camera className="w-3.5 h-3.5" />
                        )}
                        {isSlotFull
                          ? '1/1'
                          : de
                            ? 'Foto'
                            : 'Çek'}
                      </button>
                      <button
                        type="button"
                        disabled={isSlotFull || isUploadingThis || uploading}
                        onClick={() => meterFileRefs.current[meter.key]?.click()}
                        className="inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-semibold rounded-lg bg-white border border-slate-300 text-slate-800 hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed"
                        title={de ? 'Datei wählen' : 'Galeriden seç'}
                        aria-label={`${meter.title} ${de ? 'Datei wählen' : 'Galeriden seç'}`}
                      >
                        <Upload className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Numbered Archive List */}
      <section className="space-y-3">
        {filtered.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
            <FileText className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">
              {de
                ? 'Keine archivierten Rechnungen gefunden.'
                : 'Henüz arşivlenmiş fatura bulunamadı.'}
            </p>
            <p className="text-xs text-slate-500">
              {de
                ? 'Fotografieren Sie oben oder direkt in Nebenkosten / Kasse eine Rechnung – sie erscheint hier automatisch als nummeriertes PDF.'
                : 'Yukarıdan veya Nebenkosten / Kasa sayfasından bir fatura çektiğinizde otomatik numaralanıp PDF olarak burada listelenir.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {filtered.map((item) => {
              const badge = sourceBadge(item.source);
              const isConfirmDel = confirmDeleteId === item.id;
              return (
                <div
                  key={item.id}
                  className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs flex flex-col"
                >
                  <button
                    type="button"
                    onClick={() => setPreviewDoc(item)}
                    onMouseEnter={(e) => handleThumbEnter(e, item)}
                    onMouseMove={handleThumbMove}
                    onMouseLeave={handleThumbLeave}
                    className="relative h-36 w-full bg-slate-100 border-b border-slate-200 overflow-hidden group text-left cursor-zoom-in"
                  >
                    <img
                      src={item.imageDataUrl}
                      alt={item.label}
                      className="w-full h-full object-cover group-hover:scale-[1.06] transition-transform duration-200"
                    />
                    <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-slate-900/90 text-white text-[11px] font-mono-num font-bold shadow">
                      {item.archiveNumber}
                    </span>
                    <span
                      className={`absolute top-2 right-2 px-2 py-0.5 rounded border text-[10px] font-bold ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                  </button>

                  <div className="p-3.5 space-y-2.5 flex-1 flex flex-col justify-between">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 font-mono-num">
                        <span>{item.date}</span>
                        <span
                          className={`font-semibold px-1.5 py-0.5 rounded text-[10px] border ${
                            isJpgEntry(item)
                              ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                              : 'text-red-700 bg-red-50 border-red-200'
                          }`}
                        >
                          {isJpgEntry(item) ? 'JPEG' : 'PDF'}
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 break-words leading-snug">
                        {item.label}
                      </h3>
                      {typeof item.meterValue === 'number' && (
                        <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-mono-num font-bold text-slate-800">
                          {de ? 'Stand:' : 'Değer:'} {item.meterValue}{' '}
                          {formatMeterUnit(item.meterUnit)}
                        </div>
                      )}
                      <p className="text-[10px] text-slate-400 truncate font-mono-num">
                        {item.fileName}
                      </p>
                    </div>

                    <div className="space-y-2 pt-1 border-t border-slate-100">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPreviewDoc(item)}
                          className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          {de ? 'Öffnen' : 'Aç'}
                        </button>
                        <button
                          type="button"
                          disabled={downloadingId === item.id}
                          onClick={() =>
                            isJpgEntry(item)
                              ? downloadArchivJpeg(item)
                              : void handleDownloadPdf(item)
                          }
                          className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
                        >
                          {downloadingId === item.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Download className="w-3.5 h-3.5" />
                          )}
                          {isJpgEntry(item) ? 'JPEG' : 'PDF'}
                        </button>
                        {isAdmin && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingDoc(item);
                                setEditLabel(item.label);
                                setEditDate(item.date);
                                setEditMeterValue(
                                  typeof item.meterValue === 'number'
                                    ? String(item.meterValue)
                                    : ''
                                );
                                setEditMeterUnit(item.meterUnit || '');
                                setEditError(null);
                              }}
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                              title={de ? 'Bearbeiten' : 'Düzenle'}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDeleteId(isConfirmDel ? null : item.id)
                              }
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-rose-600 hover:bg-rose-50 hover:border-rose-200"
                              title={de ? 'Löschen' : 'Sil'}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>

                      {isConfirmDel && (
                        <div className="flex items-center justify-between gap-2 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5 text-[11px] text-rose-900">
                          <span>{de ? 'Löschen?' : 'Silinsin mi?'}</span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-0.5 rounded bg-white border border-slate-300 text-slate-700"
                            >
                              {de ? 'Nein' : 'Hayır'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDelete(item)}
                              className="px-2 py-0.5 rounded bg-rose-600 text-white font-semibold"
                            >
                              {de ? 'Ja' : 'Evet'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Zoomable Image Preview Modal (replaces blocked PDF iframe) */}
      {previewDoc && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-2 sm:p-4 no-print"
          onClick={() => setPreviewDoc(null)}
        >
          <div
            className="bg-white rounded-xl border border-slate-200 w-full max-w-5xl h-[92dvh] flex flex-col shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 bg-slate-50 shrink-0">
              <div className="min-w-0">
                <div className="text-xs font-mono-num font-bold text-slate-500">
                  {previewDoc.archiveNumber} · {previewDoc.date}
                  {typeof previewDoc.meterValue === 'number'
                    ? ` · ${previewDoc.meterValue} ${formatMeterUnit(previewDoc.meterUnit)}`
                    : ''}
                </div>
                <div className="text-sm font-bold text-slate-900 truncate">
                  {previewDoc.label}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <div className="inline-flex items-center bg-white border border-slate-300 rounded-lg overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setPreviewZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))}
                    className="p-1.5 text-slate-700 hover:bg-slate-100"
                    title={de ? 'Verkleinern' : 'Küçült'}
                    aria-label={de ? 'Verkleinern' : 'Küçült'}
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewZoom(1)}
                    className="px-2 py-1 text-[11px] font-mono-num font-bold text-slate-800 border-x border-slate-200 hover:bg-slate-100"
                    title={de ? 'Standardgröße (100%)' : 'Varsayılan boyut'}
                  >
                    {Math.round(previewZoom * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewZoom((z) => Math.min(4, Math.round((z + 0.25) * 100) / 100))}
                    className="p-1.5 text-slate-700 hover:bg-slate-100"
                    title={de ? 'Vergrößern' : 'Büyüt'}
                    aria-label={de ? 'Vergrößern' : 'Büyüt'}
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewZoom((z) => (z > 1.5 ? 1 : 2))}
                    className="p-1.5 text-slate-700 border-l border-slate-200 hover:bg-slate-100"
                    title={de ? 'Einpassen / 200%' : 'Sığdır / %200'}
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                {isJpgEntry(previewDoc) && (
                  <button
                    type="button"
                    onClick={() => downloadArchivJpeg(previewDoc)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {de ? 'JPEG' : 'JPEG'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleDownloadPdf(previewDoc)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800"
                >
                  <Download className="w-3.5 h-3.5" />
                  {de ? 'PDF speichern' : 'PDF İndir'}
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDoc(null)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                  aria-label={de ? 'Schließen' : 'Kapat'}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 bg-slate-900/95 overflow-auto p-3 sm:p-5 flex items-start justify-center">
              <img
                src={previewDoc.imageDataUrl}
                alt={previewDoc.label}
                onClick={() => setPreviewZoom((z) => (z >= 2 ? 1 : z + 0.75))}
                style={{
                  width: previewZoom === 1 ? 'auto' : `${previewZoom * 100}%`,
                  maxWidth: previewZoom === 1 ? '100%' : 'none',
                  maxHeight: previewZoom === 1 ? '100%' : 'none',
                }}
                className={`object-contain rounded-lg shadow-2xl bg-white transition-all duration-150 ${
                  previewZoom >= 2 ? 'cursor-zoom-out' : 'cursor-zoom-in'
                }`}
              />
            </div>
          </div>
        </div>
      )}

      {/* Desktop Mouse-Hover Magnification Popover */}
      {hoverPreview && !previewDoc && (
        <div
          className="hidden md:block fixed z-[60] pointer-events-none rounded-xl overflow-hidden border-2 border-white shadow-2xl bg-white w-[360px] max-h-[420px]"
          style={{
            left: Math.min(
              typeof window !== 'undefined' ? window.innerWidth - 384 : hoverPreview.x + 20,
              Math.max(12, hoverPreview.x + 24)
            ),
            top: Math.min(
              typeof window !== 'undefined' ? window.innerHeight - 440 : hoverPreview.y - 100,
              Math.max(12, hoverPreview.y - 180)
            ),
          }}
        >
          <img
            src={hoverPreview.doc.imageDataUrl}
            alt={hoverPreview.doc.label}
            className="w-full max-h-[370px] object-contain bg-slate-950/5"
          />
          <div className="px-2.5 py-1.5 bg-slate-900 text-white text-[11px] flex items-center justify-between gap-2">
            <span className="truncate font-semibold">{hoverPreview.doc.label}</span>
            <span className="font-mono-num shrink-0 opacity-85">{hoverPreview.doc.date}</span>
          </div>
        </div>
      )}

      {/* Live Camera & Document Scanner Modal */}
      {cameraModalTarget && (
        <CameraScannerModal
          lang={lang}
          title={cameraModalTarget.title}
          defaultMode={cameraModalTarget.defaultMode}
          onCapture={async (file, scanMode) => {
            if (cameraModalTarget.kind === 'archiv') {
              await handleCaptureFile(file, scanMode);
            } else {
              await handleCaptureMeterFile(cameraModalTarget.kind, file, scanMode);
            }
          }}
          onClose={() => setCameraModalTarget(null)}
        />
      )}

      {/* Edit Metadata Modal */}
      {editingDoc && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4 no-print"
          onClick={() => setEditingDoc(null)}
        >
          <div
            className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {editingDoc.archiveNumber} · {de ? 'Bearbeiten' : 'Düzenle'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingDoc(null)}
                className="p-1 text-slate-500 hover:bg-slate-100 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-slate-700">
                {de ? 'Bezeichnung' : 'Açıklama'}
              </span>
              <input
                type="text"
                value={editLabel}
                onChange={(e) => setEditLabel(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </label>
            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-slate-700">
                {de ? 'Datum' : 'Tarih'}
              </span>
              <input
                type="date"
                value={editDate}
                onChange={(e) => {
                  setEditDate(e.target.value);
                  setEditError(null);
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
              />
            </label>
            {editError && (
              <div className="px-3 py-2 rounded-lg text-xs font-semibold border bg-rose-50 border-rose-200 text-rose-900">
                {editError}
              </div>
            )}
            {isMeterSource(editingDoc.source) && (
              <div className="grid grid-cols-[1fr_96px] gap-2">
                <label className="block space-y-1 text-xs">
                  <span className="font-semibold text-slate-700">
                    {de ? 'Zählerstand' : 'Sayaç Değeri'}
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={editMeterValue}
                    onChange={(e) => setEditMeterValue(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span className="font-semibold text-slate-700">
                    {de ? 'Einheit' : 'Birim'}
                  </span>
                  <select
                    value={editMeterUnit}
                    onChange={(e) => setEditMeterUnit(e.target.value as MeterUnit)}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="m3">m³</option>
                    <option value="kWh">kWh</option>
                    <option value="">—</option>
                  </select>
                </label>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingDoc(null)}
                className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg"
              >
                {de ? 'Abbrechen' : 'İptal'}
              </button>
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => void handleSaveEdit()}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {de ? 'Speichern' : 'Kaydet'}
              </button>
            </div>
          </div>
        </div>
      )}

      {activeColorTarget && onSaveCellStyles && (
        <ColorPopover
          lang={lang}
          targetLabel={activeColorTarget.label}
          currentStyle={cellStyles[activeColorTarget.key] || {}}
          onChange={(next) => {
            void onSaveCellStyles({
              ...cellStyles,
              [activeColorTarget.key]: next,
            });
          }}
          onReset={() => {
            const nextStyles = { ...cellStyles };
            delete nextStyles[activeColorTarget.key];
            void onSaveCellStyles(nextStyles);
            setActiveColorTarget(null);
          }}
          onClose={() => setActiveColorTarget(null)}
        />
      )}
    </div>
  );
};
