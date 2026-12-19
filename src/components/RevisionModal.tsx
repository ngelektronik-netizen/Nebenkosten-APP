import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Clock,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type { RevisionPage, RevisionRecord } from '../types/app';
import type { Lang } from '../lib/i18n';

interface RevisionModalProps {
  lang: Lang;
  revisions: RevisionRecord[];
  loading: boolean;
  restoringId: string | null;
  savingManual: boolean;
  defaultFilter?: RevisionPage | 'all';
  onRefresh: () => void;
  onSaveManualSnapshot: () => Promise<void>;
  onRestore: (rev: RevisionRecord) => Promise<void>;
  onDelete: (rev: RevisionRecord) => Promise<void>;
  onClose: () => void;
}

export const RevisionModal: React.FC<RevisionModalProps> = ({
  lang,
  revisions,
  loading,
  restoringId,
  savingManual,
  defaultFilter = 'all',
  onRefresh,
  onSaveManualSnapshot,
  onRestore,
  onDelete,
  onClose,
}) => {
  const de = lang === 'de';
  const [filter, setFilter] = useState<RevisionPage | 'all'>(defaultFilter);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const pageLabel = (p: RevisionPage, targetKey: string): string => {
    switch (p) {
      case 'nebenkosten':
        return de ? `Nebenkosten ${targetKey}` : `Yan Giderler ${targetKey}`;
      case 'blanko':
        return de ? 'Blanko (Vorlage)' : 'Blanko (Şablon)';
      case 'waste':
        return de ? `Müll & Winter ${targetKey}` : `Çöp & Kış ${targetKey}`;
      case 'kasse':
        return de ? 'Kasse' : 'Kasa';
      case 'building':
        return de ? 'Gebäude / Farben' : 'Bina / Renkler';
      default:
        return p;
    }
  };

  const pageBadgeClass = (p: RevisionPage): string => {
    switch (p) {
      case 'nebenkosten':
        return 'bg-blue-50 text-blue-800 border-blue-200';
      case 'blanko':
        return 'bg-indigo-50 text-indigo-800 border-indigo-200';
      case 'waste':
        return 'bg-emerald-50 text-emerald-800 border-emerald-200';
      case 'kasse':
        return 'bg-amber-50 text-amber-800 border-amber-200';
      case 'building':
        return 'bg-slate-100 text-slate-800 border-slate-300';
      default:
        return 'bg-slate-100 text-slate-700 border-slate-200';
    }
  };

  const formatRevisionTimestamp = (rev: RevisionRecord) => {
    let dt: Date;
    if (rev.createdAt && typeof rev.createdAt.toDate === 'function') {
      dt = rev.createdAt.toDate();
    } else if (rev.createdAt && typeof rev.createdAt.seconds === 'number') {
      dt = new Date(rev.createdAt.seconds * 1000);
    } else {
      dt = new Date(rev.savedAtIso);
    }
    const locale = de ? 'de-DE' : 'tr-TR';
    if (Number.isNaN(dt.getTime())) {
      return { weekday: '', date: rev.savedAtIso, time: '' };
    }
    return {
      weekday: dt.toLocaleDateString(locale, { weekday: 'long' }),
      date: dt.toLocaleDateString(locale, {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }),
      time: dt.toLocaleTimeString(locale, {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    };
  };

  const filtered = useMemo(() => {
    if (filter === 'all') return revisions;
    return revisions.filter((r) => r.page === filter);
  }, [revisions, filter]);

  const filterTabs: Array<{ id: RevisionPage | 'all'; label: string }> = [
    { id: 'all', label: de ? 'Alle' : 'Tümü' },
    { id: 'nebenkosten', label: de ? 'Nebenkosten' : 'Yan Giderler' },
    { id: 'blanko', label: 'Blanko' },
    { id: 'waste', label: de ? 'Müll' : 'Çöp' },
    { id: 'kasse', label: de ? 'Kasse' : 'Kasa' },
    { id: 'building', label: de ? 'Gebäude' : 'Bina' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-2.5 sm:p-4 no-print"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-slate-50 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <History className="w-5 h-5 text-slate-800 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                {de ? 'Revisionsverlauf & Wiederherstellung' : 'Revizyon Geçmişi ve Geri Yükleme'}
              </h2>
              <p className="text-[11px] text-slate-500">
                {de
                  ? 'Datum, Uhrzeit, Wochentag, Bearbeiter und letzte Änderung jedes Speichervorgangs.'
                  : 'Her kaydın tarihi, saati, günü, kaydeden kişi ve son yapılan değişiklik.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={savingManual}
              onClick={onSaveManualSnapshot}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {savingManual ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">
                {de ? 'Aktuellen Stand sichern' : 'Şimdiki Hali Kaydet'}
              </span>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={onRefresh}
              title={de ? 'Aktualisieren' : 'Yenile'}
              className="p-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={de ? 'Schließen' : 'Kapat'}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 hover:text-slate-900"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Filter bar */}
        <div className="px-4 sm:px-5 py-2.5 border-b border-slate-200 bg-white flex flex-wrap gap-1.5 shrink-0">
          {filterTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors ${
                filter === tab.id
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
              }`}
            >
              {tab.label}
              {tab.id === 'all'
                ? ` (${revisions.length})`
                : ` (${revisions.filter((r) => r.page === tab.id).length})`}
            </button>
          ))}
        </div>

        {/* Scrollable List */}
        <div className="overflow-y-auto flex-1 min-h-0 p-3 sm:p-4 space-y-2.5 bg-slate-50/50">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{de ? 'Lade Revisionen...' : 'Revizyonlar yükleniyor...'}</span>
            </div>
          ) : filtered.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
              {de
                ? 'Noch keine Revisions-Einträge vorhanden. Bei jedem Speichern wird automatisch ein Snapshot angelegt.'
                : 'Henüz revizyon kaydı yok. Her kaydetme işleminde otomatik olarak bir sürüm kaydı oluşturulur.'}
            </div>
          ) : (
            filtered.map((rev) => {
              const ts = formatRevisionTimestamp(rev);
              const isRestoring = restoringId === rev.id;
              const isConfirmingRestore = confirmRestoreId === rev.id;
              const isConfirmingDelete = confirmDeleteId === rev.id;

              return (
                <div
                  key={rev.id}
                  className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs space-y-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-bold ${pageBadgeClass(
                            rev.page
                          )}`}
                        >
                          {pageLabel(rev.page, rev.targetKey)}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600">
                          <Calendar className="w-3 h-3 text-slate-400" />
                          {ts.weekday ? `${ts.weekday}, ` : ''}
                          {ts.date}
                        </span>
                        {ts.time && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-mono-num font-semibold text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded">
                            <Clock className="w-3 h-3 text-slate-500" />
                            {ts.time}
                          </span>
                        )}
                      </div>

                      <div className="text-xs sm:text-sm font-semibold text-slate-900 break-words">
                        {rev.summary}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                        <User className="w-3 h-3" />
                        <span className="font-medium text-slate-700">
                          {rev.authorName}
                        </span>
                        <span className="truncate">({rev.authorEmail})</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={Boolean(restoringId)}
                        onClick={() => {
                          setConfirmDeleteId(null);
                          setConfirmRestoreId(isConfirmingRestore ? null : rev.id);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100 disabled:opacity-50"
                      >
                        {isRestoring ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RotateCcw className="w-3.5 h-3.5" />
                        )}
                        {de ? 'Wiederherstellen' : 'Geri Yükle'}
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(restoringId)}
                        onClick={() => {
                          setConfirmRestoreId(null);
                          setConfirmDeleteId(isConfirmingDelete ? null : rev.id);
                        }}
                        className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-rose-600 hover:bg-rose-50 hover:border-rose-200"
                        title={de ? 'Eintrag löschen' : 'Kaydı Sil'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {isConfirmingRestore && (
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2 text-xs text-blue-950">
                      <span>
                        {de
                          ? 'Diesen Stand wirklich wiederherstellen? Der aktuelle Stand wird vorher automatisch als neue Revision gesichert.'
                          : 'Bu sürüm geri yüklensin mi? Mevcut hal önce otomatik olarak yeni revizyon olarak saklanır.'}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setConfirmRestoreId(null)}
                          className="px-2.5 py-1 rounded border border-slate-300 bg-white text-slate-700 font-medium"
                        >
                          {de ? 'Abbrechen' : 'İptal'}
                        </button>
                        <button
                          type="button"
                          disabled={isRestoring}
                          onClick={async () => {
                            await onRestore(rev);
                            setConfirmRestoreId(null);
                          }}
                          className="px-2.5 py-1 rounded bg-blue-700 text-white font-semibold hover:bg-blue-800 disabled:opacity-50"
                        >
                          {de ? 'Ja, wiederherstellen' : 'Evet, Geri Yükle'}
                        </button>
                      </div>
                    </div>
                  )}

                  {isConfirmingDelete && (
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 text-xs text-rose-950">
                      <span>
                        {de
                          ? 'Diesen Revisionseintrag endgültig löschen?'
                          : 'Bu revizyon kaydı kalıcı olarak silinsin mi?'}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2.5 py-1 rounded border border-slate-300 bg-white text-slate-700 font-medium"
                        >
                          {de ? 'Abbrechen' : 'İptal'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await onDelete(rev);
                            setConfirmDeleteId(null);
                          }}
                          className="px-2.5 py-1 rounded bg-rose-600 text-white font-semibold hover:bg-rose-700"
                        >
                          {de ? 'Löschen' : 'Sil'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-t border-slate-200 bg-white shrink-0">
          <span className="text-[11px] text-slate-500">
            {filtered.length} {de ? 'Einträge angezeigt' : 'kayıt gösteriliyor'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
          >
            {de ? 'Schließen' : 'Kapat'}
          </button>
        </div>
      </div>
    </div>
  );
};
