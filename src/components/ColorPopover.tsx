import React from 'react';
import {
  ArrowLeftRight,
  ArrowUpDown,
  Pipette,
  RotateCcw,
  Square,
  X,
} from 'lucide-react';
import type { CellStyleOverride } from '../types/app';
import type { Lang } from '../lib/i18n';

export type ColorScope = 'cell' | 'row' | 'col';

interface ColorPopoverProps {
  lang: Lang;
  targetLabel: string;
  currentStyle: CellStyleOverride;
  scope?: ColorScope;
  hasRowScope?: boolean;
  hasColScope?: boolean;
  onScopeChange?: (scope: ColorScope) => void;
  onChange: (next: CellStyleOverride) => void;
  onReset: () => void;
  onClose: () => void;
}

const FULL_SWATCHES = [
  '#ffffff',
  '#f8fafc',
  '#e2e8f0',
  '#94a3b8',
  '#475569',
  '#0f172a',
  '#fef2f2',
  '#fecaca',
  '#ef4444',
  '#b91c1c',
  '#fff7ed',
  '#fed7aa',
  '#f97316',
  '#c2410c',
  '#fefce8',
  '#fef08a',
  '#eab308',
  '#a16207',
  '#ecfdf5',
  '#bbf7d0',
  '#22c55e',
  '#14532d',
  '#eff6ff',
  '#bfdbfe',
  '#3b82f6',
  '#1e3a8a',
  '#f5f3ff',
  '#ddd6fe',
  '#8b5cf6',
  '#581c87',
  '#fdf2f8',
  '#fbcfe8',
  '#ec4899',
  '#831843',
];

export const ColorPopover: React.FC<ColorPopoverProps> = ({
  lang,
  targetLabel,
  currentStyle,
  scope = 'cell',
  hasRowScope = false,
  hasColScope = false,
  onScopeChange,
  onChange,
  onReset,
  onClose,
}) => {
  const isDe = lang === 'de';

  const renderChannel = (
    title: string,
    field: keyof CellStyleOverride,
    fallbackHex: string
  ) => {
    const val = currentStyle[field] || fallbackHex;
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-700">{title}</span>
          <div className="flex items-center gap-1.5">
            <label
              className="inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-md cursor-pointer"
              title={isDe ? 'Alle Farben wählen' : 'Tüm Renklerden Seç'}
            >
              <Pipette className="w-3 h-3 text-slate-700" />
              <span>{isDe ? 'Spektrum' : 'Tüm Renkler'}</span>
              <input
                type="color"
                value={/^#[0-9a-fA-F]{6}$/.test(val) ? val : fallbackHex}
                onChange={(e) => onChange({ ...currentStyle, [field]: e.target.value })}
                className="w-5 h-4 p-0 border-0 bg-transparent cursor-pointer"
              />
            </label>
            <input
              type="text"
              value={currentStyle[field] || ''}
              placeholder={fallbackHex}
              maxLength={7}
              onChange={(e) => {
                const v = e.target.value;
                onChange({ ...currentStyle, [field]: v || undefined });
              }}
              className="w-20 px-1.5 py-1 text-[11px] font-mono-num border border-slate-300 rounded bg-white text-slate-800"
            />
          </div>
        </div>
        <div className="grid grid-cols-12 gap-1">
          {FULL_SWATCHES.map((hex) => {
            const active = currentStyle[field]?.toLowerCase() === hex.toLowerCase();
            return (
              <button
                key={`${field}_${hex}`}
                type="button"
                title={hex}
                onClick={() => onChange({ ...currentStyle, [field]: hex })}
                className={`w-6 h-6 rounded border transition-transform hover:scale-110 ${
                  active
                    ? 'border-slate-900 ring-2 ring-slate-900/40'
                    : 'border-slate-300'
                }`}
                style={{ backgroundColor: hex }}
              />
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/35 flex items-center justify-center p-4 no-print"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-5 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <p className="text-xs text-slate-500">
              {isDe ? 'Farbanpassung (Alle Farben)' : 'Renk Özelleştirme (Tüm Renkler)'}
            </p>
            <h3 className="text-sm font-semibold text-slate-900 truncate max-w-[320px]">
              {targetLabel}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
            aria-label={isDe ? 'Schließen' : 'Kapat'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {(hasRowScope || hasColScope) && onScopeChange && (
          <div className="space-y-1.5 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
            <div className="text-[11px] font-semibold text-slate-600">
              {isDe ? 'Farb-Bereich wählen:' : 'Boyanacak Alanı Seçin:'}
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => onScopeChange('cell')}
                className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-semibold rounded-md border transition-colors ${
                  scope === 'cell'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                }`}
              >
                <Square className="w-3 h-3" />
                <span>{isDe ? 'Einzelzelle' : 'Tek Kare'}</span>
              </button>
              {hasRowScope && (
                <button
                  type="button"
                  onClick={() => onScopeChange('row')}
                  className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-semibold rounded-md border transition-colors ${
                    scope === 'row'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  <ArrowLeftRight className="w-3 h-3" />
                  <span>{isDe ? 'Ganze Zeile' : 'Yatay Sıra'}</span>
                </button>
              )}
              {hasColScope && (
                <button
                  type="button"
                  onClick={() => onScopeChange('col')}
                  className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-semibold rounded-md border transition-colors ${
                    scope === 'col'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  <ArrowUpDown className="w-3 h-3" />
                  <span>{isDe ? 'Ganze Spalte' : 'Dikey Sütun'}</span>
                </button>
              )}
            </div>
          </div>
        )}

        <div className="space-y-4">
          {renderChannel(
            isDe ? 'Hintergrundfarbe' : 'Arka Plan Rengi',
            'bg',
            '#ffffff'
          )}
          {renderChannel(
            isDe ? 'Textfarbe' : 'Yazı Rengi',
            'text',
            '#0f172a'
          )}
          {renderChannel(
            isDe ? 'Rahmen- / Linienfarbe' : 'Çizgi / Kenarlık Rengi',
            'border',
            '#cbd5e1'
          )}
        </div>

        <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {isDe ? 'Zurücksetzen' : 'Sıfırla'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800"
          >
            {isDe ? 'Fertig' : 'Tamam'}
          </button>
        </div>
      </div>
    </div>
  );
};
