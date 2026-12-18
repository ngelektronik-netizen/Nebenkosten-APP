import React, { useEffect, useRef, useState } from 'react';
import { Camera, Download, Loader2, Trash2, X } from 'lucide-react';
import type { Lang } from '../lib/i18n';
import type { ReceiptDoc } from '../types/app';
import { fetchReceiptPhoto } from '../lib/receipts';

interface ReceiptViewerModalProps {
  lang: Lang;
  receiptId: string;
  title: string;
  isAdmin: boolean;
  onReplaceFile?: (file: File) => Promise<void>;
  onDeleteReceipt?: () => Promise<void>;
  onClose: () => void;
}

export const ReceiptViewerModal: React.FC<ReceiptViewerModalProps> = ({
  lang,
  receiptId,
  title,
  isAdmin,
  onReplaceFile,
  onDeleteReceipt,
  onClose,
}) => {
  const de = lang === 'de';
  const [receipt, setReceipt] = useState<ReceiptDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchReceiptPhoto(receiptId)
      .then((doc) => {
        if (cancelled) return;
        if (!doc) {
          setError(
            de
              ? 'Beleg / Rechnung wurde nicht gefunden.'
              : 'Fatura fotoğrafı bulunamadı.'
          );
        } else {
          setReceipt(doc);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError(
            de
              ? 'Bild konnte nicht geladen werden.'
              : 'Fotoğraf yüklenirken hata oluştu.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [receiptId, de]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleDownload = () => {
    if (!receipt) return;
    const link = document.createElement('a');
    link.href = receipt.imageDataUrl;
    const safeName = (receipt.label || title || 'Rechnung')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 60);
    link.download = `${safeName}.jpg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleReplace = async (file: File | undefined) => {
    if (!file || !onReplaceFile) return;
    setBusy(true);
    setError(null);
    try {
      await onReplaceFile(file);
      const updated = await fetchReceiptPhoto(receiptId);
      setReceipt(updated);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : de
            ? 'Aktualisierung fehlgeschlagen.'
            : 'Fotoğraf güncellenemedi.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!onDeleteReceipt) return;
    setBusy(true);
    setError(null);
    try {
      await onDeleteReceipt();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : de
            ? 'Löschen fehlgeschlagen.'
            : 'Fotoğraf silinemedi.'
      );
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/75 flex items-center justify-center p-3 sm:p-6 no-print"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-xl w-full max-w-3xl max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Fixed Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 bg-slate-50 shrink-0">
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500">
              {de ? 'Beleg / Rechnung' : 'Fatura / Fiş Fotoğrafı'}
            </div>
            <h3 className="text-sm font-bold text-slate-900 truncate">
              {title || receipt?.label || 'Rechnung'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={de ? 'Schließen' : 'Kapat'}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 hover:text-slate-900 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Image Body */}
        <div className="flex-1 min-h-0 overflow-auto bg-slate-900/95 flex items-center justify-center p-3 sm:p-5">
          {loading ? (
            <div className="flex items-center gap-2 text-sm text-white/90 py-16">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span>{de ? 'Beleg wird geladen...' : 'Fotoğraf yükleniyor...'}</span>
            </div>
          ) : error ? (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-lg px-4 py-3 text-xs max-w-sm text-center">
              {error}
            </div>
          ) : receipt ? (
            <img
              src={receipt.imageDataUrl}
              alt={receipt.label || title}
              className="max-w-full max-h-[70dvh] object-contain rounded-lg shadow-lg bg-white"
            />
          ) : null}
        </div>

        {/* Fixed Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-slate-200 bg-white shrink-0">
          <div className="flex items-center gap-2">
            {isAdmin && onReplaceFile && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    handleReplace(f);
                  }}
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-800 rounded-lg hover:bg-slate-50 disabled:opacity-50"
                >
                  <Camera className="w-3.5 h-3.5" />
                  {de ? 'Neu aufnehmen' : 'Değiştir'}
                </button>
              </>
            )}
            {isAdmin && onDeleteReceipt && (
              <button
                type="button"
                disabled={busy}
                onClick={handleDelete}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-rose-200 text-rose-700 rounded-lg hover:bg-rose-50 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {de ? 'Löschen' : 'Sil'}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {receipt && (
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700"
              >
                <Download className="w-3.5 h-3.5" />
                {de ? 'Speichern' : 'İndir'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800"
            >
              {de ? 'Schließen' : 'Kapat'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
