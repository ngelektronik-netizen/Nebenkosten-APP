import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Camera, Printer } from 'lucide-react';
import type {
  BuildingConfig,
  CostLineItem,
  KasseEntry,
  NebenkostenYearData,
  PrintSelection,
  SettlementMode,
  UtilityProvider,
  WasteCalendarYearData,
  WasteEvent,
  WasteType,
} from '../types/app';
import {
  computeCostTable,
  formatEur,
  formatNumber,
  formatSignedEur,
} from '../lib/calculations';
import { type Lang, localizeCostLabel, useT } from '../lib/i18n';
import {
  MONTH_NAMES_DE,
  MONTH_NAMES_TR,
  WASTE_TYPE_META,
  WEEKDAYS_SHORT_DE,
  WEEKDAYS_SHORT_TR,
  getIsoWeekInfo,
  getIsoWeeksOfYear,
  getNrwFeiertage,
  getSchoolHolidayForDate,
  getWasteTypeLabel,
  getWasteTypeShortLabel,
} from '../lib/nrwCalendar';
import { captureElementAsPng, sanitizeFilename } from '../lib/screenshot';

interface PrintSheetProps {
  lang?: Lang;
  selection: PrintSelection;
  building: BuildingConfig;
  yearData: NebenkostenYearData;
  previousYearData?: NebenkostenYearData | null;
  calendarData: WasteCalendarYearData;
  wasteEvents: WasteEvent[];
  kasseEntries?: KasseEntry[];
  selectedYear: number;
  selectedMonth: number;
  autoScreenshot?: boolean;
  onAutoScreenshotDone?: () => void;
  onExit: () => void;
}

