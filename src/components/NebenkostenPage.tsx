import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Calendar,
  Camera,
  Check,
  Copy,
  Edit3,
  FileText,
  Image as ImageIcon,
  Loader2,
  Palette,
  Pencil,
  Plus,
  Printer,
  Save,
  Trash2,
  Undo2,
  Users,
} from 'lucide-react';
import type {
  AnalyzedInvoiceResult,
  Apartment,
  ArchivDoc,
  BuildingConfig,
  CellStyleOverride,
  ConsumptionMetrics,
  CostLineItem,
  DistributionKey,
  NebenkostenSectionId,
  NebenkostenYearData,
  SettlementMode,
  UtilityProvider,
} from '../types/app';
import {
  computeCostTable,
  extractPersonCountsMap,
  formatEur,
  formatNumber,
  formatSignedEur,
  getDistributionLabel,
  moveApartmentOrder,
  resolveYearApartments,
} from '../lib/calculations';
import {
  buildDefaultQuarterlySettlementItems,
  computeAufteilungInfo,
  computeQuarterlyAufteilungTable,
  formatDatumBis,
  getSummaryDueDate,
  moveSectionInOrder,
  normalizeSectionOrder,
  round2,
} from '../lib/nebenkostenLayout';
import { type Lang, localizeCostLabel, useT } from '../lib/i18n';
import {
  deleteReceiptPhoto,
  isSupportedImageFile,
  uploadReceiptPhoto,
  type CaptureScanMode,
} from '../lib/receipts';
import { ColorPopover, type ColorScope } from './ColorPopover';
import { ReceiptViewerModal } from './ReceiptViewerModal';
import { RechnungScannerModal } from './RechnungScannerModal';
import { NebenkostenStatsSection } from './NebenkostenStatsSection';
import { CameraScannerModal } from './CameraScannerModal';

interface NebenkostenPageProps {
  lang: Lang;
  userId: string;
  isAdmin: boolean;
  canUndo: boolean;
  onUndo: () => void;
  availableYears: number[];
  onAddYear: (newYear: number) => Promise<void>;
  onDeleteYear?: (year: number) => Promise<void>;
  building: BuildingConfig;
  yearData: NebenkostenYearData;
  previousYearData: NebenkostenYearData | null;
  selectedYear: number;
  onChangeYear: (year: number) => void;
  onSaveBuilding: (next: BuildingConfig) => Promise<void>;
  onSaveYearData: (next: NebenkostenYearData) => Promise<void>;
  onOpenPrintModal: () => void;
  onOpenScreenshotModal?: () => void;
  onOpenSteuerPrintModal?: () => void;
  onSync2026Colors?: () => Promise<void>;
  isBlanko?: boolean;
  onOpenBlanko?: () => void;
  onExitBlanko?: () => void;
  onSaveAsBlanko?: () => Promise<void>;
  appCellStyles?: Record<string, CellStyleOverride>;
  globalPaletteOpen?: boolean;
  onPickAppColor?: (key: string, label: string) => void;
  allYearsData?: NebenkostenYearData[];
  archivDocs?: ArchivDoc[];
  registerGlobalSave?: (handler: (() => Promise<boolean | void>) | null) => void;
}

type SectionKey = NebenkostenSectionId;

type CostSectionKey =
  | 'monthly'
  | 'quarterly'
  | 'settlement'
  | 'quarterlySettlement';

type CostListKey =
  | 'monthlyItems'
  | 'quarterlyItems'
  | 'settlementItems'
  | 'quarterlySettlementItems';

const getSectionListKey = (section: CostSectionKey): CostListKey => {
  switch (section) {
    case 'monthly':
      return 'monthlyItems';
    case 'quarterly':
      return 'quarterlyItems';
    case 'quarterlySettlement':
      return 'quarterlySettlementItems';
    default:
      return 'settlementItems';
  }
};

type InlineEditTarget =
  | {
      kind: 'row_label' | 'row_amount' | 'row_aufteilung' | 'row_dueDate';
      section: CostSectionKey;
      itemId: string;
      value: string;
    }
  | {
      kind: 'table_persons';
      section: CostSectionKey;
      aptId: string;
      value: string;
    }
  | {
      kind: 'apt_sqm' | 'apt_persons' | 'apt_name';
      aptId: string;
      value: string;
    }
  | {
      kind: 'prov_kunden' | 'prov_iban';
      provId: string;
      value: string;
    };

