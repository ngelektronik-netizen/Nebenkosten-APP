import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  FileText,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import type { Lang } from '../lib/i18n';
import type { CaptureScanMode } from '../lib/receipts';
import { applyDocumentScannerPixels } from '../lib/presence';

interface CameraScannerModalProps {
  lang: Lang;
  title?: string;
  defaultMode?: CaptureScanMode;
  confirmLabel?: string;
  showFormatToggle?: boolean;
  onCapture: (file: File, scanMode: CaptureScanMode) => void | Promise<void>;
  onClose: () => void;
}

export const CameraScannerModal: React.FC<CameraScannerModalProps> = ({
  lang,
  title,
  defaultMode = 'document',
  confirmLabel,
  showFormatToggle = true,
  onCapture,
  onClose,
}) => {
  const de = lang === 'de';
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const [sourceStep, setSourceStep] = useState<'choose' | 'camera'>('choose');
  const [scanMode, setScanMode] = useState<CaptureScanMode>(defaultMode);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [starting, setStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [rawBlob, setRawBlob] = useState<Blob | null>(null);
  const [rawPreviewUrl, setRawPreviewUrl] = useState<string | null>(null);
  const [scannedPreviewUrl, setScannedPreviewUrl] = useState<string | null>(null);
  const [processingScan, setProcessingScan] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(
    async (facing: 'environment' | 'user') => {
      stopStream();
      setStarting(true);
      setCameraError(null);
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error(
            de
              ? 'Kamera-Zugriff wird von diesem Browser nicht unterstützt.'
              : 'Bu tarayıcı doğrudan kamera erişimini desteklemiyor.'
          );
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facing },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch (err) {
        const msg =
          err instanceof Error && err.name === 'NotAllowedError'
            ? de
              ? 'Kamera-Berechtigung wurde verweigert. Nutzen Sie die Geräte-Kamera oder Datei-Auswahl.'
              : 'Kamera izni reddedildi. Cihaz kamerasını veya dosya seçimini kullanabilirsiniz.'
            : de
              ? 'Keine Live-Kamera verfügbar. Sie können die Geräte-Kamera oder ein Foto öffnen.'
              : 'Canlı kamera bulunamadı. Cihaz kamerasını veya galeriyi açabilirsiniz.';
        setCameraError(msg);
      } finally {
        setStarting(false);
      }
    },
    [de, stopStream]
  );

  useEffect(() => {
    if (sourceStep === 'camera' && !rawPreviewUrl) {
      void startCamera(facingMode);
    } else {
      stopStream();
    }
    return () => {
      stopStream();
    };
  }, [sourceStep, facingMode, rawPreviewUrl, startCamera, stopStream]);

  useEffect(() => {
    return () => {
      if (rawPreviewUrl) URL.revokeObjectURL(rawPreviewUrl);
      if (scannedPreviewUrl) URL.revokeObjectURL(scannedPreviewUrl);
    };
  }, [rawPreviewUrl, scannedPreviewUrl]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const buildScannedPreview = useCallback(async (sourceUrl: string) => {
    setProcessingScan(true);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Image load failed'));
        img.src = sourceUrl;
      });
      const maxDim = 960;
      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      if (Math.max(w, h) > maxDim) {
        const s = maxDim / Math.max(w, h);
        w = Math.max(1, Math.round(w * s));
        h = Math.max(1, Math.round(h * s));
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const imageData = ctx.getImageData(0, 0, w, h);
      applyDocumentScannerPixels(imageData.data);
      ctx.putImageData(imageData, 0, 0);
      const blob = await new Promise<Blob | null>((res) =>
        canvas.toBlob(res, 'image/jpeg', 0.85)
      );
      if (blob) {
        const nextUrl = URL.createObjectURL(blob);
        setScannedPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return nextUrl;
        });
      }
    } catch {
      // ignore preview errors; fallback to raw preview
    } finally {
      setProcessingScan(false);
    }
  }, []);

  const handleCaptureBlob = useCallback(
    (blob: Blob) => {
      stopStream();
      const url = URL.createObjectURL(blob);
      setRawBlob(blob);
      setRawPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
      setScannedPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      if (showFormatToggle) {
        void buildScannedPreview(url);
      }
    },
    [buildScannedPreview, showFormatToggle, stopStream]
  );

  const handleShutter = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.92)
    );
    if (blob) {
      handleCaptureBlob(blob);
    }
  };

  const handleFileInput = (file: File | undefined) => {
    if (!file || !file.type.startsWith('image/')) return;
    handleCaptureBlob(file);
  };

  const handleRetake = () => {
    stopStream();
    setCameraError(null);
    setRawBlob(null);
    if (rawPreviewUrl) URL.revokeObjectURL(rawPreviewUrl);
    if (scannedPreviewUrl) URL.revokeObjectURL(scannedPreviewUrl);
    setRawPreviewUrl(null);
    setScannedPreviewUrl(null);
    setSourceStep('choose');
  };

  const handleBackToChooser = () => {
    stopStream();
    setCameraError(null);
    setStarting(false);
    setSourceStep('choose');
  };

  const handleConfirm = async () => {
    if (!rawBlob) return;
    setSubmitting(true);
    try {
      const effectiveMode: CaptureScanMode = showFormatToggle ? scanMode : 'photo';
      const fileName =
        effectiveMode === 'document'
          ? `scan_${Date.now()}.jpg`
          : `foto_${Date.now()}.jpg`;
      const file =
        rawBlob instanceof File
          ? rawBlob
          : new File([rawBlob], fileName, { type: rawBlob.type || 'image/jpeg' });
      await onCapture(file, effectiveMode);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const activePreview =
    showFormatToggle && scanMode === 'document' && scannedPreviewUrl
      ? scannedPreviewUrl
      : rawPreviewUrl;

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/85 flex items-center justify-center p-2 sm:p-4 no-print"
      onClick={onClose}
    >
      <input
        ref={nativeCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          handleFileInput(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          handleFileInput(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      <div
        className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[94dvh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 bg-slate-50 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Camera className="w-4 h-4 text-slate-900 shrink-0" />
            <h2 className="text-sm font-bold text-slate-900 truncate">
              {title || (de ? 'Kamera & Dokument-Scanner' : 'Kamera ve Belge Tarayıcı')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={de ? 'Schließen' : 'Kapat'}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 hover:text-slate-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Toggle: Dokument/Rechnung (Scanner -> PDF) vs Normal Foto (JPEG) */}
        {showFormatToggle && (
          <div className="px-4 py-2.5 bg-slate-100 border-b border-slate-200 flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setScanMode('document')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-bold border transition-colors ${
                scanMode === 'document'
                  ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span>
                {de ? 'Dokument / Rechnung (Scanner → PDF)' : 'Belge / Fatura (Tarayıcı → PDF)'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setScanMode('photo')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-bold border transition-colors ${
                scanMode === 'photo'
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5 shrink-0" />
              <span>
                {de ? 'Normal Foto (JPEG)' : 'Normal Fotoğraf (JPEG)'}
              </span>
            </button>
          </div>
        )}

        {/* Source Chooser / Live Viewfinder / Captured Preview */}
        <div
          className={`relative flex-1 flex items-center justify-center overflow-hidden ${
            sourceStep === 'choose' && !rawPreviewUrl
              ? 'bg-white min-h-[240px] sm:min-h-[260px]'
              : 'bg-slate-950 min-h-[260px] sm:min-h-[360px]'
          }`}
        >
          {rawPreviewUrl ? (
            <div className="relative w-full h-full flex items-center justify-center p-2">
              <img
                src={activePreview || rawPreviewUrl}
                alt="Preview"
                className="max-h-[58dvh] max-w-full object-contain rounded-lg shadow-lg bg-white"
              />
              {showFormatToggle && scanMode === 'document' && processingScan && (
                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-900/85 text-white text-[11px] font-semibold">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  {de ? 'Scanner-Filter wird angewendet...' : 'Tarayıcı filtresi uygulanıyor...'}
                </div>
              )}
              {showFormatToggle && (
                <span
                  className={`absolute top-3 left-3 px-2.5 py-1 rounded-full text-[10px] font-bold shadow ${
                    scanMode === 'document'
                      ? 'bg-red-600 text-white'
                      : 'bg-emerald-600 text-white'
                  }`}
                >
                  {scanMode === 'document' ? 'SCAN → PDF' : 'JPEG'}
                </span>
              )}
            </div>
          ) : sourceStep === 'choose' ? (
            <div className="w-full p-5 sm:p-7 space-y-4">
              <p className="text-center text-xs sm:text-sm font-medium text-slate-600">
                {de
                  ? 'Wie möchten Sie das Bild hinzufügen?'
                  : 'Resmi nasıl eklemek istersiniz?'}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-lg mx-auto">
                <button
                  type="button"
                  onClick={() => setSourceStep('camera')}
                  className="group flex flex-col items-center justify-center gap-2.5 p-6 rounded-2xl border-2 border-slate-200 bg-slate-50 hover:border-slate-900 hover:bg-slate-900 hover:text-white transition-all cursor-pointer"
                >
                  <span className="w-14 h-14 rounded-2xl bg-slate-900 text-white group-hover:bg-white group-hover:text-slate-900 flex items-center justify-center shadow-sm transition-colors">
                    <Camera className="w-7 h-7" />
                  </span>
                  <span className="text-sm sm:text-base font-bold">
                    {de ? 'Kamera' : 'Kamera'}
                  </span>
                  <span className="text-[11px] opacity-75 text-center">
                    {de
                      ? 'Foto direkt mit der Kamera aufnehmen'
                      : 'Kamerayla doğrudan fotoğraf çek'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  className="group flex flex-col items-center justify-center gap-2.5 p-6 rounded-2xl border-2 border-slate-200 bg-slate-50 hover:border-emerald-600 hover:bg-emerald-600 hover:text-white transition-all cursor-pointer"
                >
                  <span className="w-14 h-14 rounded-2xl bg-emerald-600 text-white group-hover:bg-white group-hover:text-emerald-700 flex items-center justify-center shadow-sm transition-colors">
                    <Upload className="w-7 h-7" />
                  </span>
                  <span className="text-sm sm:text-base font-bold">
                    {de ? 'Datei' : 'Dosya'}
                  </span>
                  <span className="text-[11px] opacity-75 text-center">
                    {de
                      ? 'Bild aus Ordner oder Galerie wählen'
                      : 'Klasörden veya galeriden resim seç'}
                  </span>
                </button>
              </div>
            </div>
          ) : cameraError ? (
            <div className="p-6 text-center max-w-sm space-y-4">
              <Camera className="w-10 h-10 text-slate-400 mx-auto" />
              <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                {cameraError}
              </p>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => nativeCameraInputRef.current?.click()}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-bold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700"
                >
                  <Camera className="w-4 h-4" />
                  {de ? 'Kamera öffnen' : 'Kamerayı Aç'}
                </button>
                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold bg-white text-slate-900 rounded-lg hover:bg-slate-100"
                >
                  <Upload className="w-4 h-4" />
                  {de ? 'Datei wählen' : 'Dosya Seç'}
                </button>
              </div>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className="w-full h-full max-h-[58dvh] object-contain"
              />
              {showFormatToggle && scanMode === 'document' && !starting && (
                <div className="pointer-events-none absolute inset-5 sm:inset-8 border-2 border-dashed border-white/70 rounded-xl shadow-[0_0_0_9999px_rgba(2,6,23,0.22)]">
                  <span className="absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap px-2 py-0.5 rounded bg-slate-900/75 text-white text-[10px] font-semibold">
                    {de ? 'Rechnung in den Rahmen legen' : 'Faturayı çerçeve içine hizalayın'}
                  </span>
                </div>
              )}
              {starting && (
                <div className="absolute inset-0 flex items-center justify-center bg-slate-950/80 text-white text-xs gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {de ? 'Kamera startet...' : 'Kamera açılıyor...'}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer Controls */}
        <div className="px-4 py-3 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          {rawPreviewUrl ? (
            <>
              <button
                type="button"
                disabled={submitting}
                onClick={handleRetake}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-slate-300 text-slate-800 rounded-lg hover:bg-slate-100 disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {de ? 'Neu wählen' : 'Tekrar Seç'}
              </button>
              <button
                type="button"
                disabled={submitting || (showFormatToggle && scanMode === 'document' && processingScan)}
                onClick={() => void handleConfirm()}
                className={`inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white rounded-lg disabled:opacity-50 ${
                  showFormatToggle && scanMode === 'document'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                {confirmLabel
                  ? confirmLabel
                  : scanMode === 'document'
                    ? de
                      ? 'Als PDF speichern'
                      : 'PDF Olarak Kaydet'
                    : de
                      ? 'Als JPEG speichern'
                      : 'JPEG Olarak Kaydet'}
              </button>
            </>
          ) : sourceStep === 'choose' ? (
            <div className="w-full flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg border border-slate-200"
              >
                {de ? 'Abbrechen' : 'İptal'}
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleBackToChooser}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-100"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{de ? 'Zurück' : 'Geri'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-100"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">
                    {de ? 'Datei' : 'Dosya'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-100"
                  title={de ? 'Kamera wechseln' : 'Kamerayı çevir'}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                disabled={starting || Boolean(cameraError)}
                onClick={() => void handleShutter()}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 disabled:opacity-40 shadow-md"
              >
                <Camera className="w-4 h-4" />
                {de ? 'Auslösen' : 'Fotoğraf Çek'}
              </button>

              <button
                type="button"
                onClick={onClose}
                className="px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                {de ? 'Abbrechen' : 'İptal'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