export const PrintSheet: React.FC<PrintSheetProps> = ({
  lang = 'tr',
  selection,
  building,
  yearData,
  previousYearData,
  calendarData,
  wasteEvents,
  kasseEntries = [],
  selectedYear,
  selectedMonth,
  autoScreenshot = false,
  onAutoScreenshotDone,
  onExit,
}) => {
  const de = lang === 'de';
  const t = useT(lang);
  const monthNames = de ? MONTH_NAMES_DE : MONTH_NAMES_TR;
  const weekdays = de ? WEEKDAYS_SHORT_DE : WEEKDAYS_SHORT_TR;

  const sheetRef = useRef<HTMLDivElement>(null);
  const [savingShot, setSavingShot] = useState(false);
  const [shotStatus, setShotStatus] = useState<'saved' | 'error' | null>(null);

  const handleSaveScreenshot = async () => {
    if (!sheetRef.current) return;
    setSavingShot(true);
    setShotStatus(null);
    try {
      const parts: string[] = [];
      if (selection.monthly) parts.push('Monatlich');
      if (selection.quarterly) parts.push('3Monate_NK');
      if (selection.quarterlySettlement) parts.push('3Monate_Guthaben');
      if (selection.settlement) parts.push('Guthaben_Nachzahlung');
      if (selection.steuererklaerung) parts.push('Steuererklaerung');
      if (selection.wasteMonthly) parts.push(`Kalender_${selectedMonth}`);
      if (selection.wasteYearly) parts.push('Jahreskalender');
      if (selection.kasse) parts.push('Kasse');
      const label = parts.length ? parts.join('_') : 'Uebersicht';
      await captureElementAsPng(
        sheetRef.current,
        sanitizeFilename(`${building.address}_${selectedYear}_${label}`)
      );
      setShotStatus('saved');
    } catch (err) {
      console.error('Screenshot capture error:', err);
      setShotStatus('error');
    } finally {
      setSavingShot(false);
    }
  };

  useEffect(() => {
    if (!autoScreenshot) return;
    const timer = setTimeout(async () => {
      await handleSaveScreenshot();
      onAutoScreenshotDone?.();
    }, 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoScreenshot]);

  const apartments = building.apartments;
  const totalSqm = apartments.reduce((s, a) => s + a.sqm, 0);
  const totalPersons = apartments.reduce((s, a) => s + a.persons, 0);

  const settlementPersonsMap = apartments.reduce<Record<string, number>>(
    (acc, apt) => {
      if (previousYearData) {
        acc[apt.id] =
          previousYearData.settlementPersonOverrides[apt.id] ??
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

  const calCellStyles = calendarData.cellStyles || {};
  const getCalStyle = (
    key: string,
    fallback?: React.CSSProperties
  ): React.CSSProperties => {
    const ov = calCellStyles[key];
    return {
      ...fallback,
      ...(ov?.bg ? { backgroundColor: ov.bg } : {}),
      ...(ov?.text ? { color: ov.text } : {}),
      ...(ov?.border ? { borderColor: ov.border } : {}),
    };
  };
  const getCalBorderStyle = (sectionKey: string): React.CSSProperties => {
    const ov = calCellStyles[`border:${sectionKey}`];
    return ov?.border ? { borderColor: ov.border } : {};
  };

  const snowColor = calendarData.snowColor || '#0284c7';
  const yearWeeks = getIsoWeeksOfYear(selectedYear);
  const snowAssignments: Record<string, string> = {};
  yearWeeks.forEach((wk, idx) => {
    snowAssignments[wk.weekKey] =
      calendarData.snowWeeklyAssignments?.[wk.weekKey] ||
      apartments[idx % Math.max(1, apartments.length)]?.id ||
      'nihat';
  });

  const nrwHolidays = getNrwFeiertage(selectedYear);
  const holidayByDate: Record<string, string> = {};
  nrwHolidays.forEach((h) => (holidayByDate[h.date] = h.name));
  calendarData.customHolidays
    .filter((c) => c.kind === 'feiertag')
    .forEach((c) => (holidayByDate[c.date] = c.name));

  const customSchoolByDate: Record<string, string> = {};
  calendarData.customHolidays
    .filter((c) => c.kind === 'schulferien')
    .forEach((c) => (customSchoolByDate[c.date] = c.name));

  const eventsByDate: Record<string, WasteEvent[]> = {};
  wasteEvents.forEach((ev) => {
    if (!eventsByDate[ev.date]) eventsByDate[ev.date] = [];
    eventsByDate[ev.date].push(ev);
  });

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

  const renderPrintTable = (
    section: 'monthly' | 'quarterly' | 'settlement',
    title: string,
    calc: ReturnType<typeof computeCostTable>,
    showAnnual: boolean,
    personMap?: Record<string, number>,
    totalP?: number
  ) => {
    const bStyle = getBorderStyle(section);
    return (
      <div
        className="border border-slate-300 rounded-lg overflow-hidden print-avoid-break"
        style={bStyle}
      >
        <div
          className="px-4 py-2 border-b border-slate-300 flex items-center justify-between"
          style={{
            ...getStyle(`header:${section}`, {
              backgroundColor: '#f8fafc',
              color: '#0f172a',
            }),
            ...bStyle,
          }}
        >
          <span className="font-bold text-sm">{title}</span>
          <span className="text-xs">
            {building.address} · {t.yearLabel} {selectedYear}
          </span>
        </div>

        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-300" style={bStyle}>
              <th
                className="text-left px-3 py-1.5 border-r border-slate-300"
                style={{ ...getStyle(`cell:${section}:th:item`), ...bStyle }}
              >
                {t.itemNameLabel}
              </th>
              <th
                className="text-right px-3 py-1.5 border-r border-slate-300"
                style={{ ...getStyle(`cell:${section}:th:total`), ...bStyle }}
              >
                {t.total}
              </th>
              {apartments.map((apt) => (
                <th
                  key={apt.id}
                  className="text-right px-3 py-1.5 border-r border-slate-300"
                  style={{
                    ...getStyle(`cell:${section}:th:${apt.id}`),
                    ...bStyle,
                  }}
                >
                  <div>{apt.name}</div>
                  <div className="text-[10px] font-normal opacity-75 font-mono-num">
                    {section === 'quarterly'
                      ? `${apt.units} ${t.units} · ${apt.persons} ${t.persons}`
                      : `${formatNumber(apt.sqm)} m² · ${
                          personMap ? personMap[apt.id] : apt.persons
                        } ${t.persons}`}
                  </div>
                </th>
              ))}
              {showAnnual && (
                <th
                  className="text-right px-3 py-1.5"
                  style={{ ...getStyle(`cell:${section}:th:annual`), ...bStyle }}
                >
                  <div>{t.colAnnual}</div>
                  <div className="text-[10px] font-normal opacity-75 font-mono-num">
                    {formatNumber(totalSqm)} m² · {totalP ?? totalPersons}{' '}
                    {t.persons}
                  </div>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {calc.rows.map(({ item, shares, annualTotal, settlementType, signedAmount }) => {
              const provider =
                section === 'monthly' ? findProviderForItem(item) : undefined;
              const isSettlement = section === 'settlement';
              const rowMode: SettlementMode =
                settlementType ?? yearData.settlementMode;
              return (
                <tr
                  key={item.id}
                  className="border-b border-slate-200"
                  style={{ ...getStyle(`row:${section}:${item.id}`), ...bStyle }}
                >
                  <td
                    className="px-3 py-1.5 font-medium border-r border-slate-200"
                    style={{
                      ...getStyle(`cell:${section}:${item.id}:label`),
                      ...bStyle,
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span>{localizeCostLabel(item.label, lang)}</span>
                      {isSettlement && (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-semibold ${
                            rowMode === 'guthaben'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {rowMode === 'guthaben'
                            ? t.settlementTitleGuthaben
                            : t.settlementTitleNachzahlung}
                        </span>
                      )}
                    </div>
                    {provider && (
                      <div className="text-[9px] font-normal opacity-80 font-mono-num leading-tight mt-0.5">
                        <div>
                          {provider.providerName} · {t.kdNrShort}:{' '}
                          {provider.kundennummer}
                        </div>
                        <div className="whitespace-nowrap">
                          IBAN: {provider.iban}
                        </div>
                      </div>
                    )}
                  </td>
                  <td
                    className={`px-3 py-1.5 text-right font-mono-num border-r border-slate-200 ${
                      isSettlement
                        ? rowMode === 'guthaben'
                          ? 'text-emerald-700 font-semibold'
                          : 'text-rose-700 font-semibold'
                        : ''
                    }`}
                    style={{
                      ...getStyle(`cell:${section}:${item.id}:total`),
                      ...bStyle,
                    }}
                  >
                    {isSettlement
                      ? formatSignedEur(signedAmount)
                      : formatEur(item.amount)}
                  </td>
                  {apartments.map((apt) => (
                    <td
                      key={apt.id}
                      className={`px-3 py-1.5 text-right font-mono-num border-r border-slate-200 ${
                        isSettlement
                          ? rowMode === 'guthaben'
                            ? 'text-emerald-700'
                            : 'text-rose-700'
                          : ''
                      }`}
                      style={{
                        ...getStyle(`cell:${section}:${item.id}:${apt.id}`),
                        ...bStyle,
                      }}
                    >
                      {isSettlement
                        ? formatSignedEur(shares[apt.id] ?? 0)
                        : formatEur(shares[apt.id] ?? 0)}
                    </td>
                  ))}
                  {showAnnual && (
                    <td
                      className="px-3 py-1.5 text-right font-mono-num"
                      style={{
                        ...getStyle(`cell:${section}:${item.id}:annual`),
                        ...bStyle,
                      }}
                    >
                      {formatEur(annualTotal)}
                    </td>
                  )}
                </tr>
              );
            })}
            <tr
              className="bg-slate-100 font-bold"
              style={{ ...getStyle(`row:${section}:summary`), ...bStyle }}
            >
              <td
                className="px-3 py-1.5 border-r border-slate-300"
                style={{
                  ...getStyle(`cell:${section}:summary:label`),
                  ...bStyle,
                }}
              >
                {t.sumLabel}
              </td>
              <td
                className="px-3 py-1.5 text-right font-mono-num border-r border-slate-300"
                style={{
                  ...getStyle(`cell:${section}:summary:total`),
                  ...bStyle,
                }}
              >
                {section === 'settlement' ? (
                  <div>
                    <div
                      className={
                        calc.totalAmount > 0.004
                          ? 'text-emerald-700'
                          : calc.totalAmount < -0.004
                            ? 'text-rose-700'
                            : 'text-slate-700'
                      }
                    >
                      {formatSignedEur(calc.totalAmount)}
                    </div>
                    <div className="text-[9px] font-medium">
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
              {apartments.map((apt) => {
                const aptVal = calc.apartmentTotals[apt.id] ?? 0;
                return (
                  <td
                    key={apt.id}
                    className="px-3 py-1.5 text-right font-mono-num border-r border-slate-300"
                    style={{
                      ...getStyle(`cell:${section}:summary:${apt.id}`),
                      ...bStyle,
                    }}
                  >
                    {section === 'settlement' ? (
                      <div>
                        <div
                          className={
                            aptVal > 0.004
                              ? 'text-emerald-700'
                              : aptVal < -0.004
                                ? 'text-rose-700'
                                : 'text-slate-700'
                          }
                        >
                          {formatSignedEur(aptVal)}
                        </div>
                        <div className="text-[9px] font-medium">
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
              {showAnnual && (
                <td
                  className="px-3 py-1.5 text-right font-mono-num"
                  style={{
                    ...getStyle(`cell:${section}:summary:annual`),
                    ...bStyle,
                  }}
                >
                  {formatEur(calc.totalAnnual)}
                </td>
              )}
            </tr>
          </tbody>
        </table>
      </div>
    );
  };

  const renderPrintMonthGrid = (month: number, compact = false) => {
    const firstDay = new Date(selectedYear, month - 1, 1);
    const daysInMonth = new Date(selectedYear, month, 0).getDate();
    const startOffset = (firstDay.getDay() + 6) % 7;
    const cells: Array<{ day: number | null; dateStr: string | null }> = [];
    for (let i = 0; i < startOffset; i++) cells.push({ day: null, dateStr: null });
    for (let d = 1; d <= daysInMonth; d++) {
      const mStr = String(month).padStart(2, '0');
      const dStr = String(d).padStart(2, '0');
      cells.push({ day: d, dateStr: `${selectedYear}-${mStr}-${dStr}` });
    }
    while (cells.length % 7 !== 0) cells.push({ day: null, dateStr: null });

    const mKey = String(month).padStart(2, '0');
    const aptName =
      apartments.find((a) => a.id === calendarData.monthlyAssignments[mKey])
        ?.name || '—';

    const secKey = compact ? 'wasteYearly' : 'wasteMonthly';
    const bStyle = getCalBorderStyle(secKey);

    return (
      <div
        key={mKey}
        className="border border-slate-300 rounded overflow-hidden print-avoid-break"
        style={bStyle}
      >
        <div
          className="px-2.5 py-1.5 bg-slate-100 border-b border-slate-300 flex items-center justify-between text-xs font-bold"
          style={{
            ...getCalStyle(
              compact ? `header:wasteMini:${mKey}` : 'header:wasteMonthly',
              { backgroundColor: '#f1f5f9', color: '#0f172a' }
            ),
            ...bStyle,
          }}
        >
          <span>
            {monthNames[month - 1]} {selectedYear}
          </span>
          <span>
            {de ? 'Zuständig' : 'Sorumlu'}: {aptName}
          </span>
        </div>
        <div
          className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-[10px] font-semibold"
          style={bStyle}
        >
          {weekdays.map((wd, wIdx) => (
            <div
              key={wd}
              className="py-1 text-center border-r last:border-r-0 border-slate-200"
              style={{
                ...getCalStyle(
                  compact
                    ? `cell:wasteMini:${mKey}:wd:${wIdx}`
                    : `cell:wasteMonthly:wd:${wIdx}`
                ),
                ...bStyle,
              }}
            >
              {wd}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {cells.map((cell, idx) => {
            if (!cell.day || !cell.dateStr) {
              return (
                <div
                  key={`pe_${idx}`}
                  className={`border-r border-b border-slate-200 bg-slate-50 ${
                    compact ? 'min-h-[30px]' : 'min-h-[68px]'
                  }`}
                  style={bStyle}
                />
              );
            }
            const evs = eventsByDate[cell.dateStr] || [];
            const ft = holidayByDate[cell.dateStr];
            const sf =
              customSchoolByDate[cell.dateStr] ||
              getSchoolHolidayForDate(cell.dateStr);
            const isMondayOrFirst = idx % 7 === 0 || cell.day === 1;
            const { weekKey } = getIsoWeekInfo(cell.dateStr);
            const snowApt = apartments.find(
              (a) => a.id === snowAssignments[weekKey]
            );
            const defaultBg = ft ? '#fee2e2' : sf ? '#fffbeb' : '#ffffff';

            return (
              <div
                key={cell.dateStr}
                className={`border-r border-b border-slate-200 p-1 ${
                  compact ? 'min-h-[32px] text-[9px]' : 'min-h-[70px] text-[10px]'
                }`}
                style={{
                  ...getCalStyle(`cell:waste:day:${cell.dateStr}`, {
                    backgroundColor: defaultBg,
                  }),
                  ...bStyle,
                }}
              >
                <div className="flex justify-between font-mono-num font-bold gap-0.5">
                  <span>{cell.day}</span>
                  {!compact && sf && (
                    <span className="text-[8px] text-amber-800">{t.ferienShort}</span>
                  )}
                  {compact && isMondayOrFirst && snowApt && (
                    <span
                      className="px-0.5 rounded-[1px] text-[7px] font-bold text-white"
                      style={{ backgroundColor: snowColor }}
                    >
                      {snowApt.name.slice(0, 3)}
                    </span>
                  )}
                </div>
                {!compact && isMondayOrFirst && snowApt && (
                  <div
                    className="px-1 py-0.5 rounded-[2px] text-[8px] font-semibold text-white truncate mt-0.5"
                    style={{ backgroundColor: snowColor }}
                  >
                    {t.snowWeekPrefix} {weekKey} · {snowApt.name}
                  </div>
                )}
                {!compact && ft && (
                  <div className="text-[8px] text-red-800 font-semibold truncate">
                    {ft}
                  </div>
                )}
                <div className="flex flex-wrap gap-0.5 mt-0.5">
                  {evs.map((ev) => {
                    const meta = WASTE_TYPE_META[ev.type];
                    const shortLbl = getWasteTypeShortLabel(ev.type, lang);
                    return compact ? (
                      <span
                        key={ev.id}
                        className="w-2.5 h-2.5 rounded-[2px] border inline-block"
                        style={{
                          backgroundColor: meta.bg,
                          borderColor: meta.border,
                        }}
                      />
                    ) : (
                      <span
                        key={ev.id}
                        className="px-1 py-0.5 rounded text-[8px] font-semibold"
                        style={{ backgroundColor: meta.bg, color: meta.text }}
                      >
                        {shortLbl}
                      </span>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const hasNebenkosten =
    selection.monthly ||
    selection.providers ||
    selection.quarterly ||
    Boolean(selection.quarterlySettlement) ||
    selection.settlement ||
    Boolean(selection.steuererklaerung);
  const hasWaste = selection.wasteMonthly || selection.wasteYearly;

  return (
    <div className="min-h-screen bg-slate-100 print:bg-white">
      <div className="sticky top-0 z-40 bg-white border-b border-slate-200 px-3 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 no-print">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          {de ? 'Zurück zur App' : 'Uygulamaya Dön'}
        </button>
        <div className="hidden sm:block text-xs font-medium text-slate-600">
          {de ? 'Druckvorschau (A4)' : 'Yazdırma Önizlemesi (A4)'}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={savingShot}
            onClick={handleSaveScreenshot}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50"
          >
            <Camera className="w-3.5 h-3.5" />
            {savingShot ? t.screenshotSaving : t.screenshotBtn}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800"
          >
            <Printer className="w-3.5 h-3.5" />
            {t.print}
          </button>
        </div>
      </div>

      {shotStatus === 'saved' && (
        <div className="max-w-[210mm] mx-auto mt-3 px-4 py-2 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium rounded-lg no-print">
          {de
            ? 'Screenshot (PNG) wurde heruntergeladen.'
            : 'Ekran görüntüsü (PNG) kaydedildi / indirildi.'}
        </div>
      )}
      {shotStatus === 'error' && (
        <div className="max-w-[210mm] mx-auto mt-3 px-4 py-2 bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium rounded-lg no-print">
          {de
            ? 'Screenshot konnte nicht erstellt werden. Bitte erneut versuchen.'
            : 'Ekran görüntüsü oluşturulamadı. Lütfen tekrar deneyin.'}
        </div>
      )}

      <div
        ref={sheetRef}
        className="max-w-[210mm] mx-auto my-6 print:my-0 bg-white p-6 print:p-0 shadow-sm print:shadow-none space-y-5"
      >
        <div className="flex items-center justify-between border-b border-slate-300 pb-2">
          <div>
            <h1 className="text-base font-bold text-slate-900">
              {building.address} · {building.city}
            </h1>
            <p className="text-xs text-slate-600">
              {de
                ? `Nebenkosten & Müllabfuhrübersicht · Jahr ${selectedYear}`
                : `Yan Giderler & Çöp/Kar Takvimi Özeti · ${t.yearLabel} ${selectedYear}`}
            </p>
          </div>
          <div className="text-right text-[11px] text-slate-500">
            {de ? 'Druckdatum' : 'Yazdırma Tarihi'}:{' '}
            {new Date().toLocaleDateString(de ? 'de-DE' : 'tr-TR')}
          </div>
        </div>

        {selection.monthly &&
          renderPrintTable(
            'monthly',
            `${t.monthlyTitle} · ${t.yearLabel} ${selectedYear}`,
            monthlyCalc,
            true
          )}

        {selection.providers && (
          <div className="border border-slate-300 rounded-lg overflow-hidden print-avoid-break">
            <div
              className="px-4 py-2 border-b border-slate-300 text-xs font-bold"
              style={getStyle('header:providers', {
                backgroundColor: '#f8fafc',
                color: '#0f172a',
              })}
            >
              {t.providersTitle}
            </div>
            <table className="w-full text-xs border-collapse">
              <tbody>
                {building.providers.map((p) => (
                  <tr
                    key={p.id}
                    className="border-b last:border-b-0 border-slate-200"
                  >
                    <td className="px-3 py-1.5 font-semibold border-r border-slate-200">
                      {p.providerName}
                    </td>
                    <td className="px-3 py-1.5 border-r border-slate-200">
                      {localizeCostLabel(p.categoryLabel, lang)}
                    </td>
                    <td className="px-3 py-1.5 font-mono-num border-r border-slate-200">
                      {t.kdNrShort}: {p.kundennummer}
                    </td>
                    <td className="px-3 py-1.5 font-mono-num">
                      {p.bankName} · {p.iban}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {selection.quarterly &&
          renderPrintTable(
            'quarterly',
            `${t.quarterlyTitle} · ${t.yearLabel} ${selectedYear}`,
            quarterlyCalc,
            true
          )}

        {selection.quarterlySettlement && (() => {
          const getQMode = (qKey: string): SettlementMode =>
            yearData.quarterlySettlementModes?.[qKey] ?? yearData.settlementMode;
          const qSignedSum = (['q1', 'q2', 'q3', 'q4'] as const).reduce(
            (sum, qk) =>
              sum +
              (getQMode(qk) === 'nachzahlung'
                ? -quarterlyCalc.totalAmount
                : quarterlyCalc.totalAmount),
            0
          );
          const qAptSignedSum = (aptId: string) =>
            (['q1', 'q2', 'q3', 'q4'] as const).reduce(
              (sum, qk) =>
                sum +
                (getQMode(qk) === 'nachzahlung'
                  ? -(quarterlyCalc.apartmentTotals[aptId] ?? 0)
                  : quarterlyCalc.apartmentTotals[aptId] ?? 0),
              0
            );

          return (
            <div
              className="border border-slate-300 rounded-lg overflow-hidden print-avoid-break"
              style={getBorderStyle('quartalzahl')}
            >
              <div
                className="px-4 py-2 border-b border-slate-300 text-xs font-bold"
                style={{
                  ...getStyle('header:quartalzahl', {
                    backgroundColor: '#14532d',
                    color: '#ffffff',
                  }),
                  ...getBorderStyle('quartalzahl'),
                }}
              >
                {t.quartalZahlTitle} · {t.yearLabel} {selectedYear}
              </div>
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr
                    className="bg-slate-50 border-b border-slate-300"
                    style={getBorderStyle('quartalzahl')}
                  >
                    <th
                      className="text-left px-3 py-1.5 border-r border-slate-200"
                      style={{
                        ...getStyle('cell:quartalzahl:th:quarter'),
                        ...getBorderStyle('quartalzahl'),
                      }}
                    >
                      {t.quarterLabel}
                    </th>
                    <th
                      className="text-right px-3 py-1.5 border-r border-slate-200"
                      style={{
                        ...getStyle('cell:quartalzahl:th:total'),
                        ...getBorderStyle('quartalzahl'),
                      }}
                    >
                      {t.total}
                    </th>
                    {apartments.map((apt) => (
                      <th
                        key={apt.id}
                        className="text-right px-3 py-1.5 border-r last:border-r-0 border-slate-200"
                        style={{
                          ...getStyle(`cell:quartalzahl:th:${apt.id}`),
                          ...getBorderStyle('quartalzahl'),
                        }}
                      >
                        {apt.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[1, 2, 3, 4].map((q) => {
                    const qKey = `q${q}`;
                    const qMode = getQMode(qKey);
                    const qSign = qMode === 'nachzahlung' ? -1 : 1;
                    return (
                      <tr
                        key={q}
                        className="border-b border-slate-200"
                        style={{
                          ...getStyle(`row:quartalzahl:q${q}`),
                          ...getBorderStyle('quartalzahl'),
                        }}
                      >
                        <td
                          className="px-3 py-1.5 border-r border-slate-200"
                          style={{
                            ...getStyle(`cell:quartalzahl:q${q}:label`),
                            ...getBorderStyle('quartalzahl'),
                          }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span>
                              {q}. {t.quarterLabel} ({t.quarterMonths[q - 1]})
                            </span>
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                qMode === 'nachzahlung'
                                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              }`}
                            >
                              {qMode === 'nachzahlung'
                                ? t.settlementTitleNachzahlung
                                : t.settlementTitleGuthaben}
                            </span>
                          </div>
                        </td>
                        <td
                          className={`px-3 py-1.5 text-right font-mono-num border-r border-slate-200 ${
                            qSign > 0 ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                          style={{
                            ...getStyle(`cell:quartalzahl:q${q}:total`),
                            ...getBorderStyle('quartalzahl'),
                          }}
                        >
                          {formatSignedEur(qSign * quarterlyCalc.totalAmount)}
                        </td>
                        {apartments.map((apt) => (
                          <td
                            key={apt.id}
                            className={`px-3 py-1.5 text-right font-mono-num border-r last:border-r-0 border-slate-200 ${
                              qSign > 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                            style={{
                              ...getStyle(`cell:quartalzahl:q${q}:${apt.id}`),
                              ...getBorderStyle('quartalzahl'),
                            }}
                          >
                            {formatSignedEur(
                              qSign * (quarterlyCalc.apartmentTotals[apt.id] ?? 0)
                            )}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                  <tr
                    className="bg-slate-100 font-bold"
                    style={{
                      ...getStyle('row:quartalzahl:summary'),
                      ...getBorderStyle('quartalzahl'),
                    }}
                  >
                    <td
                      className="px-3 py-1.5 border-r border-slate-200"
                      style={{
                        ...getStyle('cell:quartalzahl:summary:label'),
                        ...getBorderStyle('quartalzahl'),
                      }}
                    >
                      {t.sumLabel}
                    </td>
                    <td
                      className={`px-3 py-1.5 text-right font-mono-num border-r border-slate-200 ${
                        qSignedSum > 0.004
                          ? 'text-emerald-700'
                          : qSignedSum < -0.004
                            ? 'text-rose-700'
                            : ''
                      }`}
                      style={{
                        ...getStyle('cell:quartalzahl:summary:total'),
                        ...getBorderStyle('quartalzahl'),
                      }}
                    >
                      {formatSignedEur(qSignedSum)}
                    </td>
                    {apartments.map((apt) => {
                      const val = qAptSignedSum(apt.id);
                      return (
                        <td
                          key={apt.id}
                          className={`px-3 py-1.5 text-right font-mono-num border-r last:border-r-0 border-slate-200 ${
                            val > 0.004
                              ? 'text-emerald-700'
                              : val < -0.004
                                ? 'text-rose-700'
                                : ''
                          }`}
                          style={{
                            ...getStyle(`cell:quartalzahl:summary:${apt.id}`),
                            ...getBorderStyle('quartalzahl'),
                          }}
                        >
                          {formatSignedEur(val)}
                        </td>
                      );
                    })}
                  </tr>
                </tbody>
              </table>
            </div>
          );
        })()}

        {selection.settlement &&
          renderPrintTable(
            'settlement',
            `${t.settlementTitleGuthaben} / ${t.settlementTitleNachzahlung} · ${t.yearLabel} ${selectedYear}`,
            settlementCalc,
            false,
            settlementPersonsMap,
            totalSettlementPersons
          )}

        {selection.steuererklaerung && (() => {
          const getQMode = (qKey: string): SettlementMode =>
            yearData.quarterlySettlementModes?.[qKey] ?? yearData.settlementMode;
          const qSignedTotal = (['q1', 'q2', 'q3', 'q4'] as const).reduce(
            (sum, qk) =>
              sum +
              (getQMode(qk) === 'nachzahlung'
                ? -quarterlyCalc.totalAmount
                : quarterlyCalc.totalAmount),
            0
          );
          const qAptSigned = (aptId: string) =>
            (['q1', 'q2', 'q3', 'q4'] as const).reduce(
              (sum, qk) =>
                sum +
                (getQMode(qk) === 'nachzahlung'
                  ? -(quarterlyCalc.apartmentTotals[aptId] ?? 0)
                  : quarterlyCalc.apartmentTotals[aptId] ?? 0),
              0
            );
          const monthlyAnnual = monthlyCalc.totalAmount * 12;
          const quarterlyAnnual = quarterlyCalc.totalAmount * 4;
          const settlementNet = settlementCalc.totalAmount;
          const grandOperatingCosts =
            monthlyAnnual + quarterlyAnnual - settlementNet;

          const hasOtherAbove =
            selection.monthly ||
            selection.providers ||
            selection.quarterly ||
            Boolean(selection.quarterlySettlement) ||
            selection.settlement;

          return (
            <div
              className={`${hasOtherAbove ? 'print-break-before' : ''} space-y-4 border border-slate-300 rounded-lg p-5 print-avoid-break`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2 border-b-2 border-slate-800 pb-3">
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-indigo-800">
                    {de
                      ? 'Steuerbescheinigung / Belegübersicht · § 35a EStG & Anlage V'
                      : 'Vergi Beyanı Özeti · § 35a EStG & Anlage V'}
                  </div>
                  <h2 className="text-base font-bold text-slate-900 mt-0.5">
                    {t.steuerPrintTitle}
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {building.address} · {building.city} · {t.yearLabel} {selectedYear}
                  </p>
                </div>
                <div className="text-right text-[11px] text-slate-600">
                  <div>
                    {de ? 'Erstellungsdatum' : 'Tarih'}:{' '}
                    {new Date().toLocaleDateString(de ? 'de-DE' : 'tr-TR')}
                  </div>
                  <div>
                    {de ? 'Gesamtfläche' : 'Toplam m²'}: {formatNumber(totalSqm)} m² ·{' '}
                    {totalPersons} {t.persons}
                  </div>
                </div>
              </div>

              {/* 1. Gesamtkosten Übersicht */}
              <div>
                <h3 className="text-xs font-bold text-slate-900 mb-1.5">
                  {de
                    ? '1. Zusammenfassung Nebenkosten & Guthaben / Nachzahlung'
                    : '1. Yan Giderler & Alacak / Ek Ödeme Özeti'}
                </h3>
                <table className="w-full text-xs border-collapse border border-slate-300">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-300">
                      <th className="text-left px-3 py-1.5 border-r border-slate-300">
                        {de ? 'Kategorie' : 'Kategori'}
                      </th>
                      <th className="text-right px-3 py-1.5 border-r border-slate-300 w-32">
                        {de ? 'Turnus' : 'Dönem'}
                      </th>
                      <th className="text-right px-3 py-1.5 w-36">
                        {de ? 'Jahresbetrag (EUR)' : 'Yıllık Tutar (EUR)'}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-slate-200">
                      <td className="px-3 py-1.5 border-r border-slate-200">
                        {t.monthlyTitle} ({formatEur(monthlyCalc.totalAmount)} × 12)
                      </td>
                      <td className="px-3 py-1.5 text-right text-slate-500 border-r border-slate-200">
                        {de ? 'Monatlich' : 'Aylık'}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono-num">
                        {formatEur(monthlyAnnual)}
                      </td>
                    </tr>
                    <tr className="border-b border-slate-200">
                      <td className="px-3 py-1.5 border-r border-slate-200">
                        {t.quarterlyTitle} ({formatEur(quarterlyCalc.totalAmount)} × 4)
                      </td>
                      <td className="px-3 py-1.5 text-right text-slate-500 border-r border-slate-200">
                        {de ? 'Quartal' : '3 Aylık'}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono-num">
                        {formatEur(quarterlyAnnual)}
                      </td>
                    </tr>
                    <tr className="border-b border-slate-200">
                      <td className="px-3 py-1.5 border-r border-slate-200">
                        {t.settlementTitleGuthaben} (+) / {t.settlementTitleNachzahlung} (−)
                      </td>
                      <td className="px-3 py-1.5 text-right text-slate-500 border-r border-slate-200">
                        {de ? 'Jahresabrechnung' : 'Yıllık'}
                      </td>
                      <td
                        className={`px-3 py-1.5 text-right font-mono-num font-semibold ${
                          settlementNet > 0.004
                            ? 'text-emerald-700'
                            : settlementNet < -0.004
                              ? 'text-rose-700'
                              : ''
                        }`}
                      >
                        {formatSignedEur(settlementNet)}
                      </td>
                    </tr>
                    <tr className="border-b border-slate-200">
                      <td className="px-3 py-1.5 border-r border-slate-200">
                        {t.quartalZahlTitle} (Q1–Q4)
                      </td>
                      <td className="px-3 py-1.5 text-right text-slate-500 border-r border-slate-200">
                        {de ? 'Quartal Netto' : 'Çeyrek Net'}
                      </td>
                      <td
                        className={`px-3 py-1.5 text-right font-mono-num font-semibold ${
                          qSignedTotal > 0.004
                            ? 'text-emerald-700'
                            : qSignedTotal < -0.004
                              ? 'text-rose-700'
                              : ''
                        }`}
                      >
                        {formatSignedEur(qSignedTotal)}
                      </td>
                    </tr>
                    <tr className="bg-slate-100 font-bold border-t-2 border-slate-400">
                      <td colSpan={2} className="px-3 py-2 border-r border-slate-300">
                        {de
                          ? 'Effektive Jahres-Gesamtkosten (nach Guthaben / Nachzahlung)'
                          : 'Efektif Yıllık Toplam Gider (Guthaben / Nachzahlung sonrası)'}
                      </td>
                      <td className="px-3 py-2 text-right font-mono-num">
                        {formatEur(grandOperatingCosts)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* 2. Einzelpositionen */}
              <div>
                <h3 className="text-xs font-bold text-slate-900 mb-1.5">
                  {de
                    ? '2. Einzelaufstellung der Nebenkosten & Abrechnungsposten'
                    : '2. Yan Gider & Mahsuplaşma Kalem Dökümü'}
                </h3>
                <table className="w-full text-[11px] border-collapse border border-slate-300">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-300">
                      <th className="text-left px-2.5 py-1 border-r border-slate-200">
                        {de ? 'Position' : 'Kalem'}
                      </th>
                      <th className="text-left px-2.5 py-1 border-r border-slate-200">
                        {de ? 'Art' : 'Tür'}
                      </th>
                      <th className="text-right px-2.5 py-1 border-r border-slate-200">
                        {de ? 'Einzelbetrag' : 'Birim Tutar'}
                      </th>
                      <th className="text-right px-2.5 py-1">
                        {de ? 'Jahreswert' : 'Yıllık Tutar'}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {yearData.monthlyItems.map((it) => (
                      <tr key={`st-m-${it.id}`} className="border-b border-slate-200">
                        <td className="px-2.5 py-1 border-r border-slate-200">
                          {localizeCostLabel(it.label, lang)}
                        </td>
                        <td className="px-2.5 py-1 border-r border-slate-200 text-slate-600">
                          {de ? 'Monatlich (×12)' : 'Aylık (×12)'}
                        </td>
                        <td className="px-2.5 py-1 text-right font-mono-num border-r border-slate-200">
                          {formatEur(it.amount)}
                        </td>
                        <td className="px-2.5 py-1 text-right font-mono-num">
                          {formatEur(it.amount * 12)}
                        </td>
                      </tr>
                    ))}
                    {yearData.quarterlyItems.map((it) => (
                      <tr key={`st-q-${it.id}`} className="border-b border-slate-200">
                        <td className="px-2.5 py-1 border-r border-slate-200">
                          {localizeCostLabel(it.label, lang)}
                        </td>
                        <td className="px-2.5 py-1 border-r border-slate-200 text-slate-600">
                          {de ? 'Quartal (×4)' : '3 Aylık (×4)'}
                        </td>
                        <td className="px-2.5 py-1 text-right font-mono-num border-r border-slate-200">
                          {formatEur(it.amount)}
                        </td>
                        <td className="px-2.5 py-1 text-right font-mono-num">
                          {formatEur(it.amount * 4)}
                        </td>
                      </tr>
                    ))}
                    {yearData.settlementItems.map((it) => {
                      const mode = it.settlementType || yearData.settlementMode;
                      const signed = mode === 'nachzahlung' ? -it.amount : it.amount;
                      return (
                        <tr key={`st-s-${it.id}`} className="border-b border-slate-200">
                          <td className="px-2.5 py-1 border-r border-slate-200">
                            {localizeCostLabel(it.label, lang)}
                          </td>
                          <td className="px-2.5 py-1 border-r border-slate-200 text-slate-600">
                            {mode === 'guthaben'
                              ? t.settlementTitleGuthaben
                              : t.settlementTitleNachzahlung}
                          </td>
                          <td className="px-2.5 py-1 text-right font-mono-num border-r border-slate-200">
                            {formatSignedEur(signed)}
                          </td>
                          <td
                            className={`px-2.5 py-1 text-right font-mono-num font-semibold ${
                              signed >= 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {formatSignedEur(signed)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* 3. Verteilung je Wohnung */}
              <div>
                <h3 className="text-xs font-bold text-slate-900 mb-1.5">
                  {de
                    ? '3. Kostenverteilung je Wohnung (für Steuererklärung)'
                    : '3. Daire Bazında Yıllık Dağılım'}
                </h3>
                <table className="w-full text-[11px] border-collapse border border-slate-300">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-300">
                      <th className="text-left px-2.5 py-1.5 border-r border-slate-200">
                        {t.apartment}
                      </th>
                      <th className="text-right px-2.5 py-1.5 border-r border-slate-200">
                        m² / {t.persons}
                      </th>
                      <th className="text-right px-2.5 py-1.5 border-r border-slate-200">
                        {de ? 'Monatl. ×12' : 'Aylık ×12'}
                      </th>
                      <th className="text-right px-2.5 py-1.5 border-r border-slate-200">
                        {de ? '3 Mon. ×4' : '3 Aylık ×4'}
                      </th>
                      <th className="text-right px-2.5 py-1.5 border-r border-slate-200">
                        {de ? 'Guth./Nachz.' : 'Alac./Ek'}
                      </th>
                      <th className="text-right px-2.5 py-1.5 border-r border-slate-200">
                        {de ? 'Q1–Q4 Netto' : 'Q1–Q4 Net'}
                      </th>
                      <th className="text-right px-2.5 py-1.5">
                        {de ? 'Effektiv/Jahr' : 'Net Yıllık'}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {apartments.map((apt) => {
                      const mYr = (monthlyCalc.apartmentTotals[apt.id] ?? 0) * 12;
                      const qYr = (quarterlyCalc.apartmentTotals[apt.id] ?? 0) * 4;
                      const sNet = settlementCalc.apartmentTotals[apt.id] ?? 0;
                      const qNet = qAptSigned(apt.id);
                      const eff = mYr + qYr - sNet;
                      return (
                        <tr key={`st-a-${apt.id}`} className="border-b border-slate-200">
                          <td className="px-2.5 py-1.5 font-semibold border-r border-slate-200">
                            {apt.name}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono-num text-slate-600 border-r border-slate-200">
                            {formatNumber(apt.sqm)} / {settlementPersonsMap[apt.id] ?? apt.persons}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono-num border-r border-slate-200">
                            {formatEur(mYr)}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono-num border-r border-slate-200">
                            {formatEur(qYr)}
                          </td>
                          <td
                            className={`px-2.5 py-1.5 text-right font-mono-num border-r border-slate-200 ${
                              sNet >= 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {formatSignedEur(sNet)}
                          </td>
                          <td
                            className={`px-2.5 py-1.5 text-right font-mono-num border-r border-slate-200 ${
                              qNet >= 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {formatSignedEur(qNet)}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono-num font-bold">
                            {formatEur(eff)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Signature & Tax Note */}
              <div className="pt-4 border-t border-slate-200 flex flex-wrap items-end justify-between gap-6 text-[11px] text-slate-600">
                <p className="max-w-md leading-relaxed">
                  {de
                    ? 'Hinweis: Diese Übersicht dient als Zusammenstellung für die Steuererklärung (Anlage V / § 35a EStG). Bitte bewahren Sie die Originalrechnungen und Zahlungsnachweise auf.'
                    : 'Not: Bu özet vergi beyanı (Steuererklärung · Anlage V / § 35a EStG) hazırlığı içindir. Orijinal faturaları ve ödeme dekontlarını saklayınız.'}
                </p>
                <div className="w-56 text-center pt-6 border-t border-slate-400">
                  {de
                    ? 'Ort, Datum · Unterschrift Verwalter'
                    : 'Yer, Tarih · Yönetici İmza'}
                </div>
              </div>
            </div>
          );
        })()}

        {selection.wasteMonthly && (
          <div className={hasNebenkosten ? 'print-break-before' : ''}>
            <div className="mb-2 text-xs font-bold text-slate-800">
              {t.monthlyView} · {building.address} ({selectedYear})
            </div>
            {renderPrintMonthGrid(selectedMonth, false)}
          </div>
        )}

        {selection.wasteYearly && (
          <div
            className={
              hasNebenkosten || selection.wasteMonthly
                ? 'print-break-before space-y-3'
                : 'space-y-3'
            }
          >
            <div className="text-sm font-bold text-slate-900">
              {t.wasteTitle} · {selectedYear}
            </div>
            <div className="grid grid-cols-2 gap-3">
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) =>
                renderPrintMonthGrid(m, true)
              )}
            </div>
          </div>
        )}

        {hasWaste && (
          <div className="flex flex-wrap gap-3 text-[10px] text-slate-700 pt-2 border-t border-slate-200">
            {(Object.keys(WASTE_TYPE_META) as WasteType[]).map((wt) => {
              const meta = WASTE_TYPE_META[wt];
              return (
                <span key={wt} className="inline-flex items-center gap-1">
                  <span
                    className="w-2.5 h-2.5 rounded-[2px] border inline-block"
                    style={{ backgroundColor: meta.bg, borderColor: meta.border }}
                  />
                  <span>{getWasteTypeLabel(wt, lang)}</span>
                </span>
              );
            })}
            <span className="inline-flex items-center gap-1 font-semibold">
              <span
                className="w-2.5 h-2.5 rounded-[2px] border inline-block"
                style={{ backgroundColor: snowColor, borderColor: snowColor }}
              />
              <span>{t.snowShort}</span>
            </span>
            <span className="inline-flex items-center gap-1 text-red-800 font-semibold">
              <span className="w-2.5 h-2.5 rounded-[2px] border border-red-300 bg-red-100 inline-block" />
              <span>{t.feiertagLegend}</span>
            </span>
            <span className="text-amber-800 font-semibold">
              {t.schulferienLegend}
            </span>
          </div>
        )}

        {selection.kasse && (() => {
          const asc = [...kasseEntries].sort((a, b) => {
            const cmp = a.date.localeCompare(b.date);
            if (cmp !== 0) return cmp;
            return a.id.localeCompare(b.id);
          });
          let running = 0;
          let inc = 0;
          let exp = 0;
          const rows = asc.map((entry) => {
            if (entry.type === 'in') {
              inc += entry.amount;
              running += entry.amount;
            } else {
              exp += entry.amount;
              running -= entry.amount;
            }
            return { ...entry, runningBalance: Math.round(running * 100) / 100 };
          });
          const balance = Math.round((inc - exp) * 100) / 100;

          return (
            <div
              className={
                hasNebenkosten || hasWaste
                  ? 'print-break-before border border-slate-300 rounded-lg overflow-hidden print-avoid-break'
                  : 'border border-slate-300 rounded-lg overflow-hidden print-avoid-break'
              }
            >
              <div className="px-4 py-2 bg-slate-100 border-b border-slate-300 flex items-center justify-between text-xs font-bold">
                <span>{t.kasseReportTitle}</span>
                <span>
                  {t.kasseBalance}:{' '}
                  <span
                    className={`font-mono-num ${
                      balance > 0.004
                        ? 'text-emerald-700'
                        : balance < -0.004
                          ? 'text-rose-700'
                          : 'text-slate-900'
                    }`}
                  >
                    {formatSignedEur(balance)}
                  </span>
                </span>
              </div>
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-300">
                    <th className="text-left px-3 py-1.5 border-r border-slate-200">
                      {t.kasseDateLabel}
                    </th>
                    <th className="text-left px-3 py-1.5 border-r border-slate-200">
                      {t.kasseNoteLabel}
                    </th>
                    <th className="text-right px-3 py-1.5 border-r border-slate-200">
                      {de ? 'Einnahme' : 'Giriş (+)'}
                    </th>
                    <th className="text-right px-3 py-1.5 border-r border-slate-200">
                      {de ? 'Ausgabe' : 'Çıkış (−)'}
                    </th>
                    <th className="text-right px-3 py-1.5">
                      {t.kasseRunningBalance}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-4 text-center text-slate-500">
                        {t.kasseNoEntries}
                      </td>
                    </tr>
                  ) : (
                    rows.map((entry) => (
                      <tr key={entry.id} className="border-b border-slate-200">
                        <td className="px-3 py-1.5 font-mono-num whitespace-nowrap border-r border-slate-200">
                          {entry.date.split('-').reverse().join('.')}
                        </td>
                        <td className="px-3 py-1.5 border-r border-slate-200">
                          {entry.note || '—'}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono-num text-emerald-700 border-r border-slate-200 whitespace-nowrap">
                          {entry.type === 'in' ? `+${formatEur(entry.amount)}` : ''}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono-num text-rose-700 border-r border-slate-200 whitespace-nowrap">
                          {entry.type === 'out' ? `−${formatEur(entry.amount)}` : ''}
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
                    <td colSpan={2} className="px-3 py-1.5 border-r border-slate-200">
                      {t.sumLabel}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono-num text-emerald-700 border-r border-slate-200 whitespace-nowrap">
                      +{formatEur(inc)}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono-num text-rose-700 border-r border-slate-200 whitespace-nowrap">
                      −{formatEur(exp)}
                    </td>
                    <td
                      className={`px-3 py-1.5 text-right font-mono-num whitespace-nowrap ${
                        balance > 0.004
                          ? 'text-emerald-700'
                          : balance < -0.004
                            ? 'text-rose-700'
                            : 'text-slate-900'
                      }`}
                    >
                      {formatSignedEur(balance)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          );
        })()}
      </div>
    </div>
  );
};
