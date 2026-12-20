import React, { useState } from 'react';
import { Download, Share, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import type { Lang } from '../lib/i18n';

interface PWAInstallButtonProps {
  lang: Lang;
  variant?: 'header' | 'card';
  customStyle?: React.CSSProperties;
  onPaletteClick?: () => boolean;
  paletteHighlight?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  lang,
  variant = 'header',
  customStyle,
  onPaletteClick,
  paletteHighlight = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const de = lang === 'de';

  // Hide completely when already running as an installed standalone PWA
  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    if (variant === 'card') {
      return (
        <button
          type="button"
          onClick={install}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors"
        >
          <Download className="w-4 h-4 shrink-0" />
          {de ? 'Als Android-App installieren' : 'Android Uygulaması Olarak Yükle'}
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={() => {
          if (onPaletteClick?.()) return;
          void install();
        }}
        style={customStyle}
        title={de ? 'App auf Smartphone installieren' : 'Uygulamayı telefona yükle'}
        aria-label={de ? 'App installieren' : 'Uygulamayı yükle'}
        className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 sm:py-1.5 text-[11px] sm:text-xs font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors whitespace-nowrap shrink-0 border border-transparent ${
          paletteHighlight ? 'ring-1 ring-dashed ring-amber-500' : ''
        }`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden sm:inline">
          {de ? 'Installieren' : 'Yükle'}
        </span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => {
            if (variant === 'header' && onPaletteClick?.()) return;
            setShowIOSGuide(true);
          }}
          style={variant === 'header' ? customStyle : undefined}
          title={de ? 'Auf iPhone/iPad installieren' : 'iPhone/iPad’e yükle'}
          aria-label={de ? 'App installieren' : 'Uygulamayı yükle'}
          className={
            variant === 'card'
              ? 'w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors'
              : `inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 sm:py-1.5 text-[11px] sm:text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-300 rounded-lg hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0 ${
                  paletteHighlight ? 'ring-1 ring-dashed ring-amber-500' : ''
                }`
          }
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span className={variant === 'card' ? '' : 'hidden sm:inline'}>
            {de ? 'Installieren' : 'Yükle'}
          </span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4">
            <div className="w-full max-w-sm rounded-xl bg-white border border-slate-200 p-5 shadow-xl space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  {de ? 'Nebenkosten_App installieren' : 'Nebenkosten_App Yükle'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label={de ? 'Schließen' : 'Kapat'}
                  className="p-1 text-slate-400 hover:text-slate-700 rounded"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="text-xs text-slate-700 space-y-2 leading-relaxed list-decimal list-inside">
                <li>
                  {de ? (
                    <>
                      Tippen Sie unten in Safari auf{' '}
                      <strong className="inline-flex items-center gap-0.5">
                        Teilen <Share className="w-3 h-3" />
                      </strong>
                      .
                    </>
                  ) : (
                    <>
                      Safari’de alttaki{' '}
                      <strong className="inline-flex items-center gap-0.5">
                        Paylaş <Share className="w-3 h-3" />
                      </strong>{' '}
                      düğmesine dokunun.
                    </>
                  )}
                </li>
                <li>
                  {de ? (
                    <>
                      Wählen Sie <strong>„Zum Home-Bildschirm“</strong>.
                    </>
                  ) : (
                    <>
                      <strong>“Ana Ekrana Ekle”</strong> seçeneğine dokunun.
                    </>
                  )}
                </li>
                <li>
                  {de
                    ? 'Tippen Sie oben rechts auf „Hinzufügen“.'
                    : 'Sağ üstten “Ekle”ye dokunun.'}
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full rounded-lg bg-slate-900 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors"
              >
                {de ? 'Verstanden' : 'Tamam'}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC<{ lang: Lang }> = ({ lang }) => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 md:bottom-4 left-3 right-3 sm:left-4 sm:right-auto z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white shadow-lg no-print">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>
        {lang === 'de'
          ? 'Offline-Modus — Zwischengespeicherte Daten aktiv.'
          : 'Çevrimdışı mod — Önbellekteki veriler gösteriliyor.'}
      </span>
    </div>
  );
};
