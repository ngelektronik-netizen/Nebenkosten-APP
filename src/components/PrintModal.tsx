import React from 'react';
import { Camera, Printer, X } from 'lucide-react';
import type { PrintSelection } from '../types/app';
import { type Lang, useT } from '../lib/i18n';
import { MONTH_NAMES_DE, MONTH_NAMES_TR } from '../lib/nrwCalendar';

interface PrintModalProps {
  lang?: Lang;
  mode?: 'print' | 'screenshot';
  selection: PrintSelection;
  selectedYear: number;
  selectedMonth: number;
  onChange: (next: PrintSelection) => void;
  onExecutePrint: () => void;
  onExecuteScreenshot?: () => void;
  onClose: () => void;
}

export const PrintModal: React.FC<PrintModalProps> = ({
  lang = 'tr',
  mode = 'print',
  selection,
  selectedYear,
  selectedMonth,
  onChange,
  onExecutePrint,
  onExecuteScreenshot,
  onClose,
}) => {
  const toggle = (key: keyof PrintSelection) =>
    onChange({ ...selection, [key]: !selection[key] });

  const hasAny = Object.values(selection).some(Boolean);
  const de = lang === 'de';
  const t = useT(lang);
  const monthNames = de ? MONTH_NAMES_DE : MONTH_NAMES_TR;
  const isScreenshotMode = mode === 'screenshot';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4 no-print"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Fixed Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 shrink-0 bg-white">
          <div className="min-w-0 pr-2">
            <h2 className="text-base font-bold text-slate-900">
              {isScreenshotMode
                ? de
                  ? 'Bildschirmfoto speichern (PNG)'
                  : 'Ekran Görüntüsü Kaydet (PNG)'
                : de
                  ? 'Druckoptionen'
                  : 'Yazdırma Seçenekleri'}
            </h2>
            <p className="text-xs text-slate-500">
              {isScreenshotMode
                ? de
                  ? 'Wählen Sie die Bereiche, die als Bild gespeichert werden sollen.'
                  : 'Resim olarak kaydetmek istediğiniz bölümleri seçin.'
                : de
                  ? 'Wählen Sie die Bereiche zum gemeinsamen oder separaten Drucken.'
                  : 'Beraber veya ayrı ayrı yazdırmak istediğiniz bölümleri seçin.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.cancel}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto flex-1 min-h-0 px-5 py-4 space-y-4">
          {/* Quick presets */}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() =>
                onChange({
                  monthly: true,
                  providers: true,
                  quarterly: true,
                  quarterlySettlement: true,
                  settlement: true,
                  steuererklaerung: false,
                  wasteMonthly: false,
                  wasteYearly: false,
                  kasse: false,
                })
              }
              className="px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg"
            >
              {de ? 'Alle Nebenkosten' : 'Tüm Yan Giderler'}
            </button>
            <button
              type="button"
              onClick={() =>
                onChange({
                  monthly: false,
                  providers: false,
                  quarterly: false,
                  quarterlySettlement: false,
                  settlement: false,
                  steuererklaerung: true,
                  wasteMonthly: false,
                  wasteYearly: false,
                  kasse: false,
                })
              }
              className="px-2.5 py-1.5 text-xs font-semibold bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 text-indigo-900 rounded-lg"
            >
              {t.steuerBtn}
            </button>
            <button
              type="button"
              onClick={() =>
                onChange({
                  monthly: true,
                  providers: true,
                  quarterly: false,
                  quarterlySettlement: false,
                  settlement: false,
                  steuererklaerung: false,
                  wasteMonthly: false,
                  wasteYearly: false,
                  kasse: false,
                })
              }
              className="px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg"
            >
              {de ? 'Nur Monatlich' : 'Sadece Aylık'}
            </button>
            <button
              type="button"
              onClick={() =>
                onChange({
                  monthly: false,
                  providers: false,
                  quarterly: true,
                  quarterlySettlement: false,
                  settlement: false,
                  steuererklaerung: false,
                  wasteMonthly: false,
                  wasteYearly: false,
                  kasse: false,
                })
              }
              className="px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg"
            >
              {de ? 'Nur 3 Monate NK' : 'Sadece 3 Aylık NK'}
            </button>
            <button
              type="button"
              onClick={() =>
                onChange({
                  monthly: false,
                  providers: false,
                  quarterly: false,
                  quarterlySettlement: true,
                  settlement: false,
                  steuererklaerung: false,
                  wasteMonthly: false,
                  wasteYearly: false,
                  kasse: false,
                })
              }
              className="px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg"
            >
              {de ? '3 Monate Guth./Nachz.' : '3 Aylık Guth./Nachz.'}
            </button>
            <button
              type="button"
              onClick={() =>
                onChange({
                  monthly: false,
                  providers: false,
                  quarterly: false,
                  quarterlySettlement: false,
                  settlement: true,
                  steuererklaerung: false,
                  wasteMonthly: false,
                  wasteYearly: false,
                  kasse: false,
                })
              }
              className="px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg"
            >
              {de
                ? 'Guthaben / Nachzahlung'
                : `${t.settlementTitleGuthaben} / ${t.settlementTitleNachzahlung}`}
            </button>
            <button
              type="button"
              onClick={() =>
                onChange({
                  monthly: false,
                  providers: false,
                  quarterly: false,
                  quarterlySettlement: false,
                  settlement: false,
                  steuererklaerung: false,
                  wasteMonthly: true,
                  wasteYearly: true,
                  kasse: false,
                })
              }
              className="px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg"
            >
              {de ? 'Müllkalender' : 'Çöp Takvimi'}
            </button>
            <button
              type="button"
              onClick={() =>
                onChange({
                  monthly: false,
                  providers: false,
                  quarterly: false,
                  quarterlySettlement: false,
                  settlement: false,
                  steuererklaerung: false,
                  wasteMonthly: false,
                  wasteYearly: false,
                  kasse: true,
                })
              }
              className="px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg"
            >
              {de ? 'Nur Kassenbericht' : 'Sadece Kasa Raporu'}
            </button>
          </div>

          <div className="space-y-2 text-sm">
            <div className="text-xs font-semibold text-slate-500">
              {t.navNebenkosten} ({selectedYear})
            </div>
            <label className="flex items-center gap-3 p-2.5 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50">
              <input
                type="checkbox"
                checked={selection.monthly}
                onChange={() => toggle('monthly')}
                className="rounded border-slate-300 w-4 h-4 shrink-0"
              />
              <span>{t.monthlyTitle}</span>
            </label>
            <label className="flex items-center gap-3 p-2.5 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50">
              <input
                type="checkbox"
                checked={selection.providers}
                onChange={() => toggle('providers')}
                className="rounded border-slate-300 w-4 h-4 shrink-0"
              />
              <span>{t.providersTitle}</span>
            </label>
            <label className="flex items-center gap-3 p-2.5 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50">
              <input
                type="checkbox"
                checked={selection.quarterly}
                onChange={() => toggle('quarterly')}
                className="rounded border-slate-300 w-4 h-4 shrink-0"
              />
              <span>{t.quarterlyTitle}</span>
            </label>
            <label className="flex items-center gap-3 p-2.5 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50">
              <input
                type="checkbox"
                checked={Boolean(selection.quarterlySettlement)}
                onChange={() => toggle('quarterlySettlement')}
                className="rounded border-slate-300 w-4 h-4 shrink-0"
              />
              <span>{t.quartalZahlTitle}</span>
            </label>
            <label className="flex items-center gap-3 p-2.5 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50">
              <input
                type="checkbox"
                checked={selection.settlement}
                onChange={() => toggle('settlement')}
                className="rounded border-slate-300 w-4 h-4 shrink-0"
              />
              <span>
                {t.settlementTitleGuthaben} / {t.settlementTitleNachzahlung}
              </span>
            </label>
            <label className="flex items-center gap-3 p-2.5 border border-indigo-200 bg-indigo-50/40 rounded-lg cursor-pointer hover:bg-indigo-50">
              <input
                type="checkbox"
                checked={Boolean(selection.steuererklaerung)}
                onChange={() => toggle('steuererklaerung')}
                className="rounded border-indigo-300 w-4 h-4 shrink-0"
              />
              <span className="font-medium text-indigo-950">
                {t.steuerPrintTitle}
              </span>
            </label>

            <div className="text-xs font-semibold text-slate-500 pt-2">
              {t.wasteTitle} ({selectedYear})
            </div>
            <label className="flex items-center gap-3 p-2.5 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50">
              <input
                type="checkbox"
                checked={selection.wasteMonthly}
                onChange={() => toggle('wasteMonthly')}
                className="rounded border-slate-300 w-4 h-4 shrink-0"
              />
              <span>
                {t.monthlyView} ({monthNames[selectedMonth - 1]} {selectedYear})
              </span>
            </label>
            <label className="flex items-center gap-3 p-2.5 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50">
              <input
                type="checkbox"
                checked={selection.wasteYearly}
                onChange={() => toggle('wasteYearly')}
                className="rounded border-slate-300 w-4 h-4 shrink-0"
              />
              <span>
                {t.yearlyView} ({t.feiertagLegend} &amp; {t.schulferienLegend})
              </span>
            </label>

            <div className="text-xs font-semibold text-slate-500 pt-2">
              {t.navKasse}
            </div>
            <label className="flex items-center gap-3 p-2.5 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50">
              <input
                type="checkbox"
                checked={Boolean(selection.kasse)}
                onChange={() => toggle('kasse')}
                className="rounded border-slate-300 w-4 h-4 shrink-0"
              />
              <span>{t.kasseReportTitle}</span>
            </label>
          </div>
        </div>

        {/* Always-Visible Fixed Footer */}
        <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-200 bg-slate-50 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg"
          >
            {t.cancel}
          </button>
          {onExecuteScreenshot && (
            <button
              type="button"
              disabled={!hasAny}
              onClick={onExecuteScreenshot}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg disabled:opacity-40 transition-colors ${
                isScreenshotMode
                  ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                  : 'bg-white border border-slate-300 text-slate-800 hover:bg-slate-100'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              {isScreenshotMode
                ? de
                  ? 'Als Bild speichern (PNG)'
                  : 'Resim Olarak Kaydet (PNG)'
                : t.screenshotBtn}
            </button>
          )}
          <button
            type="button"
            disabled={!hasAny}
            onClick={onExecutePrint}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg disabled:opacity-40 transition-colors ${
              isScreenshotMode
                ? 'bg-white border border-slate-300 text-slate-800 hover:bg-slate-100'
                : 'bg-slate-900 text-white hover:bg-slate-800'
            }`}
          >
            <Printer className="w-3.5 h-3.5" />
            {de ? 'Vorschau & Drucken' : 'Önizle ve Yazdır'}
          </button>
        </div>
      </div>
    </div>
  );
};
