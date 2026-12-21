import React, { useEffect, useState } from 'react';
import {
  Camera,
  Download,
  Loader2,
  Maximize2,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { Lang } from '../lib/i18n';
import type { ReceiptDoc } from '../types/app';
import { fetchReceiptPhoto, type CaptureScanMode } from '../lib/receipts';
import { CameraScannerModal } from './CameraScannerModal';

interface ReceiptViewerModalProps {
  lang: Lang;
  receiptId: string;
  title: string;
  isAdmin: boolean;
  onReplaceFile?: (file: File, scanMode?: CaptureScanMode) => Promise<void>;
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
  const [zoom, setZoom] = useState(1);
  const [cameraOpen, setCameraOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setZoom(1);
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
      if (e.key === 'Escape' && !cameraOpen) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, cameraOpen]);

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

  const handleReplace = async (file: File | undefined, scanMode?: CaptureScanMode) => {
    if (!file || !onReplaceFile) return;
    setBusy(true);
    setError(null);
    try {
      await onReplaceFile(file, scanMode);
      const updated = await fetchReceiptPhoto(receiptId);
      setReceipt(updated);
      setZoom(1);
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
      className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-2 sm:p-5 no-print"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-xl w-full max-w-4xl h-[92dvh] flex flex-col overflow-hidden shadow-2xl border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Fixed Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 bg-slate-50 shrink-0">
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500">
              {de ? 'Beleg / Rechnung' : 'Fatura / Fiş Fotoğrafı'}
            </div>
            <h3 className="text-sm font-bold text-slate-900 truncate">
              {title || receipt?.label || 'Rechnung'}
            </h3>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {receipt && (
              <div className="inline-flex items-center bg-white border border-slate-300 rounded-lg overflow-hidden">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))}
                  className="p-1.5 text-slate-700 hover:bg-slate-100"
                  title={de ? 'Verkleinern' : 'Küçült'}
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom(1)}
                  className="px-2 py-1 text-[11px] font-mono-num font-bold text-slate-800 border-x border-slate-200 hover:bg-slate-100"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(4, Math.round((z + 0.25) * 100) / 100))}
                  className="p-1.5 text-slate-700 hover:bg-slate-100"
                  title={de ? 'Vergrößern' : 'Büyüt'}
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => (z > 1.5 ? 1 : 2))}
                  className="p-1.5 text-slate-700 border-l border-slate-200 hover:bg-slate-100"
                  title={de ? 'Einpassen / 200%' : 'Sığdır / %200'}
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={de ? 'Schließen' : 'Kapat'}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 hover:text-slate-900 shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Zoomable Image Body */}
        <div className="flex-1 min-h-0 overflow-auto bg-slate-900/95 flex items-start justify-center p-3 sm:p-5">
          {loading ? (
            <div className="flex items-center gap-2 text-sm text-white/90 py-16">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span>{de ? 'Beleg wird geladen...' : 'Fotoğraf yükleniyor...'}</span>
            </div>
          ) : error ? (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-lg px-4 py-3 text-xs max-w-sm text-center my-auto">
              {error}
            </div>
          ) : receipt ? (
            <img
              src={receipt.imageDataUrl}
              alt={receipt.label || title}
              onClick={() => setZoom((z) => (z >= 2 ? 1 : z + 0.75))}
              style={{
                width: zoom === 1 ? 'auto' : `${zoom * 100}%`,
                maxWidth: zoom === 1 ? '100%' : 'none',
                maxHeight: zoom === 1 ? '100%' : 'none',
              }}
              className={`object-contain rounded-lg shadow-2xl bg-white transition-all duration-150 ${
                zoom >= 2 ? 'cursor-zoom-out' : 'cursor-zoom-in'
              }`}
            />
          ) : null}
        </div>

        {/* Fixed Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-slate-200 bg-white shrink-0">
          <div className="flex items-center gap-2">
            {isAdmin && onReplaceFile && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setCameraOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-800 rounded-lg hover:bg-slate-50 disabled:opacity-50"
              >
                <Camera className="w-3.5 h-3.5" />
                {de ? 'Neu aufnehmen' : 'Tekrar Çek'}
              </button>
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

      {cameraOpen && (
        <CameraScannerModal
          lang={lang}
          title={title || (de ? 'Beleg neu aufnehmen' : 'Belgeyi Tekrar Çek')}
          defaultMode="document"
          onCapture={async (file, scanMode) => {
            await handleReplace(file, scanMode);
          }}
          onClose={() => setCameraOpen(false)}
        />
      )}
    </div>
  );
};
