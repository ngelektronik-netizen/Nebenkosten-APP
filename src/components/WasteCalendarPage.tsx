import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  DownloadCloud,
  ExternalLink,
  FileUp,
  Image as ImageIcon,
  Loader2,
  Palette,
  Pipette,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Send,
  Snowflake,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type {
  Apartment,
  BuildingConfig,
  CellStyleOverride,
  CustomHoliday,
  WasteCalendarYearData,
  WasteEvent,
  WasteType,
} from '../types/app';
import {
  MONTH_NAMES_DE,
  MONTH_NAMES_TR,
  WASTE_TYPE_META,
  WEEKDAYS_SHORT_DE,
  WEEKDAYS_SHORT_TR,
  generateBurscheidScheduleEvents,
  getIsoWeekInfo,
  getIsoWeeksOfYear,
  getNrwFeiertage,
  getSchoolHolidayForDate,
  getWasteTypeLabel,
  getWasteTypeShortLabel,
  parseBavIcsContent,
} from '../lib/nrwCalendar';
import { BAV_BURSCHEID_PORTAL_URL } from '../lib/bavBurscheid';
import {
  BAV_2027_PDF_PATH,
  BAV_BURSCHEID_2027_BEZIRK_10,
} from '../lib/bavBurscheidOfficial2027';
import { type Lang, useT } from '../lib/i18n';
import { ColorPopover, type ColorScope } from './ColorPopover';

interface WasteCalendarPageProps {
  lang: Lang;
  isAdmin: boolean;
  canUndo: boolean;
  onUndo: () => void;
  availableYears: number[];
  onAddYear: (newYear: number) => Promise<void>;
  onDeleteYear?: (year: number) => Promise<void>;
  building: BuildingConfig;
  selectedYear: number;
  selectedMonth: number; // 1..12
  calendarData: WasteCalendarYearData;
  events: WasteEvent[];
  onChangeYear: (year: number) => void;
  onChangeMonth: (month: number) => void;
  onSaveCalendarData: (next: WasteCalendarYearData) => Promise<void>;
  onSaveEvents: (events: WasteEvent[], sourceLabel?: string) => Promise<void>;
  onOpenPrintModal: () => void;
  onOpenScreenshotModal?: () => void;
  notificationsEnabled?: boolean;
  notificationNotice?: string | null;
  onToggleNotifications?: () => Promise<void>;
  onSendFamilyReminder?: (message: string) => Promise<void>;
  appCellStyles?: Record<string, CellStyleOverride>;
  globalPaletteOpen?: boolean;
  onPickAppColor?: (key: string, label: string) => void;
}

type WasteSectionKey =
  | 'wasteHeader'
  | 'wasteLegend'
  | 'wasteMonthly'
  | 'wasteYearly'
  | 'wasteSnow';

function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.65;
}

