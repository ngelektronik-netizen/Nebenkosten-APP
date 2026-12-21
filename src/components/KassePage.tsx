import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Edit3,
  FileText,
  History,
  Image as ImageIcon,
  Loader2,
  Minus,
  Palette,
  Plus,
  Printer,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BuildingConfig,
  CellStyleOverride,
  KasseEntry,
  KasseEntryType,
} from '../types/app';
import { formatEur, formatSignedEur } from '../lib/calculations';
import { type Lang, useT } from '../lib/i18n';
import { MONTH_NAMES_DE, MONTH_NAMES_TR } from '../lib/nrwCalendar';
import { captureElementAsPng, sanitizeFilename } from '../lib/screenshot';
import { deleteReceiptPhoto, uploadReceiptPhoto, type CaptureScanMode } from '../lib/receipts';
import { ColorPopover, type ColorScope } from './ColorPopover';
import { ReceiptViewerModal } from './ReceiptViewerModal';
import { CameraScannerModal } from './CameraScannerModal';

interface KassePageProps {
  lang: Lang;
  userId: string;
  isAdmin: boolean;
  building: BuildingConfig;
  entries: KasseEntry[];
  availableYears: number[];
  selectedYear: number;
  onAddEntry: (entry: {
    type: KasseEntryType;
    amount: number;
    date: string;
    note: string;
    receiptId?: string;
  }) => Promise<void>;
  onUpdateEntry: (
    entry: KasseEntry,
    updates: {
      type: KasseEntryType;
      amount: number;
      date: string;
      note: string;
      receiptId?: string;
    }
  ) => Promise<void>;
  onDeleteEntry: (entryId: string) => Promise<void>;
  onOpenPrintModal: () => void;
  onOpenScreenshotModal?: () => void;
  onSaveKasseSnapshot?: () => Promise<void>;
  onOpenRevision?: () => void;
  cellStyles?: Record<string, CellStyleOverride>;
  onSaveCellStyles?: (next: Record<string, CellStyleOverride>) => Promise<void>;
  registerGlobalSave?: (handler: (() => Promise<boolean | void>) | null) => void;
}

type KasseSectionKey = 'kasseHeader' | 'kasseKpi' | 'kasseTable';

function getTodayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const KassePage: React.FC<KassePageProps> = ({
  lang,
  userId,
  isAdmin,
  building,
  entries,
  availableYears,
  selectedYear,
  onAddEntry,
  onUpdateEntry,
  onDeleteEntry,
  onOpenPrintModal,
  onOpenScreenshotModal,
  onSaveKasseSnapshot,
  onOpenRevision,
  cellStyles = {},
  onSaveCellStyles,
  registerGlobalSave,
}) => {
  const de = lang === 'de';
  const t = useT(lang);
  const monthNames = de ? MONTH_NAMES_DE : MONTH_NAMES_TR;

  const [yearFilter, setYearFilter] = useState<string>('all');
  const [monthFilter, setMonthFilter] = useState<string>('all');

  // Quick entry form state
  const [formOpen, setFormOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<KasseEntry | null>(null);
  const [entryType, setEntryType] = useState<KasseEntryType>('in');
  const [amountInput, setAmountInput] = useState('');
  const amountInputRef = useRef(amountInput);
  amountInputRef.current = amountInput;
  const [dateInput, setDateInput] = useState(getTodayIso());
  const [noteInput, setNoteInput] = useState('');
  const [pendingReceiptFile, setPendingReceiptFile] = useState<File | null>(null);
  const [pendingReceiptScanMode, setPendingReceiptScanMode] = useState<CaptureScanMode>('document');
  const [pendingReceiptPreview, setPendingReceiptPreview] = useState<string | null>(null);
  const [existingReceiptId, setExistingReceiptId] = useState<string>('');
  const [removeExistingReceipt, setRemoveExistingReceipt] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Quick row receipt upload, live camera modal & viewer modal state
  const [uploadingRowId, setUploadingRowId] = useState<string | null>(null);
  const [viewerTarget, setViewerTarget] = useState<KasseEntry | null>(null);
  const [cameraModalTarget, setCameraModalTarget] = useState<
    { kind: 'form' } | { kind: 'row'; entry: KasseEntry } | null
  >(null);
  const formCameraInputRef = useRef<HTMLInputElement>(null);
  const rowCameraInputRef = useRef<HTMLInputElement>(null);
  const rowUploadEntryRef = useRef<KasseEntry | null>(null);

  // Report modal state
  const [showReport, setShowReport] = useState(false);
  const [reportPrintMode, setReportPrintMode] = useState(false);
  const [savingShot, setSavingShot] = useState(false);
  const [savingSnapshot, setSavingSnapshot] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);

  const mainCaptureRef = useRef<HTMLDivElement>(null);
  const reportCaptureRef = useRef<HTMLDivElement>(null);

  // Per-section color customization state
  const [activePaletteSection, setActivePaletteSection] =
    useState<KasseSectionKey | null>(null);
  const [colorScope, setColorScope] = useState<ColorScope>('cell');
  const [activeColorTarget, setActiveColorTarget] = useState<{
    key: string;
    label: string;
    rowKeys?: string[];
    colKeys?: string[];
  } | null>(null);

  const getStyle = (
    key: string,
    fallback?: React.CSSProperties
  ): React.CSSProperties => {
    const ov = cellStyles[key];
    return {
      ...fallback,
      ...(ov?.bg ? { backgroundColor: ov.bg } : {}),
      ...(ov?.text ? { color: ov.text } : {}),
      ...(ov?.border ? { borderColor: ov.border } : {}),
    };
  };

  const getBorderStyle = (sectionKey: KasseSectionKey): React.CSSProperties => {
    const ov = cellStyles[`kasse:border:${sectionKey}`];
    return ov?.border ? { borderColor: ov.border } : {};
  };

  const handleStyleTargetClick = (
    e: React.MouseEvent,
    section: KasseSectionKey,
    key: string,
    label: string,
    rowKeys?: string[],
    colKeys?: string[]
  ) => {
    if (activePaletteSection !== section || !isAdmin) return;
    e.stopPropagation();
    setActiveColorTarget({ key, label, rowKeys, colKeys });
  };

  const updateCellStylesBatch = async (
    keys: string[],
    next: CellStyleOverride
  ) => {
    if (!onSaveCellStyles) return;
    const nextStyles = { ...cellStyles };
    keys.forEach((k) => {
      nextStyles[k] = next;
    });
    await onSaveCellStyles(nextStyles);
  };

  const resetCellStylesBatch = async (keys: string[]) => {
    if (!onSaveCellStyles) return;
    const nextStyles = { ...cellStyles };
    keys.forEach((k) => {
      delete nextStyles[k];
    });
    await onSaveCellStyles(nextStyles);
    setActiveColorTarget(null);
  };

  const renderSectionPaletteButton = (
    section: KasseSectionKey,
    sectionTitle: string
  ) => {
    if (!isAdmin || !onSaveCellStyles) return null;
    const isActive = activePaletteSection === section;
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setActivePaletteSection(isActive ? null : section);
        }}
        title={`${sectionTitle} · ${de ? 'Farbpalette' : 'Renk Paleti'}`}
        aria-label={`${sectionTitle} ${de ? 'Farbpalette' : 'Renk Paleti'}`}
        className={`p-1.5 rounded-lg border transition-colors no-print ${
          isActive
            ? 'bg-amber-100 border-amber-400 text-amber-900'
            : 'bg-white/90 border-slate-300 text-slate-700 hover:bg-slate-100'
        }`}
      >
        <Palette className="w-3.5 h-3.5" />
      </button>
    );
  };

  const renderColorModeBar = (rounded = false) => (
    <div
      onClick={(e) => e.stopPropagation()}
      className={`${
        rounded
          ? 'px-4 py-2 border border-amber-200 rounded-lg'
          : 'px-5 py-2 border-b border-amber-200'
      } bg-amber-50 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2 no-print`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span>{t.colorModeActive}</span>
        <div className="inline-flex items-center gap-1 bg-white/80 p-0.5 rounded border border-amber-200">
          {(['cell', 'row', 'col'] as ColorScope[]).map((sc) => {
            const label =
              sc === 'cell'
                ? t.colorScopeCell
                : sc === 'row'
                  ? t.colorScopeRow
                  : t.colorScopeCol;
            return (
              <button
                key={sc}
                type="button"
                onClick={() => setColorScope(sc)}
                className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
                  colorScope === sc
                    ? 'bg-amber-600 text-white'
                    : 'text-amber-900 hover:bg-amber-100'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>
      <button
        type="button"
        onClick={() => setActivePaletteSection(null)}
        className="px-2.5 py-1 bg-white border border-amber-300 rounded font-medium hover:bg-amber-100"
      >
        {t.finish}
      </button>
    </div>
  );

  const allYears = useMemo(() => {
    const s = new Set<number>([...availableYears, selectedYear]);
    entries.forEach((e) => {
      if (e.year >= 2000 && e.year <= 2100) s.add(e.year);
    });
    return Array.from(s).sort((a, b) => a - b);
  }, [availableYears, selectedYear, entries]);

  // Overall totals (all time Kassenbilanz)
  const overallTotals = useMemo(() => {
    let income = 0;
    let expense = 0;
    entries.forEach((e) => {
      if (e.type === 'in') income += e.amount;
      else expense += e.amount;
    });
    return {
      income: Math.round(income * 100) / 100,
      expense: Math.round(expense * 100) / 100,
      balance: Math.round((income - expense) * 100) / 100,
    };
  }, [entries]);

  // Filtered entries sorted chronologically for running balance
  const filteredWithBalance = useMemo(() => {
    const filtered = entries.filter((e) => {
      if (yearFilter !== 'all' && String(e.year) !== yearFilter) return false;
      if (monthFilter !== 'all') {
        const m = e.date.slice(5, 7);
        if (m !== monthFilter) return false;
      }
      return true;
    });

    const asc = [...filtered].sort((a, b) => {
      const cmp = a.date.localeCompare(b.date);
      if (cmp !== 0) return cmp;
      return a.id.localeCompare(b.id);
    });

    let running = 0;
    const withBal = asc.map((entry) => {
      running += entry.type === 'in' ? entry.amount : -entry.amount;
      return {
        ...entry,
        runningBalance: Math.round(running * 100) / 100,
      };
    });

    let income = 0;
    let expense = 0;
    filtered.forEach((e) => {
      if (e.type === 'in') income += e.amount;
      else expense += e.amount;
    });

    return {
      asc: withBal,
      desc: [...withBal].reverse(),
      income: Math.round(income * 100) / 100,
      expense: Math.round(expense * 100) / 100,
      balance: Math.round((income - expense) * 100) / 100,
    };
  }, [entries, yearFilter, monthFilter]);

  const clearPendingFile = () => {
    if (pendingReceiptPreview) {
      URL.revokeObjectURL(pendingReceiptPreview);
    }
    setPendingReceiptFile(null);
    setPendingReceiptPreview(null);
  };

  const handleFormReceiptSelected = (
    file: File | undefined,
    scanMode: CaptureScanMode = 'document'
  ) => {
    if (!file) return;
    if (pendingReceiptPreview) {
      URL.revokeObjectURL(pendingReceiptPreview);
    }
    setPendingReceiptFile(file);
    setPendingReceiptScanMode(scanMode);
    setPendingReceiptPreview(URL.createObjectURL(file));
    setRemoveExistingReceipt(false);
  };

  const handleQuickRowReceiptUpload = async (
    entry: KasseEntry,
    file: File | undefined,
    scanMode: CaptureScanMode = 'document'
  ) => {
    if (!file || !isAdmin) return;
    setUploadingRowId(entry.id);
    try {
      const receiptId = await uploadReceiptPhoto({
        source: 'kasse',
        refId: entry.id,
        label: entry.note || `Kasse ${entry.date}`,
        file,
        userId,
        existingReceiptId: entry.receiptId || undefined,
        scanMode,
      });
      await onUpdateEntry(entry, {
        type: entry.type,
        amount: entry.amount,
        date: entry.date,
        note: entry.note,
        receiptId,
      });
    } catch (err) {
      console.error('Receipt upload failed:', err);
    } finally {
      setUploadingRowId(null);
    }
  };

  const openNewForm = (type: KasseEntryType) => {
    setEditingEntry(null);
    setEntryType(type);
    setAmountInput('');
    setDateInput(getTodayIso());
    setNoteInput('');
    clearPendingFile();
    setExistingReceiptId('');
    setRemoveExistingReceipt(false);
    setFormError(null);
    setFormOpen(true);
  };

  const openEditForm = (entry: KasseEntry) => {
    setEditingEntry(entry);
    setEntryType(entry.type);
    setAmountInput(String(entry.amount));
    setDateInput(entry.date);
    setNoteInput(entry.note);
    clearPendingFile();
    setExistingReceiptId(entry.receiptId || '');
    setRemoveExistingReceipt(false);
    setFormError(null);
    setFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const parsed = parseFloat(amountInput.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 1000000) {
      setFormError(
        de
          ? 'Bitte geben Sie einen gültigen positiven Betrag ein.'
          : 'Lütfen geçerli bir pozitif tutar girin.'
      );
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
      setFormError(
        de
          ? 'Bitte wählen Sie ein gültiges Datum.'
          : 'Lütfen geçerli bir tarih seçin.'
      );
      return;
    }

    setSaving(true);
    try {
      let nextReceiptId: string | undefined = existingReceiptId || undefined;

      if (pendingReceiptFile) {
        const refId = editingEntry?.id || `k_${Date.now()}`;
        nextReceiptId = await uploadReceiptPhoto({
          source: 'kasse',
          refId,
          label: noteInput.trim() || `Kasse ${dateInput}`,
          file: pendingReceiptFile,
          userId,
          scanMode: pendingReceiptScanMode,
          existingReceiptId:
            editingEntry?.receiptId && !removeExistingReceipt
              ? editingEntry.receiptId
              : undefined,
        });
      } else if (editingEntry && removeExistingReceipt && existingReceiptId) {
        try {
          await deleteReceiptPhoto(existingReceiptId);
        } catch {
          // non-fatal cleanup error
        }
        nextReceiptId = '';
      }

      const payload = {
        type: entryType,
        amount: Math.round(parsed * 100) / 100,
        date: dateInput,
        note: noteInput.trim().slice(0, 300),
        ...(nextReceiptId !== undefined ? { receiptId: nextReceiptId } : {}),
      };
      if (editingEntry) {
        await onUpdateEntry(editingEntry, payload);
      } else {
        await onAddEntry(payload);
      }
      setFormOpen(false);
      setEditingEntry(null);
      setAmountInput('');
      setNoteInput('');
      clearPendingFile();
      setExistingReceiptId('');
      setRemoveExistingReceipt(false);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : de
            ? 'Speichern fehlgeschlagen.'
            : 'Kayıt sırasında hata oluştu.'
      );
    } finally {
      setSaving(false);
    }
  };

  const formOpenRef = useRef(formOpen);
  formOpenRef.current = formOpen;
  const handleSubmitRef = useRef(handleSubmit);
  handleSubmitRef.current = handleSubmit;

  useEffect(() => {
    if (!registerGlobalSave) return;
    registerGlobalSave(async () => {
      if (!isAdmin) return false;
      if (formOpenRef.current && amountInputRef.current.trim() !== '') {
        await handleSubmitRef.current({ preventDefault: () => {} } as React.FormEvent);
        return true;
      }
      if (onSaveKasseSnapshot) {
        await onSaveKasseSnapshot();
        return true;
      }
      return false;
    });
    return () => registerGlobalSave(null);
  }, [registerGlobalSave, isAdmin, onSaveKasseSnapshot]);

  const handleSaveScreenshot = async (
    target: 'main' | 'report'
  ) => {
    const el = target === 'report' ? reportCaptureRef.current : mainCaptureRef.current;
    if (!el) return;
    setSavingShot(true);
    try {
      const period = yearFilter === 'all' ? 'Alle' : yearFilter;
      const suffix = target === 'report' ? 'Kassenbericht' : 'Kassenbilanz';
      await captureElementAsPng(
        el,
        sanitizeFilename(`${building.address}_${suffix}_${period}`)
      );
    } catch (err) {
      console.error('Screenshot failed:', err);
    } finally {
      setSavingShot(false);
    }
  };

  const handlePrintReport = () => {
    setReportPrintMode(true);
    setTimeout(() => {
      window.print();
      setReportPrintMode(false);
    }, 200);
  };

  const periodLabel =
    yearFilter === 'all'
      ? t.kasseAllYears
      : monthFilter === 'all'
        ? yearFilter
        : `${monthNames[parseInt(monthFilter, 10) - 1]} ${yearFilter}`;

  return (
    <div className="space-y-6">
      {/* Main view (hidden while printing standalone report modal) */}
      <div
        ref={mainCaptureRef}
        className={`space-y-6 ${reportPrintMode ? 'no-print' : ''}`}
      >
        {/* Header Toolbar */}
        <section
          onClick={(e) =>
            handleStyleTargetClick(
              e,
              'kasseHeader',
              'kasse:header',
              `${t.kasseTitle} · ${t.headerTargetSuffix}`
            )
          }
          className={`bg-white border border-slate-200 rounded-xl px-5 py-4 space-y-3 ${
            activePaletteSection === 'kasseHeader'
              ? 'cursor-pointer ring-1 ring-amber-400'
              : ''
          }`}
          style={{
            ...getStyle('kasse:header', { backgroundColor: '#ffffff' }),
            ...getBorderStyle('kasseHeader'),
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div
              onClick={(e) =>
                handleStyleTargetClick(
                  e,
                  'kasseHeader',
                  'kasse:header:title',
                  `${t.kasseTitle} · ${t.cellTargetSuffix}`
                )
              }
              style={getStyle('kasse:header:title')}
              className={
                activePaletteSection === 'kasseHeader'
                  ? 'cursor-pointer rounded px-1 hover:ring-1 hover:ring-amber-400'
                  : ''
              }
            >
              <p className="text-xs opacity-70">{building.address}</p>
              <h1 className="text-lg font-bold">{t.kasseTitle}</h1>
              <p className="text-xs opacity-70">{t.kasseSubtitle}</p>
            </div>

            <div
              className="flex flex-wrap items-center gap-2 no-print"
              onClick={(e) => e.stopPropagation()}
            >
              {activePaletteSection === 'kasseHeader' && isAdmin && (
                <button
                  type="button"
                  onClick={(e) =>
                    handleStyleTargetClick(
                      e,
                      'kasseHeader',
                      'kasse:border:kasseHeader',
                      `${t.kasseTitle} · ${t.borderColorBtn}`
                    )
                  }
                  className="px-2.5 py-1.5 text-xs font-medium bg-white text-slate-800 border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  {t.borderColorBtn}
                </button>
              )}
              {renderSectionPaletteButton('kasseHeader', t.kasseTitle)}

              {isAdmin && (
                <>
                  <button
                    type="button"
                    onClick={() => openNewForm('in')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                    {t.kasseAddIn}
                  </button>
                  <button
                    type="button"
                    onClick={() => openNewForm('out')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-rose-600 text-white rounded-lg hover:bg-rose-700 transition-colors"
                  >
                    <Minus className="w-4 h-4" />
                    {t.kasseAddOut}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      openNewForm('out');
                      setCameraModalTarget({ kind: 'form' });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    {t.takePhotoBtn}
                  </button>
                  {onSaveKasseSnapshot && (
                    <button
                      type="button"
                      disabled={savingSnapshot}
                      onClick={async () => {
                        setSavingSnapshot(true);
                        setSavedFeedback(null);
                        try {
                          await onSaveKasseSnapshot();
                          const nowStr = new Date().toLocaleTimeString(
                            de ? 'de-DE' : 'tr-TR',
                            { hour: '2-digit', minute: '2-digit' }
                          );
                          setSavedFeedback(
                            de
                              ? `Gespeichert (${nowStr})`
                              : `Kaydedildi (${nowStr})`
                          );
                          setTimeout(() => setSavedFeedback(null), 4000);
                        } finally {
                          setSavingSnapshot(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-blue-700 text-white rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors"
                    >
                      {savingSnapshot ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : savedFeedback ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Save className="w-3.5 h-3.5" />
                      )}
                      {savedFeedback || (de ? 'Speichern' : 'Kaydet')}
                    </button>
                  )}
                  {onOpenRevision && (
                    <button
                      type="button"
                      onClick={onOpenRevision}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-amber-50 border border-amber-300 text-amber-900 rounded-lg hover:bg-amber-100 transition-colors"
                    >
                      <History className="w-3.5 h-3.5" />
                      Revision
                    </button>
                  )}
                </>
              )}

              <button
                type="button"
                onClick={() => setShowReport(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors"
              >
                <FileText className="w-3.5 h-3.5" />
                {t.kasseReportBtn}
              </button>

              <button
                type="button"
                disabled={savingShot}
                onClick={() => {
                  if (onOpenScreenshotModal) {
                    onOpenScreenshotModal();
                  } else {
                    handleSaveScreenshot('main');
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50"
              >
                <Camera className="w-3.5 h-3.5" />
                {savingShot ? t.screenshotSaving : t.screenshotBtn}
              </button>

              <button
                type="button"
                onClick={onOpenPrintModal}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
              >
                <Printer className="w-3.5 h-3.5" />
                {t.print}
              </button>
            </div>
          </div>

          {activePaletteSection === 'kasseHeader' && isAdmin && renderColorModeBar(true)}
        </section>

        {/* Kassenbilanz KPI Cards */}
        <section className="space-y-2">
          {isAdmin && onSaveCellStyles && (
            <div className="flex items-center justify-end gap-1.5 no-print">
              {activePaletteSection === 'kasseKpi' && (
                <button
                  type="button"
                  onClick={(e) =>
                    handleStyleTargetClick(
                      e,
                      'kasseKpi',
                      'kasse:border:kasseKpi',
                      `${t.kasseBalance} · ${t.borderColorBtn}`
                    )
                  }
                  className="px-2 py-1 text-xs font-medium bg-white text-slate-800 border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  {t.borderColorBtn}
                </button>
              )}
              {renderSectionPaletteButton('kasseKpi', t.kasseBalance)}
            </div>
          )}
          {activePaletteSection === 'kasseKpi' && isAdmin && renderColorModeBar(true)}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {(() => {
              const kpiRowKeys = ['kasse:kpi:balance', 'kasse:kpi:in', 'kasse:kpi:out'];
              return (
                <>
                  <div
                    onClick={(e) =>
                      handleStyleTargetClick(
                        e,
                        'kasseKpi',
                        'kasse:kpi:balance',
                        `${t.kasseBalance} · ${t.cardTargetSuffix}`,
                        kpiRowKeys
                      )
                    }
                    className={`bg-white border border-slate-200 rounded-xl p-5 space-y-1 ${
                      activePaletteSection === 'kasseKpi'
                        ? 'cursor-pointer hover:ring-1 hover:ring-amber-400'
                        : ''
                    }`}
                    style={{
                      ...getStyle('kasse:kpi:balance', { backgroundColor: '#ffffff' }),
                      ...getBorderStyle('kasseKpi'),
                    }}
                  >
                    <div className="text-xs font-medium opacity-75">
                      {t.kasseBalance} ({t.kasseAllYears})
                    </div>
                    <div
                      className={`text-2xl font-bold font-mono-num ${
                        cellStyles['kasse:kpi:balance']?.text
                          ? ''
                          : overallTotals.balance > 0.004
                            ? 'text-emerald-700'
                            : overallTotals.balance < -0.004
                              ? 'text-rose-700'
                              : 'text-slate-900'
                      }`}
                    >
                      {formatSignedEur(overallTotals.balance)}
                    </div>
                  </div>

                  <div
                    onClick={(e) =>
                      handleStyleTargetClick(
                        e,
                        'kasseKpi',
                        'kasse:kpi:in',
                        `${t.kasseIncome} · ${t.cardTargetSuffix}`,
                        kpiRowKeys
                      )
                    }
                    className={`bg-emerald-50 border border-emerald-200 rounded-xl p-5 space-y-1 ${
                      activePaletteSection === 'kasseKpi'
                        ? 'cursor-pointer hover:ring-1 hover:ring-amber-400'
                        : ''
                    }`}
                    style={{
                      ...getStyle('kasse:kpi:in', { backgroundColor: '#ecfdf5' }),
                      ...getBorderStyle('kasseKpi'),
                    }}
                  >
                    <div className="text-xs font-medium opacity-80">
                      {t.kasseIncome}
                    </div>
                    <div
                      className={`text-2xl font-bold font-mono-num ${
                        cellStyles['kasse:kpi:in']?.text ? '' : 'text-emerald-700'
                      }`}
                    >
                      +{formatEur(overallTotals.income)}
                    </div>
                  </div>

                  <div
                    onClick={(e) =>
                      handleStyleTargetClick(
                        e,
                        'kasseKpi',
                        'kasse:kpi:out',
                        `${t.kasseExpense} · ${t.cardTargetSuffix}`,
                        kpiRowKeys
                      )
                    }
                    className={`bg-rose-50 border border-rose-200 rounded-xl p-5 space-y-1 ${
                      activePaletteSection === 'kasseKpi'
                        ? 'cursor-pointer hover:ring-1 hover:ring-amber-400'
                        : ''
                    }`}
                    style={{
                      ...getStyle('kasse:kpi:out', { backgroundColor: '#fff1f2' }),
                      ...getBorderStyle('kasseKpi'),
                    }}
                  >
                    <div className="text-xs font-medium opacity-80">
                      {t.kasseExpense}
                    </div>
                    <div
                      className={`text-2xl font-bold font-mono-num ${
                        cellStyles['kasse:kpi:out']?.text ? '' : 'text-rose-700'
                      }`}
                    >
                      −{formatEur(overallTotals.expense)}
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        </section>

        {/* Quick Add / Edit Inline Form */}
        {formOpen && isAdmin && (
          <section
            className={`border rounded-xl p-5 space-y-4 no-print ${
              entryType === 'in'
                ? 'bg-emerald-50/50 border-emerald-300'
                : 'bg-rose-50/50 border-rose-300'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span
                  className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-white ${
                    entryType === 'in' ? 'bg-emerald-600' : 'bg-rose-600'
                  }`}
                >
                  {entryType === 'in' ? (
                    <Plus className="w-4 h-4" />
                  ) : (
                    <Minus className="w-4 h-4" />
                  )}
                </span>
                <h2 className="text-sm font-bold text-slate-900">
                  {editingEntry
                    ? de
                      ? 'Buchung bearbeiten'
                      : 'Kaydı Düzenle'
                    : entryType === 'in'
                      ? t.kasseAddIn
                      : t.kasseAddOut}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="p-2.5 bg-rose-100 border border-rose-300 rounded-lg text-xs text-rose-900">
                {formError}
              </div>
            )}

            <form
              onSubmit={handleSubmit}
              className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
            >
              <div className="sm:col-span-2 space-y-1">
                <span className="text-xs font-medium text-slate-700">
                  {de ? 'Typ' : 'Tür'}
                </span>
                <div className="grid grid-cols-2 gap-1 bg-white p-1 border border-slate-300 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setEntryType('in')}
                    className={`py-1.5 rounded text-xs font-bold transition-colors ${
                      entryType === 'in'
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                    title={t.kasseAddIn}
                  >
                    +
                  </button>
                  <button
                    type="button"
                    onClick={() => setEntryType('out')}
                    className={`py-1.5 rounded text-xs font-bold transition-colors ${
                      entryType === 'out'
                        ? 'bg-rose-600 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                    title={t.kasseAddOut}
                  >
                    −
                  </button>
                </div>
              </div>

              <label className="sm:col-span-2 space-y-1 block">
                <span className="text-xs font-medium text-slate-700">
                  {t.amountEurLabel}
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  autoFocus
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono-num"
                />
              </label>

              <label className="sm:col-span-2 space-y-1 block">
                <span className="text-xs font-medium text-slate-700">
                  {t.kasseDateLabel}
                </span>
                <input
                  type="date"
                  required
                  value={dateInput}
                  onChange={(e) => setDateInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                />
              </label>

              <div className="sm:col-span-4 space-y-1">
                <label className="text-xs font-medium text-slate-700 block">
                  {t.kasseNoteLabel}
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    maxLength={300}
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder={t.kasseNotePlaceholder}
                    className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  />
                  <input
                    ref={formCameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      handleFormReceiptSelected(f);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setCameraModalTarget({ kind: 'form' })}
                    title={
                      de
                        ? 'Kamera / Dokument-Scanner öffnen'
                        : 'Kamera / Belge Tarayıcıyı aç'
                    }
                    className={`p-2 rounded-lg border shrink-0 transition-colors ${
                      pendingReceiptFile || (existingReceiptId && !removeExistingReceipt)
                        ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Camera className="w-4 h-4" />
                  </button>
                </div>

                {(pendingReceiptPreview || (existingReceiptId && !removeExistingReceipt)) && (
                  <div className="flex items-center gap-2 pt-1 text-[11px]">
                    {pendingReceiptPreview ? (
                      <img
                        src={pendingReceiptPreview}
                        alt="Beleg"
                        className="w-7 h-7 rounded object-cover border border-emerald-300 bg-white shrink-0"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => editingEntry && setViewerTarget(editingEntry)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-medium hover:bg-emerald-200"
                      >
                        <ImageIcon className="w-3 h-3" />
                        {de ? 'Rechnung anzeigen' : 'Fotoğrafı Gör'}
                      </button>
                    )}
                    <span className="text-emerald-800 font-medium truncate">
                      {pendingReceiptFile
                        ? de
                          ? 'Beleg bereit zum Speichern'
                          : 'Fotoğraf kaydedilmeye hazır'
                        : de
                          ? 'Beleg angehängt'
                          : 'Fatura ekli'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (pendingReceiptFile) {
                          clearPendingFile();
                        } else {
                          setRemoveExistingReceipt(true);
                        }
                      }}
                      className="text-rose-600 hover:text-rose-800 font-semibold ml-auto shrink-0"
                    >
                      {de ? 'Entfernen' : 'Kaldır'}
                    </button>
                  </div>
                )}
              </div>

              <div className="sm:col-span-2 flex gap-2">
                <button
                  type="submit"
                  disabled={saving}
                  className={`flex-1 px-3 py-2 text-xs font-semibold text-white rounded-lg disabled:opacity-50 ${
                    entryType === 'in'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {saving ? '...' : t.save}
                </button>
              </div>
            </form>
          </section>
        )}

        {/* Transactions List Card */}
        <section
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
          style={getBorderStyle('kasseTable')}
        >
          <div
            onClick={(e) =>
              handleStyleTargetClick(
                e,
                'kasseTable',
                'kasse:table:header',
                `${de ? 'Buchungen' : 'Kasa Hareketleri'} · ${t.headerTargetSuffix}`
              )
            }
            className={`px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 ${
              activePaletteSection === 'kasseTable'
                ? 'cursor-pointer ring-1 ring-inset ring-amber-400'
                : ''
            }`}
            style={{
              ...getStyle('kasse:table:header', { backgroundColor: '#f8fafc' }),
              ...getBorderStyle('kasseTable'),
            }}
          >
            <div className="flex items-center gap-3 flex-wrap">
              <h2 className="text-sm font-bold">
                {de ? 'Buchungen' : 'Kasa Hareketleri'} · {periodLabel}
              </h2>
              <span className="text-xs opacity-70 font-mono-num">
                ({filteredWithBalance.asc.length})
              </span>
            </div>

            <div
              className="flex flex-wrap items-center gap-2 no-print"
              onClick={(e) => e.stopPropagation()}
            >
              {activePaletteSection === 'kasseTable' && isAdmin && (
                <button
                  type="button"
                  onClick={(e) =>
                    handleStyleTargetClick(
                      e,
                      'kasseTable',
                      'kasse:border:kasseTable',
                      `${t.kasseTitle} · ${t.borderColorBtn}`
                    )
                  }
                  className="px-2 py-1 text-xs font-medium bg-white text-slate-800 border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  {t.borderColorBtn}
                </button>
              )}
              {renderSectionPaletteButton('kasseTable', de ? 'Buchungen' : 'Kasa Hareketleri')}

              <select
                value={yearFilter}
                onChange={(e) => {
                  setYearFilter(e.target.value);
                  if (e.target.value === 'all') setMonthFilter('all');
                }}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-800"
              >
                <option value="all">{t.kasseAllYears}</option>
                {allYears.map((yr) => (
                  <option key={yr} value={String(yr)}>
                    {yr}
                  </option>
                ))}
              </select>

              {yearFilter !== 'all' && (
                <select
                  value={monthFilter}
                  onChange={(e) => setMonthFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-800"
                >
                  <option value="all">{t.kasseAllMonths}</option>
                  {monthNames.map((name, i) => (
                    <option key={name} value={String(i + 1).padStart(2, '0')}>
                      {name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {activePaletteSection === 'kasseTable' && isAdmin && renderColorModeBar(false)}

          <div className="overflow-x-auto">
            {(() => {
              const allIds = filteredWithBalance.desc.map((e) => e.id);
              const colKeysFor = (col: string) => [
                `kasse:th:${col}`,
                ...allIds.map((id) => `kasse:cell:${id}:${col}`),
                `kasse:tf:${col}`,
              ];
              const thRowKeys = ['date', 'type', 'note', 'amount', 'balance', 'action'].map(
                (c) => `kasse:th:${c}`
              );
              const tfRowKeys = ['label', 'amount', 'balance', 'action'].map(
                (c) => `kasse:tf:${c}`
              );
              const tableClick = (
                e: React.MouseEvent,
                key: string,
                label: string,
                rowKeys?: string[],
                colKeys?: string[]
              ) => handleStyleTargetClick(e, 'kasseTable', key, label, rowKeys, colKeys);
              const cellCursor =
                activePaletteSection === 'kasseTable'
                  ? 'cursor-pointer hover:ring-1 hover:ring-inset hover:ring-amber-400'
                  : '';

              return (
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr
                      className="bg-slate-50 text-slate-600 text-xs border-b border-slate-200"
                      style={getBorderStyle('kasseTable')}
                    >
                      <th
                        onClick={(e) =>
                          tableClick(e, 'kasse:th:date', t.kasseDateLabel, thRowKeys, colKeysFor('date'))
                        }
                        style={{ ...getStyle('kasse:th:date'), ...getBorderStyle('kasseTable') }}
                        className={`text-left font-semibold px-4 py-2.5 border-r border-slate-200 ${cellCursor}`}
                      >
                        {t.kasseDateLabel}
                      </th>
                      <th
                        onClick={(e) =>
                          tableClick(e, 'kasse:th:type', '+/−', thRowKeys, colKeysFor('type'))
                        }
                        style={{ ...getStyle('kasse:th:type'), ...getBorderStyle('kasseTable') }}
                        className={`text-center font-semibold px-3 py-2.5 border-r border-slate-200 ${cellCursor}`}
                      >
                        +/−
                      </th>
                      <th
                        onClick={(e) =>
                          tableClick(e, 'kasse:th:note', t.kasseNoteLabel, thRowKeys, colKeysFor('note'))
                        }
                        style={{ ...getStyle('kasse:th:note'), ...getBorderStyle('kasseTable') }}
                        className={`text-left font-semibold px-4 py-2.5 border-r border-slate-200 ${cellCursor}`}
                      >
                        {t.kasseNoteLabel}
                      </th>
                      <th
                        onClick={(e) =>
                          tableClick(e, 'kasse:th:amount', t.amountEurLabel, thRowKeys, colKeysFor('amount'))
                        }
                        style={{ ...getStyle('kasse:th:amount'), ...getBorderStyle('kasseTable') }}
                        className={`text-right font-semibold px-4 py-2.5 border-r border-slate-200 ${cellCursor}`}
                      >
                        {t.amountEurLabel}
                      </th>
                      <th
                        onClick={(e) =>
                          tableClick(e, 'kasse:th:balance', t.kasseRunningBalance, thRowKeys, colKeysFor('balance'))
                        }
                        style={{ ...getStyle('kasse:th:balance'), ...getBorderStyle('kasseTable') }}
                        className={`text-right font-semibold px-4 py-2.5 border-r border-slate-200 ${cellCursor}`}
                      >
                        {t.kasseRunningBalance}
                      </th>
                      {isAdmin && (
                        <th
                          onClick={(e) =>
                            tableClick(e, 'kasse:th:action', t.colAction, thRowKeys, colKeysFor('action'))
                          }
                          style={{ ...getStyle('kasse:th:action'), ...getBorderStyle('kasseTable') }}
                          className={`text-center font-semibold px-3 py-2.5 no-print ${cellCursor}`}
                        >
                          {t.colAction}
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredWithBalance.desc.length === 0 ? (
                      <tr>
                        <td
                          colSpan={isAdmin ? 6 : 5}
                          className="px-4 py-8 text-center text-xs text-slate-500"
                        >
                          {t.kasseNoEntries}
                        </td>
                      </tr>
                    ) : (
                      filteredWithBalance.desc.map((entry) => {
                        const rowKeys = [
                          `kasse:cell:${entry.id}:date`,
                          `kasse:cell:${entry.id}:type`,
                          `kasse:cell:${entry.id}:note`,
                          `kasse:cell:${entry.id}:amount`,
                          `kasse:cell:${entry.id}:balance`,
                          `kasse:cell:${entry.id}:action`,
                        ];
                        return (
                          <tr
                            key={entry.id}
                            className="border-b border-slate-200 hover:bg-slate-50/70"
                            style={getBorderStyle('kasseTable')}
                          >
                            <td
                              onClick={(e) =>
                                tableClick(e, `kasse:cell:${entry.id}:date`, entry.date, rowKeys, colKeysFor('date'))
                              }
                              style={{ ...getStyle(`kasse:cell:${entry.id}:date`), ...getBorderStyle('kasseTable') }}
                              className={`px-3 sm:px-4 py-2.5 font-mono-num text-xs whitespace-nowrap border-r border-slate-200 ${cellCursor}`}
                            >
                              <div className="flex items-center gap-1.5">
                                <span>{entry.date.split('-').reverse().join('.')}</span>
                                {entry.receiptId && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setViewerTarget(entry);
                                    }}
                                    title={de ? 'Rechnung / Beleg öffnen' : 'Fatura fotoğrafını aç'}
                                    className="sm:hidden inline-flex items-center p-1 rounded bg-emerald-50 border border-emerald-300 text-emerald-700 no-print shrink-0"
                                  >
                                    <ImageIcon className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {isAdmin && (
                                  <button
                                    type="button"
                                    disabled={uploadingRowId === entry.id}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setCameraModalTarget({ kind: 'row', entry });
                                    }}
                                    title={de ? 'Beleg fotografieren' : 'Fatura fotoğrafı çek'}
                                    aria-label={de ? 'Beleg fotografieren' : 'Fatura fotoğrafı çek'}
                                    className={`sm:hidden inline-flex items-center p-1 rounded border no-print shrink-0 disabled:opacity-50 ${
                                      entry.receiptId
                                        ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                                        : 'bg-slate-50 border-slate-300 text-slate-600'
                                    }`}
                                  >
                                    {uploadingRowId === entry.id ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Camera className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                )}
                              </div>
                            </td>
                            <td
                              onClick={(e) =>
                                tableClick(e, `kasse:cell:${entry.id}:type`, '+/−', rowKeys, colKeysFor('type'))
                              }
                              style={{ ...getStyle(`kasse:cell:${entry.id}:type`), ...getBorderStyle('kasseTable') }}
                              className={`px-3 py-2.5 text-center border-r border-slate-200 ${cellCursor}`}
                            >
                              <span
                                className={`inline-flex items-center justify-center px-2 py-0.5 rounded text-[11px] font-bold ${
                                  entry.type === 'in'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                {entry.type === 'in' ? '+' : '−'}
                              </span>
                            </td>
                            <td
                              onClick={(e) =>
                                tableClick(e, `kasse:cell:${entry.id}:note`, entry.note || t.kasseNoteLabel, rowKeys, colKeysFor('note'))
                              }
                              style={{ ...getStyle(`kasse:cell:${entry.id}:note`), ...getBorderStyle('kasseTable') }}
                              className={`px-4 py-2.5 border-r border-slate-200 min-w-[160px] ${cellCursor}`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="break-words">
                                  {entry.note || (
                                    <span className="text-slate-400 italic text-xs">
                                      —
                                    </span>
                                  )}
                                </span>
                                <div className="inline-flex items-center gap-1 shrink-0 no-print">
                                  {entry.receiptId && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setViewerTarget(entry);
                                      }}
                                      title={
                                        de
                                          ? 'Rechnung / Beleg öffnen'
                                          : 'Fatura / Fiş fotoğrafını aç'
                                      }
                                      className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md bg-emerald-50 border border-emerald-300 text-emerald-700 hover:bg-emerald-100 text-[10px] font-semibold"
                                    >
                                      <ImageIcon className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  {isAdmin && !entry.receiptId && (
                                    <button
                                      type="button"
                                      disabled={uploadingRowId === entry.id}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setCameraModalTarget({ kind: 'row', entry });
                                      }}
                                      title={
                                        de
                                          ? 'Rechnung hinzufügen'
                                          : 'Fatura fotoğrafı ekle'
                                      }
                                      className="p-1 rounded-md text-slate-400 hover:text-slate-800 hover:bg-slate-100 disabled:opacity-50"
                                    >
                                      {uploadingRowId === entry.id ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      ) : (
                                        <Camera className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td
                              onClick={(e) =>
                                tableClick(e, `kasse:cell:${entry.id}:amount`, t.amountEurLabel, rowKeys, colKeysFor('amount'))
                              }
                              style={{ ...getStyle(`kasse:cell:${entry.id}:amount`), ...getBorderStyle('kasseTable') }}
                              className={`px-4 py-2.5 text-right font-mono-num font-semibold whitespace-nowrap border-r border-slate-200 ${
                                cellStyles[`kasse:cell:${entry.id}:amount`]?.text
                                  ? ''
                                  : entry.type === 'in'
                                    ? 'text-emerald-700'
                                    : 'text-rose-700'
                              } ${cellCursor}`}
                            >
                              {entry.type === 'in' ? '+' : '−'}
                              {formatEur(entry.amount)}
                            </td>
                            <td
                              onClick={(e) =>
                                tableClick(e, `kasse:cell:${entry.id}:balance`, t.kasseRunningBalance, rowKeys, colKeysFor('balance'))
                              }
                              style={{ ...getStyle(`kasse:cell:${entry.id}:balance`), ...getBorderStyle('kasseTable') }}
                              className={`px-4 py-2.5 text-right font-mono-num whitespace-nowrap border-r border-slate-200 ${
                                cellStyles[`kasse:cell:${entry.id}:balance`]?.text ? '' : 'text-slate-800'
                              } ${cellCursor}`}
                            >
                              {formatSignedEur(entry.runningBalance)}
                            </td>
                            {isAdmin && (
                              <td
                                onClick={(e) =>
                                  tableClick(e, `kasse:cell:${entry.id}:action`, t.colAction, rowKeys, colKeysFor('action'))
                                }
                                style={{ ...getStyle(`kasse:cell:${entry.id}:action`), ...getBorderStyle('kasseTable') }}
                                className={`px-3 py-2 text-center no-print whitespace-nowrap ${cellCursor}`}
                              >
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openEditForm(entry);
                                    }}
                                    className="p-1.5 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                                    title={t.editItem}
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onDeleteEntry(entry.id);
                                    }}
                                    className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                                    title={t.deleteBtn}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                  {filteredWithBalance.asc.length > 0 && (
                    <tfoot>
                      <tr
                        className="bg-slate-100 font-bold text-slate-900 border-t border-slate-300"
                        style={getBorderStyle('kasseTable')}
                      >
                        <td
                          colSpan={3}
                          onClick={(e) => tableClick(e, 'kasse:tf:label', t.sumLabel, tfRowKeys)}
                          style={{ ...getStyle('kasse:tf:label'), ...getBorderStyle('kasseTable') }}
                          className={`px-4 py-3 border-r border-slate-200 ${cellCursor}`}
                        >
                          {t.sumLabel} ({periodLabel})
                        </td>
                        <td
                          onClick={(e) => tableClick(e, 'kasse:tf:amount', t.amountEurLabel, tfRowKeys, colKeysFor('amount'))}
                          style={{ ...getStyle('kasse:tf:amount'), ...getBorderStyle('kasseTable') }}
                          className={`px-4 py-3 text-right font-mono-num border-r border-slate-200 whitespace-nowrap ${cellCursor}`}
                        >
                          <span className="text-emerald-700 text-xs block">
                            +{formatEur(filteredWithBalance.income)}
                          </span>
                          <span className="text-rose-700 text-xs block">
                            −{formatEur(filteredWithBalance.expense)}
                          </span>
                        </td>
                        <td
                          onClick={(e) => tableClick(e, 'kasse:tf:balance', t.kasseRunningBalance, tfRowKeys, colKeysFor('balance'))}
                          style={{ ...getStyle('kasse:tf:balance'), ...getBorderStyle('kasseTable') }}
                          className={`px-4 py-3 text-right font-mono-num whitespace-nowrap border-r border-slate-200 ${
                            cellStyles['kasse:tf:balance']?.text
                              ? ''
                              : filteredWithBalance.balance > 0.004
                                ? 'text-emerald-700'
                                : filteredWithBalance.balance < -0.004
                                  ? 'text-rose-700'
                                  : 'text-slate-900'
                          } ${cellCursor}`}
                        >
                          {formatSignedEur(filteredWithBalance.balance)}
                        </td>
                        {isAdmin && (
                          <td
                            onClick={(e) => tableClick(e, 'kasse:tf:action', t.colAction, tfRowKeys, colKeysFor('action'))}
                            style={{ ...getStyle('kasse:tf:action'), ...getBorderStyle('kasseTable') }}
                            className={`no-print ${cellCursor}`}
                          />
                        )}
                      </tr>
                    </tfoot>
                  )}
                </table>
              );
            })()}
          </div>
        </section>
      </div>

      {/* Kassenbericht Modal (with Drucken & Screenshot buttons) */}
      {showReport && (
        <div
          className={`${
            reportPrintMode
              ? 'block bg-white'
              : 'fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-6 overflow-y-auto'
          }`}
        >
          <div
            className={`bg-white w-full ${
              reportPrintMode
                ? ''
                : 'max-w-3xl rounded-xl shadow-2xl border border-slate-200 max-h-[92dvh] flex flex-col overflow-hidden'
            }`}
          >
            {/* Modal toolbar */}
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 no-print shrink-0">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-slate-700" />
                <span className="text-sm font-bold text-slate-900">
                  {t.kasseReportTitle}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={yearFilter}
                  onChange={(e) => {
                    setYearFilter(e.target.value);
                    if (e.target.value === 'all') setMonthFilter('all');
                  }}
                  className="px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-800"
                >
                  <option value="all">{t.kasseAllYears}</option>
                  {allYears.map((yr) => (
                    <option key={yr} value={String(yr)}>
                      {yr}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  disabled={savingShot}
                  onClick={() => handleSaveScreenshot('report')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-800 rounded-lg hover:bg-slate-100 disabled:opacity-50"
                >
                  <Camera className="w-3.5 h-3.5" />
                  {savingShot ? t.screenshotSaving : t.screenshotBtn}
                </button>

                <button
                  type="button"
                  onClick={handlePrintReport}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800"
                >
                  <Printer className="w-3.5 h-3.5" />
                  {t.print}
                </button>

                <button
                  type="button"
                  onClick={() => setShowReport(false)}
                  className="p-1.5 text-slate-500 hover:bg-slate-200 rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Capturable & Printable report body */}
            <div
              className={`flex-1 min-h-0 overflow-y-auto ${reportPrintMode ? '' : 'p-4 sm:p-5'}`}
            >
              <div
                ref={reportCaptureRef}
                className="bg-white p-4 space-y-4 text-slate-900"
              >
                <div className="flex items-start justify-between border-b border-slate-300 pb-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      {building.address} · {building.city}
                    </h2>
                    <p className="text-xs text-slate-600">
                      {t.kasseReportTitle} · {periodLabel}
                    </p>
                  </div>
                  <div className="text-right text-[11px] text-slate-500">
                    {new Date().toLocaleDateString(de ? 'de-DE' : 'tr-TR')}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg">
                    <div className="text-emerald-800 font-medium">
                      {t.kasseIncome}
                    </div>
                    <div className="text-base font-bold font-mono-num text-emerald-700 mt-0.5">
                      +{formatEur(filteredWithBalance.income)}
                    </div>
                  </div>
                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg">
                    <div className="text-rose-800 font-medium">
                      {t.kasseExpense}
                    </div>
                    <div className="text-base font-bold font-mono-num text-rose-700 mt-0.5">
                      −{formatEur(filteredWithBalance.expense)}
                    </div>
                  </div>
                  <div className="p-3 bg-slate-100 border border-slate-300 rounded-lg">
                    <div className="text-slate-700 font-medium">
                      {t.kasseBalance}
                    </div>
                    <div
                      className={`text-base font-bold font-mono-num mt-0.5 ${
                        filteredWithBalance.balance > 0.004
                          ? 'text-emerald-700'
                          : filteredWithBalance.balance < -0.004
                            ? 'text-rose-700'
                            : 'text-slate-900'
                      }`}
                    >
                      {formatSignedEur(filteredWithBalance.balance)}
                    </div>
                  </div>
                </div>

                <table className="w-full text-xs border-collapse border border-slate-300">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-300">
                      <th className="text-left px-3 py-2 border-r border-slate-300">
                        {t.kasseDateLabel}
                      </th>
                      <th className="text-left px-3 py-2 border-r border-slate-300">
                        {t.kasseNoteLabel}
                      </th>
                      <th className="text-right px-3 py-2 border-r border-slate-300">
                        {de ? 'Einnahme' : 'Giriş (+)'}
                      </th>
                      <th className="text-right px-3 py-2 border-r border-slate-300">
                        {de ? 'Ausgabe' : 'Çıkış (−)'}
                      </th>
                      <th className="text-right px-3 py-2">
                        {t.kasseRunningBalance}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredWithBalance.asc.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-3 py-6 text-center text-slate-500"
                        >
                          {t.kasseNoEntries}
                        </td>
                      </tr>
                    ) : (
                      filteredWithBalance.asc.map((entry) => (
                        <tr
                          key={entry.id}
                          className="border-b border-slate-200"
                        >
                          <td className="px-3 py-1.5 font-mono-num whitespace-nowrap border-r border-slate-200">
                            {entry.date.split('-').reverse().join('.')}
                          </td>
                          <td className="px-3 py-1.5 border-r border-slate-200">
                            <div className="flex items-center justify-between gap-2">
                              <span>{entry.note || '—'}</span>
                              {entry.receiptId && (
                                <button
                                  type="button"
                                  onClick={() => setViewerTarget(entry)}
                                  title={
                                    de
                                      ? 'Rechnung öffnen'
                                      : 'Fatura fotoğrafını aç'
                                  }
                                  className="inline-flex items-center p-0.5 rounded bg-emerald-50 border border-emerald-300 text-emerald-700 hover:bg-emerald-100 no-print shrink-0"
                                >
                                  <ImageIcon className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono-num text-emerald-700 border-r border-slate-200 whitespace-nowrap">
                            {entry.type === 'in'
                              ? `+${formatEur(entry.amount)}`
                              : ''}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono-num text-rose-700 border-r border-slate-200 whitespace-nowrap">
                            {entry.type === 'out'
                              ? `−${formatEur(entry.amount)}`
                              : ''}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono-num font-semibold whitespace-nowrap">
                            {formatSignedEur(entry.runningBalance)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100 font-bold border-t border-slate-300">
                      <td
                        colSpan={2}
                        className="px-3 py-2 border-r border-slate-300"
                      >
                        {t.sumLabel}
                      </td>
                      <td className="px-3 py-2 text-right font-mono-num text-emerald-700 border-r border-slate-300 whitespace-nowrap">
                        +{formatEur(filteredWithBalance.income)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono-num text-rose-700 border-r border-slate-300 whitespace-nowrap">
                        −{formatEur(filteredWithBalance.expense)}
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-mono-num whitespace-nowrap ${
                          filteredWithBalance.balance > 0.004
                            ? 'text-emerald-700'
                            : filteredWithBalance.balance < -0.004
                              ? 'text-rose-700'
                              : 'text-slate-900'
                        }`}
                      >
                        {formatSignedEur(filteredWithBalance.balance)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Hidden quick row camera/file input */}
      <input
        ref={rowCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          const target = rowUploadEntryRef.current;
          e.target.value = '';
          if (target && f) {
            handleQuickRowReceiptUpload(target, f);
          }
        }}
      />

      {/* Receipt Lightbox Viewer */}
      {viewerTarget?.receiptId && (
        <ReceiptViewerModal
          lang={lang}
          receiptId={viewerTarget.receiptId}
          title={
            viewerTarget.note ||
            `Kasse · ${viewerTarget.date.split('-').reverse().join('.')}`
          }
          isAdmin={isAdmin}
          onReplaceFile={async (file, scanMode) => {
            const newId = await uploadReceiptPhoto({
              source: 'kasse',
              refId: viewerTarget.id,
              label: viewerTarget.note || `Kasse ${viewerTarget.date}`,
              file,
              userId,
              scanMode: scanMode ?? 'document',
              existingReceiptId: viewerTarget.receiptId,
            });
            await onUpdateEntry(viewerTarget, {
              type: viewerTarget.type,
              amount: viewerTarget.amount,
              date: viewerTarget.date,
              note: viewerTarget.note,
              receiptId: newId,
            });
            setViewerTarget({ ...viewerTarget, receiptId: newId });
          }}
          onDeleteReceipt={async () => {
            if (!viewerTarget.receiptId) return;
            await deleteReceiptPhoto(viewerTarget.receiptId);
            await onUpdateEntry(viewerTarget, {
              type: viewerTarget.type,
              amount: viewerTarget.amount,
              date: viewerTarget.date,
              note: viewerTarget.note,
              receiptId: '',
            });
            setViewerTarget(null);
          }}
          onClose={() => setViewerTarget(null)}
        />
      )}

      {/* Color Picker Popover */}
      {activeColorTarget && (
        <ColorPopover
          lang={lang}
          targetLabel={activeColorTarget.label}
          currentStyle={cellStyles[activeColorTarget.key] || {}}
          scope={colorScope}
          hasRowScope={Boolean(activeColorTarget.rowKeys?.length)}
          hasColScope={Boolean(activeColorTarget.colKeys?.length)}
          onScopeChange={setColorScope}
          onChange={(next) => {
            const keys =
              colorScope === 'row' && activeColorTarget.rowKeys?.length
                ? activeColorTarget.rowKeys
                : colorScope === 'col' && activeColorTarget.colKeys?.length
                  ? activeColorTarget.colKeys
                  : [activeColorTarget.key];
            updateCellStylesBatch(keys, next);
          }}
          onReset={() => {
            const keys =
              colorScope === 'row' && activeColorTarget.rowKeys?.length
                ? activeColorTarget.rowKeys
                : colorScope === 'col' && activeColorTarget.colKeys?.length
                  ? activeColorTarget.colKeys
                  : [activeColorTarget.key];
            resetCellStylesBatch(keys);
          }}
          onClose={() => setActiveColorTarget(null)}
        />
      )}

      {/* Live Camera & Document Scanner Modal */}
      {cameraModalTarget && (
        <CameraScannerModal
          lang={lang}
          title={
            cameraModalTarget.kind === 'row'
              ? cameraModalTarget.entry.note || (de ? 'Kasse Beleg scannen' : 'Kasa Belgesi Tara')
              : de
                ? 'Kasse Beleg scannen / Foto aufnehmen'
                : 'Kasa Belgesi Tara / Fotoğraf Çek'
          }
          defaultMode="document"
          onCapture={async (file, scanMode) => {
            if (cameraModalTarget.kind === 'row') {
              await handleQuickRowReceiptUpload(cameraModalTarget.entry, file, scanMode);
            } else {
              handleFormReceiptSelected(file, scanMode);
            }
          }}
          onClose={() => setCameraModalTarget(null)}
        />
      )}
    </div>
  );
};
