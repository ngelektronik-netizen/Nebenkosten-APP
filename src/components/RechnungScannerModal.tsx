import React, { useRef, useState } from 'react';
import { Camera, Check, FileUp, Loader2, X } from 'lucide-react';
import type { AnalyzedInvoiceResult } from '../types/app';
import { guessImageMimeType, isSupportedImageFile } from '../lib/receipts';
import { CameraScannerModal } from './CameraScannerModal';

interface RechnungScannerModalProps {
  activeYear: number;
  onApply: (result: AnalyzedInvoiceResult, sourceFile?: File) => void;
  onClose: () => void;
}

export const RechnungScannerModal: React.FC<RechnungScannerModalProps> = ({
  activeYear,
  onApply,
  onClose,
}) => {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalyzedInvoiceResult | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setResult(null);
    const isImg = isSupportedImageFile(file);
    setSelectedFile(isImg ? file : null);
    setLoading(true);

    try {
      const reader = new FileReader();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Dosya okunamadı.'));
        reader.readAsDataURL(file);
      });

      if (isImg) {
        setPreviewUrl(dataUrl);
      } else {
        setPreviewUrl(null);
      }

      const base64Data = dataUrl.split(',')[1] || '';
      const mimeType =
        file.type && file.type.startsWith('image/')
          ? file.type
          : isImg
            ? guessImageMimeType(file.name)
            : file.type || 'image/jpeg';

      const resp = await fetch('/api/analyze-rechnung', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base64Data, mimeType }),
      });

      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Fatura analiz edilemedi.');
      }

      setResult({
        ...data,
        year: data.year || activeYear,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Fatura okuma sırasında hata oluştu.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4 no-print">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[90vh] overflow-y-auto p-6 space-y-5 shadow-xl">
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Fatura (Rechnung) Fotoğrafından Oku
            </h2>
            <p className="text-xs text-slate-500">
              Belkaw, TWB, Stadtwerke veya BAV faturanızı çekin ya da yükleyin.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => handleFileSelected(e.target.files?.[0])}
        />
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,application/pdf"
          className="hidden"
          onChange={(e) => handleFileSelected(e.target.files?.[0])}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setCameraOpen(true)}
            disabled={loading}
            className="flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50"
          >
            <Camera className="w-4 h-4" />
            Kamera ile Fotoğraf Çek
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={loading}
            className="flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium bg-white border border-slate-300 text-slate-800 rounded-lg hover:bg-slate-50 disabled:opacity-50"
          >
            <FileUp className="w-4 h-4" />
            Fotoğraf veya PDF Seç
          </button>
        </div>

        {loading && (
          <div className="flex items-center gap-3 p-4 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-700">
            <Loader2 className="w-4 h-4 animate-spin text-slate-900" />
            Fatura inceleniyor, tutarlar ve IBAN bilgileri okunuyor...
          </div>
        )}

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
            {error}
          </div>
        )}

        {previewUrl && (
          <div className="border border-slate-200 rounded-lg overflow-hidden max-h-48 bg-slate-50 flex items-center justify-center">
            <img
              src={previewUrl}
              alt="Yüklenen fatura önizlemesi"
              className="max-h-48 object-contain"
            />
          </div>
        )}

        {result && (
          <div className="space-y-4 border-t border-slate-200 pt-4">
            <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
              {result.summary}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <label className="space-y-1">
                <span className="text-xs font-medium text-slate-600">Hedef Tablo</span>
                <select
                  value={result.documentType}
                  onChange={(e) =>
                    setResult({
                      ...result,
                      documentType: e.target.value as AnalyzedInvoiceResult['documentType'],
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="monthly_abschlag">Aylık Nebenkosten (Abschlag)</option>
                  <option value="quarterly">3 Aylık Nebenkosten</option>
                  <option value="guthaben">Guthaben (İade)</option>
                  <option value="nachzahlung">Nachzahlung (Ek Ödeme)</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium text-slate-600">Kalem / Kategori</span>
                <select
                  value={result.category}
                  onChange={(e) =>
                    setResult({
                      ...result,
                      category: e.target.value as AnalyzedInvoiceResult['category'],
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="abwasser">Abwasser</option>
                  <option value="gas">Gas</option>
                  <option value="hauptwasser">Hauptwasser</option>
                  <option value="haushaltgebuehr">Haushaltgebühr</option>
                  <option value="papiertonne">Papiertonne 240 L</option>
                  <option value="restmuell120">Restmüll 120 L</option>
                  <option value="restmuell240">Restmüll 240 L</option>
                  <option value="other">Diğer (Yeni Kalem)</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium text-slate-600">Kalem Adı</span>
                <input
                  type="text"
                  value={result.label}
                  onChange={(e) => setResult({ ...result, label: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium text-slate-600">Tutar (EUR)</span>
                <input
                  type="number"
                  step="0.01"
                  value={result.amount}
                  onChange={(e) =>
                    setResult({ ...result, amount: parseFloat(e.target.value) || 0 })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono-num"
                />
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium text-slate-600">Sağlayıcı (Firma)</span>
                <input
                  type="text"
                  value={result.provider}
                  onChange={(e) => setResult({ ...result, provider: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium text-slate-600">Kundennummer</span>
                <input
                  type="text"
                  value={result.kundennummer}
                  onChange={(e) =>
                    setResult({ ...result, kundennummer: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono-num"
                />
              </label>

              <label className="space-y-1 sm:col-span-2">
                <span className="text-xs font-medium text-slate-600">IBAN</span>
                <input
                  type="text"
                  value={result.iban}
                  onChange={(e) => setResult({ ...result, iban: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono-num"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                İptal
              </button>
              <button
                type="button"
                onClick={() => onApply(result, selectedFile || undefined)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-emerald-600 text-white rounded-lg hover:bg-emerald-700"
              >
                <Check className="w-3.5 h-3.5" />
                Tabloya Uygula
              </button>
            </div>
          </div>
        )}
      </div>
      {cameraOpen && (
        <CameraScannerModal
          lang="tr"
          title="Fatura Tara / Kamera"
          defaultMode="document"
          onCapture={(file) => handleFileSelected(file)}
          onClose={() => setCameraOpen(false)}
        />
      )}
    </div>
  );
};
