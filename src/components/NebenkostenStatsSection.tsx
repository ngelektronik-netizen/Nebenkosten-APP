import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Check,
  Save,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  ArchivDoc,
  BuildingConfig,
  ConsumptionMetrics,
  NebenkostenYearData,
} from '../types/app';
import type { Lang } from '../lib/i18n';
import {
  buildYearlyStatistics,
  deriveConsumptionFromMeterPhotos,
  type StatBasis,
  type StatUnit,
  type StatUtilityKey,
} from '../lib/nebenkostenStats';
import { formatEur, formatNumber } from '../lib/calculations';

interface NebenkostenStatsSectionProps {
  lang: Lang;
  isAdmin: boolean;
  building: BuildingConfig;
  currentYearData: NebenkostenYearData;
  allYearsData: NebenkostenYearData[];
  archivDocs: ArchivDoc[];
  selectedYear: number;
  onSaveConsumptionMetrics?: (metrics: ConsumptionMetrics) => Promise<void>;
}

const UTILITY_META: Record<
  StatUtilityKey,
  { de: string; tr: string; color: string; bg: string; unitHint: 'kwh' | 'm3' }
> = {
  gas: {
    de: 'Gas',
    tr: 'Doğalgaz',
    color: '#ea580c',
    bg: 'bg-orange-50 border-orange-200 text-orange-900',
    unitHint: 'kwh',
  },
  abwasser: {
    de: 'Abwasser',
    tr: 'Atık Su',
    color: '#2563eb',
    bg: 'bg-blue-50 border-blue-200 text-blue-900',
    unitHint: 'm3',
  },
  hauptwasser: {
    de: 'Hauptwasser',
    tr: 'Ana Su',
    color: '#0891b2',
    bg: 'bg-cyan-50 border-cyan-200 text-cyan-900',
    unitHint: 'm3',
  },
  strom: {
    de: 'Treppenhaus Strom',
    tr: 'Merdiven Elektriği',
    color: '#7c3aed',
    bg: 'bg-violet-50 border-violet-200 text-violet-900',
    unitHint: 'kwh',
  },
};

const ALL_UTILITIES: StatUtilityKey[] = ['gas', 'abwasser', 'hauptwasser', 'strom'];