export const WasteCalendarPage: React.FC<WasteCalendarPageProps> = ({
  lang,
  isAdmin,
  canUndo,
  onUndo,
  availableYears,
  onAddYear,
  onDeleteYear,
  building,
  selectedYear,
  selectedMonth,
  calendarData,
  events,
  onChangeYear,
  onChangeMonth,
  onSaveCalendarData,
  onSaveEvents,
  onOpenPrintModal,
  onOpenScreenshotModal,
  notificationsEnabled = false,
  notificationNotice = null,
  onToggleNotifications,
  onSendFamilyReminder,
  appCellStyles = {},
  globalPaletteOpen = false,
  onPickAppColor,
}) => {
  const t = useT(lang);
  const isDe = lang === 'de';
  const monthNames = isDe ? MONTH_NAMES_DE : MONTH_NAMES_TR;
  const weekdays = isDe ? WEEKDAYS_SHORT_DE : WEEKDAYS_SHORT_TR;

  const [viewMode, setViewMode] = useState<'monthly' | 'yearly'>('monthly');
  const [fetchingBurscheid, setFetchingBurscheid] = useState(false);
  const [fetchResultInfo, setFetchResultInfo] = useState<{
    note: string;
    sources: Array<{ url: string; title?: string }>;
  } | null>(null);
  const [selectedDayStr, setSelectedDayStr] = useState<string | null>(null);
  const [newEventType, setNewEventType] = useState<WasteType>('restmuell');
  const [customHolidayName, setCustomHolidayName] = useState('');
  const [customHolidayKind, setCustomHolidayKind] = useState<
    'feiertag' | 'schulferien'
  >('feiertag');
  const [rotationStartAptId, setRotationStartAptId] = useState(
    building.apartments[0]?.id || 'nihat'
  );
  const [snowStartAptId, setSnowStartAptId] = useState(
    building.apartments[0]?.id || 'nihat'
  );
  const [snowShowAllWeeks, setSnowShowAllWeeks] = useState(false);

  const [showAddYear, setShowAddYear] = useState(false);
  const [newYearInput, setNewYearInput] = useState(
    String((availableYears[availableYears.length - 1] || 2027) + 1)
  );
  const [confirmDeleteYear, setConfirmDeleteYear] = useState<number | null>(null);
  const [deletingYear, setDeletingYear] = useState(false);
  const [savingCal, setSavingCal] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);

  // Per-section color customization state
  const [activePaletteSection, setActivePaletteSection] =
    useState<WasteSectionKey | null>(null);
  const [colorScope, setColorScope] = useState<ColorScope>('cell');
  const [activeColorTarget, setActiveColorTarget] = useState<{
    key: string;
    label: string;
    rowKeys?: string[];
    colKeys?: string[];
  } | null>(null);

  const icsInputRef = useRef<HTMLInputElement>(null);
  const autoFetchedYearsRef = useRef<Set<number>>(new Set());
  const [sendingReminder, setSendingReminder] = useState(false);
  const [reminderSentBanner, setReminderSentBanner] = useState(false);
  const apartments = building.apartments;
  const apartmentMap = useMemo(() => {
    const map: Record<string, Apartment> = {};
    apartments.forEach((a) => {
      map[a.id] = a;
    });
    return map;
  }, [apartments]);

  const cellStyles = calendarData.cellStyles || {};
  const snowColor = calendarData.snowColor || '#0284c7';
  const snowTextColor = isLightHex(snowColor) ? '#0f172a' : '#ffffff';

  const yearWeeks = useMemo(
    () => getIsoWeeksOfYear(selectedYear),
    [selectedYear]
  );

  const snowAssignments = useMemo(() => {
    const stored = calendarData.snowWeeklyAssignments || {};
    const out: Record<string, string> = {};
    yearWeeks.forEach((wk, idx) => {
      out[wk.weekKey] =
        stored[wk.weekKey] ||
        apartments[idx % Math.max(1, apartments.length)]?.id ||
        'nihat';
    });
    return out;
  }, [calendarData.snowWeeklyAssignments, yearWeeks, apartments]);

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

  const getBorderStyle = (sectionKey: WasteSectionKey): React.CSSProperties => {
    const ov = cellStyles[`border:${sectionKey}`];
    return ov?.border ? { borderColor: ov.border } : {};
  };

  const handleStyleTargetClick = (
    e: React.MouseEvent,
    section: WasteSectionKey,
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
    const nextStyles = { ...cellStyles };
    keys.forEach((k) => {
      nextStyles[k] = next;
    });
    await onSaveCalendarData({
      ...calendarData,
      cellStyles: nextStyles,
    });
  };

  const resetCellStylesBatch = async (keys: string[]) => {
    const nextStyles = { ...cellStyles };
    keys.forEach((k) => {
      delete nextStyles[k];
    });
    await onSaveCalendarData({
      ...calendarData,
      cellStyles: nextStyles,
    });
    setActiveColorTarget(null);
  };

  const getMonthWeekdayColKeys = (
    year: number,
    month: number,
    wdIdx: number,
    compact: boolean
  ): string[] => {
    const firstDay = new Date(year, month - 1, 1);
    const daysInMonth = new Date(year, month, 0).getDate();
    const startOffset = (firstDay.getDay() + 6) % 7;
    const mStr = String(month).padStart(2, '0');
    const headerKey = compact
      ? `cell:wasteMini:${mStr}:wd:${wdIdx}`
      : `cell:wasteMonthly:wd:${wdIdx}`;
    const keys = [headerKey];
    for (let d = 1; d <= daysInMonth; d++) {
      if ((startOffset + d - 1) % 7 === wdIdx) {
        const dStr = String(d).padStart(2, '0');
        keys.push(`cell:waste:day:${year}-${mStr}-${dStr}`);
      }
    }
    return keys;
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

  const renderSectionPaletteButton = (
    section: WasteSectionKey,
    sectionTitle: string
  ) => {
    if (!isAdmin) return null;
    const isActive = activePaletteSection === section;
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setActivePaletteSection(isActive ? null : section);
        }}
        title={`${sectionTitle} · ${isDe ? 'Farbpalette' : 'Renk Paleti'}`}
        aria-label={`${sectionTitle} ${isDe ? 'Farbpalette' : 'Renk Paleti'}`}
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

  const handleSaveAllCalendar = async () => {
    if (!isAdmin) return;
    setSavingCal(true);
    try {
      await onSaveCalendarData({
        ...calendarData,
        snowColor,
        snowWeeklyAssignments: snowAssignments,
        cellStyles,
      });
      await onSaveEvents(events, calendarData.sourceLabel);
      setSavedBanner(true);
      setTimeout(() => setSavedBanner(false), 2500);
    } finally {
      setSavingCal(false);
    }
  };

  const nrwHolidays = useMemo(
    () => getNrwFeiertage(selectedYear),
    [selectedYear]
  );
  const holidayByDate = useMemo(() => {
    const map: Record<string, string> = {};
    nrwHolidays.forEach((h) => {
      map[h.date] = h.name;
    });
    calendarData.customHolidays
      .filter((c) => c.kind === 'feiertag')
      .forEach((c) => {
        map[c.date] = c.name;
      });
    return map;
  }, [nrwHolidays, calendarData.customHolidays]);

  const customSchoolByDate = useMemo(() => {
    const map: Record<string, string> = {};
    calendarData.customHolidays
      .filter((c) => c.kind === 'schulferien')
      .forEach((c) => {
        map[c.date] = c.name;
      });
    return map;
  }, [calendarData.customHolidays]);

  const eventsByDate = useMemo(() => {
    const map: Record<string, WasteEvent[]> = {};
    events.forEach((ev) => {
      if (!map[ev.date]) map[ev.date] = [];
      map[ev.date].push(ev);
    });
    return map;
  }, [events]);

  const monthKey = String(selectedMonth).padStart(2, '0');
  const currentMonthAptId = calendarData.monthlyAssignments[monthKey];
  const currentMonthApt = apartmentMap[currentMonthAptId];

  const handleAutoRotation = async () => {
    if (!isAdmin || apartments.length === 0) return;
    const startIdx = Math.max(
      0,
      apartments.findIndex((a) => a.id === rotationStartAptId)
    );
    const nextAssignments: Record<string, string> = {};
    for (let m = 1; m <= 12; m++) {
      const k = String(m).padStart(2, '0');
      nextAssignments[k] = apartments[(startIdx + m - 1) % apartments.length].id;
    }
    await onSaveCalendarData({
      ...calendarData,
      monthlyAssignments: nextAssignments,
    });
  };

  const handleAssignMonth = async (mKey: string, aptId: string) => {
    if (!isAdmin) return;
    await onSaveCalendarData({
      ...calendarData,
      monthlyAssignments: {
        ...calendarData.monthlyAssignments,
        [mKey]: aptId,
      },
    });
  };

  const handleAutoSnowRotation = async () => {
    if (!isAdmin || apartments.length === 0) return;
    const startIdx = Math.max(
      0,
      apartments.findIndex((a) => a.id === snowStartAptId)
    );
    const nextSnow: Record<string, string> = {};
    yearWeeks.forEach((wk, idx) => {
      nextSnow[wk.weekKey] = apartments[(startIdx + idx) % apartments.length].id;
    });
    await onSaveCalendarData({
      ...calendarData,
      snowWeeklyAssignments: nextSnow,
    });
  };

  const handleAssignSnowWeek = async (weekKey: string, aptId: string) => {
    if (!isAdmin) return;
    await onSaveCalendarData({
      ...calendarData,
      snowWeeklyAssignments: {
        ...snowAssignments,
        [weekKey]: aptId,
      },
    });
  };

  const handleSnowColorChange = async (nextHex: string) => {
    if (!isAdmin) return;
    await onSaveCalendarData({
      ...calendarData,
      snowColor: nextHex,
    });
  };

  const applyVerified2027PdfSchedule = async () => {
    const nextEvents: WasteEvent[] = BAV_BURSCHEID_2027_BEZIRK_10.map(
      (d, idx) => ({
        id: `bav_pdf2027_${d.type}_${d.date}_${idx}`,
        date: d.date,
        type: d.type,
        label: d.label || WASTE_TYPE_META[d.type]?.shortLabel || d.type,
      })
    );
    await onSaveEvents(
      nextEvents,
      'BAV Burscheid · Pastor-Löh-Str. (2027 · Bezirk 10)'
    );
    setFetchResultInfo({
      note: isDe
        ? `Offizieller BAV-Abfuhrkalender 2027 (Bezirk 10 · Pastor-Löh-Straße) geladen: ${nextEvents.length} Termine.`
        : `Resmi BAV 2027 takvimi (Bezirk 10 · Pastor-Löh-Straße) yüklendi: ${nextEvents.length} tarih.`,
      sources: [
        {
          url: BAV_BURSCHEID_PORTAL_URL,
          title: 'BAV Burscheid Abfuhrkalender 2027 (Bezirk 10)',
        },
      ],
    });
  };

  const handleFetchBurscheid = async () => {
    if (!isAdmin) return;
    setFetchingBurscheid(true);
    setFetchResultInfo(null);
    try {
      const resp = await fetch('/api/burscheid-waste', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          year: selectedYear,
          street: building.address,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(
          data.error ||
            (isDe
              ? 'Burscheid-Kalender konnte nicht abgerufen werden.'
              : 'Burscheid takvimi çekilemedi.')
        );
      }

      if (
        data.exactDatesFound &&
        Array.isArray(data.specificDates) &&
        data.specificDates.length > 0
      ) {
        const nextEvents: WasteEvent[] = data.specificDates.map(
          (d: { date: string; type: WasteType; label?: string }, idx: number) => ({
            id: `bav_${d.type}_${d.date}_${idx}`,
            date: d.date,
            type: d.type,
            label: d.label?.trim() || WASTE_TYPE_META[d.type]?.shortLabel || d.type,
          })
        );

        await onSaveEvents(
          nextEvents,
          `BAV Burscheid · Pastor-Löh-Str. (${selectedYear}${selectedYear === 2027 ? ' · Bezirk 10' : ''})`
        );
        setFetchResultInfo({
          note:
            data.note ||
            (isDe
              ? 'Abfuhrkalender für Burscheid aktualisiert.'
              : 'Burscheid çöp toplama takvimi güncellendi.'),
          sources: data.sources || [],
        });
      } else if (selectedYear === 2027) {
        await applyVerified2027PdfSchedule();
      } else {
        setFetchResultInfo({
          note:
            data.note ||
            (isDe
              ? 'Für dieses Jahr sind beim BAV noch keine Termine veröffentlicht.'
              : 'Bu yıl için BAV sisteminde henüz tarih yayınlanmadı.'),
          sources: data.sources || [],
        });
      }
    } catch (err) {
      if (selectedYear === 2027) {
        try {
          await applyVerified2027PdfSchedule();
          return;
        } catch {
          // fall through to show error below
        }
      }
      setFetchResultInfo({
        note:
          err instanceof Error
            ? err.message
            : isDe
              ? 'Fehler beim Abrufen des Kalenders.'
              : 'Burscheid takvimi alınırken hata oluştu.',
        sources: [],
      });
    } finally {
      setFetchingBurscheid(false);
    }
  };

  // Auto-fetch official BAV Burscheid dates for Pastor-Löh-Str. 37 once when a year still uses legacy/default schedule
  useEffect(() => {
    if (!isAdmin || fetchingBurscheid) return;
    const isLegacySource =
      calendarData.sourceLabel === 'Stadt Burscheid / BAV' ||
      calendarData.sourceLabel === `Stadt Burscheid / BAV (${selectedYear})`;
    if (!isLegacySource) return;
    if (autoFetchedYearsRef.current.has(selectedYear)) return;
    autoFetchedYearsRef.current.add(selectedYear);
    handleFetchBurscheid();
  }, [isAdmin, selectedYear, calendarData.sourceLabel]);

  const handleRemindResponsibleFamily = async () => {
    if (!onSendFamilyReminder || !currentMonthApt) return;
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const upcoming = events
      .filter((e) => e.date >= todayIso)
      .slice(0, 4);
    const fallbackEvents = upcoming.length > 0 ? upcoming : events.filter((e) => e.date.startsWith(`${selectedYear}-${monthKey}-`)).slice(0, 4);
    const lines = fallbackEvents
      .map((e) => {
        const d = e.date.split('-').reverse().join('.');
        return `${d}: ${getWasteTypeLabel(e.type, lang)}`;
      })
      .join(' · ');
    const msg = isDe
      ? `Müllabfuhr-Erinnerung für ${currentMonthApt.name} (${monthNames[selectedMonth - 1]} ${selectedYear}): ${lines || 'Bitte Tonnen rechtzeitig herausstellen.'}`
      : `${currentMonthApt.name} ailesi için çöp hatırlatması (${monthNames[selectedMonth - 1]} ${selectedYear}): ${lines || 'Lütfen çöp kutularını zamanında çıkarın.'}`;
    setSendingReminder(true);
    try {
      await onSendFamilyReminder(msg);
      setReminderSentBanner(true);
      setTimeout(() => setReminderSentBanner(false), 3000);
    } finally {
      setSendingReminder(false);
    }
  };

  const handleImportIcs = async (file: File | undefined) => {
    if (!file || !isAdmin) return;
    const text = await file.text();
    const parsed = parseBavIcsContent(text, selectedYear);
    if (parsed.length === 0) {
      setFetchResultInfo({
        note: isDe
          ? `Keine Termine für ${selectedYear} in der .ics-Datei gefunden.`
          : `${selectedYear} yılı için .ics dosyasında etkinlik bulunamadı.`,
        sources: [],
      });
      return;
    }
    await onSaveEvents(parsed, `BAV .ics (${file.name})`);
    setFetchResultInfo({
      note: isDe
        ? `${parsed.length} Abfuhrtermine aus BAV .ics importiert.`
        : `${parsed.length} adet çöp toplama tarihi BAV .ics dosyasından içe aktarıldı.`,
      sources: [],
    });
  };

  const handleAddEventOnDay = async () => {
    if (!isAdmin || !selectedDayStr) return;
    const meta = WASTE_TYPE_META[newEventType];
    const next = [
      ...events,
      {
        id: `${newEventType}_${selectedDayStr}_${Date.now()}`,
        date: selectedDayStr,
        type: newEventType,
        label: meta.shortLabel,
      },
    ].sort((a, b) => a.date.localeCompare(b.date));
    await onSaveEvents(next);
  };

  const handleDeleteEvent = async (eventId: string) => {
    if (!isAdmin) return;
    await onSaveEvents(events.filter((e) => e.id !== eventId));
  };

  const handleAddCustomHoliday = async () => {
    if (!isAdmin || !selectedDayStr || !customHolidayName.trim()) return;
    const entry: CustomHoliday = {
      id: `ch_${Date.now()}`,
      date: selectedDayStr,
      name: customHolidayName.trim(),
      kind: customHolidayKind,
    };
    await onSaveCalendarData({
      ...calendarData,
      customHolidays: [...calendarData.customHolidays, entry],
    });
    setCustomHolidayName('');
  };

  const handleDeleteCustomHoliday = async (id: string) => {
    if (!isAdmin) return;
    await onSaveCalendarData({
      ...calendarData,
      customHolidays: calendarData.customHolidays.filter((h) => h.id !== id),
    });
  };

  const renderMonthCells = (year: number, month: number, compact = false) => {
    const firstDay = new Date(year, month - 1, 1);
    const daysInMonth = new Date(year, month, 0).getDate();
    // Monday=0 .. Sunday=6
    const startOffset = (firstDay.getDay() + 6) % 7;
    const cells: Array<{ day: number | null; dateStr: string | null }> = [];
    for (let i = 0; i < startOffset; i++) cells.push({ day: null, dateStr: null });
    for (let d = 1; d <= daysInMonth; d++) {
      const mStr = String(month).padStart(2, '0');
      const dStr = String(d).padStart(2, '0');
      cells.push({ day: d, dateStr: `${year}-${mStr}-${dStr}` });
    }
    while (cells.length % 7 !== 0) cells.push({ day: null, dateStr: null });

    const sectionKey: WasteSectionKey = compact ? 'wasteYearly' : 'wasteMonthly';
    const sectionBorderStyle = getBorderStyle(sectionKey);
    const isColorActive = activePaletteSection === sectionKey;

    return cells.map((cell, idx) => {
      if (!cell.day || !cell.dateStr) {
        return (
          <div
            key={`empty_${idx}`}
            className={`border-r border-b border-slate-200 bg-slate-50/60 ${
              compact ? 'min-h-[42px]' : 'min-h-[108px]'
            }`}
            style={sectionBorderStyle}
          />
        );
      }

      const dayEvents = eventsByDate[cell.dateStr] || [];
      const feiertag = holidayByDate[cell.dateStr];
      const schulferien =
        customSchoolByDate[cell.dateStr] || getSchoolHolidayForDate(cell.dateStr);
      const isWeekend = idx % 7 >= 5;
      const isMondayOrFirst = idx % 7 === 0 || cell.day === 1;
      const { weekKey } = getIsoWeekInfo(cell.dateStr);
      const snowApt = apartmentMap[snowAssignments[weekKey]];

      const defaultBg = feiertag
        ? '#fee2e2'
        : schulferien
          ? '#fffbeb'
          : isWeekend
            ? '#f8fafc'
            : '#ffffff';

      const weekStart = Math.floor(idx / 7) * 7;
      const dayRowKeys = cells
        .slice(weekStart, weekStart + 7)
        .filter((c): c is { day: number; dateStr: string } => Boolean(c.day && c.dateStr))
        .map((c) => `cell:waste:day:${c.dateStr}`);
      const dayColKeys = getMonthWeekdayColKeys(year, month, idx % 7, compact);

      return (
        <div
          key={cell.dateStr}
          onClick={(e) => {
            if (isColorActive && isAdmin) {
              handleStyleTargetClick(
                e,
                sectionKey,
                `cell:waste:day:${cell.dateStr}`,
                `${cell.dateStr} · ${t.cellTargetSuffix}`,
                dayRowKeys,
                dayColKeys
              );
            } else if (isAdmin) {
              setSelectedDayStr(cell.dateStr);
            }
          }}
          className={`border-r border-b border-slate-200 p-1.5 flex flex-col justify-between transition-colors ${
            compact ? 'min-h-[46px] text-[10px]' : 'min-h-[116px] text-xs'
          } ${
            isColorActive
              ? 'cursor-pointer hover:ring-1 hover:ring-amber-400'
              : isAdmin
                ? 'cursor-pointer hover:brightness-95'
                : ''
          }`}
          style={{
            ...getStyle(`cell:waste:day:${cell.dateStr}`, {
              backgroundColor: defaultBg,
            }),
            ...sectionBorderStyle,
          }}
        >
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-1">
              <span
                className={`font-mono-num font-semibold ${
                  feiertag
                    ? 'text-red-800'
                    : isWeekend
                      ? 'text-slate-500'
                      : ''
                }`}
              >
                {cell.day}
              </span>
              {!compact && schulferien && (
                <span className="text-[10px] font-medium text-amber-800 truncate max-w-[90px]">
                  {t.ferienShort}
                </span>
              )}
              {compact && isMondayOrFirst && snowApt && (
                <span
                  title={`${t.snowShort} (${t.snowWeekPrefix} ${weekKey}): ${snowApt.name}`}
                  className="inline-flex items-center gap-0.5 px-1 rounded-[2px] text-[8px] font-bold leading-tight truncate max-w-[38px]"
                  style={{
                    backgroundColor: snowColor,
                    color: snowTextColor,
                  }}
                >
                  {snowApt.name.slice(0, 3)}
                </span>
              )}
            </div>

            {!compact && isMondayOrFirst && snowApt && (
              <div
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] text-[10px] font-semibold leading-tight max-w-full truncate"
                style={{ backgroundColor: snowColor, color: snowTextColor }}
                title={`${t.snowTitle} · ${t.snowWeekPrefix} ${weekKey}: ${snowApt.name}`}
              >
                <Snowflake className="w-2.5 h-2.5 shrink-0" />
                <span className="truncate">
                  {t.snowWeekPrefix} {weekKey} · {snowApt.name}
                </span>
              </div>
            )}

            {!compact && feiertag && (
              <div className="text-[10px] font-semibold text-red-800 leading-tight truncate">
                {feiertag}
              </div>
            )}

            {!compact && schulferien && !feiertag && (
              <div className="text-[10px] text-amber-800 leading-tight truncate">
                {schulferien}
              </div>
            )}
          </div>

          {dayEvents.length > 0 && (
            <div className={`flex flex-wrap gap-1 ${compact ? 'mt-1' : 'mt-1.5'}`}>
              {dayEvents.map((ev) => {
                const meta = WASTE_TYPE_META[ev.type];
                const typeLabel = getWasteTypeLabel(ev.type, lang);
                const shortLabel = getWasteTypeShortLabel(ev.type, lang);
                return compact ? (
                  <span
                    key={ev.id}
                    title={typeLabel}
                    className="w-3 h-3 rounded-[2px] border inline-block shrink-0"
                    style={{
                      backgroundColor: meta.bg,
                      borderColor: meta.border,
                    }}
                  />
                ) : (
                  <span
                    key={ev.id}
                    className="px-1.5 py-0.5 rounded text-[10px] font-semibold leading-tight truncate max-w-full"
                    style={{
                      backgroundColor: meta.bg,
                      color: meta.text,
                    }}
                  >
                    {shortLabel}
                  </span>
                );
              })}
            </div>
          )}
        </div>
      );
    });
  };

  const selectedDayWeekInfo = selectedDayStr
    ? getIsoWeekInfo(selectedDayStr)
    : null;
  const selectedDaySnowApt = selectedDayWeekInfo
    ? apartmentMap[snowAssignments[selectedDayWeekInfo.weekKey]]
    : undefined;

  const visibleSnowWeeks = snowShowAllWeeks
    ? yearWeeks
    : yearWeeks.filter((w) => w.isWinter);

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <section
        onClick={(e) =>
          handleStyleTargetClick(
            e,
            'wasteHeader',
            'header:wasteHeader',
            `${t.wasteTitle} · ${t.headerTargetSuffix}`
          )
        }
        className={`bg-white border border-slate-200 rounded-xl px-5 py-4 space-y-4 no-print ${
          activePaletteSection === 'wasteHeader'
            ? 'cursor-pointer ring-1 ring-amber-400'
            : ''
        }`}
        style={{
          ...getStyle('header:wasteHeader', { backgroundColor: '#ffffff' }),
          ...getBorderStyle('wasteHeader'),
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <div
              onClick={(e) =>
                handleStyleTargetClick(
                  e,
                  'wasteHeader',
                  'cell:wasteHeader:title',
                  `${t.wasteTitle} · ${t.cellTargetSuffix}`
                )
              }
              className={
                activePaletteSection === 'wasteHeader'
                  ? 'cursor-pointer rounded p-1 hover:ring-1 hover:ring-amber-400'
                  : ''
              }
              style={getStyle('cell:wasteHeader:title')}
            >
              <p className="text-xs opacity-70">
                {isDe ? 'Stadt Burscheid' : 'Burscheid Belediyesi'} · {building.address}
              </p>
              <h1 className="text-lg font-bold">{t.wasteTitle}</h1>
            </div>

            <div
              onClick={(e) =>
                handleStyleTargetClick(
                  e,
                  'wasteHeader',
                  'cell:wasteHeader:years',
                  `${t.yearLabel} · ${t.cellTargetSuffix}`
                )
              }
              className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg flex-wrap"
              style={getStyle('cell:wasteHeader:years')}
            >
              {availableYears.map((yr) => {
                const yrOv = appCellStyles[`app:year:${yr}`];
                const yrStyle: React.CSSProperties = yrOv
                  ? {
                      ...(yrOv.bg ? { backgroundColor: yrOv.bg } : {}),
                      ...(yrOv.text ? { color: yrOv.text } : {}),
                      ...(yrOv.border ? { borderColor: yrOv.border } : {}),
                    }
                  : {};
                const active = selectedYear === yr;
                return (
                  <button
                    key={yr}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (globalPaletteOpen && isAdmin && onPickAppColor) {
                        onPickAppColor(`app:year:${yr}`, `${t.yearLabel} ${yr}`);
                        return;
                      }
                      if (activePaletteSection === 'wasteHeader') return;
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
              {isAdmin && (
                <>
                  <button
                    type="button"
                    onClick={async (e) => {
                      e.stopPropagation();
                      const nextYr = selectedYear + 1;
                      if (availableYears.includes(nextYr)) {
                        onChangeYear(nextYr);
                      } else {
                        await onAddYear(nextYr);
                      }
                    }}
                    title={`${selectedYear + 1} ${t.planNextYear}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    → {selectedYear + 1} {t.planNextYear}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setNewYearInput(
                        String((availableYears[availableYears.length - 1] || 2027) + 1)
                      );
                      setShowAddYear(true);
                    }}
                    title={t.addYearTitle}
                    className="px-2 py-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 hover:bg-white rounded-md transition-colors shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                  {onDeleteYear && availableYears.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmDeleteYear((prev) =>
                          prev === selectedYear ? null : selectedYear
                        );
                      }}
                      title={
                        isDe
                          ? `Jahr ${selectedYear} löschen`
                          : `${selectedYear} yılını sil`
                      }
                      aria-label={
                        isDe
                          ? `Jahr ${selectedYear} löschen`
                          : `${selectedYear} yılını sil`
                      }
                      className="px-2 py-1.5 text-xs font-medium text-rose-600 hover:text-rose-800 hover:bg-rose-50 rounded-md transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </>
              )}
            </div>

            <div
              onClick={(e) =>
                handleStyleTargetClick(
                  e,
                  'wasteHeader',
                  'cell:wasteHeader:views',
                  `${t.monthlyView} / ${t.yearlyView}`
                )
              }
              className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg"
              style={getStyle('cell:wasteHeader:views')}
            >
              <button
                type="button"
                onClick={(e) => {
                  if (activePaletteSection === 'wasteHeader') return;
                  e.stopPropagation();
                  setViewMode('monthly');
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'monthly'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.monthlyView}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  if (activePaletteSection === 'wasteHeader') return;
                  e.stopPropagation();
                  setViewMode('yearly');
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'yearly'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.yearlyView}
              </button>
            </div>
          </div>

          <div
            className="flex items-center gap-2 flex-wrap"
            onClick={(e) => e.stopPropagation()}
          >
            {activePaletteSection === 'wasteHeader' && isAdmin && (
              <button
                type="button"
                onClick={(e) =>
                  handleStyleTargetClick(
                    e,
                    'wasteHeader',
                    'border:wasteHeader',
                    `${t.wasteTitle} · ${t.borderColorBtn}`
                  )
                }
                className="px-2.5 py-1.5 text-xs font-medium bg-white text-slate-800 border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                {t.borderColorBtn}
              </button>
            )}
            {renderSectionPaletteButton('wasteHeader', t.wasteTitle)}

            {isAdmin && (
              <>
                <button
                  type="button"
                  disabled={savingCal}
                  onClick={handleSaveAllCalendar}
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
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-300 text-slate-800 rounded-lg hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  {t.undo}
                </button>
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
            {onToggleNotifications && (
              <button
                type="button"
                onClick={onToggleNotifications}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                  notificationsEnabled
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                    : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                }`}
              >
                {notificationsEnabled ? (
                  <Bell className="w-3.5 h-3.5 text-emerald-700" />
                ) : (
                  <BellOff className="w-3.5 h-3.5 text-slate-500" />
                )}
                {notificationsEnabled ? t.notifyEnabledBtn : t.notifyEnableBtn}
              </button>
            )}
            <button
              type="button"
              onClick={onOpenPrintModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white border border-slate-300 text-slate-800 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              {t.printCalendar}
            </button>
          </div>
        </div>

        {isAdmin && confirmDeleteYear !== null && onDeleteYear && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-900">
            <span>
              {isDe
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
                {deletingYear ? '...' : isDe ? 'Löschen' : 'Sil'}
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

        {notificationNotice && (
          <div className="px-3 py-2 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
            {notificationNotice}
          </div>
        )}

        {activePaletteSection === 'wasteHeader' && isAdmin && renderColorModeBar(true)}

        {/* Admin Actions Row */}
        {isAdmin && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleFetchBurscheid}
                disabled={fetchingBurscheid}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50"
              >
                {fetchingBurscheid ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <DownloadCloud className="w-3.5 h-3.5" />
                )}
                {isDe
                  ? `BAV ${selectedYear} · Pastor-Löh-Str. laden`
                  : `BAV ${selectedYear} · Pastor-Löh-Str. Otomatik Çek`}
              </button>

              <input
                ref={icsInputRef}
                type="file"
                accept=".ics,text/calendar"
                className="hidden"
                onChange={(e) => handleImportIcs(e.target.files?.[0])}
              />
              <button
                type="button"
                onClick={() => icsInputRef.current?.click()}
                title={
                  isDe
                    ? 'Nur für .ics-Kalenderdateien (kein PDF)'
                    : 'Yalnızca .ics takvim dosyaları için (PDF değil)'
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
              >
                <FileUp className="w-3.5 h-3.5" />
                {t.importIcs}
              </button>

              <a
                href={BAV_2027_PDF_PATH}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50"
              >
                PDF 2027
                <ExternalLink className="w-3 h-3" />
              </a>

              <a
                href={BAV_BURSCHEID_PORTAL_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                {t.bavPortal}
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs opacity-75">{t.janStart}</span>
              <select
                value={rotationStartAptId}
                onChange={(e) => setRotationStartAptId(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-900"
              >
                {apartments.map((apt) => (
                  <option key={apt.id} value={apt.id}>
                    {apt.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleAutoRotation}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-600 text-white rounded-lg hover:bg-emerald-700"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {t.distributeRotation}
              </button>
            </div>
          </div>
        )}

        {fetchResultInfo && (
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 space-y-1.5">
            <p>{fetchResultInfo.note}</p>
            {fetchResultInfo.sources.length > 0 && (
              <div className="flex flex-wrap gap-3 pt-1">
                {fetchResultInfo.sources.map((s) => (
                  <a
                    key={s.url}
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-700 hover:underline inline-flex items-center gap-1"
                  >
                    {s.title || s.url}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Legend */}
      {(() => {
        const legendRowKeys = [
          ...(Object.keys(WASTE_TYPE_META) as WasteType[]).map(
            (wt) => `cell:wasteLegend:${wt}`
          ),
          'cell:wasteLegend:snow',
          'cell:wasteLegend:feiertag',
          'cell:wasteLegend:schulferien',
        ];
        return (
      <section
        onClick={(e) =>
          handleStyleTargetClick(
            e,
            'wasteLegend',
            'header:wasteLegend',
            `${isDe ? 'Legende' : 'Renk Açıklaması'} · ${t.headerTargetSuffix}`
          )
        }
        className={`bg-white border border-slate-200 rounded-xl px-5 py-3 space-y-2 text-xs ${
          activePaletteSection === 'wasteLegend'
            ? 'cursor-pointer ring-1 ring-amber-400'
            : ''
        }`}
        style={{
          ...getStyle('header:wasteLegend', { backgroundColor: '#ffffff' }),
          ...getBorderStyle('wasteLegend'),
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4">
            {(Object.keys(WASTE_TYPE_META) as WasteType[]).map((wt) => {
              const meta = WASTE_TYPE_META[wt];
              const label = getWasteTypeLabel(wt, lang);
              return (
                <div
                  key={wt}
                  onClick={(e) =>
                    handleStyleTargetClick(
                      e,
                      'wasteLegend',
                      `cell:wasteLegend:${wt}`,
                      label,
                      legendRowKeys
                    )
                  }
                  className={`inline-flex items-center gap-1.5 rounded px-1 py-0.5 ${
                    activePaletteSection === 'wasteLegend'
                      ? 'cursor-pointer hover:ring-1 hover:ring-amber-400'
                      : ''
                  }`}
                  style={getStyle(`cell:wasteLegend:${wt}`)}
                >
                  <span
                    className="w-3 h-3 rounded-[2px] inline-block border shrink-0"
                    style={{ backgroundColor: meta.bg, borderColor: meta.border }}
                  />
                  <span className="font-medium">{label}</span>
                </div>
              );
            })}

            <div
              onClick={(e) =>
                handleStyleTargetClick(
                  e,
                  'wasteLegend',
                  'cell:wasteLegend:snow',
                  t.snowShort,
                  legendRowKeys
                )
              }
              className={`inline-flex items-center gap-1.5 rounded px-1 py-0.5 ${
                activePaletteSection === 'wasteLegend'
                  ? 'cursor-pointer hover:ring-1 hover:ring-amber-400'
                  : ''
              }`}
              style={getStyle('cell:wasteLegend:snow')}
            >
              <span
                className="w-3 h-3 rounded-[2px] inline-block border shrink-0"
                style={{ backgroundColor: snowColor, borderColor: snowColor }}
              />
              <span className="font-semibold">{t.snowShort}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div
              onClick={(e) =>
                handleStyleTargetClick(
                  e,
                  'wasteLegend',
                  'cell:wasteLegend:feiertag',
                  t.feiertagLegend,
                  legendRowKeys
                )
              }
              className={`inline-flex items-center gap-1.5 rounded px-1 py-0.5 ${
                activePaletteSection === 'wasteLegend'
                  ? 'cursor-pointer hover:ring-1 hover:ring-amber-400'
                  : ''
              }`}
              style={getStyle('cell:wasteLegend:feiertag')}
            >
              <span className="w-3 h-3 rounded-[2px] inline-block bg-red-100 border border-red-300" />
              <span className="text-red-800 font-medium">{t.feiertagLegend}</span>
            </div>
            <div
              onClick={(e) =>
                handleStyleTargetClick(
                  e,
                  'wasteLegend',
                  'cell:wasteLegend:schulferien',
                  t.schulferienLegend,
                  legendRowKeys
                )
              }
              className={`inline-flex items-center gap-1.5 rounded px-1 py-0.5 ${
                activePaletteSection === 'wasteLegend'
                  ? 'cursor-pointer hover:ring-1 hover:ring-amber-400'
                  : ''
              }`}
              style={getStyle('cell:wasteLegend:schulferien')}
            >
              <span className="w-3 h-3 rounded-[2px] inline-block bg-amber-100 border border-amber-300" />
              <span className="text-amber-800 font-medium">
                {t.schulferienLegend}
              </span>
            </div>
            <span className="opacity-40">·</span>
            <span className="opacity-70">{calendarData.sourceLabel}</span>

            {isAdmin && (
              <div
                className="inline-flex items-center gap-1.5 no-print"
                onClick={(e) => e.stopPropagation()}
              >
                {activePaletteSection === 'wasteLegend' && (
                  <button
                    type="button"
                    onClick={(e) =>
                      handleStyleTargetClick(
                        e,
                        'wasteLegend',
                        'border:wasteLegend',
                        `${isDe ? 'Legende' : 'Renk Açıklaması'} · ${t.borderColorBtn}`
                      )
                    }
                    className="px-2 py-1 text-xs font-medium bg-white text-slate-800 border border-slate-300 rounded-lg hover:bg-slate-50"
                  >
                    {t.borderColorBtn}
                  </button>
                )}
                {renderSectionPaletteButton(
                  'wasteLegend',
                  isDe ? 'Legende' : 'Renk Açıklaması'
                )}
              </div>
            )}
          </div>
        </div>

        {activePaletteSection === 'wasteLegend' && isAdmin && renderColorModeBar(true)}
      </section>
        );
      })()}

      {/* Monthly View */}
      {viewMode === 'monthly' && (
        <section
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
          style={getBorderStyle('wasteMonthly')}
        >
          <div
            onClick={(e) =>
              handleStyleTargetClick(
                e,
                'wasteMonthly',
                'header:wasteMonthly',
                `${monthNames[selectedMonth - 1]} ${selectedYear} · ${t.headerTargetSuffix}`
              )
            }
            className={`px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4 bg-slate-50 ${
              activePaletteSection === 'wasteMonthly'
                ? 'cursor-pointer ring-1 ring-inset ring-amber-400'
                : ''
            }`}
            style={{
              ...getStyle('header:wasteMonthly', {
                backgroundColor: '#f8fafc',
                color: '#0f172a',
              }),
              ...getBorderStyle('wasteMonthly'),
            }}
          >
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onChangeMonth(selectedMonth === 1 ? 12 : selectedMonth - 1);
                }}
                className="p-2 border border-slate-300 rounded-lg bg-white text-slate-800 hover:bg-slate-50"
                aria-label={isDe ? 'Vorheriger Monat' : 'Önceki Ay'}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div>
                <h2 className="text-lg font-bold">
                  {monthNames[selectedMonth - 1]} {selectedYear}
                </h2>
                <p className="text-xs opacity-75">{t.binReminder}</p>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onChangeMonth(selectedMonth === 12 ? 1 : selectedMonth + 1);
                }}
                className="p-2 border border-slate-300 rounded-lg bg-white text-slate-800 hover:bg-slate-50"
                aria-label={isDe ? 'Nächster Monat' : 'Sonraki Ay'}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-3 flex-wrap">
              <div
                onClick={(e) =>
                  handleStyleTargetClick(
                    e,
                    'wasteMonthly',
                    'cell:wasteMonthly:responsible',
                    `${t.responsibleFamily} · ${t.cellTargetSuffix}`
                  )
                }
                className={`text-right rounded px-2 py-1 ${
                  activePaletteSection === 'wasteMonthly'
                    ? 'cursor-pointer hover:ring-1 hover:ring-amber-400'
                    : ''
                }`}
                style={getStyle('cell:wasteMonthly:responsible')}
              >
                <div className="text-[11px] opacity-75">
                  {t.responsibleFamily}
                </div>
                <div
                  className="text-base font-bold"
                  style={{
                    color:
                      cellStyles['cell:wasteMonthly:responsible']?.text ||
                      currentMonthApt?.accentColor ||
                      '#0f172a',
                  }}
                >
                  {currentMonthApt?.name || '—'}
                </div>
              </div>
              {isAdmin && (
                <select
                  value={currentMonthAptId || ''}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => handleAssignMonth(monthKey, e.target.value)}
                  className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-900"
                >
                  {apartments.map((apt) => (
                    <option key={apt.id} value={apt.id}>
                      {apt.name}
                    </option>
                  ))}
                </select>
              )}

              {isAdmin && onSendFamilyReminder && currentMonthApt && (
                <button
                  type="button"
                  disabled={sendingReminder}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRemindResponsibleFamily();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-amber-600 text-white rounded-lg hover:bg-amber-700 disabled:opacity-50 no-print whitespace-nowrap"
                >
                  {sendingReminder ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : reminderSentBanner ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  {reminderSentBanner ? t.notifyRemindSent : t.notifyRemindFamilyBtn}
                </button>
              )}

              {activePaletteSection === 'wasteMonthly' && isAdmin && (
                <button
                  type="button"
                  onClick={(e) =>
                    handleStyleTargetClick(
                      e,
                      'wasteMonthly',
                      'border:wasteMonthly',
                      `${t.monthlyView} · ${t.borderColorBtn}`
                    )
                  }
                  className="px-2.5 py-1.5 text-xs font-medium bg-white text-slate-800 border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  {t.borderColorBtn}
                </button>
              )}
              {renderSectionPaletteButton('wasteMonthly', t.monthlyView)}
            </div>
          </div>

          {activePaletteSection === 'wasteMonthly' && isAdmin && renderColorModeBar(false)}

          <div
            className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600"
            style={getBorderStyle('wasteMonthly')}
          >
            {weekdays.map((wd, idx) => (
              <div
                key={wd}
                onClick={(e) =>
                  handleStyleTargetClick(
                    e,
                    'wasteMonthly',
                    `cell:wasteMonthly:wd:${idx}`,
                    `${wd} · ${t.headerTargetSuffix}`,
                    weekdays.map((_, i) => `cell:wasteMonthly:wd:${i}`),
                    getMonthWeekdayColKeys(selectedYear, selectedMonth, idx, false)
                  )
                }
                className={`px-2 py-2 text-center border-r last:border-r-0 border-slate-200 ${
                  activePaletteSection === 'wasteMonthly'
                    ? 'cursor-pointer hover:ring-1 hover:ring-amber-400'
                    : ''
                }`}
                style={{
                  ...getStyle(`cell:wasteMonthly:wd:${idx}`),
                  ...getBorderStyle('wasteMonthly'),
                }}
              >
                {wd}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7">
            {renderMonthCells(selectedYear, selectedMonth, false)}
          </div>
        </section>
      )}

      {/* Yearly 12-Month Overview */}
      {viewMode === 'yearly' && (
        <div className="space-y-6">
          {/* 12-Month Duty Summary Table */}
          <section
            className="bg-white border border-slate-200 rounded-xl overflow-hidden"
            style={getBorderStyle('wasteYearly')}
          >
            <div
              onClick={(e) =>
                handleStyleTargetClick(
                  e,
                  'wasteYearly',
                  'header:wasteRot',
                  `${t.yearlyRotationTitle} · ${t.headerTargetSuffix}`
                )
              }
              className={`px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 ${
                activePaletteSection === 'wasteYearly'
                  ? 'cursor-pointer ring-1 ring-inset ring-amber-400'
                  : ''
              }`}
              style={{
                ...getStyle('header:wasteRot', {
                  backgroundColor: '#f8fafc',
                  color: '#0f172a',
                }),
                ...getBorderStyle('wasteYearly'),
              }}
            >
              <h2 className="text-base font-bold">
                {selectedYear} · {t.yearlyRotationTitle}
              </h2>
              <div className="flex items-center gap-2 no-print">
                <span className="text-xs opacity-75">
                  {apartments.map((a) => a.name).join(' → ')}
                </span>
                {activePaletteSection === 'wasteYearly' && isAdmin && (
                  <button
                    type="button"
                    onClick={(e) =>
                      handleStyleTargetClick(
                        e,
                        'wasteYearly',
                        'border:wasteYearly',
                        `${t.yearlyView} · ${t.borderColorBtn}`
                      )
                    }
                    className="px-2.5 py-1 text-xs font-medium bg-white text-slate-800 border border-slate-300 rounded-lg hover:bg-slate-50"
                  >
                    {t.borderColorBtn}
                  </button>
                )}
                {renderSectionPaletteButton('wasteYearly', t.yearlyView)}
              </div>
            </div>

            {activePaletteSection === 'wasteYearly' && isAdmin && renderColorModeBar(false)}

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-px bg-slate-200">
              {monthNames.map((mName, idx) => {
                const k = String(idx + 1).padStart(2, '0');
                const aptId = calendarData.monthlyAssignments[k];
                const apt = apartmentMap[aptId];
                const rotRowStart = idx < 6 ? 0 : 6;
                const rotRowKeys = Array.from(
                  { length: 6 },
                  (_, i) => `cell:waste:rot:${String(rotRowStart + i + 1).padStart(2, '0')}`
                );
                const rotColMod = idx % 6;
                const rotColKeys = [rotColMod, rotColMod + 6].map(
                  (i) => `cell:waste:rot:${String(i + 1).padStart(2, '0')}`
                );
                return (
                  <div
                    key={k}
                    onClick={(e) =>
                      handleStyleTargetClick(
                        e,
                        'wasteYearly',
                        `cell:waste:rot:${k}`,
                        `${mName} · ${t.cardTargetSuffix}`,
                        rotRowKeys,
                        rotColKeys
                      )
                    }
                    className={`bg-white p-3 space-y-1.5 ${
                      activePaletteSection === 'wasteYearly'
                        ? 'cursor-pointer hover:ring-1 hover:ring-amber-400'
                        : ''
                    }`}
                    style={getStyle(`cell:waste:rot:${k}`)}
                  >
                    <div className="text-xs opacity-75 flex items-center justify-between">
                      <span>{mName}</span>
                      <span className="font-mono-num">{k}</span>
                    </div>
                    {isAdmin && activePaletteSection !== 'wasteYearly' ? (
                      <select
                        value={aptId || ''}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => handleAssignMonth(k, e.target.value)}
                        className="w-full px-2 py-1 text-xs font-semibold border border-slate-300 rounded bg-slate-50"
                        style={{ color: apt?.accentColor || '#0f172a' }}
                      >
                        {apartments.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div
                        className="text-sm font-bold"
                        style={{
                          color:
                            cellStyles[`cell:waste:rot:${k}`]?.text ||
                            apt?.accentColor ||
                            '#0f172a',
                        }}
                      >
                        {apt?.name || '—'}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* 12 Mini Calendars */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {monthNames.map((mName, idx) => {
              const mNum = idx + 1;
              const k = String(mNum).padStart(2, '0');
              const apt = apartmentMap[calendarData.monthlyAssignments[k]];
              return (
                <div
                  key={k}
                  className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                  style={getBorderStyle('wasteYearly')}
                >
                  <div
                    onClick={(e) => {
                      if (activePaletteSection === 'wasteYearly') {
                        handleStyleTargetClick(
                          e,
                          'wasteYearly',
                          `header:wasteMini:${k}`,
                          `${mName} ${selectedYear} · ${t.headerTargetSuffix}`
                        );
                      } else {
                        onChangeMonth(mNum);
                        setViewMode('monthly');
                      }
                    }}
                    className="px-3.5 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between cursor-pointer hover:brightness-95"
                    style={{
                      ...getStyle(`header:wasteMini:${k}`, {
                        backgroundColor: '#f8fafc',
                        color: '#0f172a',
                      }),
                      ...getBorderStyle('wasteYearly'),
                    }}
                  >
                    <span className="text-sm font-bold">{mName}</span>
                    <span
                      className="text-xs font-bold"
                      style={{
                        color:
                          cellStyles[`header:wasteMini:${k}`]?.text ||
                          apt?.accentColor ||
                          '#0f172a',
                      }}
                    >
                      {apt?.name || '—'}
                    </span>
                  </div>
                  <div
                    className="grid grid-cols-7 border-b border-slate-200 bg-slate-50/50 text-[10px] font-semibold text-slate-500"
                    style={getBorderStyle('wasteYearly')}
                  >
                    {weekdays.map((wd, wIdx) => (
                      <div
                        key={wd}
                        onClick={(e) =>
                          handleStyleTargetClick(
                            e,
                            'wasteYearly',
                            `cell:wasteMini:${k}:wd:${wIdx}`,
                            `${mName} · ${wd}`,
                            weekdays.map((_, i) => `cell:wasteMini:${k}:wd:${i}`),
                            getMonthWeekdayColKeys(selectedYear, mNum, wIdx, true)
                          )
                        }
                        className={`py-1 text-center ${
                          activePaletteSection === 'wasteYearly'
                            ? 'cursor-pointer hover:ring-1 hover:ring-amber-400'
                            : ''
                        }`}
                        style={getStyle(`cell:wasteMini:${k}:wd:${wIdx}`)}
                      >
                        {wd}
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-7">
                    {renderMonthCells(selectedYear, mNum, true)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Schneeschieben Bürgersteig (Weekly Plan & Color) */}
      <section
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        style={getBorderStyle('wasteSnow')}
      >
        <div
          onClick={(e) =>
            handleStyleTargetClick(
              e,
              'wasteSnow',
              'header:wasteSnow',
              `${t.snowTitle} · ${t.headerTargetSuffix}`
            )
          }
          className={`px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50 ${
            activePaletteSection === 'wasteSnow'
              ? 'cursor-pointer ring-1 ring-inset ring-amber-400'
              : ''
          }`}
          style={{
            ...getStyle('header:wasteSnow', {
              backgroundColor: '#f8fafc',
              color: '#0f172a',
            }),
            ...getBorderStyle('wasteSnow'),
          }}
        >
          <div className="flex items-center gap-2.5">
            <span
              className="w-4 h-4 rounded-[3px] border border-slate-300 inline-flex items-center justify-center shrink-0"
              style={{ backgroundColor: snowColor, color: snowTextColor }}
            >
              <Snowflake className="w-3 h-3" />
            </span>
            <div>
              <h2 className="text-base font-bold">{t.snowTitle}</h2>
              <p className="text-xs opacity-75">
                {building.address} · {t.yearLabel} {selectedYear}
              </p>
            </div>
          </div>

          <div
            className="flex flex-wrap items-center gap-2 no-print"
            onClick={(e) => e.stopPropagation()}
          >
            {isAdmin && (
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-800 rounded-lg cursor-pointer hover:bg-slate-50">
                <Pipette className="w-3.5 h-3.5" />
                <span>{t.snowColorLabel}</span>
                <input
                  type="color"
                  value={/^#[0-9a-fA-F]{6}$/.test(snowColor) ? snowColor : '#0284c7'}
                  onChange={(e) => handleSnowColorChange(e.target.value)}
                  className="w-5 h-4 p-0 border-0 bg-transparent cursor-pointer"
                />
              </label>
            )}

            <button
              type="button"
              onClick={() => setSnowShowAllWeeks((v) => !v)}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
            >
              {snowShowAllWeeks ? t.snowWinterOnly : t.snowAllWeeks}
            </button>

            {activePaletteSection === 'wasteSnow' && isAdmin && (
              <button
                type="button"
                onClick={(e) =>
                  handleStyleTargetClick(
                    e,
                    'wasteSnow',
                    'border:wasteSnow',
                    `${t.snowTitle} · ${t.borderColorBtn}`
                  )
                }
                className="px-2.5 py-1.5 text-xs font-medium bg-white text-slate-800 border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                {t.borderColorBtn}
              </button>
            )}

            {renderSectionPaletteButton('wasteSnow', t.snowTitle)}
          </div>
        </div>

        {activePaletteSection === 'wasteSnow' && isAdmin && renderColorModeBar(false)}

        {isAdmin && (
          <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/60 flex flex-wrap items-center justify-between gap-3 text-xs no-print">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-600">{t.snowStartLabel}</span>
              <select
                value={snowStartAptId}
                onChange={(e) => setSnowStartAptId(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-900"
              >
                {apartments.map((apt) => (
                  <option key={apt.id} value={apt.id}>
                    {apt.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleAutoSnowRotation}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white rounded-lg"
                style={{ backgroundColor: snowColor, color: snowTextColor }}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {t.snowDistributeBtn}
              </button>
            </div>
            <span className="text-slate-500 font-mono-num">
              {apartments.map((a) => a.name).join(' → ')}
            </span>
          </div>
        )}

        <div className="p-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
          {visibleSnowWeeks.map((wk, wIdx) => {
            const aptId = snowAssignments[wk.weekKey];
            const apt = apartmentMap[aptId];
            const snowRowStart = Math.floor(wIdx / 6) * 6;
            const snowRowKeys = visibleSnowWeeks
              .slice(snowRowStart, snowRowStart + 6)
              .map((w) => `cell:waste:snow:${w.weekKey}`);
            const snowColMod = wIdx % 6;
            const snowColKeys = visibleSnowWeeks
              .filter((_, i) => i % 6 === snowColMod)
              .map((w) => `cell:waste:snow:${w.weekKey}`);
            return (
              <div
                key={wk.weekKey}
                onClick={(e) =>
                  handleStyleTargetClick(
                    e,
                    'wasteSnow',
                    `cell:waste:snow:${wk.weekKey}`,
                    `${t.snowWeekPrefix} ${wk.weekKey} (${wk.rangeLabel})`,
                    snowRowKeys,
                    snowColKeys
                  )
                }
                className={`border border-slate-200 rounded-lg p-2.5 space-y-1.5 bg-white ${
                  activePaletteSection === 'wasteSnow'
                    ? 'cursor-pointer hover:ring-2 hover:ring-amber-400'
                    : ''
                }`}
                style={{
                  ...getStyle(`cell:waste:snow:${wk.weekKey}`),
                  ...getBorderStyle('wasteSnow'),
                }}
              >
                <div className="flex items-center justify-between gap-1 text-[11px]">
                  <span
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] font-bold font-mono-num"
                    style={{ backgroundColor: snowColor, color: snowTextColor }}
                  >
                    <Snowflake className="w-2.5 h-2.5" />
                    {t.snowWeekPrefix} {wk.weekKey}
                  </span>
                  <span className="text-[10px] opacity-70 font-mono-num">
                    {wk.rangeLabel}
                  </span>
                </div>

                {isAdmin && activePaletteSection !== 'wasteSnow' ? (
                  <select
                    value={aptId || ''}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      handleAssignSnowWeek(wk.weekKey, e.target.value)
                    }
                    className="w-full px-2 py-1 text-xs font-semibold border border-slate-300 rounded bg-slate-50"
                    style={{ color: apt?.accentColor || '#0f172a' }}
                  >
                    {apartments.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div
                    className="text-xs font-bold"
                    style={{
                      color:
                        cellStyles[`cell:waste:snow:${wk.weekKey}`]?.text ||
                        apt?.accentColor ||
                        '#0f172a',
                    }}
                  >
                    {apt?.name || '—'}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Color Popover for Waste Calendar */}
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
            currentStyle={cellStyles[activeColorTarget.key] || {}}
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

      {/* Day Detail / Admin Edit Modal */}
      {selectedDayStr && isAdmin && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CalendarIcon className="w-4 h-4 text-slate-700" />
                <h3 className="text-sm font-bold text-slate-900 font-mono-num">
                  {selectedDayStr}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDayStr(null)}
                className="p-1 rounded hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {selectedDayWeekInfo && selectedDaySnowApt && (
              <div
                className="p-2.5 rounded-lg text-xs font-semibold flex items-center justify-between"
                style={{ backgroundColor: snowColor, color: snowTextColor }}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Snowflake className="w-3.5 h-3.5" />
                  {t.snowShort} ({t.snowWeekPrefix} {selectedDayWeekInfo.weekKey})
                </span>
                <span>{selectedDaySnowApt.name}</span>
              </div>
            )}

            {holidayByDate[selectedDayStr] && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                {t.holidayLabel}: <strong>{holidayByDate[selectedDayStr]}</strong>
              </div>
            )}

            {(customSchoolByDate[selectedDayStr] ||
              getSchoolHolidayForDate(selectedDayStr)) && (
              <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
                {t.schoolHolidayLabel}:{' '}
                <strong>
                  {customSchoolByDate[selectedDayStr] ||
                    getSchoolHolidayForDate(selectedDayStr)}
                </strong>
              </div>
            )}

            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700">
                {t.dayEventsTitle}
              </div>
              {(eventsByDate[selectedDayStr] || []).length === 0 ? (
                <p className="text-xs text-slate-500">{t.noEventsText}</p>
              ) : (
                <div className="space-y-1.5">
                  {(eventsByDate[selectedDayStr] || []).map((ev) => (
                    <div
                      key={ev.id}
                      className="flex items-center justify-between px-3 py-2 border border-slate-200 rounded-lg text-xs"
                    >
                      <span className="font-medium">
                        {getWasteTypeLabel(ev.type, lang)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteEvent(ev.id)}
                        className="text-rose-600 hover:text-rose-800 p-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <select
                  value={newEventType}
                  onChange={(e) => setNewEventType(e.target.value as WasteType)}
                  className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {(Object.keys(WASTE_TYPE_META) as WasteType[]).map((wt) => (
                    <option key={wt} value={wt}>
                      {getWasteTypeLabel(wt, lang)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleAddEventOnDay}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {t.addBtn}
                </button>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-3 space-y-2">
              <div className="text-xs font-semibold text-slate-700">
                {t.customHolidayTitle}
              </div>
              {calendarData.customHolidays
                .filter((h) => h.date === selectedDayStr)
                .map((h) => (
                  <div
                    key={h.id}
                    className="flex items-center justify-between text-xs px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded"
                  >
                    <span>
                      {h.name} (
                      {h.kind === 'feiertag'
                        ? t.holidayLabel
                        : t.schoolHolidayLabel}
                      )
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteCustomHoliday(h.id)}
                      className="text-rose-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={customHolidayName}
                  onChange={(e) => setCustomHolidayName(e.target.value)}
                  placeholder={
                    isDe ? 'z.B. Beweglicher Ferientag' : 'Örn. Özel Tatil Günü'
                  }
                  className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
                <select
                  value={customHolidayKind}
                  onChange={(e) =>
                    setCustomHolidayKind(
                      e.target.value as 'feiertag' | 'schulferien'
                    )
                  }
                  className="px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="feiertag">{t.holidayLabel}</option>
                  <option value="schulferien">{t.schoolHolidayLabel}</option>
                </select>
                <button
                  type="button"
                  onClick={handleAddCustomHoliday}
                  className="px-3 py-1.5 text-xs font-medium bg-amber-600 text-white rounded-lg hover:bg-amber-700"
                >
                  {t.addBtn}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add New Year Modal */}
      {showAddYear && isAdmin && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4 no-print">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const parsed = parseInt(newYearInput, 10);
              if (!Number.isFinite(parsed) || parsed < 2020 || parsed > 2100)
                return;
              await onAddYear(parsed);
              setShowAddYear(false);
            }}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-xs p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-sm font-bold text-slate-900">{t.addYearTitle}</h3>
            <input
              type="number"
              min={2020}
              max={2100}
              autoFocus
              value={newYearInput}
              onChange={(e) => setNewYearInput(e.target.value)}
              placeholder={t.addYearPlaceholder}
              className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddYear(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                className="px-3.5 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800"
              >
                {t.create}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