export const NebenkostenPage: React.FC<NebenkostenPageProps> = ({
  lang,
  userId,
  isAdmin,
  canUndo,
  onUndo,
  availableYears,
  onAddYear,
  onDeleteYear,
  building,
  yearData,
  previousYearData,
  selectedYear,
  onChangeYear,
  onSaveBuilding,
  onSaveYearData,
  onOpenPrintModal,
  onOpenScreenshotModal,
  onOpenSteuerPrintModal,
  onSync2026Colors,
  isBlanko = false,
  onOpenBlanko,
  onExitBlanko,
  onSaveAsBlanko,
  appCellStyles = {},
  globalPaletteOpen = false,
  onPickAppColor,
  allYearsData = [],
  archivDocs = [],
  registerGlobalSave,
}) => {
  const t = useT(lang);
  const [savingBlanko, setSavingBlanko] = useState(false);
  const [savedBlankoMsg, setSavedBlankoMsg] = useState(false);

  // Per-section color palette mode (only the clicked section enters color edit mode)
  const [activePaletteSection, setActivePaletteSection] =
    useState<SectionKey | null>(null);
  const [colorScope, setColorScope] = useState<ColorScope>('cell');
  const [activeColorTarget, setActiveColorTarget] = useState<{
    key: string;
    label: string;
    rowKeys?: string[];
    colKeys?: string[];
  } | null>(null);

  const [showScanner, setShowScanner] = useState(false);
  const [editingApartments, setEditingApartments] = useState(false);
  const [apartmentDrafts, setApartmentDrafts] = useState<Apartment[]>(
    building.apartments
  );
  const [editingProviders, setEditingProviders] = useState(false);
  const [providerDrafts, setProviderDrafts] = useState<UtilityProvider[]>(
    building.providers
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingRowTarget, setEditingRowTarget] = useState<{
    section: CostSectionKey;
    item: CostLineItem;
  } | null>(null);
  const [editingSettlementPersons, setEditingSettlementPersons] = useState(false);
  const [settlementBasis, setSettlementBasis] = useState<'previous' | 'current'>(
    'previous'
  );
  const [editingSectionTitle, setEditingSectionTitle] = useState<{
    id: SectionKey;
    title: string;
    subtitle: string;
  } | null>(null);

  // Inline click-to-edit state
  const [inlineEdit, setInlineEdit] = useState<InlineEditTarget | null>(null);
  const [savingAll, setSavingAll] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);
  const [syncingColors, setSyncingColors] = useState(false);
  const [syncColorsMsg, setSyncColorsMsg] = useState(false);

  // New year modal
  const [showAddYear, setShowAddYear] = useState(false);
  const [newYearInput, setNewYearInput] = useState(
    String((availableYears[availableYears.length - 1] || 2027) + 1)
  );
  const [confirmDeleteYear, setConfirmDeleteYear] = useState<number | null>(null);
  const [deletingYear, setDeletingYear] = useState(false);

  // Receipt photo state
  const [uploadingReceiptItemId, setUploadingReceiptItemId] = useState<string | null>(null);
  const [viewerTarget, setViewerTarget] = useState<{
    section: CostSectionKey;
    item: CostLineItem;
  } | null>(null);
  const rowCameraInputRef = useRef<HTMLInputElement>(null);
  const modalCameraInputRef = useRef<HTMLInputElement>(null);
  const [cameraModalTarget, setCameraModalTarget] = useState<
    | { kind: 'row'; section: CostSectionKey; item: CostLineItem }
    | { kind: 'modal' }
    | null
  >(null);
  const pendingRowUploadRef = useRef<{
    section: CostSectionKey;
    item: CostLineItem;
  } | null>(null);

  const apartments = resolveYearApartments(building.apartments, yearData);
  const totalSqm = apartments.reduce((s, a) => s + a.sqm, 0);
  const totalPersons = apartments.reduce((s, a) => s + a.persons, 0);

  // For Guthaben / Nachzahlung: by default use previous year's person counts if available
  const settlementPersonsMap = apartments.reduce<Record<string, number>>(
    (acc, apt) => {
      if (settlementBasis === 'previous' && previousYearData) {
        acc[apt.id] =
          previousYearData.settlementPersonOverrides[apt.id] ??
          previousYearData.personCounts?.[apt.id] ??
          yearData.settlementPersonOverrides[apt.id] ??
          apt.persons;
      } else {
        acc[apt.id] = yearData.settlementPersonOverrides[apt.id] ?? apt.persons;
      }
      return acc;
    },
    {}
  );

  const totalSettlementPersons = apartments.reduce(
    (s, a) => s + (settlementPersonsMap[a.id] ?? a.persons),
    0
  );

  const effectiveQuarterlySettlementItems: CostLineItem[] =
    yearData.quarterlySettlementItems !== undefined
      ? yearData.quarterlySettlementItems
      : buildDefaultQuarterlySettlementItems(
          yearData.quarterlyItems,
          yearData.quarterlySettlementModes?.q1 ?? yearData.settlementMode
        );

  const sectionOrder = normalizeSectionOrder(yearData.sectionOrder);

  const getCostItemsList = (section: CostSectionKey): CostLineItem[] => {
    if (section === 'monthly') return yearData.monthlyItems;
    if (section === 'quarterly') return yearData.quarterlyItems;
    if (section === 'quarterlySettlement') return effectiveQuarterlySettlementItems;
    return yearData.settlementItems;
  };

  const getSectionText = (
    id: SectionKey,
    defaultTitle: string,
    defaultSubtitle: string
  ) => {
    const custom = yearData.sectionTitles?.[id];
    return {
      title: custom?.title?.trim() ? custom.title.trim() : defaultTitle,
      subtitle: custom?.subtitle?.trim() ? custom.subtitle.trim() : defaultSubtitle,
    };
  };

  const handleSaveSectionTitle = async () => {
    if (!editingSectionTitle || !isAdmin) return;
    const { id, title, subtitle } = editingSectionTitle;
    const nextTitles = { ...(yearData.sectionTitles || {}) };
    const cleanTitle = title.trim();
    const cleanSubtitle = subtitle.trim();
    if (!cleanTitle && !cleanSubtitle) {
      delete nextTitles[id];
    } else {
      nextTitles[id] = {
        ...(cleanTitle ? { title: cleanTitle } : {}),
        ...(cleanSubtitle ? { subtitle: cleanSubtitle } : {}),
      };
    }
    await onSaveYearData({
      ...yearData,
      sectionTitles: nextTitles,
    });
    setEditingSectionTitle(null);
    triggerSavedFeedback();
  };

  const handleMoveSection = async (
    sectionId: SectionKey,
    direction: 'up' | 'down'
  ) => {
    if (!isAdmin) return;
    const nextOrder = moveSectionInOrder(sectionOrder, sectionId, direction);
    await onSaveYearData({
      ...yearData,
      sectionOrder: nextOrder,
    });
    triggerSavedFeedback();
  };

  const monthlyCalc = computeCostTable(yearData.monthlyItems, apartments);
  const quarterlyCalc = computeCostTable(yearData.quarterlyItems, apartments);
  const settlementCalc = computeCostTable(
    yearData.settlementItems,
    apartments,
    settlementPersonsMap,
    {
      signedSettlement: true,
      defaultSettlementMode: yearData.settlementMode,
    }
  );
  const quarterlySettlementCalc = computeCostTable(
    effectiveQuarterlySettlementItems,
    apartments,
    settlementPersonsMap,
    {
      signedSettlement: true,
      defaultSettlementMode: yearData.settlementMode,
    }
  );
  const handleSettlementTypeChange = async (
    itemId: string,
    nextType: SettlementMode,
    section: CostSectionKey = 'settlement'
  ) => {
    const listKey = getSectionListKey(section);
    const nextItems = getCostItemsList(section).map((it) =>
      it.id === itemId ? { ...it, settlementType: nextType } : it
    );
    await onSaveYearData({
      ...yearData,
      [listKey]: nextItems,
    });
  };

  const findProviderForItem = (item: CostLineItem): UtilityProvider | undefined => {
    const lbl = item.label.toLowerCase();
    return building.providers.find((p) => {
      const cat = p.categoryLabel.toLowerCase();
      if (lbl.includes('abwasser') && cat.includes('abwasser')) return true;
      if (lbl.includes('gas') && cat.includes('gas')) return true;
      if (
        (lbl.includes('hauptwasser') || lbl.includes('h.wasser')) &&
        (cat.includes('hauptwasser') || cat.includes('wasser'))
      )
        return true;
      return cat === lbl;
    });
  };

  const getStyle = (
    key: string,
    fallback?: React.CSSProperties
  ): React.CSSProperties => {
    const ov = yearData.cellStyles[key];
    return {
      ...fallback,
      ...(ov?.bg ? { backgroundColor: ov.bg } : {}),
      ...(ov?.text ? { color: ov.text } : {}),
      ...(ov?.border ? { borderColor: ov.border } : {}),
    };
  };

  const getBorderStyle = (sectionKey: string): React.CSSProperties => {
    const ov = yearData.cellStyles[`border:${sectionKey}`];
    return ov?.border ? { borderColor: ov.border } : {};
  };

  const handleStyleTargetClick = (
    e: React.MouseEvent,
    section: SectionKey,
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
    const nextStyles = { ...yearData.cellStyles };
    keys.forEach((k) => {
      nextStyles[k] = next;
    });
    await onSaveYearData({
      ...yearData,
      cellStyles: nextStyles,
    });
  };

  const resetCellStylesBatch = async (keys: string[]) => {
    const nextStyles = { ...yearData.cellStyles };
    keys.forEach((k) => {
      delete nextStyles[k];
    });
    await onSaveYearData({
      ...yearData,
      cellStyles: nextStyles,
    });
    setActiveColorTarget(null);
  };

  const renderColorModeBar = () => (
    <div className="px-5 py-2 bg-amber-50 border-b border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2 no-print">
      <span>{t.colorModeActive}</span>
      <div className="flex items-center gap-2 flex-wrap">
        <div className="inline-flex items-center bg-white border border-amber-300 rounded-md p-0.5 text-[11px]">
          {(['cell', 'row', 'col'] as ColorScope[]).map((sc) => (
            <button
              key={sc}
              type="button"
              onClick={() => setColorScope(sc)}
              className={`px-2 py-0.5 rounded font-medium transition-colors ${
                colorScope === sc
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-700 hover:bg-amber-100'
              }`}
            >
              {sc === 'cell'
                ? t.colorScopeCell
                : sc === 'row'
                  ? t.colorScopeRow
                  : t.colorScopeCol}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setActivePaletteSection(null)}
          className="px-2.5 py-1 bg-white border border-amber-300 rounded font-medium hover:bg-amber-100"
        >
          {t.finish}
        </button>
      </div>
    </div>
  );

  const handleCopyIban = (id: string, iban: string) => {
    navigator.clipboard.writeText(iban.replace(/\s+/g, ''));
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleDistributionChange = async (
    section: CostSectionKey,
    itemId: string,
    nextKey: DistributionKey
  ) => {
    if (!isAdmin) return;
    const listKey = getSectionListKey(section);
    await onSaveYearData({
      ...yearData,
      [listKey]: getCostItemsList(section).map((item) =>
        item.id === itemId ? { ...item, distributionKey: nextKey } : item
      ),
    });
  };

  const triggerSavedFeedback = () => {
    setSavedBanner(true);
    setTimeout(() => setSavedBanner(false), 2500);
  };

  const commitInlineEdit = async () => {
    if (!inlineEdit || !isAdmin) {
      setInlineEdit(null);
      return;
    }

    if (
      inlineEdit.kind === 'row_label' ||
      inlineEdit.kind === 'row_amount' ||
      inlineEdit.kind === 'row_aufteilung' ||
      inlineEdit.kind === 'row_dueDate'
    ) {
      const listKey = getSectionListKey(inlineEdit.section);
      const nextList = getCostItemsList(inlineEdit.section).map((item) => {
        if (item.id !== inlineEdit.itemId) return item;
        if (inlineEdit.kind === 'row_label') {
          return { ...item, label: inlineEdit.value.trim() || item.label };
        }
        if (inlineEdit.kind === 'row_amount') {
          const parsed = parseFloat(inlineEdit.value.replace(',', '.'));
          return { ...item, amount: Number.isFinite(parsed) ? parsed : item.amount };
        }
        if (inlineEdit.kind === 'row_aufteilung') {
          const raw = inlineEdit.value.trim();
          const copy = { ...item };
          if (!raw) {
            delete copy.aufteilungAmount;
          } else {
            const parsed = parseFloat(raw.replace(',', '.'));
            if (Number.isFinite(parsed)) {
              copy.aufteilungAmount = round2(parsed);
            }
          }
          return copy;
        }
        const trimmedDate = inlineEdit.value.trim();
        const copy = { ...item };
        if (!trimmedDate) {
          delete copy.dueDate;
        } else {
          copy.dueDate = trimmedDate;
        }
        return copy;
      });
      await onSaveYearData({ ...yearData, [listKey]: nextList });
      triggerSavedFeedback();
    } else if (inlineEdit.kind === 'apt_persons') {
      const parsed = parseInt(inlineEdit.value, 10);
      if (Number.isFinite(parsed) && parsed >= 0) {
        const clamped = Math.min(50, parsed);
        await onSaveYearData({
          ...yearData,
          personCounts: {
            ...extractPersonCountsMap(apartments),
            [inlineEdit.aptId]: clamped,
          },
        });
        triggerSavedFeedback();
      }
    } else if (inlineEdit.kind === 'table_persons') {
      const parsed = parseInt(inlineEdit.value, 10);
      if (Number.isFinite(parsed) && parsed >= 0) {
        const clamped = Math.min(50, parsed);
        if (
          inlineEdit.section === 'settlement' ||
          inlineEdit.section === 'quarterlySettlement'
        ) {
          await handleSettlementPersonChange(inlineEdit.aptId, clamped);
        } else {
          await onSaveYearData({
            ...yearData,
            personCounts: {
              ...extractPersonCountsMap(apartments),
              [inlineEdit.aptId]: clamped,
            },
          });
        }
        triggerSavedFeedback();
      }
    } else if (
      inlineEdit.kind === 'apt_name' ||
      inlineEdit.kind === 'apt_sqm'
    ) {
      const nextApts = building.apartments.map((apt) => {
        if (apt.id !== inlineEdit.aptId) return apt;
        if (inlineEdit.kind === 'apt_name') {
          return { ...apt, name: inlineEdit.value.trim() || apt.name };
        }
        const parsed = parseFloat(inlineEdit.value.replace(',', '.'));
        return { ...apt, sqm: Number.isFinite(parsed) ? parsed : apt.sqm };
      });
      await onSaveBuilding({ ...building, apartments: nextApts });
      triggerSavedFeedback();
    } else if (
      inlineEdit.kind === 'prov_kunden' ||
      inlineEdit.kind === 'prov_iban'
    ) {
      const nextProviders = building.providers.map((p) => {
        if (p.id !== inlineEdit.provId) return p;
        if (inlineEdit.kind === 'prov_kunden') {
          return { ...p, kundennummer: inlineEdit.value.trim() };
        }
        return { ...p, iban: inlineEdit.value.trim() };
      });
      await onSaveBuilding({ ...building, providers: nextProviders });
      triggerSavedFeedback();
    }

    setInlineEdit(null);
  };

  const handleExplicitSaveAll = async () => {
    if (!isAdmin) return;
    setSavingAll(true);
    try {
      if (inlineEdit) {
        await commitInlineEdit();
      } else {
        await onSaveYearData(yearData);
        await onSaveBuilding(building);
        triggerSavedFeedback();
      }
    } finally {
      setSavingAll(false);
    }
  };

  const handleExplicitSaveAllRef = useRef(handleExplicitSaveAll);
  handleExplicitSaveAllRef.current = handleExplicitSaveAll;

  useEffect(() => {
    if (!registerGlobalSave) return;
    registerGlobalSave(async () => {
      if (!isAdmin) return false;
      await handleExplicitSaveAllRef.current();
      return true;
    });
    return () => registerGlobalSave(null);
  }, [registerGlobalSave, isAdmin]);

  const handleSaveRowEdit = async () => {
    if (!editingRowTarget) return;
    const { section, item } = editingRowTarget;
    const listKey = getSectionListKey(section);
    const currentList = getCostItemsList(section);
    const exists = currentList.some((x) => x.id === item.id);
    const nextList = exists
      ? currentList.map((x) => (x.id === item.id ? item : x))
      : [...currentList, item];
    await onSaveYearData({
      ...yearData,
      [listKey]: nextList,
    });
    setEditingRowTarget(null);
  };

  const handleDeleteRow = async (section: CostSectionKey, id: string) => {
    const listKey = getSectionListKey(section);
    await onSaveYearData({
      ...yearData,
      [listKey]: getCostItemsList(section).filter((x) => x.id !== id),
    });
  };

  const handleRowReceiptUpload = async (
    section: CostSectionKey,
    item: CostLineItem,
    file: File | undefined,
    scanMode: CaptureScanMode = 'document'
  ) => {
    if (!file || !isAdmin) return;
    setUploadingReceiptItemId(item.id);
    try {
      const receiptId = await uploadReceiptPhoto({
        source: 'nebenkosten',
        refId: item.id,
        label: `${item.label || section} (${selectedYear})`,
        file,
        userId,
        scanMode,
        existingReceiptId: item.receiptId || undefined,
      });
      const listKey = getSectionListKey(section);
      const nextList = getCostItemsList(section).map((x) =>
        x.id === item.id ? { ...x, receiptId } : x
      );
      await onSaveYearData({ ...yearData, [listKey]: nextList });
      if (editingRowTarget && editingRowTarget.item.id === item.id) {
        setEditingRowTarget({
          section,
          item: { ...editingRowTarget.item, receiptId },
        });
      }
      if (viewerTarget && viewerTarget.item.id === item.id) {
        setViewerTarget({
          section,
          item: { ...viewerTarget.item, receiptId },
        });
      }
    } catch (err) {
      console.error('Receipt upload failed:', err);
    } finally {
      setUploadingReceiptItemId(null);
    }
  };

  const handleRowReceiptDelete = async (
    section: CostSectionKey,
    item: CostLineItem
  ) => {
    if (!item.receiptId || !isAdmin) return;
    try {
      await deleteReceiptPhoto(item.receiptId);
    } catch {
      // non-fatal cleanup error
    }
    const listKey = getSectionListKey(section);
    const nextList = getCostItemsList(section).map((x) => {
      if (x.id !== item.id) return x;
      const copy = { ...x };
      delete copy.receiptId;
      return copy;
    });
    await onSaveYearData({ ...yearData, [listKey]: nextList });
    if (editingRowTarget && editingRowTarget.item.id === item.id) {
      const nextItem = { ...editingRowTarget.item };
      delete nextItem.receiptId;
      setEditingRowTarget({ section, item: nextItem });
    }
  };

  const handleApplyScannedInvoice = async (
    res: AnalyzedInvoiceResult,
    sourceFile?: File
  ) => {
    let nextYearData = { ...yearData };

    const defaultKey: DistributionKey =
      res.category === 'gas'
        ? 'm2'
        : res.category === 'hauptwasser' || res.category === 'haushaltgebuehr'
          ? 'kisi'
          : 'daire';

    let uploadedReceiptId: string | undefined;
    if (sourceFile && isSupportedImageFile(sourceFile)) {
      try {
        uploadedReceiptId = await uploadReceiptPhoto({
          source: 'nebenkosten',
          refId: res.category || `inv_${Date.now()}`,
          label: `${res.label || res.provider} (${res.year || selectedYear})`,
          file: sourceFile,
          userId,
        });
      } catch (err) {
        console.error('Could not attach scanned invoice image:', err);
      }
    }

    const matchByCategory = (
      items: CostLineItem[],
      forcedSettlementType?: SettlementMode
    ) => {
      const idx = items.findIndex(
        (i) =>
          i.id === res.category ||
          i.id === `s_${res.category}` ||
          i.label.toLowerCase().includes(res.label.toLowerCase())
      );
      if (idx >= 0) {
        return items.map((item, i) =>
          i === idx
            ? {
                ...item,
                amount: res.amount,
                label: res.label || item.label,
                ...(forcedSettlementType ? { settlementType: forcedSettlementType } : {}),
                ...(uploadedReceiptId ? { receiptId: uploadedReceiptId } : {}),
              }
            : item
        );
      }
      return [
        ...items,
        {
          id: `${res.category}_${Date.now()}`,
          label: res.label || res.provider,
          amount: res.amount,
          distributionKey: defaultKey,
          ...(forcedSettlementType ? { settlementType: forcedSettlementType } : {}),
          ...(uploadedReceiptId ? { receiptId: uploadedReceiptId } : {}),
        },
      ];
    };

    if (res.documentType === 'monthly_abschlag') {
      nextYearData.monthlyItems = matchByCategory(
        nextYearData.monthlyItems,
        yearData.settlementMode
      );
    } else if (res.documentType === 'quarterly') {
      nextYearData.quarterlyItems = matchByCategory(
        nextYearData.quarterlyItems,
        yearData.settlementMode
      );
    } else {
      const mode: SettlementMode =
        res.documentType === 'nachzahlung' ? 'nachzahlung' : 'guthaben';
      nextYearData.settlementMode = mode;
      nextYearData.settlementItems = matchByCategory(
        nextYearData.settlementItems,
        mode
      );
    }

    await onSaveYearData(nextYearData);

    if (res.iban || res.kundennummer) {
      const existingIdx = building.providers.findIndex(
        (p) =>
          p.categoryLabel.toLowerCase() === res.label.toLowerCase() ||
          p.providerName.toLowerCase().includes(res.provider.toLowerCase())
      );
      if (existingIdx >= 0) {
        const updatedProviders = building.providers.map((p, i) =>
          i === existingIdx
            ? {
                ...p,
                kundennummer: res.kundennummer || p.kundennummer,
                iban: res.iban || p.iban,
              }
            : p
        );
        await onSaveBuilding({ ...building, providers: updatedProviders });
      }
    }

    setShowScanner(false);
  };

  const handleSettlementPersonChange = async (aptId: string, nextVal: number) => {
    const clamped = Math.max(0, nextVal);
    if (settlementBasis === 'previous' && previousYearData) {
      await onSaveYearData({
        ...previousYearData,
        settlementPersonOverrides: {
          ...previousYearData.settlementPersonOverrides,
          [aptId]: clamped,
        },
      });
    } else {
      await onSaveYearData({
        ...yearData,
        settlementPersonOverrides: {
          ...yearData.settlementPersonOverrides,
          [aptId]: clamped,
        },
      });
    }
  };

  const renderSectionPaletteButton = (section: SectionKey, sectionTitle: string) => {
    if (!isAdmin) return null;
    const isActive = activePaletteSection === section;
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setActivePaletteSection(isActive ? null : section);
        }}
        title={`${sectionTitle} · ${lang === 'de' ? 'Farbpalette' : 'Renk Paleti'}`}
        aria-label={`${sectionTitle} ${lang === 'de' ? 'Farbpalette' : 'Renk Paleti'}`}
        className={`p-1.5 rounded-lg border transition-colors ${
          isActive
            ? 'bg-amber-100 border-amber-400 text-amber-900'
            : 'bg-white/90 border-slate-300 text-slate-700 hover:bg-slate-100'
        }`}
      >
        <Palette className="w-3.5 h-3.5" />
      </button>
    );
  };

  const renderSectionControlButtons = (
    sectionId: SectionKey,
    defaultTitle: string,
    defaultSubtitle: string
  ) => {
    if (!isAdmin) return null;
    const idx = sectionOrder.indexOf(sectionId);
    const isFirst = idx <= 0;
    const isLast = idx >= sectionOrder.length - 1;
    return (
      <div className="inline-flex items-center gap-0.5 bg-white/90 border border-slate-300 rounded-lg p-0.5 no-print">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            const current = getSectionText(sectionId, defaultTitle, defaultSubtitle);
            setEditingSectionTitle({
              id: sectionId,
              title: current.title,
              subtitle: current.subtitle,
            });
          }}
          title={lang === 'de' ? 'Titel bearbeiten' : 'Başlığı düzenle'}
          aria-label={lang === 'de' ? 'Titel bearbeiten' : 'Başlığı düzenle'}
          className="p-1 rounded text-slate-700 hover:bg-slate-100"
        >
          <Pencil className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          disabled={isFirst}
          onClick={(e) => {
            e.stopPropagation();
            handleMoveSection(sectionId, 'up');
          }}
          title={lang === 'de' ? 'Nach oben verschieben' : 'Yukarı taşı'}
          aria-label={lang === 'de' ? 'Nach oben verschieben' : 'Yukarı taşı'}
          className="p-1 rounded text-slate-700 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed"
        >
          <ArrowUp className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          disabled={isLast}
          onClick={(e) => {
            e.stopPropagation();
            handleMoveSection(sectionId, 'down');
          }}
          title={lang === 'de' ? 'Nach unten verschieben' : 'Aşağı taşı'}
          aria-label={lang === 'de' ? 'Nach unten verschieben' : 'Aşağı taşı'}
          className="p-1 rounded text-slate-700 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed"
        >
          <ArrowDown className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  };

  const renderSectionTitleEditor = (sectionId: SectionKey) => {
    if (!editingSectionTitle || editingSectionTitle.id !== sectionId || !isAdmin) {
      return null;
    }
    return (
      <div
        className="px-5 py-3 bg-sky-50 border-b border-sky-200 flex flex-wrap items-center gap-2 no-print"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          type="text"
          value={editingSectionTitle.title}
          onChange={(e) =>
            setEditingSectionTitle({ ...editingSectionTitle, title: e.target.value })
          }
          placeholder={lang === 'de' ? 'Tabellentitel' : 'Tablo başlığı'}
          className="flex-1 min-w-[200px] px-2.5 py-1.5 text-xs font-semibold border border-sky-300 rounded-lg bg-white text-slate-900"
        />
        <input
          type="text"
          value={editingSectionTitle.subtitle}
          onChange={(e) =>
            setEditingSectionTitle({ ...editingSectionTitle, subtitle: e.target.value })
          }
          placeholder={lang === 'de' ? 'Untertitel (optional)' : 'Alt başlık (opsiyonel)'}
          className="flex-1 min-w-[180px] px-2.5 py-1.5 text-xs border border-sky-300 rounded-lg bg-white text-slate-900"
        />
        <button
          type="button"
          onClick={handleSaveSectionTitle}
          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700"
        >
          <Check className="w-3.5 h-3.5" />
          {t.save}
        </button>
        <button
          type="button"
          onClick={() => setEditingSectionTitle(null)}
          className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
        >
          {t.cancel}
        </button>
      </div>
    );
  };

  const renderCostTable = (
    section: CostSectionKey,
    defaultTitle: string,
    defaultSubtitle: string,
    calc: ReturnType<typeof computeCostTable>,
    showAnnualColumn: boolean,
    personMap?: Record<string, number>,
    totalPersonDisplay?: number
  ) => {
    const { title, subtitle } = getSectionText(section, defaultTitle, defaultSubtitle);
    const isSettlementSection =
      section === 'settlement' || section === 'quarterlySettlement';
    const showAufteilungColumn =
      section === 'quarterly' || section === 'quarterlySettlement';
    const isQuarterlySection = section === 'quarterly';
    const showDueDateColumn = section === 'quarterly';
    const currentSectionItems = getCostItemsList(section);
    const currentListKey = getSectionListKey(section);
    const borderStyle = getBorderStyle(section);
    const headerKey = `header:${section}`;
    const isColorActive = activePaletteSection === section;

    const quarterlyAufteilungCalc = isQuarterlySection
      ? computeQuarterlyAufteilungTable(currentSectionItems, apartments, {
          personOverrides: personMap,
          lang,
        })
      : null;
    const summaryDueDate = showDueDateColumn
      ? getSummaryDueDate(currentSectionItems)
      : '';

    const aufteilungTotal = quarterlyAufteilungCalc
      ? quarterlyAufteilungCalc.totalAufteilung
      : showAufteilungColumn
        ? round2(
            calc.rows.reduce((sum, r) => {
              const info = computeAufteilungInfo(r.item, apartments, {
                signedAmount: isSettlementSection ? r.signedAmount : r.item.amount,
                personOverrides: personMap,
                lang,
              });
              return sum + info.value;
            }, 0)
          )
        : 0;

    const tableCols = [
      'label',
      'dist',
      'total',
      ...(showAufteilungColumn ? ['aufteilung'] : []),
      ...apartments.map((a) => a.id),
      ...(showAnnualColumn ? ['annual'] : []),
      ...(showDueDateColumn ? ['dueDate'] : []),
      ...(isAdmin ? ['action'] : []),
    ];
    const getRowKeys = (rowId: string): string[] => {
      if (rowId === 'th') {
        return tableCols.map((c) =>
          c === 'label' ? `cell:${section}:th:item` : `cell:${section}:th:${c}`
        );
      }
      return [
        `row:${section}:${rowId}`,
        ...tableCols.map((c) => `cell:${section}:${rowId}:${c}`),
      ];
    };
    const getColKeys = (colId: string): string[] => {
      const thCol = colId === 'label' ? 'item' : colId;
      return [
        `cell:${section}:th:${thCol}`,
        ...calc.rows.map((r) => `cell:${section}:${r.item.id}:${colId}`),
        `cell:${section}:summary:${colId}`,
      ];
    };

    return (
      <section
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        style={borderStyle}
      >
        <div
          onClick={(e) =>
            handleStyleTargetClick(e, section, headerKey, `${title} · ${t.headerTargetSuffix}`)
          }
          className={`px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 ${
            isColorActive ? 'cursor-pointer ring-1 ring-inset ring-amber-400' : ''
          }`}
          style={{
            ...getStyle(headerKey, { backgroundColor: '#f8fafc', color: '#0f172a' }),
            ...borderStyle,
          }}
        >
          <div className="flex items-center gap-3 flex-wrap">
            <h2 className="text-base font-bold tracking-tight">{title}</h2>
            <span className="text-xs opacity-80">
              {building.address} · {subtitle}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 no-print">
            {isSettlementSection && isAdmin && (
              <>
                <div className="flex items-center bg-white/90 border border-slate-300 rounded-lg p-0.5 text-xs">
                  <span className="hidden sm:inline px-1.5 text-[10px] font-medium text-slate-500">
                    {t.settlementAllLabel}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSaveYearData({
                        ...yearData,
                        ...(section === 'settlement'
                          ? { settlementMode: 'guthaben' as const }
                          : {}),
                        [currentListKey]: currentSectionItems.map((it) => ({
                          ...it,
                          settlementType: 'guthaben' as const,
                        })),
                      });
                    }}
                    className={`px-2 py-1 rounded-md font-medium transition-colors ${
                      currentSectionItems.length > 0 &&
                      currentSectionItems.every(
                        (it) => (it.settlementType ?? yearData.settlementMode) === 'guthaben'
                      )
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {t.settlementTitleGuthaben}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSaveYearData({
                        ...yearData,
                        ...(section === 'settlement'
                          ? { settlementMode: 'nachzahlung' as const }
                          : {}),
                        [currentListKey]: currentSectionItems.map((it) => ({
                          ...it,
                          settlementType: 'nachzahlung' as const,
                        })),
                      });
                    }}
                    className={`px-2 py-1 rounded-md font-medium transition-colors ${
                      currentSectionItems.length > 0 &&
                      currentSectionItems.every(
                        (it) =>
                          (it.settlementType ?? yearData.settlementMode) === 'nachzahlung'
                      )
                        ? 'bg-rose-600 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {t.settlementTitleNachzahlung}
                  </button>
                </div>

                {section === 'quarterlySettlement' && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSaveYearData({
                        ...yearData,
                        quarterlySettlementItems: buildDefaultQuarterlySettlementItems(
                          yearData.quarterlyItems,
                          yearData.settlementMode
                        ),
                      });
                      triggerSavedFeedback();
                    }}
                    className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
                  >
                    {lang === 'de' ? 'Aus 3-Monate übernehmen' : "3 Aylık'tan al"}
                  </button>
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSettlementBasis((b) =>
                      b === 'previous' ? 'current' : 'previous'
                    );
                  }}
                  title={t.settlementBasisInfo}
                  className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
                >
                  {settlementBasis === 'previous'
                    ? `${t.settlementBasisPrev}: ${selectedYear - 1}`
                    : `${t.settlementBasisCurr}: ${selectedYear}`}
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditingSettlementPersons((v) => !v);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
                >
                  <Users className="w-3.5 h-3.5" />
                  {t.persons}
                </button>
              </>
            )}

            {section === 'settlement' && onOpenSteuerPrintModal && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenSteuerPrintModal();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5" />
                {t.steuerBtn}
              </button>
            )}

            {isColorActive && isAdmin && (
              <button
                type="button"
                onClick={(e) =>
                  handleStyleTargetClick(
                    e,
                    section,
                    `border:${section}`,
                    `${title} · ${t.borderColorBtn}`
                  )
                }
                className="px-2.5 py-1 text-xs font-medium bg-white text-slate-800 border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                {t.borderColorBtn}
              </button>
            )}

            {renderSectionControlButtons(section, defaultTitle, defaultSubtitle)}
            {renderSectionPaletteButton(section, title)}

            {section === 'monthly' && isAdmin && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setProviderDrafts(building.providers);
                  setEditingProviders(true);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
              >
                <Edit3 className="w-3.5 h-3.5" />
                {t.editProviders}
              </button>
            )}

            {isAdmin && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setEditingRowTarget({
                    section,
                    item: {
                      id: `${section}_${Date.now()}`,
                      label: '',
                      amount: 0,
                      distributionKey: 'daire',
                      settlementType: yearData.settlementMode,
                    },
                  });
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800"
              >
                <Plus className="w-3.5 h-3.5" />
                {t.addItem}
              </button>
            )}
          </div>
        </div>

        {renderSectionTitleEditor(section)}
        {isColorActive && isAdmin && renderColorModeBar()}

        {isSettlementSection && (
          <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-700">
            <span>
              {settlementBasis === 'previous'
                ? `${t.settlementBasisPrev}: ${selectedYear - 1} · ${t.settlementBasisInfo}`
                : `${t.settlementBasisCurr}: ${selectedYear}`}
            </span>
            {editingSettlementPersons && isAdmin && (
              <div className="flex flex-wrap items-center gap-3">
                {apartments.map((apt) => (
                  <label key={apt.id} className="inline-flex items-center gap-1.5">
                    <span className="text-slate-600">{apt.name}:</span>
                    <input
                      type="number"
                      min={0}
                      max={20}
                      value={settlementPersonsMap[apt.id] ?? apt.persons}
                      onChange={(e) =>
                        handleSettlementPersonChange(
                          apt.id,
                          parseInt(e.target.value, 10) || 0
                        )
                      }
                      className="w-14 px-2 py-1 border border-slate-300 rounded bg-white font-mono-num text-center"
                    />
                  </label>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setEditingSettlementPersons(false);
                    triggerSavedFeedback();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-emerald-600 text-white rounded hover:bg-emerald-700"
                >
                  <Save className="w-3 h-3" />
                  {t.save}
                </button>
              </div>
            )}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr
                className="bg-slate-50 text-slate-600 text-xs border-b border-slate-200"
                style={borderStyle}
              >
                <th
                  onClick={(e) =>
                    handleStyleTargetClick(
                      e,
                      section,
                      `cell:${section}:th:item`,
                      `${title} · ${t.colItem}`,
                      getRowKeys('th'),
                      getColKeys('label')
                    )
                  }
                  className={`text-left font-semibold px-4 py-2.5 border-r border-slate-200 ${
                    isColorActive ? 'cursor-pointer hover:ring-1 hover:ring-amber-400' : ''
                  }`}
                  style={{
                    ...getStyle(`cell:${section}:th:item`),
                    ...borderStyle,
                  }}
                >
                  {section === 'quarterly' || section === 'quarterlySettlement'
                    ? lang === 'de'
                      ? 'Art'
                      : 'Tür'
                    : t.colItem}
                </th>
                <th
                  onClick={(e) =>
                    handleStyleTargetClick(
                      e,
                      section,
                      `cell:${section}:th:dist`,
                      `${title} · ${t.colDistribution}`,
                      getRowKeys('th'),
                      getColKeys('dist')
                    )
                  }
                  className={`text-left font-semibold px-3 py-2.5 border-r border-slate-200 ${
                    isColorActive ? 'cursor-pointer hover:ring-1 hover:ring-amber-400' : ''
                  }`}
                  style={{
                    ...getStyle(`cell:${section}:th:dist`),
                    ...borderStyle,
                  }}
                >
                  {t.colDistribution}
                </th>
                <th
                  onClick={(e) =>
                    handleStyleTargetClick(
                      e,
                      section,
                      `cell:${section}:th:total`,
                      `${title} · ${t.colTotalAmount}`,
                      getRowKeys('th'),
                      getColKeys('total')
                    )
                  }
                  className={`text-right font-semibold px-4 py-2.5 border-r border-slate-200 ${
                    isColorActive ? 'cursor-pointer hover:ring-1 hover:ring-amber-400' : ''
                  }`}
                  style={{
                    ...getStyle(`cell:${section}:th:total`),
                    ...borderStyle,
                  }}
                >
                  {section === 'monthly'
                    ? t.colMonthlyTotal
                    : t.colTotalAmount}
                </th>
                {showAufteilungColumn && (
                  <th
                    onClick={(e) =>
                      handleStyleTargetClick(
                        e,
                        section,
                        `cell:${section}:th:aufteilung`,
                        `${title} · Aufteilung €`,
                        getRowKeys('th'),
                        getColKeys('aufteilung')
                      )
                    }
                    className={`text-right font-semibold px-4 py-2.5 border-r border-slate-200 whitespace-nowrap ${
                      isColorActive ? 'cursor-pointer hover:ring-1 hover:ring-amber-400' : ''
                    }`}
                    style={{
                      ...getStyle(`cell:${section}:th:aufteilung`),
                      ...borderStyle,
                    }}
                  >
                    <div>Aufteilung €</div>
                    <div className="text-[11px] font-normal opacity-75">
                      {lang === 'de' ? 'Standard ÷ 4' : 'Varsayılan ÷ 4'}
                    </div>
                  </th>
                )}
                {apartments.map((apt) => {
                  const activePersonsVal = personMap
                    ? (personMap[apt.id] ?? apt.persons)
                    : apt.persons;
                  const isEditingHeaderPersons =
                    inlineEdit?.kind === 'table_persons' &&
                    inlineEdit.section === section &&
                    inlineEdit.aptId === apt.id;
                  const editTargetYear =
                    isSettlementSection &&
                    settlementBasis === 'previous' &&
                    previousYearData
                      ? previousYearData.year
                      : selectedYear;
                  return (
                    <th
                      key={apt.id}
                      onClick={(e) =>
                        handleStyleTargetClick(
                          e,
                          section,
                          `cell:${section}:th:${apt.id}`,
                          `${title} · ${apt.name} ${t.headerTargetSuffix}`,
                          getRowKeys('th'),
                          getColKeys(apt.id)
                        )
                      }
                      className={`text-right font-semibold px-4 py-2.5 border-r border-slate-200 ${
                        isColorActive ? 'cursor-pointer hover:ring-1 hover:ring-amber-400' : ''
                      }`}
                      style={{
                        ...getStyle(`cell:${section}:th:${apt.id}`),
                        ...borderStyle,
                      }}
                    >
                      <div>{apt.name}</div>
                      <div className="text-[11px] font-normal opacity-80 font-mono-num flex items-center justify-end gap-1 flex-wrap">
                        <span>
                          {section === 'quarterly'
                            ? `${apt.units} ${t.units} ·`
                            : `${formatNumber(apt.sqm)} m² ·`}
                        </span>
                        {isEditingHeaderPersons && !isColorActive ? (
                          <span
                            className="inline-flex items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="number"
                              min={0}
                              max={50}
                              autoFocus
                              aria-label={`${apt.name} ${t.persons} ${editTargetYear}`}
                              value={inlineEdit.value}
                              onChange={(e) =>
                                setInlineEdit({
                                  ...inlineEdit,
                                  value: e.target.value,
                                })
                              }
                              onBlur={commitInlineEdit}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') void commitInlineEdit();
                                if (e.key === 'Escape') setInlineEdit(null);
                              }}
                              className="w-11 px-1 py-0.5 text-[11px] border border-slate-400 rounded bg-white text-slate-900 text-center"
                            />
                            <button
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                void commitInlineEdit();
                              }}
                              className="px-1.5 py-0.5 text-[10px] font-semibold bg-emerald-600 text-white rounded hover:bg-emerald-700"
                            >
                              ✓
                            </button>
                          </span>
                        ) : (
                          <span
                            onClick={(e) => {
                              if (!isColorActive && isAdmin) {
                                e.stopPropagation();
                                setInlineEdit({
                                  kind: 'table_persons',
                                  section,
                                  aptId: apt.id,
                                  value: String(activePersonsVal),
                                });
                              }
                            }}
                            title={
                              !isColorActive && isAdmin
                                ? lang === 'de'
                                  ? `Personenanzahl für ${editTargetYear} bearbeiten`
                                  : `${editTargetYear} yılı kişi sayısını düzenle`
                                : undefined
                            }
                            className={
                              !isColorActive && isAdmin
                                ? 'cursor-text border-b border-dotted border-current/50 hover:opacity-100'
                                : ''
                            }
                          >
                            {activePersonsVal} {t.persons}
                          </span>
                        )}
                      </div>
                    </th>
                  );
                })}
                {showAnnualColumn && (
                  <th
                    onClick={(e) =>
                      handleStyleTargetClick(
                        e,
                        section,
                        `cell:${section}:th:annual`,
                        `${title} · ${t.colAnnual}`,
                        getRowKeys('th'),
                        getColKeys('annual')
                      )
                    }
                    className={`text-right font-semibold px-4 py-2.5 border-r border-slate-200 ${
                      isColorActive ? 'cursor-pointer hover:ring-1 hover:ring-amber-400' : ''
                    }`}
                    style={{
                      ...getStyle(`cell:${section}:th:annual`),
                      ...borderStyle,
                    }}
                  >
                    <div>{t.colAnnual}</div>
                    <div className="text-[11px] font-normal opacity-75 font-mono-num">
                      {formatNumber(totalSqm)} m² ·{' '}
                      {totalPersonDisplay ?? totalPersons} {t.persons}
                    </div>
                  </th>
                )}
                {showDueDateColumn && (
                  <th
                    onClick={(e) =>
                      handleStyleTargetClick(
                        e,
                        section,
                        `cell:${section}:th:dueDate`,
                        `${title} · zum Datum`,
                        getRowKeys('th'),
                        getColKeys('dueDate')
                      )
                    }
                    className={`text-center font-semibold px-3 py-2.5 border-r border-slate-200 whitespace-nowrap ${
                      isColorActive ? 'cursor-pointer hover:ring-1 hover:ring-amber-400' : ''
                    }`}
                    style={{
                      ...getStyle(`cell:${section}:th:dueDate`),
                      ...borderStyle,
                    }}
                  >
                    zum Datum
                  </th>
                )}
                {isAdmin && (
                  <th
                    onClick={(e) =>
                      handleStyleTargetClick(
                        e,
                        section,
                        `cell:${section}:th:action`,
                        `${title} · ${t.colAction}`,
                        getRowKeys('th'),
                        getColKeys('action')
                      )
                    }
                    className={`text-center font-semibold px-3 py-2.5 no-print ${
                      isColorActive ? 'cursor-pointer hover:ring-1 hover:ring-amber-400' : ''
                    }`}
                    style={{
                      ...getStyle(`cell:${section}:th:action`),
                      ...borderStyle,
                    }}
                  >
                    {t.colAction}
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {calc.rows.map(({ item, shares, annualTotal, settlementType, signedAmount }) => {
                const rowKey = `row:${section}:${item.id}`;
                const rowStyle = getStyle(rowKey);
                const isSettlement = isSettlementSection;
                const rowMode: SettlementMode = settlementType ?? yearData.settlementMode;
                const provider = findProviderForItem(item);
                const displayLabel = localizeCostLabel(item.label, lang);
                const isEditingLabel =
                  inlineEdit?.kind === 'row_label' &&
                  inlineEdit.section === section &&
                  inlineEdit.itemId === item.id;
                const isEditingAmount =
                  inlineEdit?.kind === 'row_amount' &&
                  inlineEdit.section === section &&
                  inlineEdit.itemId === item.id;

                return (
                  <tr
                    key={item.id}
                    onClick={(e) =>
                      handleStyleTargetClick(
                        e,
                        section,
                        rowKey,
                        `${title} · ${displayLabel} ${t.rowTargetSuffix}`
                      )
                    }
                    className={`border-b border-slate-200 hover:bg-slate-50/70 transition-colors ${
                      isColorActive ? 'cursor-pointer' : ''
                    }`}
                    style={{ ...rowStyle, ...borderStyle }}
                  >
                    <td
                      onClick={(e) => {
                        if (isColorActive) {
                          handleStyleTargetClick(
                            e,
                            section,
                            `cell:${section}:${item.id}:label`,
                            `${displayLabel} · ${t.cellTargetSuffix}`,
                            getRowKeys(item.id),
                            getColKeys('label')
                          );
                        } else if (isAdmin) {
                          e.stopPropagation();
                          setInlineEdit({
                            kind: 'row_label',
                            section,
                            itemId: item.id,
                            value: item.label,
                          });
                        }
                      }}
                      className={`px-4 py-2.5 border-r border-slate-200 min-w-[265px] ${
                        isColorActive
                          ? 'cursor-pointer hover:ring-1 hover:ring-amber-400'
                          : isAdmin
                            ? 'cursor-text'
                            : ''
                      }`}
                      style={{
                        ...getStyle(`cell:${section}:${item.id}:label`),
                        ...borderStyle,
                      }}
                    >
                      {isEditingLabel ? (
                        <div
                          className="flex items-center gap-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="text"
                            autoFocus
                            value={inlineEdit.value}
                            onChange={(e) =>
                              setInlineEdit({ ...inlineEdit, value: e.target.value })
                            }
                            onBlur={commitInlineEdit}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitInlineEdit();
                              if (e.key === 'Escape') setInlineEdit(null);
                            }}
                            className="w-full px-2 py-1 text-sm border border-slate-400 rounded bg-white text-slate-900"
                          />
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              commitInlineEdit();
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-emerald-600 text-white rounded hover:bg-emerald-700 shrink-0"
                          >
                            <Save className="w-3 h-3" />
                            {t.save}
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="inline-flex items-center gap-1.5 font-medium">
                            <span>{displayLabel}</span>
                            {isAdmin && !isColorActive && (
                              <button
                                type="button"
                                disabled={uploadingReceiptItemId === item.id}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setCameraModalTarget({ kind: 'row', section, item });
                                }}
                                title={
                                  lang === 'de'
                                    ? 'Rechnung fotografieren'
                                    : 'Fatura fotoğrafı çek'
                                }
                                aria-label={
                                  lang === 'de'
                                    ? 'Rechnung fotografieren'
                                    : 'Fatura fotoğrafı çek'
                                }
                                className={`inline-flex items-center p-1 rounded border no-print shrink-0 transition-colors disabled:opacity-50 ${
                                  item.receiptId
                                    ? 'bg-emerald-50 border-emerald-300 text-emerald-700 hover:bg-emerald-100'
                                    : 'bg-slate-50 border-slate-300 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                                }`}
                              >
                                {uploadingReceiptItemId === item.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Camera className="w-3.5 h-3.5" />
                                )}
                              </button>
                            )}
                            {item.receiptId && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  if (isColorActive) return;
                                  e.stopPropagation();
                                  setViewerTarget({ section, item });
                                }}
                                title={
                                  lang === 'de'
                                    ? 'Rechnung / Beleg öffnen'
                                    : 'Fatura fotoğrafını aç'
                                }
                                className="inline-flex items-center p-1 rounded bg-emerald-50 border border-emerald-300 text-emerald-700 hover:bg-emerald-100 no-print shrink-0"
                              >
                                <ImageIcon className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </span>
                          {(isSettlement || Boolean(item.settlementType)) && (
                            isAdmin && !isColorActive ? (
                              <div
                                className="inline-flex items-center bg-slate-100 border border-slate-300 rounded-md p-0.5 text-[10px] shrink-0"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleSettlementTypeChange(item.id, 'guthaben', section)
                                  }
                                  className={`px-1.5 py-0.5 rounded font-semibold transition-colors ${
                                    rowMode === 'guthaben'
                                      ? 'bg-emerald-600 text-white'
                                      : 'text-slate-600 hover:bg-slate-200'
                                  }`}
                                >
                                  {t.settlementTitleGuthaben}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleSettlementTypeChange(item.id, 'nachzahlung', section)
                                  }
                                  className={`px-1.5 py-0.5 rounded font-semibold transition-colors ${
                                    rowMode === 'nachzahlung'
                                      ? 'bg-rose-600 text-white'
                                      : 'text-slate-600 hover:bg-slate-200'
                                  }`}
                                >
                                  {t.settlementTitleNachzahlung}
                                </button>
                              </div>
                            ) : (
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                                  rowMode === 'guthaben'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                {rowMode === 'guthaben'
                                  ? t.settlementTitleGuthaben
                                  : t.settlementTitleNachzahlung}
                              </span>
                            )
                          )}
                        </div>
                      )}
                      {provider ? (
                        <div className="mt-0.5 space-y-0.5 text-[11px] opacity-85 font-mono-num">
                          <div className="flex items-center gap-1 flex-wrap">
                            <span>
                              {provider.providerName} · {t.kdNrShort}:
                            </span>
                            {inlineEdit?.kind === 'prov_kunden' &&
                            inlineEdit.provId === provider.id ? (
                              <span
                                className="inline-flex items-center gap-1"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <input
                                  type="text"
                                  autoFocus
                                  value={inlineEdit.value}
                                  onChange={(e) =>
                                    setInlineEdit({
                                      ...inlineEdit,
                                      value: e.target.value,
                                    })
                                  }
                                  onBlur={commitInlineEdit}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') commitInlineEdit();
                                    if (e.key === 'Escape') setInlineEdit(null);
                                  }}
                                  className="w-28 px-1.5 py-0.5 text-[11px] border border-slate-400 rounded bg-white text-slate-900"
                                />
                                <button
                                  type="button"
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    commitInlineEdit();
                                  }}
                                  className="px-1.5 py-0.5 text-[10px] font-semibold bg-emerald-600 text-white rounded hover:bg-emerald-700"
                                >
                                  {t.save}
                                </button>
                              </span>
                            ) : (
                              <span
                                onClick={(e) => {
                                  if (isAdmin && !isColorActive) {
                                    e.stopPropagation();
                                    setInlineEdit({
                                      kind: 'prov_kunden',
                                      provId: provider.id,
                                      value: provider.kundennummer,
                                    });
                                  }
                                }}
                                className={
                                  isAdmin && !isColorActive
                                    ? 'cursor-text hover:underline font-medium'
                                    : ''
                                }
                              >
                                {provider.kundennummer}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 whitespace-nowrap">
                            {inlineEdit?.kind === 'prov_iban' &&
                            inlineEdit.provId === provider.id ? (
                              <span
                                className="inline-flex items-center gap-1"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <input
                                  type="text"
                                  autoFocus
                                  value={inlineEdit.value}
                                  onChange={(e) =>
                                    setInlineEdit({
                                      ...inlineEdit,
                                      value: e.target.value,
                                    })
                                  }
                                  onBlur={commitInlineEdit}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') commitInlineEdit();
                                    if (e.key === 'Escape') setInlineEdit(null);
                                  }}
                                  className="w-56 px-1.5 py-0.5 text-[11px] border border-slate-400 rounded bg-white text-slate-900"
                                />
                                <button
                                  type="button"
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    commitInlineEdit();
                                  }}
                                  className="px-1.5 py-0.5 text-[10px] font-semibold bg-emerald-600 text-white rounded hover:bg-emerald-700"
                                >
                                  {t.save}
                                </button>
                              </span>
                            ) : (
                              <>
                                <span
                                  onClick={(e) => {
                                    if (isAdmin && !isColorActive) {
                                      e.stopPropagation();
                                      setInlineEdit({
                                        kind: 'prov_iban',
                                        provId: provider.id,
                                        value: provider.iban,
                                      });
                                    }
                                  }}
                                  className={`whitespace-nowrap ${
                                    isAdmin && !isColorActive
                                      ? 'cursor-text hover:underline'
                                      : ''
                                  }`}
                                >
                                  IBAN: {provider.iban}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleCopyIban(provider.id, provider.iban);
                                  }}
                                  title={t.copy}
                                  className="inline-flex items-center p-0.5 text-slate-500 hover:text-slate-900 rounded no-print"
                                >
                                  {copiedId === provider.id ? (
                                    <Check className="w-3 h-3 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="text-[11px] opacity-70">
                          {getDistributionLabel(item.distributionKey, lang)}
                        </div>
                      )}
                    </td>

                    <td
                      onClick={(e) =>
                        handleStyleTargetClick(
                          e,
                          section,
                          `cell:${section}:${item.id}:dist`,
                          `${displayLabel} · ${t.colDistribution}`,
                          getRowKeys(item.id),
                          getColKeys('dist')
                        )
                      }
                      className={`px-3 py-2.5 border-r border-slate-200 ${
                        isColorActive ? 'cursor-pointer hover:ring-1 hover:ring-amber-400' : ''
                      }`}
                      style={{
                        ...getStyle(`cell:${section}:${item.id}:dist`),
                        ...borderStyle,
                      }}
                    >
                      {isAdmin && !isColorActive ? (
                        <select
                          value={item.distributionKey}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            handleDistributionChange(
                              section,
                              item.id,
                              e.target.value as DistributionKey
                            )
                          }
                          className="px-2 py-1 text-xs border border-slate-300 rounded bg-white text-slate-800"
                        >
                          <option value="daire">{t.distApartment}</option>
                          <option value="m2">{t.distSqm}</option>
                          <option value="kisi">{t.distPerson}</option>
                        </select>
                      ) : (
                        <span className="text-xs">
                          {getDistributionLabel(item.distributionKey, lang)}
                        </span>
                      )}
                    </td>

                    <td
                      onClick={(e) => {
                        if (isColorActive) {
                          handleStyleTargetClick(
                            e,
                            section,
                            `cell:${section}:${item.id}:total`,
                            `${displayLabel} · ${t.total}`,
                            getRowKeys(item.id),
                            getColKeys('total')
                          );
                        } else if (isAdmin) {
                          e.stopPropagation();
                          setInlineEdit({
                            kind: 'row_amount',
                            section,
                            itemId: item.id,
                            value: String(item.amount),
                          });
                        }
                      }}
                      className={`px-4 py-2.5 text-right font-mono-num font-medium border-r border-slate-200 ${
                        isColorActive
                          ? 'cursor-pointer hover:ring-1 hover:ring-amber-400'
                          : isAdmin
                            ? 'cursor-text hover:bg-slate-100/80'
                            : ''
                      }`}
                      style={{
                        ...getStyle(`cell:${section}:${item.id}:total`),
                        ...borderStyle,
                      }}
                    >
                      {isEditingAmount ? (
                        <div
                          className="inline-flex items-center justify-end gap-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="number"
                            step="0.01"
                            autoFocus
                            value={inlineEdit.value}
                            onChange={(e) =>
                              setInlineEdit({ ...inlineEdit, value: e.target.value })
                            }
                            onBlur={commitInlineEdit}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitInlineEdit();
                              if (e.key === 'Escape') setInlineEdit(null);
                            }}
                            className="w-24 px-2 py-1 text-right text-sm border border-slate-400 rounded bg-white text-slate-900 font-mono-num"
                          />
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              commitInlineEdit();
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-emerald-600 text-white rounded hover:bg-emerald-700 shrink-0"
                          >
                            <Save className="w-3 h-3" />
                            {t.save}
                          </button>
                        </div>
                      ) : isSettlement ? (
                        <span
                          className={
                            !yearData.cellStyles[`cell:${section}:${item.id}:total`]?.text &&
                            !rowStyle.color
                              ? rowMode === 'guthaben'
                                ? 'text-emerald-700 font-semibold'
                                : 'text-rose-700 font-semibold'
                              : 'font-semibold'
                          }
                        >
                          {formatSignedEur(signedAmount)}
                        </span>
                      ) : (
                        formatEur(item.amount)
                      )}
                    </td>

                    {showAufteilungColumn && (() => {
                      const aufteilungInfo =
                        quarterlyAufteilungCalc?.byItemId[item.id]?.aufteilung ??
                        computeAufteilungInfo(item, apartments, {
                          signedAmount: isSettlement ? signedAmount : item.amount,
                          personOverrides: personMap,
                          lang,
                        });
                      const isEditingAufteilung =
                        inlineEdit?.kind === 'row_aufteilung' &&
                        inlineEdit.section === section &&
                        inlineEdit.itemId === item.id;
                      const cellKey = `cell:${section}:${item.id}:aufteilung`;
                      const hasCustomText = Boolean(
                        yearData.cellStyles[cellKey]?.text || rowStyle.color
                      );
                      return (
                        <td
                          onClick={(e) => {
                            if (isColorActive) {
                              handleStyleTargetClick(
                                e,
                                section,
                                cellKey,
                                `${displayLabel} · Aufteilung €`,
                                getRowKeys(item.id),
                                getColKeys('aufteilung')
                              );
                            } else if (isAdmin) {
                              e.stopPropagation();
                              setInlineEdit({
                                kind: 'row_aufteilung',
                                section,
                                itemId: item.id,
                                value: aufteilungInfo.isCustom
                                  ? String(aufteilungInfo.value)
                                  : '',
                              });
                            }
                          }}
                          className={`px-4 py-2.5 text-right font-mono-num border-r border-slate-200 whitespace-nowrap ${
                            isColorActive
                              ? 'cursor-pointer hover:ring-1 hover:ring-amber-400'
                              : isAdmin
                                ? 'cursor-text hover:bg-slate-100/80'
                                : ''
                          }`}
                          style={{
                            ...getStyle(cellKey),
                            ...borderStyle,
                          }}
                        >
                          {isEditingAufteilung ? (
                            <div
                              className="inline-flex items-center justify-end gap-1"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <input
                                type="number"
                                step="0.01"
                                autoFocus
                                value={inlineEdit.value}
                                placeholder={String(
                                  round2(
                                    (isSettlement ? signedAmount : item.amount) / 4
                                  )
                                )}
                                onChange={(e) =>
                                  setInlineEdit({
                                    ...inlineEdit,
                                    value: e.target.value,
                                  })
                                }
                                onBlur={commitInlineEdit}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') commitInlineEdit();
                                  if (e.key === 'Escape') setInlineEdit(null);
                                }}
                                className="w-24 px-2 py-1 text-right text-sm border border-slate-400 rounded bg-white text-slate-900 font-mono-num"
                              />
                              <button
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  commitInlineEdit();
                                }}
                                className="inline-flex items-center px-1.5 py-1 text-[11px] font-semibold bg-emerald-600 text-white rounded hover:bg-emerald-700 shrink-0"
                                title={t.save}
                              >
                                <Check className="w-3 h-3" />
                              </button>
                            </div>
                          ) : (
                            <div>
                              <div
                                className={
                                  isSettlement
                                    ? !hasCustomText
                                      ? rowMode === 'guthaben'
                                        ? 'text-emerald-700 font-medium'
                                        : 'text-rose-700 font-medium'
                                      : 'font-medium'
                                    : 'font-semibold'
                                }
                              >
                                {isSettlement
                                  ? formatSignedEur(aufteilungInfo.value)
                                  : formatEur(aufteilungInfo.value)}
                              </div>
                              <div className="text-[10px] opacity-70">
                                {formatNumber(aufteilungInfo.perUnit)}{' '}
                                {aufteilungInfo.unitLabel}
                              </div>
                            </div>
                          )}
                        </td>
                      );
                    })()}

                    {apartments.map((apt) => {
                      const aptShare =
                        quarterlyAufteilungCalc?.byItemId[item.id]?.shares[apt.id] ??
                        shares[apt.id] ??
                        0;
                      return (
                        <td
                          key={apt.id}
                          onClick={(e) =>
                            handleStyleTargetClick(
                              e,
                              section,
                              `cell:${section}:${item.id}:${apt.id}`,
                              `${displayLabel} · ${apt.name}`,
                              getRowKeys(item.id),
                              getColKeys(apt.id)
                            )
                          }
                          className={`px-4 py-2.5 text-right font-mono-num border-r border-slate-200 ${
                            isColorActive ? 'cursor-pointer hover:ring-1 hover:ring-amber-400' : ''
                          }`}
                          style={{
                            ...getStyle(`cell:${section}:${item.id}:${apt.id}`),
                            ...borderStyle,
                          }}
                        >
                          {isSettlement ? (
                            <span
                              className={
                                !yearData.cellStyles[`cell:${section}:${item.id}:${apt.id}`]?.text &&
                                !rowStyle.color
                                  ? rowMode === 'guthaben'
                                    ? 'text-emerald-700'
                                    : 'text-rose-700'
                                  : ''
                              }
                            >
                              {formatSignedEur(aptShare)}
                            </span>
                          ) : (
                            formatEur(aptShare)
                          )}
                        </td>
                      );
                    })}

                    {showAnnualColumn && (
                      <td
                        onClick={(e) =>
                          handleStyleTargetClick(
                            e,
                            section,
                            `cell:${section}:${item.id}:annual`,
                            `${displayLabel} · ${t.colAnnual}`,
                            getRowKeys(item.id),
                            getColKeys('annual')
                          )
                        }
                        className={`px-4 py-2.5 text-right font-mono-num border-r border-slate-200 ${
                          isColorActive ? 'cursor-pointer hover:ring-1 hover:ring-amber-400' : ''
                        }`}
                        style={{
                          ...getStyle(`cell:${section}:${item.id}:annual`),
                          ...borderStyle,
                        }}
                      >
                        {formatEur(annualTotal)}
                      </td>
                    )}

                    {showDueDateColumn && (() => {
                      const cellKey = `cell:${section}:${item.id}:dueDate`;
                      return (
                        <td
                          onClick={(e) => {
                            if (isColorActive) {
                              handleStyleTargetClick(
                                e,
                                section,
                                cellKey,
                                `${displayLabel} · zum Datum`,
                                getRowKeys(item.id),
                                getColKeys('dueDate')
                              );
                            }
                          }}
                          className={`px-3 py-2.5 text-center font-mono-num border-r border-slate-200 whitespace-nowrap ${
                            isColorActive
                              ? 'cursor-pointer hover:ring-1 hover:ring-amber-400'
                              : isAdmin
                                ? 'cursor-pointer hover:bg-slate-100/80'
                                : ''
                          }`}
                          style={{
                            ...getStyle(cellKey),
                            ...borderStyle,
                          }}
                        >
                          {isAdmin && !isColorActive ? (
                            <div
                              className="relative inline-flex items-center justify-center gap-1.5 text-xs"
                              title={
                                lang === 'de'
                                  ? 'Klicken, um Datum aus dem Kalender zu wählen'
                                  : 'Takvimden tarih seçmek için tıklayın'
                              }
                            >
                              <Calendar className="w-3.5 h-3.5 opacity-60 shrink-0" />
                              <span>{formatDatumBis(item.dueDate)}</span>
                              <input
                                type="date"
                                value={item.dueDate || ''}
                                aria-label={`${displayLabel} zum Datum`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  try {
                                    (
                                      e.currentTarget as HTMLInputElement & {
                                        showPicker?: () => void;
                                      }
                                    ).showPicker?.();
                                  } catch {
                                    // ignore browsers without showPicker
                                  }
                                }}
                                onChange={async (e) => {
                                  const nextDate = e.target.value.trim();
                                  const nextList = currentSectionItems.map((it) => {
                                    if (it.id !== item.id) return it;
                                    const copy = { ...it };
                                    if (!nextDate) {
                                      delete copy.dueDate;
                                    } else {
                                      copy.dueDate = nextDate;
                                    }
                                    return copy;
                                  });
                                  await onSaveYearData({
                                    ...yearData,
                                    [currentListKey]: nextList,
                                  });
                                  triggerSavedFeedback();
                                }}
                                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                              />
                            </div>
                          ) : (
                            <span className="text-xs">
                              {formatDatumBis(item.dueDate)}
                            </span>
                          )}
                        </td>
                      );
                    })()}

                    {isAdmin && (() => {
                      const actionCellKey = `cell:${section}:${item.id}:action`;
                      const hasCustomActionText = Boolean(
                        yearData.cellStyles[actionCellKey]?.text || rowStyle.color
                      );
                      return (
                        <td
                          className={`px-3 py-2 text-center no-print ${
                            isColorActive ? 'cursor-pointer hover:ring-1 hover:ring-amber-400' : ''
                          }`}
                          style={{
                            ...getStyle(actionCellKey),
                            ...borderStyle,
                          }}
                          onClick={(e) => {
                            if (isColorActive) {
                              handleStyleTargetClick(
                                e,
                                section,
                                actionCellKey,
                                `${displayLabel} · ${t.colAction}`,
                                getRowKeys(item.id),
                                getColKeys('action')
                              );
                            } else {
                              e.stopPropagation();
                            }
                          }}
                        >
                          <div
                            className={`inline-flex items-center gap-1 ${
                              isColorActive ? 'pointer-events-none opacity-65' : ''
                            }`}
                          >
                            <button
                              type="button"
                              disabled={uploadingReceiptItemId === item.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                setCameraModalTarget({ kind: 'row', section, item });
                              }}
                              className={`p-1.5 rounded transition-colors disabled:opacity-50 ${
                                hasCustomActionText
                                  ? 'hover:bg-black/10'
                                  : item.receiptId
                                    ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                                    : 'text-slate-500 hover:text-slate-900 hover:bg-black/5'
                              }`}
                              title={
                                lang === 'de'
                                  ? 'Rechnung fotografieren / hochladen'
                                  : 'Fatura fotoğrafı çek / yükle'
                              }
                            >
                              {uploadingReceiptItemId === item.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Camera className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingRowTarget({ section, item: { ...item } });
                              }}
                              className={`p-1.5 rounded ${
                                hasCustomActionText
                                  ? 'hover:bg-black/10'
                                  : 'text-slate-600 hover:text-slate-900 hover:bg-black/5'
                              }`}
                              title={t.editItem}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteRow(section, item.id);
                              }}
                              className={`p-1.5 rounded ${
                                hasCustomActionText
                                  ? 'hover:bg-black/10'
                                  : 'text-slate-500 hover:text-rose-600 hover:bg-rose-50'
                              }`}
                              title={t.deleteBtn}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      );
                    })()}
                  </tr>
                );
              })}

              <tr
                onClick={(e) =>
                  handleStyleTargetClick(
                    e,
                    section,
                    `row:${section}:summary`,
                    `${title} · ${t.sumLabel} ${t.rowTargetSuffix}`,
                    getRowKeys('summary')
                  )
                }
                className={`bg-slate-100 font-semibold text-slate-900 ${
                  isColorActive ? 'cursor-pointer' : ''
                }`}
                style={{
                  ...getStyle(`row:${section}:summary`),
                  ...borderStyle,
                }}
              >
                <td
                  onClick={(e) =>
                    handleStyleTargetClick(
                      e,
                      section,
                      `cell:${section}:summary:label`,
                      `${title} · ${t.sumLabel}`,
                      getRowKeys('summary'),
                      getColKeys('label')
                    )
                  }
                  className={`px-4 py-3 border-r border-slate-200 ${
                    isColorActive ? 'cursor-pointer hover:ring-1 hover:ring-amber-400' : ''
                  }`}
                  style={{
                    ...getStyle(`cell:${section}:summary:label`),
                    ...borderStyle,
                  }}
                >
                  {t.sumLabel}
                </td>
                <td
                  onClick={(e) =>
                    handleStyleTargetClick(
                      e,
                      section,
                      `cell:${section}:summary:dist`,
                      `${title} · ${t.sumLabel} (${t.colDistribution})`,
                      getRowKeys('summary'),
                      getColKeys('dist')
                    )
                  }
                  className={`px-3 py-3 border-r border-slate-200 ${
                    isColorActive ? 'cursor-pointer hover:ring-1 hover:ring-amber-400' : ''
                  }`}
                  style={{
                    ...getStyle(`cell:${section}:summary:dist`),
                    ...borderStyle,
                  }}
                />
                <td
                  onClick={(e) =>
                    handleStyleTargetClick(
                      e,
                      section,
                      `cell:${section}:summary:total`,
                      `${title} · ${t.sumLabel} (${t.total})`,
                      getRowKeys('summary'),
                      getColKeys('total')
                    )
                  }
                  className={`px-4 py-3 text-right font-mono-num border-r border-slate-200 ${
                    isColorActive ? 'cursor-pointer hover:ring-1 hover:ring-amber-400' : ''
                  }`}
                  style={{
                    ...getStyle(`cell:${section}:summary:total`),
                    ...borderStyle,
                  }}
                >
                  {isSettlementSection ? (
                    <div className="space-y-0.5">
                      <div
                        className={
                          !yearData.cellStyles[`cell:${section}:summary:total`]?.text
                            ? calc.totalAmount > 0.004
                              ? 'text-emerald-700'
                              : calc.totalAmount < -0.004
                                ? 'text-rose-700'
                                : 'text-slate-700'
                            : ''
                        }
                      >
                        {formatSignedEur(calc.totalAmount)}
                      </div>
                      <div className="text-[10px] font-medium opacity-85">
                        {calc.totalAmount > 0.004
                          ? t.settlementTitleGuthaben
                          : calc.totalAmount < -0.004
                            ? t.settlementTitleNachzahlung
                            : t.settlementBalanced}
                      </div>
                    </div>
                  ) : (
                    formatEur(calc.totalAmount)
                  )}
                </td>
                {showAufteilungColumn && (
                  <td
                    onClick={(e) =>
                      handleStyleTargetClick(
                        e,
                        section,
                        `cell:${section}:summary:aufteilung`,
                        `${title} · ${t.sumLabel} (Aufteilung €)`,
                        getRowKeys('summary'),
                        getColKeys('aufteilung')
                      )
                    }
                    className={`px-4 py-3 text-right font-mono-num border-r border-slate-200 whitespace-nowrap ${
                      isColorActive ? 'cursor-pointer hover:ring-1 hover:ring-amber-400' : ''
                    }`}
                    style={{
                      ...getStyle(`cell:${section}:summary:aufteilung`),
                      ...borderStyle,
                    }}
                  >
                    {isSettlementSection ? (
                      <span
                        className={
                          !yearData.cellStyles[`cell:${section}:summary:aufteilung`]?.text
                            ? aufteilungTotal > 0.004
                              ? 'text-emerald-700'
                              : aufteilungTotal < -0.004
                                ? 'text-rose-700'
                                : 'text-slate-700'
                            : ''
                        }
                      >
                        {formatSignedEur(aufteilungTotal)}
                      </span>
                    ) : (
                      formatEur(aufteilungTotal)
                    )}
                  </td>
                )}
                {apartments.map((apt) => {
                  const aptVal =
                    quarterlyAufteilungCalc?.apartmentTotals[apt.id] ??
                    calc.apartmentTotals[apt.id] ??
                    0;
                  return (
                    <td
                      key={apt.id}
                      onClick={(e) =>
                        handleStyleTargetClick(
                          e,
                          section,
                          `cell:${section}:summary:${apt.id}`,
                          `${title} · ${t.sumLabel} (${apt.name})`,
                          getRowKeys('summary'),
                          getColKeys(apt.id)
                        )
                      }
                      className={`px-4 py-3 text-right font-mono-num border-r border-slate-200 ${
                        isColorActive ? 'cursor-pointer hover:ring-1 hover:ring-amber-400' : ''
                      }`}
                      style={{
                        ...getStyle(`cell:${section}:summary:${apt.id}`),
                        ...borderStyle,
                      }}
                    >
                      {isSettlementSection ? (
                        <div className="space-y-0.5">
                          <div
                            className={
                              !yearData.cellStyles[`cell:${section}:summary:${apt.id}`]?.text
                                ? aptVal > 0.004
                                  ? 'text-emerald-700'
                                  : aptVal < -0.004
                                    ? 'text-rose-700'
                                    : 'text-slate-700'
                                : ''
                            }
                          >
                            {formatSignedEur(aptVal)}
                          </div>
                          <div className="text-[10px] font-medium opacity-85">
                            {aptVal > 0.004
                              ? t.settlementTitleGuthaben
                              : aptVal < -0.004
                                ? t.settlementTitleNachzahlung
                                : t.settlementBalanced}
                          </div>
                        </div>
                      ) : (
                        formatEur(aptVal)
                      )}
                    </td>
                  );
                })}
                {showAnnualColumn && (
                  <td
                    onClick={(e) =>
                      handleStyleTargetClick(
                        e,
                        section,
                        `cell:${section}:summary:annual`,
                        `${title} · ${t.sumLabel} (${t.colAnnual})`,
                        getRowKeys('summary'),
                        getColKeys('annual')
                      )
                    }
                    className={`px-4 py-3 text-right font-mono-num border-r border-slate-200 ${
                      isColorActive ? 'cursor-pointer hover:ring-1 hover:ring-amber-400' : ''
                    }`}
                    style={{
                      ...getStyle(`cell:${section}:summary:annual`),
                      ...borderStyle,
                    }}
                  >
                    {formatEur(calc.totalAnnual)}
                  </td>
                )}
                {showDueDateColumn && (
                  <td
                    onClick={(e) => {
                      if (isColorActive) {
                        handleStyleTargetClick(
                          e,
                          section,
                          `cell:${section}:summary:dueDate`,
                          `${title} · ${t.sumLabel} (zum Datum)`,
                          getRowKeys('summary'),
                          getColKeys('dueDate')
                        );
                      }
                    }}
                    className={`px-3 py-3 text-center border-r border-slate-200 whitespace-nowrap font-mono-num ${
                      isColorActive
                        ? 'cursor-pointer hover:ring-1 hover:ring-amber-400'
                        : isAdmin
                          ? 'cursor-pointer hover:bg-slate-200/70'
                          : ''
                    }`}
                    style={{
                      ...getStyle(`cell:${section}:summary:dueDate`),
                      ...borderStyle,
                    }}
                  >
                    {isAdmin && !isColorActive ? (
                      <div
                        className="relative inline-flex items-center justify-center gap-1.5 text-xs"
                        title={
                          lang === 'de'
                            ? 'Datum für alle Zeilen aus dem Kalender wählen'
                            : 'Tüm satırlar için takvimden tarih seç'
                        }
                      >
                        <Calendar className="w-3.5 h-3.5 opacity-60 shrink-0" />
                        <span>{formatDatumBis(summaryDueDate)}</span>
                        <input
                          type="date"
                          value={summaryDueDate}
                          aria-label="Alle Zeilen zum Datum"
                          onClick={(e) => {
                            e.stopPropagation();
                            try {
                              (
                                e.currentTarget as HTMLInputElement & {
                                  showPicker?: () => void;
                                }
                              ).showPicker?.();
                            } catch {
                              // ignore browsers without showPicker
                            }
                          }}
                          onChange={async (e) => {
                            const nextDate = e.target.value.trim();
                            const nextList = currentSectionItems.map((it) => {
                              const copy = { ...it };
                              if (!nextDate) {
                                delete copy.dueDate;
                              } else {
                                copy.dueDate = nextDate;
                              }
                              return copy;
                            });
                            await onSaveYearData({
                              ...yearData,
                              [currentListKey]: nextList,
                            });
                            triggerSavedFeedback();
                          }}
                          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                        />
                      </div>
                    ) : (
                      <span className="text-xs">{formatDatumBis(summaryDueDate)}</span>
                    )}
                  </td>
                )}
                {isAdmin && (
                  <td
                    onClick={(e) =>
                      handleStyleTargetClick(
                        e,
                        section,
                        `cell:${section}:summary:action`,
                        `${title} · ${t.sumLabel} (${t.colAction})`,
                        getRowKeys('summary'),
                        getColKeys('action')
                      )
                    }
                    className={`no-print ${
                      isColorActive ? 'cursor-pointer hover:ring-1 hover:ring-amber-400' : ''
                    }`}
                    style={{
                      ...getStyle(`cell:${section}:summary:action`),
                      ...borderStyle,
                    }}
                  />
                )}
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    );
  };

  return (
    <div className="space-y-6">
      {/* Blanko Template Mode Banner */}
      {isBlanko && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950 no-print">
          <div className="flex items-center gap-2 font-semibold">
            <Palette className="w-4 h-4 text-amber-700 shrink-0" />
            <span>{t.blankoBanner}</span>
          </div>
          {onExitBlanko && (
            <button
              type="button"
              onClick={onExitBlanko}
              className="px-3 py-1.5 rounded-lg bg-white border border-amber-400 font-semibold text-amber-950 hover:bg-amber-100 whitespace-nowrap"
            >
              {t.backToYear} {selectedYear}
            </button>
          )}
        </div>
      )}

      {/* Workspace Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl px-5 py-4 no-print">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <p className="text-xs text-slate-500">
              {isBlanko ? t.blankoLabel : t.buildingPeriod}
            </p>
            <h1 className="text-lg font-bold text-slate-900">
              {building.address} · {building.city}
            </h1>
          </div>

          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg flex-wrap">
            {availableYears.map((yr) => {
              const yrOv = appCellStyles[`app:year:${yr}`];
              const yrStyle: React.CSSProperties = yrOv
                ? {
                    ...(yrOv.bg ? { backgroundColor: yrOv.bg } : {}),
                    ...(yrOv.text ? { color: yrOv.text } : {}),
                    ...(yrOv.border ? { borderColor: yrOv.border } : {}),
                  }
                : {};
              const active = !isBlanko && selectedYear === yr;
              return (
                <button
                  key={yr}
                  type="button"
                  onClick={() => {
                    if (globalPaletteOpen && isAdmin && onPickAppColor) {
                      onPickAppColor(`app:year:${yr}`, `${t.yearLabel} ${yr}`);
                      return;
                    }
                    if (isBlanko && onExitBlanko) onExitBlanko();
                    onChangeYear(yr);
                  }}
                  style={yrStyle}
                  className={`px-3 py-1.5 text-xs rounded-md transition-all whitespace-nowrap shrink-0 border ${
                    active
                      ? 'font-bold shadow-sm scale-105 ring-1 ring-slate-900/20 border-slate-300 bg-white text-slate-900'
                      : 'font-medium border-transparent text-slate-600 hover:text-slate-900'
                  } ${globalPaletteOpen && isAdmin ? 'ring-1 ring-dashed ring-amber-500 cursor-pointer' : ''}`}
                >
                  {yr}
                </button>
              );
            })}
            {isAdmin && onOpenBlanko && (
              <button
                type="button"
                onClick={() => {
                  if (globalPaletteOpen && onPickAppColor) {
                    onPickAppColor('app:year:blanko', t.blankoLabel);
                    return;
                  }
                  onOpenBlanko();
                }}
                style={
                  appCellStyles['app:year:blanko']
                    ? {
                        ...(appCellStyles['app:year:blanko'].bg
                          ? { backgroundColor: appCellStyles['app:year:blanko'].bg }
                          : {}),
                        ...(appCellStyles['app:year:blanko'].text
                          ? { color: appCellStyles['app:year:blanko'].text }
                          : {}),
                        ...(appCellStyles['app:year:blanko'].border
                          ? { borderColor: appCellStyles['app:year:blanko'].border }
                          : {}),
                      }
                    : undefined
                }
                className={`px-3 py-1.5 text-xs rounded-md transition-all whitespace-nowrap shrink-0 border ${
                  isBlanko
                    ? 'font-bold shadow-sm scale-105 bg-amber-100 text-amber-950 border-amber-400'
                    : 'font-semibold border-amber-200 bg-amber-50/70 text-amber-900 hover:bg-amber-100'
                } ${globalPaletteOpen ? 'ring-1 ring-dashed ring-amber-500 cursor-pointer' : ''}`}
              >
                {t.blankoLabel}
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  const maxYear = Math.max(...availableYears, selectedYear);
                  setNewYearInput(String(maxYear + 1));
                  setShowAddYear(true);
                }}
                title={t.addYearTitle}
                className="inline-flex items-center justify-center px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:text-slate-900 hover:bg-white rounded-md transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            )}
            {isAdmin && !isBlanko && onDeleteYear && availableYears.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  setConfirmDeleteYear((prev) =>
                    prev === selectedYear ? null : selectedYear
                  )
                }
                title={
                  lang === 'de'
                    ? `Jahr ${selectedYear} löschen`
                    : `${selectedYear} yılını sil`
                }
                aria-label={
                  lang === 'de'
                    ? `Jahr ${selectedYear} löschen`
                    : `${selectedYear} yılını sil`
                }
                className="inline-flex items-center justify-center px-2 py-1.5 text-xs font-medium text-rose-600 hover:text-rose-800 hover:bg-rose-50 rounded-md transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {isAdmin && confirmDeleteYear !== null && onDeleteYear && (
            <div className="w-full flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-900">
              <span>
                {lang === 'de'
                  ? `Jahr ${confirmDeleteYear} wirklich löschen? (Nebenkosten & Müllkalender für ${confirmDeleteYear} werden entfernt.)`
                  : `${confirmDeleteYear} yılı gerçekten silinsin mi? (${confirmDeleteYear} Nebenkosten ve Müll kayıtları kaldırılır.)`}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={deletingYear}
                  onClick={async () => {
                    const yr = confirmDeleteYear;
                    setDeletingYear(true);
                    try {
                      await onDeleteYear(yr);
                      setConfirmDeleteYear(null);
                    } finally {
                      setDeletingYear(false);
                    }
                  }}
                  className="px-2.5 py-1 rounded bg-rose-600 text-white font-semibold hover:bg-rose-700 disabled:opacity-50"
                >
                  {deletingYear
                    ? '...'
                    : lang === 'de'
                      ? 'Löschen'
                      : 'Sil'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteYear(null)}
                  className="px-2.5 py-1 rounded bg-white border border-rose-300 text-rose-800 font-medium hover:bg-rose-100"
                >
                  {t.cancel}
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <>
              <button
                type="button"
                disabled={savingAll}
                onClick={handleExplicitSaveAll}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {savedBanner ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                {savedBanner ? t.savedMsg : t.save}
              </button>

              <button
                type="button"
                disabled={!canUndo}
                onClick={onUndo}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Undo2 className="w-3.5 h-3.5" />
                {t.undo}
              </button>

              <button
                type="button"
                onClick={() => setShowScanner(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Camera className="w-3.5 h-3.5" />
                {t.scanInvoice}
              </button>

              {!isBlanko && onSaveAsBlanko && (
                <button
                  type="button"
                  disabled={savingBlanko}
                  onClick={async () => {
                    setSavingBlanko(true);
                    try {
                      await onSaveAsBlanko();
                      setSavedBlankoMsg(true);
                      setTimeout(() => setSavedBlankoMsg(false), 3000);
                    } finally {
                      setSavingBlanko(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-amber-300 text-amber-900 rounded-lg hover:bg-amber-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {savingBlanko ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : savedBlankoMsg ? (
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {savedBlankoMsg ? t.blankoSavedMsg : t.blankoSaveFromYear}
                </button>
              )}

              {onSync2026Colors && (
                <button
                  type="button"
                  disabled={syncingColors}
                  onClick={async () => {
                    setSyncingColors(true);
                    try {
                      await onSync2026Colors();
                      setSyncColorsMsg(true);
                      setTimeout(() => setSyncColorsMsg(false), 3000);
                    } finally {
                      setSyncingColors(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-amber-50 border border-amber-300 text-amber-900 rounded-lg hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {syncingColors ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : syncColorsMsg ? (
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                  ) : (
                    <Palette className="w-3.5 h-3.5" />
                  )}
                  {syncColorsMsg ? t.blankoApplyDone : t.blankoApplyAll}
                </button>
              )}
            </>
          )}

          {onOpenScreenshotModal && (
            <button
              type="button"
              onClick={onOpenScreenshotModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 whitespace-nowrap shrink-0"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              {t.screenshotBtn}
            </button>
          )}

          {onOpenSteuerPrintModal && (
            <button
              type="button"
              onClick={onOpenSteuerPrintModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 whitespace-nowrap shrink-0"
            >
              <FileText className="w-3.5 h-3.5" />
              {t.steuerBtn}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenPrintModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white border border-slate-300 text-slate-800 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            {t.print}
          </button>
        </div>
      </div>

      {/* Ordered Sections */}
      {sectionOrder.map((sectionId) => {
        if (sectionId === 'apartments') {
          const aptHeaderText = getSectionText(
            'apartments',
            t.apartmentsHeader,
            `${t.total} ${formatNumber(totalSqm)} m² · ${totalPersons} ${t.persons}`
          );
          return (
            <section
              key="apartments"
              className="bg-white border border-slate-200 rounded-xl overflow-hidden"
              style={getBorderStyle('apartments')}
            >
              <div
                onClick={(e) =>
                  handleStyleTargetClick(
                    e,
                    'apartments',
                    'header:apartments',
                    `${aptHeaderText.title} · ${t.headerTargetSuffix}`
                  )
                }
                className={`px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 ${
                  activePaletteSection === 'apartments'
                    ? 'cursor-pointer ring-1 ring-inset ring-amber-400'
                    : ''
                }`}
                style={{
                  ...getStyle('header:apartments', {
                    backgroundColor: '#f8fafc',
                    color: '#0f172a',
                  }),
                  ...getBorderStyle('apartments'),
                }}
              >
                <div className="text-xs">
                  <span className="font-semibold text-sm">{aptHeaderText.title}</span>
                  <span className="ml-2 opacity-80">· {aptHeaderText.subtitle}</span>
                  {isAdmin && (
                    <span className="ml-2 opacity-65">· {t.clickToEditHint}</span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 no-print">
                  {activePaletteSection === 'apartments' && isAdmin && (
                    <button
                      type="button"
                      onClick={(e) =>
                        handleStyleTargetClick(
                          e,
                          'apartments',
                          'border:apartments',
                          `${aptHeaderText.title} · ${t.borderColorBtn}`
                        )
                      }
                      className="px-2.5 py-1 text-xs font-medium bg-white text-slate-800 border border-slate-300 rounded-lg hover:bg-slate-50"
                    >
                      {t.borderColorBtn}
                    </button>
                  )}
                  {renderSectionControlButtons(
                    'apartments',
                    t.apartmentsHeader,
                    `${t.total} ${formatNumber(totalSqm)} m² · ${totalPersons} ${t.persons}`
                  )}
                  {renderSectionPaletteButton('apartments', aptHeaderText.title)}
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setApartmentDrafts(apartments);
                        setEditingApartments(true);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 rounded-lg"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      {t.editApartments}
                    </button>
                  )}
                </div>
              </div>

              {renderSectionTitleEditor('apartments')}
              {activePaletteSection === 'apartments' && isAdmin && renderColorModeBar()}

              <div className="p-5 grid grid-cols-1 md:grid-cols-3 gap-4">
          {apartments.map((apt, index) => {
            const isAptColorActive = activePaletteSection === 'apartments';
            const aptSlotRowKeys = (slot: string) =>
              apartments.map((a) => `cell:apartments:${slot}:${a.id}`);
            const aptColKeys = ['card', 'label', 'name', 'meta', 'total'].map(
              (s) => `cell:apartments:${s}:${apt.id}`
            );
            const editingName =
              inlineEdit?.kind === 'apt_name' && inlineEdit.aptId === apt.id;
            const editingSqm =
              inlineEdit?.kind === 'apt_sqm' && inlineEdit.aptId === apt.id;
            const editingPers =
              inlineEdit?.kind === 'apt_persons' && inlineEdit.aptId === apt.id;

            return (
              <div
                key={apt.id}
                onClick={(e) =>
                  handleStyleTargetClick(
                    e,
                    'apartments',
                    `cell:apartments:card:${apt.id}`,
                    `${t.apartment} ${index + 1} (${apt.name}) · ${t.cardTargetSuffix}`,
                    aptSlotRowKeys('card'),
                    aptColKeys
                  )
                }
                className={`border border-slate-200 rounded-lg p-4 flex items-center justify-between bg-slate-50/50 ${
                  isAptColorActive
                    ? 'cursor-pointer hover:ring-2 hover:ring-amber-400'
                    : ''
                }`}
                style={{
                  ...getStyle(`cell:apartments:card:${apt.id}`),
                  ...getBorderStyle('apartments'),
                }}
              >
                <div>
                  <div className="flex items-center gap-1.5">
                    <div
                      onClick={(e) =>
                        handleStyleTargetClick(
                          e,
                          'apartments',
                          `cell:apartments:label:${apt.id}`,
                          `${t.apartment} ${index + 1} · ${t.cellTargetSuffix}`,
                          aptSlotRowKeys('label'),
                          aptColKeys
                        )
                      }
                      className={`text-xs opacity-75 ${
                        isAptColorActive ? 'cursor-pointer hover:underline' : ''
                      }`}
                      style={getStyle(`cell:apartments:label:${apt.id}`)}
                    >
                      {t.apartment} {index + 1}
                    </div>
                    {isAdmin && !isAptColorActive && apartments.length > 1 && (
                      <div
                        className="inline-flex items-center gap-0.5 no-print"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={async () => {
                            const nextBuildingApts = moveApartmentOrder(
                              building.apartments,
                              index,
                              index - 1
                            );
                            await onSaveBuilding({
                              ...building,
                              apartments: nextBuildingApts,
                            });
                            triggerSavedFeedback();
                          }}
                          title={
                            lang === 'de'
                              ? `Als ${t.apartment} ${index} setzen`
                              : `${t.apartment} ${index} yap`
                          }
                          aria-label={`${apt.name} ${t.apartment} ${index}`}
                          className="p-0.5 rounded border border-slate-300/80 bg-white/80 text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed"
                        >
                          <ArrowLeft className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={index === apartments.length - 1}
                          onClick={async () => {
                            const nextBuildingApts = moveApartmentOrder(
                              building.apartments,
                              index,
                              index + 1
                            );
                            await onSaveBuilding({
                              ...building,
                              apartments: nextBuildingApts,
                            });
                            triggerSavedFeedback();
                          }}
                          title={
                            lang === 'de'
                              ? `Als ${t.apartment} ${index + 2} setzen`
                              : `${t.apartment} ${index + 2} yap`
                          }
                          aria-label={`${apt.name} ${t.apartment} ${index + 2}`}
                          className="p-0.5 rounded border border-slate-300/80 bg-white/80 text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed"
                        >
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                  {editingName && !isAptColorActive ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        autoFocus
                        value={inlineEdit.value}
                        onChange={(e) =>
                          setInlineEdit({ ...inlineEdit, value: e.target.value })
                        }
                        onBlur={commitInlineEdit}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitInlineEdit();
                          if (e.key === 'Escape') setInlineEdit(null);
                        }}
                        className="px-2 py-0.5 text-sm font-bold border border-slate-400 rounded bg-white text-slate-900"
                      />
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          commitInlineEdit();
                        }}
                        className="px-2 py-0.5 text-[11px] font-semibold bg-emerald-600 text-white rounded hover:bg-emerald-700 shrink-0"
                      >
                        {t.save}
                      </button>
                    </div>
                  ) : (
                    <div
                      onClick={(e) => {
                        if (isAptColorActive) {
                          handleStyleTargetClick(
                            e,
                            'apartments',
                            `cell:apartments:name:${apt.id}`,
                            `${apt.name} · ${t.cellTargetSuffix}`,
                            aptSlotRowKeys('name'),
                            aptColKeys
                          );
                        } else if (isAdmin) {
                          e.stopPropagation();
                          setInlineEdit({
                            kind: 'apt_name',
                            aptId: apt.id,
                            value: apt.name,
                          });
                        }
                      }}
                      className={`text-base font-bold ${
                        isAptColorActive
                          ? 'cursor-pointer hover:underline'
                          : isAdmin
                            ? 'cursor-text hover:underline'
                            : ''
                      }`}
                      style={getStyle(`cell:apartments:name:${apt.id}`)}
                    >
                      {apt.name}
                    </div>
                  )}

                  <div
                    onClick={(e) =>
                      handleStyleTargetClick(
                        e,
                        'apartments',
                        `cell:apartments:meta:${apt.id}`,
                        `${apt.name} (m² / ${t.persons}) · ${t.cellTargetSuffix}`,
                        aptSlotRowKeys('meta'),
                        aptColKeys
                      )
                    }
                    className={`text-xs opacity-85 font-mono-num mt-0.5 flex items-center gap-1.5 flex-wrap ${
                      isAptColorActive ? 'cursor-pointer hover:underline' : ''
                    }`}
                    style={getStyle(`cell:apartments:meta:${apt.id}`)}
                  >
                    {editingSqm && !isAptColorActive ? (
                      <span className="inline-flex items-center gap-1">
                        <input
                          type="number"
                          step="0.01"
                          autoFocus
                          value={inlineEdit.value}
                          onChange={(e) =>
                            setInlineEdit({ ...inlineEdit, value: e.target.value })
                          }
                          onBlur={commitInlineEdit}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitInlineEdit();
                            if (e.key === 'Escape') setInlineEdit(null);
                          }}
                          className="w-16 px-1.5 py-0.5 border border-slate-400 rounded bg-white text-slate-900"
                        />
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            commitInlineEdit();
                          }}
                          className="px-1.5 py-0.5 text-[10px] font-semibold bg-emerald-600 text-white rounded hover:bg-emerald-700"
                        >
                          {t.save}
                        </button>
                      </span>
                    ) : (
                      <span
                        onClick={(e) => {
                          if (!isAptColorActive && isAdmin) {
                            e.stopPropagation();
                            setInlineEdit({
                              kind: 'apt_sqm',
                              aptId: apt.id,
                              value: String(apt.sqm),
                            });
                          }
                        }}
                        className={!isAptColorActive && isAdmin ? 'cursor-text hover:underline' : ''}
                      >
                        {formatNumber(apt.sqm)} m²
                      </span>
                    )}
                    <span>·</span>
                    {editingPers && !isAptColorActive ? (
                      <span className="inline-flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          autoFocus
                          value={inlineEdit.value}
                          onChange={(e) =>
                            setInlineEdit({ ...inlineEdit, value: e.target.value })
                          }
                          onBlur={commitInlineEdit}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitInlineEdit();
                            if (e.key === 'Escape') setInlineEdit(null);
                          }}
                          className="w-12 px-1.5 py-0.5 border border-slate-400 rounded bg-white text-slate-900"
                        />
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            commitInlineEdit();
                          }}
                          className="px-1.5 py-0.5 text-[10px] font-semibold bg-emerald-600 text-white rounded hover:bg-emerald-700"
                        >
                          {t.save}
                        </button>
                      </span>
                    ) : (
                      <span
                        onClick={(e) => {
                          if (!isAptColorActive && isAdmin) {
                            e.stopPropagation();
                            setInlineEdit({
                              kind: 'apt_persons',
                              aptId: apt.id,
                              value: String(apt.persons),
                            });
                          }
                        }}
                        title={
                          !isAptColorActive && isAdmin
                            ? lang === 'de'
                              ? `Personenanzahl nur für ${selectedYear} bearbeiten`
                              : `Sadece ${selectedYear} yılı kişi sayısını düzenle`
                            : undefined
                        }
                        className={!isAptColorActive && isAdmin ? 'cursor-text border-b border-dotted border-current/50 hover:underline' : ''}
                      >
                        {apt.persons} {t.persons}
                      </span>
                    )}
                    <span>·</span>
                    <span>
                      {apt.units} {t.units}
                    </span>
                  </div>
                </div>
                <div
                  onClick={(e) =>
                    handleStyleTargetClick(
                      e,
                      'apartments',
                      `cell:apartments:total:${apt.id}`,
                      `${apt.name} · ${t.monthlyTotal}`,
                      apartments.map((a) => `cell:apartments:total:${a.id}`),
                      ['card', 'label', 'name', 'meta', 'total'].map(
                        (s) => `cell:apartments:${s}:${apt.id}`
                      )
                    )
                  }
                  className={`text-right ${
                    isAptColorActive ? 'cursor-pointer hover:ring-1 hover:ring-amber-400 rounded p-1' : ''
                  }`}
                  style={getStyle(`cell:apartments:total:${apt.id}`)}
                >
                  <div className="text-[11px] opacity-75">{t.monthlyTotal}</div>
                  <div className="text-sm font-bold font-mono-num">
                    {formatEur(monthlyCalc.apartmentTotals[apt.id] ?? 0)}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
          );
        }

        if (sectionId === 'monthly') {
          return (
            <React.Fragment key="monthly">
              {renderCostTable(
                'monthly',
                `${t.monthlyTitle} · ${t.yearLabel} ${selectedYear}`,
                t.monthlySubtitle,
                monthlyCalc,
                true
              )}
            </React.Fragment>
          );
        }

        if (sectionId === 'quarterly') {
          return (
            <React.Fragment key="quarterly">
              {renderCostTable(
                'quarterly',
                `${t.quarterlyTitle} · ${t.yearLabel} ${selectedYear}`,
                t.quarterlySubtitle,
                quarterlyCalc,
                false
              )}
            </React.Fragment>
          );
        }

        if (sectionId === 'settlement') {
          return (
            <React.Fragment key="settlement">
              {renderCostTable(
                'settlement',
                `${t.settlementTitleGuthaben} / ${t.settlementTitleNachzahlung} · ${t.yearLabel} ${selectedYear}`,
                `${t.settlementTitleGuthaben} (+) / ${t.settlementTitleNachzahlung} (−)`,
                settlementCalc,
                false,
                settlementPersonsMap,
                totalSettlementPersons
              )}
            </React.Fragment>
          );
        }

        if (sectionId === 'quarterlySettlement') {
          const defaultQsTitle =
            lang === 'de'
              ? `3 Monate Guthaben / Nachzahlung · ${t.yearLabel} ${selectedYear}`
              : `3 Aylık Guthaben / Nachzahlung · ${t.yearLabel} ${selectedYear}`;
          const defaultQsSubtitle = `${t.settlementTitleGuthaben} (+) / ${t.settlementTitleNachzahlung} (−)`;
          return (
            <React.Fragment key="quarterlySettlement">
              {renderCostTable(
                'quarterlySettlement',
                defaultQsTitle,
                defaultQsSubtitle,
                quarterlySettlementCalc,
                false,
                settlementPersonsMap,
                totalSettlementPersons
              )}
            </React.Fragment>
          );
        }

        return null;
      })}

      {!isBlanko && (
        <NebenkostenStatsSection
          lang={lang}
          isAdmin={isAdmin}
          building={building}
          currentYearData={yearData}
          allYearsData={allYearsData}
          archivDocs={archivDocs}
          selectedYear={selectedYear}
          onSaveConsumptionMetrics={
            isAdmin
              ? async (metrics: ConsumptionMetrics) => {
                  await onSaveYearData({
                    ...yearData,
                    consumptionMetrics: metrics,
                  });
                }
              : undefined
          }
        />
      )}

      {/* Modals */}
      {activeColorTarget && (() => {
        const targetKeys =
          colorScope === 'row' && activeColorTarget.rowKeys?.length
            ? activeColorTarget.rowKeys
            : colorScope === 'col' && activeColorTarget.colKeys?.length
              ? activeColorTarget.colKeys
              : [activeColorTarget.key];
        const scopeLabel =
          colorScope === 'row' && activeColorTarget.rowKeys?.length
            ? `${activeColorTarget.label} · ${t.colorScopeRow}`
            : colorScope === 'col' && activeColorTarget.colKeys?.length
              ? `${activeColorTarget.label} · ${t.colorScopeCol}`
              : activeColorTarget.label;
        return (
          <ColorPopover
            lang={lang}
            targetLabel={scopeLabel}
            currentStyle={yearData.cellStyles[activeColorTarget.key] || {}}
            scope={colorScope}
            hasRowScope={Boolean(activeColorTarget.rowKeys?.length)}
            hasColScope={Boolean(activeColorTarget.colKeys?.length)}
            onScopeChange={setColorScope}
            onChange={(next) => updateCellStylesBatch(targetKeys, next)}
            onReset={() => resetCellStylesBatch(targetKeys)}
            onClose={() => setActiveColorTarget(null)}
          />
        );
      })()}

      {showScanner && (
        <RechnungScannerModal
          activeYear={selectedYear}
          onApply={handleApplyScannedInvoice}
          onClose={() => setShowScanner(false)}
        />
      )}

      {/* Add New Year Modal */}
      {showAddYear && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-sm p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">
              {t.addYearTitle}
            </h3>
            <label className="block space-y-1 text-sm">
              <span className="text-xs font-medium text-slate-600">{t.yearLabel}</span>
              <input
                type="number"
                min={2020}
                max={2050}
                value={newYearInput}
                onChange={(e) => setNewYearInput(e.target.value)}
                placeholder={t.addYearPlaceholder}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddYear(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const yr = parseInt(newYearInput, 10);
                  if (yr >= 2000 && yr <= 2100) {
                    await onAddYear(yr);
                    setShowAddYear(false);
                  }
                }}
                className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800"
              >
                {t.create}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Row Edit Modal */}
      {editingRowTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-semibold text-slate-900">
              {t.editItem}
            </h3>
            <div className="space-y-3 text-sm">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600">{t.itemNameLabel}</span>
                <input
                  type="text"
                  value={editingRowTarget.item.label}
                  onChange={(e) =>
                    setEditingRowTarget({
                      ...editingRowTarget,
                      item: { ...editingRowTarget.item, label: e.target.value },
                    })
                  }
                  placeholder={lang === 'de' ? 'z.B. Gas, Abwasser, Strom...' : 'Örn. Doğalgaz, Atık Su...'}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600">{t.amountEurLabel}</span>
                <input
                  type="number"
                  step="0.01"
                  value={editingRowTarget.item.amount}
                  onChange={(e) =>
                    setEditingRowTarget({
                      ...editingRowTarget,
                      item: {
                        ...editingRowTarget.item,
                        amount: parseFloat(e.target.value) || 0,
                      },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600">
                  {t.colDistribution}
                </span>
                <select
                  value={editingRowTarget.item.distributionKey}
                  onChange={(e) =>
                    setEditingRowTarget({
                      ...editingRowTarget,
                      item: {
                        ...editingRowTarget.item,
                        distributionKey: e.target.value as DistributionKey,
                      },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="daire">{t.distApartment}</option>
                  <option value="m2">{t.distSqm}</option>
                  <option value="kisi">{t.distPerson}</option>
                </select>
              </label>

              {(editingRowTarget.section === 'quarterly' ||
                editingRowTarget.section === 'quarterlySettlement') && (
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-600">
                    {lang === 'de'
                      ? 'Aufteilung € (optional, leer = ÷ 4)'
                      : 'Aufteilung € (opsiyonel, boş = ÷ 4)'}
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    value={editingRowTarget.item.aufteilungAmount ?? ''}
                    placeholder={String(
                      round2((editingRowTarget.item.amount || 0) / 4)
                    )}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      const nextItem = { ...editingRowTarget.item };
                      if (!raw) {
                        delete nextItem.aufteilungAmount;
                      } else {
                        const parsed = parseFloat(raw.replace(',', '.'));
                        if (Number.isFinite(parsed)) {
                          nextItem.aufteilungAmount = round2(parsed);
                        }
                      }
                      setEditingRowTarget({
                        ...editingRowTarget,
                        item: nextItem,
                      });
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                  />
                </label>
              )}

              {editingRowTarget.section === 'quarterly' && (
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-600">
                    zum Datum
                  </span>
                  <input
                    type="date"
                    value={editingRowTarget.item.dueDate ?? ''}
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      const nextItem = { ...editingRowTarget.item };
                      if (!val) {
                        delete nextItem.dueDate;
                      } else {
                        nextItem.dueDate = val;
                      }
                      setEditingRowTarget({
                        ...editingRowTarget,
                        item: nextItem,
                      });
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                  />
                </label>
              )}

              <div className="space-y-1">
                <span className="text-xs font-medium text-slate-600">
                  {t.settlementTitleGuthaben} / {t.settlementTitleNachzahlung}
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setEditingRowTarget({
                        ...editingRowTarget,
                        item: {
                          ...editingRowTarget.item,
                          settlementType: 'guthaben',
                        },
                      })
                    }
                    className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                      (editingRowTarget.item.settlementType ?? yearData.settlementMode) ===
                      'guthaben'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    + {t.settlementTitleGuthaben}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingRowTarget({
                        ...editingRowTarget,
                        item: {
                          ...editingRowTarget.item,
                          settlementType: 'nachzahlung',
                        },
                      })
                    }
                    className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                      (editingRowTarget.item.settlementType ?? yearData.settlementMode) ===
                      'nachzahlung'
                        ? 'bg-rose-600 text-white border-rose-600'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    − {t.settlementTitleNachzahlung}
                  </button>
                </div>
              </div>

              {/* Receipt photo attachment row */}
              <div className="space-y-1.5 pt-1 border-t border-slate-100">
                <span className="text-xs font-medium text-slate-600 block">
                  {lang === 'de' ? 'Rechnung / Beleg Foto' : 'Fatura / Fiş Fotoğrafı'}
                </span>
                <input
                  ref={modalCameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f || !editingRowTarget) return;
                    const exists = getCostItemsList(editingRowTarget.section).some(
                      (x) => x.id === editingRowTarget.item.id
                    );
                    if (exists) {
                      await handleRowReceiptUpload(
                        editingRowTarget.section,
                        editingRowTarget.item,
                        f
                      );
                    } else {
                      setUploadingReceiptItemId(editingRowTarget.item.id);
                      try {
                        const receiptId = await uploadReceiptPhoto({
                          source: 'nebenkosten',
                          refId: editingRowTarget.item.id,
                          label: `${editingRowTarget.item.label || editingRowTarget.section} (${selectedYear})`,
                          file: f,
                          userId,
                        });
                        setEditingRowTarget({
                          ...editingRowTarget,
                          item: { ...editingRowTarget.item, receiptId },
                        });
                      } catch (err) {
                        console.error('Receipt upload failed:', err);
                      } finally {
                        setUploadingReceiptItemId(null);
                      }
                    }
                  }}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={uploadingReceiptItemId === editingRowTarget.item.id}
                    onClick={() => setCameraModalTarget({ kind: 'modal' })}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border disabled:opacity-50 ${
                      editingRowTarget.item.receiptId
                        ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {uploadingReceiptItemId === editingRowTarget.item.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Camera className="w-3.5 h-3.5" />
                    )}
                    {editingRowTarget.item.receiptId
                      ? lang === 'de'
                        ? 'Foto ersetzen'
                        : 'Fotoğrafı Değiştir'
                      : lang === 'de'
                        ? 'Rechnung fotografieren'
                        : 'Fatura Fotoğrafı Çek / Seç'}
                  </button>
                  {editingRowTarget.item.receiptId && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setViewerTarget({
                            section: editingRowTarget.section,
                            item: editingRowTarget.item,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-800 hover:bg-emerald-100"
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        {lang === 'de' ? 'Ansehen' : 'Gör'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleRowReceiptDelete(
                            editingRowTarget.section,
                            editingRowTarget.item
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg text-rose-700 border border-rose-200 hover:bg-rose-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {t.deleteBtn}
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingRowTarget(null)}
                className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                onClick={handleSaveRowEdit}
                className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800"
              >
                {t.save}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Apartments Edit Modal */}
      {editingApartments && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <h3 className="text-base font-semibold text-slate-900">
              {t.apartmentsHeader}
            </h3>
            <div className="space-y-3">
              {apartmentDrafts.map((apt, idx) => (
                <div
                  key={apt.id}
                  className="grid grid-cols-1 sm:grid-cols-[auto_1fr_1fr_1fr_1fr] gap-3 p-3 border border-slate-200 rounded-lg bg-slate-50 items-end"
                >
                  <div className="flex sm:flex-col items-center gap-1 pb-0.5">
                    <span className="text-[11px] font-bold text-slate-700 whitespace-nowrap mr-1 sm:mr-0">
                      {t.apartment} {idx + 1}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() =>
                          setApartmentDrafts(
                            moveApartmentOrder(apartmentDrafts, idx, idx - 1)
                          )
                        }
                        title={lang === 'de' ? 'Nach oben' : 'Yukarı taşı'}
                        aria-label={`${apt.name} ${lang === 'de' ? 'Nach oben' : 'Yukarı taşı'}`}
                        className="p-1 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === apartmentDrafts.length - 1}
                        onClick={() =>
                          setApartmentDrafts(
                            moveApartmentOrder(apartmentDrafts, idx, idx + 1)
                          )
                        }
                        title={lang === 'de' ? 'Nach unten' : 'Aşağı taşı'}
                        aria-label={`${apt.name} ${lang === 'de' ? 'Nach unten' : 'Aşağı taşı'}`}
                        className="p-1 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <label className="space-y-1">
                    <span className="text-xs text-slate-600">
                      {lang === 'de' ? 'Name' : 'İsim'}
                    </span>
                    <input
                      type="text"
                      value={apt.name}
                      onChange={(e) =>
                        setApartmentDrafts(
                          apartmentDrafts.map((a, i) =>
                            i === idx ? { ...a, name: e.target.value } : a
                          )
                        )
                      }
                      className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded bg-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs text-slate-600">m²</span>
                    <input
                      type="number"
                      step="0.01"
                      value={apt.sqm}
                      onChange={(e) =>
                        setApartmentDrafts(
                          apartmentDrafts.map((a, i) =>
                            i === idx
                              ? { ...a, sqm: parseFloat(e.target.value) || 0 }
                              : a
                          )
                        )
                      }
                      className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded bg-white font-mono-num"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs text-slate-600">
                      {t.persons} ({selectedYear})
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={apt.persons}
                      onChange={(e) =>
                        setApartmentDrafts(
                          apartmentDrafts.map((a, i) =>
                            i === idx
                              ? { ...a, persons: Math.max(0, parseInt(e.target.value, 10) || 0) }
                              : a
                          )
                        )
                      }
                      className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded bg-white font-mono-num"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs text-slate-600">{t.units}</span>
                    <input
                      type="number"
                      min={1}
                      value={apt.units}
                      onChange={(e) =>
                        setApartmentDrafts(
                          apartmentDrafts.map((a, i) =>
                            i === idx
                              ? { ...a, units: parseInt(e.target.value, 10) || 1 }
                              : a
                          )
                        )
                      }
                      className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded bg-white font-mono-num"
                    />
                  </label>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-slate-500">
              {lang === 'de'
                ? `Hinweis: Änderungen der Personenanzahl gelten nur für das Jahr ${selectedYear} und verändern keine anderen Jahre.`
                : `Not: Kişi sayısı değişiklikleri yalnızca ${selectedYear} yılı için kaydedilir, diğer yılları etkilemez.`}
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingApartments(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const nextYearPersons = extractPersonCountsMap(apartmentDrafts);
                  const nextBuildingApts = apartmentDrafts.map((draft) => {
                    const orig = building.apartments.find((o) => o.id === draft.id);
                    if (!orig) return draft;
                    return {
                      ...orig,
                      name: draft.name,
                      sqm: draft.sqm,
                      units: draft.units,
                    };
                  });
                  await onSaveBuilding({
                    ...building,
                    apartments: nextBuildingApts,
                  });
                  await onSaveYearData({
                    ...yearData,
                    personCounts: nextYearPersons,
                  });
                  setEditingApartments(false);
                  triggerSavedFeedback();
                }}
                className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800"
              >
                {t.save}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Providers Edit Modal */}
      {editingProviders && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <h3 className="text-base font-semibold text-slate-900">
              {t.providersTitle}
            </h3>
            <div className="space-y-3">
              {providerDrafts.map((prov, idx) => (
                <div
                  key={prov.id}
                  className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 border border-slate-200 rounded-lg bg-slate-50"
                >
                  <label className="space-y-1">
                    <span className="text-xs text-slate-600">{t.colProvider}</span>
                    <input
                      type="text"
                      value={prov.providerName}
                      onChange={(e) =>
                        setProviderDrafts(
                          providerDrafts.map((p, i) =>
                            i === idx ? { ...p, providerName: e.target.value } : p
                          )
                        )
                      }
                      className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded bg-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs text-slate-600">{t.colCategory}</span>
                    <input
                      type="text"
                      value={prov.categoryLabel}
                      onChange={(e) =>
                        setProviderDrafts(
                          providerDrafts.map((p, i) =>
                            i === idx ? { ...p, categoryLabel: e.target.value } : p
                          )
                        )
                      }
                      className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded bg-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs text-slate-600">{t.colCustomerNo}</span>
                    <input
                      type="text"
                      value={prov.kundennummer}
                      onChange={(e) =>
                        setProviderDrafts(
                          providerDrafts.map((p, i) =>
                            i === idx ? { ...p, kundennummer: e.target.value } : p
                          )
                        )
                      }
                      className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded bg-white font-mono-num"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs text-slate-600">
                      {lang === 'de' ? 'Bank' : 'Banka'}
                    </span>
                    <input
                      type="text"
                      value={prov.bankName}
                      onChange={(e) =>
                        setProviderDrafts(
                          providerDrafts.map((p, i) =>
                            i === idx ? { ...p, bankName: e.target.value } : p
                          )
                        )
                      }
                      className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded bg-white"
                    />
                  </label>
                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-xs text-slate-600">IBAN</span>
                    <input
                      type="text"
                      value={prov.iban}
                      onChange={(e) =>
                        setProviderDrafts(
                          providerDrafts.map((p, i) =>
                            i === idx ? { ...p, iban: e.target.value } : p
                          )
                        )
                      }
                      className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded bg-white font-mono-num"
                    />
                  </label>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingProviders(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onSaveBuilding({
                    ...building,
                    providers: providerDrafts,
                  });
                  setEditingProviders(false);
                }}
                className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800"
              >
                {t.save}
              </button>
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
          const target = pendingRowUploadRef.current;
          e.target.value = '';
          if (target && f) {
            handleRowReceiptUpload(target.section, target.item, f);
          }
        }}
      />

      {/* Receipt Lightbox Viewer */}
      {viewerTarget && viewerTarget.item.receiptId && (
        <ReceiptViewerModal
          lang={lang}
          receiptId={viewerTarget.item.receiptId}
          title={`${localizeCostLabel(viewerTarget.item.label, lang)} · ${selectedYear}`}
          isAdmin={isAdmin}
          onReplaceFile={async (file, scanMode) => {
            await handleRowReceiptUpload(
              viewerTarget.section,
              viewerTarget.item,
              file,
              scanMode
            );
          }}
          onDeleteReceipt={async () => {
            await handleRowReceiptDelete(viewerTarget.section, viewerTarget.item);
            setViewerTarget(null);
          }}
          onClose={() => setViewerTarget(null)}
        />
      )}

      {/* Live Camera & Document Scanner Modal */}
      {cameraModalTarget && (
        <CameraScannerModal
          lang={lang}
          title={
            cameraModalTarget.kind === 'row'
              ? localizeCostLabel(cameraModalTarget.item.label, lang)
              : editingRowTarget
                ? localizeCostLabel(editingRowTarget.item.label, lang)
                : lang === 'de'
                  ? 'Rechnung scannen / Foto aufnehmen'
                  : 'Fatura Tara / Fotoğraf Çek'
          }
          defaultMode="document"
          onCapture={async (file, scanMode) => {
            if (cameraModalTarget.kind === 'row') {
              await handleRowReceiptUpload(
                cameraModalTarget.section,
                cameraModalTarget.item,
                file,
                scanMode
              );
            } else if (editingRowTarget) {
              const exists = getCostItemsList(editingRowTarget.section).some(
                (x) => x.id === editingRowTarget.item.id
              );
              if (exists) {
                await handleRowReceiptUpload(
                  editingRowTarget.section,
                  editingRowTarget.item,
                  file,
                  scanMode
                );
              } else {
                setUploadingReceiptItemId(editingRowTarget.item.id);
                try {
                  const receiptId = await uploadReceiptPhoto({
                    source: 'nebenkosten',
                    refId: editingRowTarget.item.id,
                    label: `${editingRowTarget.item.label || editingRowTarget.section} (${selectedYear})`,
                    file,
                    userId,
                    scanMode,
                  });
                  setEditingRowTarget({
                    ...editingRowTarget,
                    item: { ...editingRowTarget.item, receiptId },
                  });
                } finally {
                  setUploadingReceiptItemId(null);
                }
              }
            }
          }}
          onClose={() => setCameraModalTarget(null)}
        />
      )}
    </div>
  );
};