export const NebenkostenStatsSection: React.FC<NebenkostenStatsSectionProps> = ({
  lang,
  isAdmin,
  building,
  currentYearData,
  allYearsData,
  archivDocs,
  selectedYear,
  onSaveConsumptionMetrics,
}) => {
  const de = lang === 'de';
  const [unit, setUnit] = useState<StatUnit>('eur');
  const [basis, setBasis] = useState<StatBasis>('total');
  const [selectedUtilities, setSelectedUtilities] = useState<StatUtilityKey[]>([
    'gas',
    'abwasser',
    'hauptwasser',
  ]);
  const [hoveredYear, setHoveredYear] = useState<number | null>(null);

  // Admin quick consumption input state (for kWh / m³)
  const [showMetricsEditor, setShowMetricsEditor] = useState(false);
  const [gasInput, setGasInput] = useState(
    currentYearData.consumptionMetrics?.gasKwh !== undefined
      ? String(currentYearData.consumptionMetrics.gasKwh)
      : ''
  );
  const [wasserInput, setWasserInput] = useState(
    currentYearData.consumptionMetrics?.wasserM3 !== undefined
      ? String(currentYearData.consumptionMetrics.wasserM3)
      : ''
  );
  const [abwasserInput, setAbwasserInput] = useState(
    currentYearData.consumptionMetrics?.abwasserM3 !== undefined
      ? String(currentYearData.consumptionMetrics.abwasserM3)
      : ''
  );
  const [stromInput, setStromInput] = useState(
    currentYearData.consumptionMetrics?.stromKwh !== undefined
      ? String(currentYearData.consumptionMetrics.stromKwh)
      : ''
  );
  const [savingMetrics, setSavingMetrics] = useState(false);
  const [savedMetricsOk, setSavedMetricsOk] = useState(false);

  // Merge currentYearData into allYearsData so live edits reflect immediately
  const mergedYearsData = useMemo(() => {
    const map = new Map<number, NebenkostenYearData>();
    allYearsData.forEach((yd) => {
      if (yd && yd.year >= 2020) map.set(yd.year, yd);
    });
    if (currentYearData && currentYearData.year >= 2020) {
      map.set(currentYearData.year, currentYearData);
    }
    return Array.from(map.values()).sort((a, b) => a.year - b.year);
  }, [allYearsData, currentYearData]);

  const activeUtilities = useMemo(() => {
    if (unit === 'kwh') {
      const kwhKeys = selectedUtilities.filter(
        (u) => u === 'gas' || u === 'strom'
      );
      return kwhKeys.length ? kwhKeys : (['gas'] as StatUtilityKey[]);
    }
    if (unit === 'm3') {
      const m3Keys = selectedUtilities.filter(
        (u) => u === 'hauptwasser' || u === 'abwasser'
      );
      return m3Keys.length ? m3Keys : (['hauptwasser', 'abwasser'] as StatUtilityKey[]);
    }
    return selectedUtilities;
  }, [selectedUtilities, unit]);

  const rows = useMemo(
    () =>
      buildYearlyStatistics({
        yearsData: mergedYearsData,
        apartments: building.apartments,
        archivDocs,
        unit,
        basis,
        activeUtilities,
      }),
    [mergedYearsData, building.apartments, archivDocs, unit, basis, activeUtilities]
  );

  const meterSuggestions = useMemo(
    () => deriveConsumptionFromMeterPhotos(archivDocs, selectedYear),
    [archivDocs, selectedYear]
  );

  const formatValue = (val: number | null): string => {
    if (val === null || !Number.isFinite(val)) return '—';
    if (unit === 'eur') return formatEur(val);
    if (unit === 'kwh') return `${formatNumber(val, 1)} kWh`;
    return `${formatNumber(val, 1)} m³`;
  };

  const formatDelta = (val: number | null, pct: number | null): string => {
    if (val === null || !Number.isFinite(val)) return '—';
    const sign = val > 0 ? '+' : '';
    const numStr =
      unit === 'eur'
        ? `${sign}${formatEur(val)}`
        : unit === 'kwh'
          ? `${sign}${formatNumber(val, 1)} kWh`
          : `${sign}${formatNumber(val, 1)} m³`;
    const pctStr = pct !== null ? ` (${sign}${pct}%)` : '';
    return `${numStr}${pctStr}`;
  };

  const toggleUtility = (u: StatUtilityKey) => {
    setSelectedUtilities((prev) => {
      if (prev.includes(u)) {
        const next = prev.filter((x) => x !== u);
        return next.length > 0 ? next : [u];
      }
      return [...prev, u];
    });
  };

  const handleOpenMetricsEditor = () => {
    const cm = currentYearData.consumptionMetrics || {};
    setGasInput(cm.gasKwh !== undefined ? String(cm.gasKwh) : '');
    setWasserInput(cm.wasserM3 !== undefined ? String(cm.wasserM3) : '');
    setAbwasserInput(cm.abwasserM3 !== undefined ? String(cm.abwasserM3) : '');
    setStromInput(cm.stromKwh !== undefined ? String(cm.stromKwh) : '');
    setShowMetricsEditor((v) => !v);
  };

  const handleApplyMeterSuggestions = () => {
    if (meterSuggestions.gasKwh !== undefined) setGasInput(String(meterSuggestions.gasKwh));
    if (meterSuggestions.wasserM3 !== undefined) setWasserInput(String(meterSuggestions.wasserM3));
    if (meterSuggestions.abwasserM3 !== undefined) setAbwasserInput(String(meterSuggestions.abwasserM3));
    if (meterSuggestions.stromKwh !== undefined) setStromInput(String(meterSuggestions.stromKwh));
  };

  const handleSaveMetrics = async () => {
    if (!onSaveConsumptionMetrics) return;
    setSavingMetrics(true);
    try {
      const parseOpt = (raw: string): number | undefined => {
        const trimmed = raw.trim();
        if (!trimmed) return undefined;
        const n = parseFloat(trimmed.replace(',', '.'));
        return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : undefined;
      };
      const next: ConsumptionMetrics = {};
      const g = parseOpt(gasInput);
      const w = parseOpt(wasserInput);
      const a = parseOpt(abwasserInput);
      const s = parseOpt(stromInput);
      if (g !== undefined) next.gasKwh = g;
      if (w !== undefined) next.wasserM3 = w;
      if (a !== undefined) next.abwasserM3 = a;
      if (s !== undefined) next.stromKwh = s;
      await onSaveConsumptionMetrics(next);
      setSavedMetricsOk(true);
      setTimeout(() => setSavedMetricsOk(false), 2500);
    } finally {
      setSavingMetrics(false);
    }
  };

  // Compute SVG zigzag line chart coordinates
  const chartW = 760;
  const chartH = 260;
  const padL = 62;
  const padR = 26;
  const padT = 22;
  const padB = 38;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const allValues = rows.flatMap((r) =>
    activeUtilities
      .map((u) => r.values[u])
      .filter((v): v is number => v !== null && Number.isFinite(v))
  );
  const maxVal = allValues.length > 0 ? Math.max(...allValues, 1) * 1.14 : 100;
  const hasAnyData = allValues.some((v) => v > 0);

  const getX = (idx: number): number => {
    if (rows.length <= 1) return padL + plotW / 2;
    return padL + (idx / (rows.length - 1)) * plotW;
  };
  const getY = (val: number): number => padT + plotH - (Math.max(val, 0) / maxVal) * plotH;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => maxVal * t);

  const hoveredRow =
    hoveredYear !== null
      ? rows.find((r) => r.year === hoveredYear) ?? null
      : rows[rows.length - 1] ?? null;

  const basisLabel = (() => {
    if (basis === 'total') return de ? 'Gesamt' : 'Toplam';
    if (basis === 'per_unit') return de ? 'Pro Wohnung' : 'Daire başı';
    if (basis === 'per_person') return de ? 'Pro Person' : 'Kişi başı';
    if (basis === 'per_sqm') return de ? 'Pro m²' : 'm² başı';
    const apt = building.apartments.find((a) => `apt:${a.id}` === basis);
    return apt ? apt.name : '';
  })();

  const hasSuggestions =
    meterSuggestions.gasKwh !== undefined ||
    meterSuggestions.wasserM3 !== undefined ||
    meterSuggestions.stromKwh !== undefined;

  return (
    <section
      aria-label={de ? 'Verbrauchs- & Kostenstatistik' : 'Tüketim ve Maliyet İstatistiği'}
      className="bg-white border border-slate-200 rounded-xl overflow-hidden no-print"
    >
      {/* Header */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
            <BarChart3 className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              {de ? 'Statistik (Jahresvergleich)' : 'İstatistik (Yıllar Arası Karşılaştırma)'}
            </h2>
            <p className="text-xs text-slate-500">
              {de
                ? 'Gas, Abwasser & Hauptwasser als Zickzack-Verlauf über alle Jahre'
                : 'Doğalgaz, atık su ve ana su değerlerinin yıllara göre zikzak grafiği ve farkları'}
            </p>
          </div>
        </div>

        {/* Dropdown Filter Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs">
            <span className="text-slate-500 font-semibold hidden sm:inline">
              {de ? 'Einheit:' : 'Birim:'}
            </span>
            <select
              value={unit}
              onChange={(e) => setUnit(e.target.value as StatUnit)}
              aria-label={de ? 'Statistik-Einheit wählen' : 'İstatistik birimi seç'}
              className="px-2.5 py-1.5 text-xs font-bold rounded-lg border border-slate-300 bg-white text-slate-900"
            >
              <option value="eur">€ ({de ? 'Euro / Jahr' : 'Euro / Yıl'})</option>
              <option value="kwh">kWh ({de ? 'Gas & Strom' : 'Gaz & Elektrik'})</option>
              <option value="m3">m³ ({de ? 'Wasser & Abwasser' : 'Su & Atık Su'})</option>
            </select>
          </label>

          <label className="inline-flex items-center gap-1.5 text-xs">
            <span className="text-slate-500 font-semibold hidden sm:inline">
              {de ? 'Filter:' : 'Filtre:'}
            </span>
            <select
              value={basis}
              onChange={(e) => setBasis(e.target.value as StatBasis)}
              aria-label={de ? 'Verteilungsfilter wählen' : 'Dağıtım filtresi seç'}
              className="px-2.5 py-1.5 text-xs font-bold rounded-lg border border-slate-300 bg-white text-slate-900"
            >
              <option value="total">{de ? 'Gesamt (Haus)' : 'Toplam (Bina)'}</option>
              <option value="per_unit">{de ? 'Pro Wohnung' : 'Daire başı'}</option>
              <option value="per_person">{de ? 'Pro Person' : 'Kişi başı'}</option>
              <option value="per_sqm">{de ? 'Pro m²' : 'm² başı'}</option>
              {building.apartments.map((apt) => (
                <option key={apt.id} value={`apt:${apt.id}`}>
                  {de ? `Wohnung: ${apt.name}` : `Daire: ${apt.name}`}
                </option>
              ))}
            </select>
          </label>

          {isAdmin && onSaveConsumptionMetrics && (
            <button
              type="button"
              onClick={handleOpenMetricsEditor}
              className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
            >
              {de ? `kWh / m³ (${selectedYear})` : `kWh / m³ Gir (${selectedYear})`}
            </button>
          )}
        </div>
      </div>

      {/* Admin Annual Consumption Input Strip */}
      {isAdmin && showMetricsEditor && onSaveConsumptionMetrics && (
        <div className="px-4 sm:px-5 py-3 bg-amber-50/60 border-b border-amber-200 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-amber-950">
              {de
                ? `Jahresverbrauch für ${selectedYear} (für kWh / m³ Statistik)`
                : `${selectedYear} Yıllık Tüketim Değerleri (kWh / m³ istatistiği için)`}
            </span>
            {hasSuggestions && (
              <button
                type="button"
                onClick={handleApplyMeterSuggestions}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-amber-900 font-semibold hover:bg-amber-100"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {de ? 'Aus Zählerfotos übernehmen' : 'Sayaç fotoğraflarından hesapla'}
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end">
            <label className="space-y-1 text-xs">
              <span className="text-slate-700 font-medium">Gas (kWh)</span>
              <input
                type="number"
                step="0.1"
                min={0}
                value={gasInput}
                onChange={(e) => setGasInput(e.target.value)}
                placeholder="z.B. 18500"
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-mono-num"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-slate-700 font-medium">Wasser (m³)</span>
              <input
                type="number"
                step="0.1"
                min={0}
                value={wasserInput}
                onChange={(e) => setWasserInput(e.target.value)}
                placeholder="z.B. 145"
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-mono-num"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-slate-700 font-medium">Abwasser (m³)</span>
              <input
                type="number"
                step="0.1"
                min={0}
                value={abwasserInput}
                onChange={(e) => setAbwasserInput(e.target.value)}
                placeholder="= Wasser"
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-mono-num"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-slate-700 font-medium">Strom (kWh)</span>
              <input
                type="number"
                step="0.1"
                min={0}
                value={stromInput}
                onChange={(e) => setStromInput(e.target.value)}
                placeholder="z.B. 320"
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-mono-num"
              />
            </label>
            <button
              type="button"
              disabled={savingMetrics}
              onClick={() => void handleSaveMetrics()}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 h-[34px]"
            >
              {savedMetricsOk ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              {savedMetricsOk ? (de ? 'Gespeichert' : 'Kaydedildi') : de ? 'Speichern' : 'Kaydet'}
            </button>
          </div>
        </div>
      )}

      {/* Utility Toggle Row */}
      <div className="px-4 sm:px-5 pt-3.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {ALL_UTILITIES.map((u) => {
            const meta = UTILITY_META[u];
            const disabledForUnit =
              (unit === 'kwh' && meta.unitHint !== 'kwh') ||
              (unit === 'm3' && meta.unitHint !== 'm3');
            const active = activeUtilities.includes(u) && !disabledForUnit;
            return (
              <button
                key={u}
                type="button"
                disabled={disabledForUnit}
                onClick={() => toggleUtility(u)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold transition-all ${
                  disabledForUnit
                    ? 'opacity-35 bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed'
                    : active
                      ? `${meta.bg} ring-1 ring-slate-900/10`
                      : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: active ? meta.color : '#cbd5e1' }}
                />
                {de ? meta.de : meta.tr}
              </button>
            );
          })}
        </div>

        <span className="text-[11px] font-semibold text-slate-500">
          {basisLabel} · {unit === 'eur' ? '€' : unit === 'kwh' ? 'kWh' : 'm³'}
        </span>
      </div>

      {/* Interactive Zigzag SVG Line Chart */}
      <div className="p-4 sm:p-5 space-y-4">
        {!hasAnyData ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-600 space-y-1.5">
            <p className="font-semibold text-slate-800">
              {unit === 'eur'
                ? de
                  ? 'Noch keine Gas-/Wasser-Einträge für die Statistik vorhanden.'
                  : 'İstatistik için henüz doğalgaz/su kaydı bulunamadı.'
                : de
                  ? `Noch keine ${unit === 'kwh' ? 'kWh' : 'm³'}-Verbrauchsdaten vorhanden.`
                  : `Henüz ${unit === 'kwh' ? 'kWh' : 'm³'} tüketim verisi girilmedi.`}
            </p>
            <p>
              {de
                ? 'Erfassen Sie Zählerfotos im Archiv (mit Zählerstand) oder klicken Sie oben auf „kWh / m³“, um Jahreswerte einzutragen.'
                : 'Arşiv bölümünden sayaç fotoğrafı + değer ekleyin veya yukarıdan "kWh / m³ Gir" ile yıllık tüketimleri kaydedin.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="w-full min-w-[340px] max-h-[290px] select-none"
                role="img"
                aria-label={de ? 'Zickzack-Diagramm Jahresvergleich' : 'Yıllar arası zikzak grafik'}
              >
                {/* Horizontal gridlines & Y labels */}
                {yTicks.map((tickVal, idx) => {
                  const y = getY(tickVal);
                  return (
                    <g key={idx}>
                      <line
                        x1={padL}
                        y1={y}
                        x2={chartW - padR}
                        y2={y}
                        stroke="#e2e8f0"
                        strokeDasharray={idx === 0 ? undefined : '4 4'}
                        strokeWidth={1}
                      />
                      <text
                        x={padL - 8}
                        y={y + 3.5}
                        textAnchor="end"
                        fill="#64748b"
                        fontSize={10}
                        fontFamily="ui-monospace, monospace"
                      >
                        {tickVal >= 1000
                          ? `${(tickVal / 1000).toFixed(1)}k`
                          : Math.round(tickVal * 10) / 10}
                      </text>
                    </g>
                  );
                })}

                {/* Hover vertical highlight column */}
                {rows.map((r, idx) => {
                  const x = getX(idx);
                  const isActive = hoveredRow?.year === r.year;
                  return (
                    <g key={r.year}>
                      {isActive && (
                        <line
                          x1={x}
                          y1={padT}
                          x2={x}
                          y2={padT + plotH}
                          stroke="#94a3b8"
                          strokeWidth={1}
                          strokeDasharray="3 3"
                        />
                      )}
                      <text
                        x={x}
                        y={chartH - 12}
                        textAnchor="middle"
                        fill={isActive ? '#0f172a' : '#475569'}
                        fontWeight={isActive ? 'bold' : 'normal'}
                        fontSize={12}
                      >
                        {r.year}
                      </text>
                      {/* Invisible hit target for hover/tap */}
                      <rect
                        x={x - Math.max(plotW / Math.max(rows.length, 1) / 2, 24)}
                        y={padT}
                        width={Math.max(plotW / Math.max(rows.length, 1), 48)}
                        height={plotH + 28}
                        fill="transparent"
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredYear(r.year)}
                        onClick={() => setHoveredYear(r.year)}
                      />
                    </g>
                  );
                })}

                {/* Zigzag Polylines per active utility */}
                {activeUtilities.map((u) => {
                  const meta = UTILITY_META[u];
                  const points = rows
                    .map((r, idx) => {
                      const v = r.values[u];
                      if (v === null || !Number.isFinite(v)) return null;
                      return { x: getX(idx), y: getY(v), val: v, year: r.year };
                    })
                    .filter((p): p is { x: number; y: number; val: number; year: number } => p !== null);

                  if (points.length === 0) return null;
                  const polyStr = points.map((p) => `${p.x},${p.y}`).join(' ');

                  return (
                    <g key={u}>
                      {points.length > 1 && (
                        <polyline
                          fill="none"
                          stroke={meta.color}
                          strokeWidth={2.75}
                          strokeLinejoin="round"
                          strokeLinecap="round"
                          points={polyStr}
                        />
                      )}
                      {points.map((p) => {
                        const isActive = hoveredRow?.year === p.year;
                        return (
                          <g key={p.year}>
                            <circle
                              cx={p.x}
                              cy={p.y}
                              r={isActive ? 6 : 4.2}
                              fill="#ffffff"
                              stroke={meta.color}
                              strokeWidth={2.5}
                            />
                            {isActive && (
                              <text
                                x={p.x}
                                y={Math.max(p.y - 10, 12)}
                                textAnchor="middle"
                                fill={meta.color}
                                fontSize={10}
                                fontWeight="bold"
                                fontFamily="ui-monospace, monospace"
                              >
                                {unit === 'eur'
                                  ? `${Math.round(p.val)}€`
                                  : Math.round(p.val * 10) / 10}
                              </text>
                            )}
                          </g>
                        );
                      })}
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Active / Hovered Year Summary Strip */}
            {hoveredRow && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
                <span className="font-bold text-slate-900 font-mono-num">
                  {hoveredRow.year} ({basisLabel})
                </span>
                {activeUtilities.map((u) => {
                  const meta = UTILITY_META[u];
                  const val = hoveredRow.values[u];
                  const d = hoveredRow.deltas[u];
                  const pct = hoveredRow.deltaPcts[u];
                  return (
                    <div key={u} className="inline-flex items-center gap-1.5">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: meta.color }}
                      />
                      <span className="text-slate-600">{de ? meta.de : meta.tr}:</span>
                      <span className="font-bold font-mono-num text-slate-900">
                        {formatValue(val)}
                      </span>
                      {d !== null && (
                        <span
                          className={`inline-flex items-center gap-0.5 text-[11px] font-semibold font-mono-num ${
                            d > 0
                              ? 'text-rose-700'
                              : d < 0
                                ? 'text-emerald-700'
                                : 'text-slate-500'
                          }`}
                        >
                          {d > 0 ? (
                            <TrendingUp className="w-3 h-3" />
                          ) : d < 0 ? (
                            <TrendingDown className="w-3 h-3" />
                          ) : null}
                          {formatDelta(d, pct)}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Year-over-Year Comparison Table */}
        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-700">
                <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">
                  {de ? 'Jahr' : 'Yıl'}
                </th>
                {activeUtilities.map((u) => (
                  <th
                    key={u}
                    className="px-3 py-2.5 text-right font-bold whitespace-nowrap"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: UTILITY_META[u].color }}
                      />
                      {de ? UTILITY_META[u].de : UTILITY_META[u].tr}
                    </span>
                  </th>
                ))}
                <th className="px-3 py-2.5 text-right font-bold whitespace-nowrap">
                  {de ? 'Summe' : 'Toplam'}
                </th>
                <th className="px-3 py-2.5 text-right font-bold whitespace-nowrap">
                  {de ? 'Δ Vorjahr' : 'Önceki Yıl Farkı'}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.year}
                  onMouseEnter={() => setHoveredYear(r.year)}
                  className={`border-b last:border-b-0 border-slate-100 transition-colors ${
                    hoveredRow?.year === r.year ? 'bg-slate-50' : 'bg-white'
                  }`}
                >
                  <td className="px-3 py-2 font-bold font-mono-num text-slate-900">
                    {r.year}
                  </td>
                  {activeUtilities.map((u) => (
                    <td
                      key={u}
                      className="px-3 py-2 text-right font-mono-num text-slate-800 whitespace-nowrap"
                    >
                      <div>{formatValue(r.values[u])}</div>
                      {r.deltas[u] !== null && (
                        <div
                          className={`text-[10px] font-semibold ${
                            (r.deltas[u] as number) > 0
                              ? 'text-rose-700'
                              : (r.deltas[u] as number) < 0
                                ? 'text-emerald-700'
                                : 'text-slate-400'
                          }`}
                        >
                          {formatDelta(r.deltas[u], r.deltaPcts[u])}
                        </div>
                      )}
                    </td>
                  ))}
                  <td className="px-3 py-2 text-right font-bold font-mono-num text-slate-900 whitespace-nowrap">
                    {formatValue(r.totalSelected)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono-num whitespace-nowrap">
                    {r.totalDelta === null ? (
                      <span className="text-slate-400">—</span>
                    ) : (
                      <span
                        className={`font-semibold ${
                          r.totalDelta > 0
                            ? 'text-rose-700'
                            : r.totalDelta < 0
                              ? 'text-emerald-700'
                              : 'text-slate-500'
                        }`}
                      >
                        {formatDelta(r.totalDelta, r.totalDeltaPct)}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};
