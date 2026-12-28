import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Download,
  Loader2,
  MessageSquare,
  Palette,
  Send,
  ShieldCheck,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  BuildingConfig,
  CellStyleOverride,
  InfoMessage,
  MemberAvatar,
} from '../types/app';
import { type Lang, useT } from '../lib/i18n';
import { compressReceiptImage, type CaptureScanMode } from '../lib/receipts';
import { CameraScannerModal } from './CameraScannerModal';
import { ColorPopover } from './ColorPopover';

interface InfoChatPageProps {
  lang: Lang;
  currentUid: string;
  currentName: string;
  isAdmin: boolean;
  building: BuildingConfig;
  messages: InfoMessage[];
  avatars?: Record<string, MemberAvatar>;
  onSendMessage: (
    text: string,
    attachment?: { imageDataUrl: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp' }
  ) => Promise<void>;
  onDeleteMessage: (messageId: string) => Promise<void>;
  cellStyles?: Record<string, CellStyleOverride>;
  onSaveCellStyles?: (next: Record<string, CellStyleOverride>) => Promise<void>;
}

type InfoSectionKey = 'infoHeader' | 'infoStream' | 'infoComposer';

function getMessageDate(msg: InfoMessage): Date | null {
  if (!msg.createdAt) return null;
  if (typeof msg.createdAt.toDate === 'function') {
    return msg.createdAt.toDate();
  }
  if (typeof msg.createdAt.seconds === 'number') {
    return new Date(msg.createdAt.seconds * 1000);
  }
  return null;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export const InfoChatPage: React.FC<InfoChatPageProps> = ({
  lang,
  currentUid,
  currentName,
  isAdmin,
  building,
  messages,
  avatars = {},
  onSendMessage,
  onDeleteMessage,
  cellStyles = {},
  onSaveCellStyles,
}) => {
  const de = lang === 'de';
  const t = useT(lang);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [processingAttachment, setProcessingAttachment] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState<{
    imageDataUrl: string;
    mimeType: 'image/jpeg';
    scanMode: CaptureScanMode;
  } | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{
    url: string;
    senderName: string;
    caption: string;
  } | null>(null);
  const [lightboxZoom, setLightboxZoom] = useState(1);

  const [activePaletteSection, setActivePaletteSection] =
    useState<InfoSectionKey | null>(null);
  const [activeColorTarget, setActiveColorTarget] = useState<{
    key: string;
    label: string;
  } | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);

  const getStyle = (
    key: string,
    fallback?: React.CSSProperties
  ): React.CSSProperties => {
    const ov = cellStyles[key];
    return {
      ...fallback,
      ...(ov?.bg ? { backgroundColor: ov.bg } : {}),
      ...(ov?.text ? { color: ov.text } : {}),
      ...(ov?.border ? { borderColor: ov.border } : {}),
    };
  };

  const handleStyleTargetClick = (
    e: React.MouseEvent,
    section: InfoSectionKey,
    key: string,
    label: string
  ) => {
    if (activePaletteSection !== section || !isAdmin || !onSaveCellStyles) return;
    e.stopPropagation();
    setActiveColorTarget({ key, label });
  };

  const updateStyle = async (key: string, next: CellStyleOverride) => {
    if (!onSaveCellStyles) return;
    await onSaveCellStyles({ ...cellStyles, [key]: next });
  };

  const resetStyle = async (key: string) => {
    if (!onSaveCellStyles) return;
    const nextStyles = { ...cellStyles };
    delete nextStyles[key];
    await onSaveCellStyles(nextStyles);
    setActiveColorTarget(null);
  };

  const aptMap = useMemo(() => {
    const map = new Map<string, { name: string; color: string }>();
    building.apartments.forEach((a) => {
      map.set(a.id, { name: a.name, color: a.accentColor || '#334155' });
    });
    return map;
  }, [building.apartments]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    if (!lightboxImage) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxImage(null);
        setLightboxZoom(1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxImage]);

  const formatDayLabel = (d: Date | null): string => {
    if (!d) return de ? 'Heute' : 'Bugün';
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);

    const sameDay = (a: Date, b: Date) =>
      a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate();

    if (sameDay(d, today)) return de ? 'Heute' : 'Bugün';
    if (sameDay(d, yesterday)) return de ? 'Gestern' : 'Dün';
    return d.toLocaleDateString(de ? 'de-DE' : 'tr-TR', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });
  };

  const formatTime = (d: Date | null): string => {
    if (!d) return '';
    return d.toLocaleTimeString(de ? 'de-DE' : 'tr-TR', {
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const handleCaptureAttachment = async (file: File, scanMode: CaptureScanMode) => {
    setError(null);
    setProcessingAttachment(true);
    try {
      const { dataUrl, mimeType } = await compressReceiptImage(file, { scanMode });
      setPendingAttachment({ imageDataUrl: dataUrl, mimeType, scanMode });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : de
            ? 'Foto konnte nicht verarbeitet werden.'
            : 'Fotoğraf işlenemedi.'
      );
    } finally {
      setProcessingAttachment(false);
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = draft.trim();
    if ((!clean && !pendingAttachment) || sending || processingAttachment) return;
    setError(null);
    setSending(true);
    try {
      await onSendMessage(
        clean.slice(0, 1500),
        pendingAttachment
          ? {
              imageDataUrl: pendingAttachment.imageDataUrl,
              mimeType: pendingAttachment.mimeType,
            }
          : undefined
      );
      setDraft('');
      setPendingAttachment(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : de
            ? 'Nachricht konnte nicht gesendet werden.'
            : 'Mesaj gönderilemedi.'
      );
    } finally {
      setSending(false);
    }
  };

  const groupedItems = useMemo(() => {
    const sorted = [...messages].sort((a, b) => {
      const da = getMessageDate(a)?.getTime() ?? Date.now();
      const db = getMessageDate(b)?.getTime() ?? Date.now();
      if (da !== db) return da - db;
      return a.id.localeCompare(b.id);
    });

    const out: Array<
      | { kind: 'day'; key: string; label: string }
      | { kind: 'msg'; msg: InfoMessage; date: Date | null }
    > = [];
    let lastDay = '';
    sorted.forEach((msg) => {
      const d = getMessageDate(msg);
      const dayKey = d
        ? `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
        : 'today';
      if (dayKey !== lastDay) {
        lastDay = dayKey;
        out.push({ kind: 'day', key: `day_${dayKey}`, label: formatDayLabel(d) });
      }
      out.push({ kind: 'msg', msg, date: d });
    });
    return out;
  }, [messages, de]);

  return (
    <div
      className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col min-h-[68dvh] max-h-[82dvh]"
      style={getStyle('info:border')}
    >
      {/* Chat Header */}
      <div
        onClick={(e) =>
          handleStyleTargetClick(
            e,
            'infoHeader',
            'info:header',
            `${t.infoTitle} · ${t.headerTargetSuffix}`
          )
        }
        className={`px-4 sm:px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0 ${
          activePaletteSection === 'infoHeader'
            ? 'cursor-pointer ring-1 ring-inset ring-amber-400'
            : ''
        }`}
        style={getStyle('info:header', { backgroundColor: '#f8fafc' })}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
            <MessageSquare className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-bold truncate">
              {t.infoTitle}
            </h1>
            <p className="text-[11px] sm:text-xs opacity-70 truncate">
              {building.address} · {t.infoSubtitle}
            </p>
          </div>
        </div>
        <div
          className="flex items-center gap-1.5 shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          {isAdmin && onSaveCellStyles && (
            <button
              type="button"
              onClick={() =>
                setActivePaletteSection(
                  activePaletteSection ? null : 'infoStream'
                )
              }
              title={de ? 'Farbpalette' : 'Renk Paleti'}
              aria-label={de ? 'Farbpalette' : 'Renk Paleti'}
              className={`p-1.5 rounded-lg border transition-colors ${
                activePaletteSection
                  ? 'bg-amber-100 border-amber-400 text-amber-900'
                  : 'bg-white/90 border-slate-300 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Palette className="w-3.5 h-3.5" />
            </button>
          )}
          <span className="text-[11px] font-medium text-slate-600 bg-white border border-slate-200 px-2.5 py-1 rounded-lg">
            {messages.length}
          </span>
        </div>
      </div>

      {/* Color Mode Bar */}
      {activePaletteSection && isAdmin && (
        <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium mr-1">{t.colorModeActive}</span>
            <button
              type="button"
              onClick={() =>
                setActiveColorTarget({
                  key: 'info:header',
                  label: `${t.infoTitle} · ${t.headerTargetSuffix}`,
                })
              }
              className="px-2 py-0.5 rounded border border-amber-300 bg-white hover:bg-amber-100 font-medium"
            >
              {de ? 'Kopf' : 'Başlık'}
            </button>
            <button
              type="button"
              onClick={() =>
                setActiveColorTarget({
                  key: 'info:stream',
                  label: de ? 'Chat-Hintergrund' : 'Sohbet Arka Planı',
                })
              }
              className="px-2 py-0.5 rounded border border-amber-300 bg-white hover:bg-amber-100 font-medium"
            >
              {de ? 'Hintergrund' : 'Arka Plan'}
            </button>
            <button
              type="button"
              onClick={() =>
                setActiveColorTarget({
                  key: 'info:bubble:mine',
                  label: de ? 'Eigene Nachrichten' : 'Kendi Mesajlarım',
                })
              }
              className="px-2 py-0.5 rounded border border-amber-300 bg-white hover:bg-amber-100 font-medium"
            >
              {de ? 'Eigene' : 'Kendi'}
            </button>
            <button
              type="button"
              onClick={() =>
                setActiveColorTarget({
                  key: 'info:bubble:other',
                  label: de ? 'Andere Nachrichten' : 'Diğer Mesajlar',
                })
              }
              className="px-2 py-0.5 rounded border border-amber-300 bg-white hover:bg-amber-100 font-medium"
            >
              {de ? 'Andere' : 'Diğer'}
            </button>
            <button
              type="button"
              onClick={() =>
                setActiveColorTarget({
                  key: 'info:composer',
                  label: de ? 'Eingabebereich' : 'Mesaj Yazma Alanı',
                })
              }
              className="px-2 py-0.5 rounded border border-amber-300 bg-white hover:bg-amber-100 font-medium"
            >
              {de ? 'Eingabe' : 'Yazma Alanı'}
            </button>
            <button
              type="button"
              onClick={() =>
                setActiveColorTarget({
                  key: 'info:border',
                  label: t.borderColorBtn,
                })
              }
              className="px-2 py-0.5 rounded border border-amber-300 bg-white hover:bg-amber-100 font-medium"
            >
              {t.borderColorBtn}
            </button>
          </div>
          <button
            type="button"
            onClick={() => setActivePaletteSection(null)}
            className="px-2.5 py-1 bg-white border border-amber-300 rounded font-medium hover:bg-amber-100"
          >
            {t.finish}
          </button>
        </div>
      )}

      {/* Messages Stream */}
      <div
        onClick={(e) =>
          handleStyleTargetClick(
            e,
            'infoStream',
            'info:stream',
            de ? 'Chat-Hintergrund' : 'Sohbet Arka Planı'
          )
        }
        className={`flex-1 min-h-0 overflow-y-auto px-3 sm:px-5 py-4 space-y-3 bg-slate-50/60 ${
          activePaletteSection ? 'cursor-pointer' : ''
        }`}
        style={getStyle('info:stream')}
      >
        {groupedItems.length === 0 ? (
          <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center text-slate-500 gap-2 py-12">
            <MessageSquare className="w-8 h-8 text-slate-300" />
            <p className="text-sm font-medium opacity-80">{t.infoEmpty}</p>
          </div>
        ) : (
          groupedItems.map((entry) => {
            if (entry.kind === 'day') {
              return (
                <div key={entry.key} className="flex items-center justify-center py-1">
                  <span
                    onClick={(e) =>
                      handleStyleTargetClick(
                        e,
                        'infoStream',
                        'info:dayBadge',
                        de ? 'Datum-Badge' : 'Tarih Etiketi'
                      )
                    }
                    style={getStyle('info:dayBadge')}
                    className="px-2.5 py-0.5 text-[11px] font-semibold text-slate-500 bg-slate-200/70 rounded-full"
                  >
                    {entry.label}
                  </span>
                </div>
              );
            }

            const { msg, date } = entry;
            const isMine = msg.senderUid === currentUid;
            const canDelete = isAdmin;
            const aptInfo = aptMap.get(msg.apartmentId);
            const avatarColor =
              msg.senderRole === 'admin'
                ? '#059669'
                : aptInfo?.color || '#475569';
            const senderAvatar = avatars[msg.senderUid];

            return (
              <div
                key={msg.id}
                className={`flex items-end gap-2 ${isMine ? 'justify-end' : 'justify-start'}`}
              >
                {!isMine && (
                  senderAvatar?.avatarDataUrl ? (
                    <img
                      src={senderAvatar.avatarDataUrl}
                      alt={msg.senderName}
                      title={msg.senderName}
                      className="w-8 h-8 rounded-full object-cover shrink-0 border border-slate-200 shadow-xs"
                    />
                  ) : senderAvatar?.presetEmoji ? (
                    <div
                      className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 text-base flex items-center justify-center shrink-0 shadow-xs"
                      title={msg.senderName}
                    >
                      {senderAvatar.presetEmoji}
                    </div>
                  ) : (
                    <div
                      className="w-8 h-8 rounded-full text-white text-[11px] font-bold flex items-center justify-center shrink-0 shadow-xs"
                      style={{ backgroundColor: avatarColor }}
                      title={msg.senderName}
                    >
                      {getInitials(msg.senderName)}
                    </div>
                  )
                )}

                <div
                  className={`max-w-[82%] sm:max-w-[68%] flex flex-col ${
                    isMine ? 'items-end' : 'items-start'
                  }`}
                >
                  {/* Sender name + role/apartment badge + timestamp */}
                  <div
                    className={`flex items-center gap-1.5 mb-1 px-1 flex-wrap ${
                      isMine ? 'justify-end' : 'justify-start'
                    }`}
                  >
                    <span className="text-[11px] font-bold text-slate-800">
                      {isMine ? `${t.infoYou} (${msg.senderName})` : msg.senderName}
                    </span>
                    {msg.senderRole === 'admin' ? (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 rounded">
                        <ShieldCheck className="w-2.5 h-2.5" />
                        {t.admin}
                      </span>
                    ) : aptInfo ? (
                      <span className="text-[10px] font-medium text-slate-600 bg-white border border-slate-200 px-1.5 rounded">
                        {aptInfo.name}
                      </span>
                    ) : null}
                    {date && (
                      <span className="text-[10px] text-slate-400 font-mono-num">
                        {formatTime(date)}
                      </span>
                    )}
                  </div>

                  {/* Message bubble */}
                  <div
                    onClick={(e) =>
                      handleStyleTargetClick(
                        e,
                        'infoStream',
                        isMine ? 'info:bubble:mine' : 'info:bubble:other',
                        isMine
                          ? de
                            ? 'Eigene Nachrichten'
                            : 'Kendi Mesajlarım'
                          : de
                            ? 'Andere Nachrichten'
                            : 'Diğer Mesajlar'
                      )
                    }
                    style={getStyle(
                      isMine ? 'info:bubble:mine' : 'info:bubble:other'
                    )}
                    className={`group relative rounded-2xl text-sm leading-relaxed whitespace-pre-wrap break-words shadow-xs ${
                      msg.imageDataUrl ? 'p-1.5' : 'px-3.5 py-2'
                    } ${
                      isMine
                        ? 'bg-slate-900 text-white rounded-br-sm'
                        : 'bg-white text-slate-900 border border-slate-200 rounded-bl-sm'
                    } ${activePaletteSection ? 'cursor-pointer hover:ring-1 hover:ring-amber-400' : ''}`}
                  >
                    {msg.imageDataUrl && (
                      <button
                        type="button"
                        onClick={(e) => {
                          if (activePaletteSection) return;
                          e.stopPropagation();
                          setLightboxZoom(1);
                          setLightboxImage({
                            url: msg.imageDataUrl!,
                            senderName: msg.senderName,
                            caption: msg.text,
                          });
                        }}
                        className="block relative overflow-hidden rounded-xl cursor-zoom-in group/img"
                        title={de ? 'Bild vergrößern' : 'Resmi büyüt'}
                      >
                        <img
                          src={msg.imageDataUrl}
                          alt={msg.text || (de ? 'Nachweis-Foto' : 'Kanıt fotoğrafı')}
                          className="max-h-64 w-auto max-w-full rounded-xl object-cover bg-slate-100"
                        />
                        <span className="absolute bottom-2 right-2 p-1 rounded-full bg-slate-900/70 text-white opacity-0 group-hover/img:opacity-100 transition-opacity">
                          <ZoomIn className="w-3.5 h-3.5" />
                        </span>
                      </button>
                    )}
                    {msg.text && (
                      <div className={msg.imageDataUrl ? 'px-2 pt-1.5 pb-1' : ''}>
                        {msg.text}
                      </div>
                    )}
                  </div>

                  {/* Inline delete control */}
                  {canDelete && (
                    <div className="mt-0.5 px-1">
                      {confirmDeleteId === msg.id ? (
                        <div className="inline-flex items-center gap-1.5 text-[10px] bg-rose-50 border border-rose-200 rounded px-2 py-0.5">
                          <span className="text-rose-800 font-medium">
                            {t.infoDeleteConfirm}
                          </span>
                          <button
                            type="button"
                            onClick={async () => {
                              setConfirmDeleteId(null);
                              await onDeleteMessage(msg.id);
                            }}
                            className="font-bold text-rose-700 hover:underline"
                          >
                            {de ? 'Ja' : 'Evet'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="font-medium text-slate-600 hover:underline"
                          >
                            {de ? 'Nein' : 'Hayır'}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDeleteId(msg.id);
                          }}
                          className="inline-flex items-center gap-1 text-[10px] text-slate-400 hover:text-rose-600 transition-colors"
                          title={t.deleteBtn}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {isMine && (
                  senderAvatar?.avatarDataUrl ? (
                    <img
                      src={senderAvatar.avatarDataUrl}
                      alt={currentName}
                      title={currentName}
                      className="w-8 h-8 rounded-full object-cover shrink-0 border border-slate-200 shadow-xs"
                    />
                  ) : senderAvatar?.presetEmoji ? (
                    <div
                      className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 text-base flex items-center justify-center shrink-0 shadow-xs"
                      title={currentName}
                    >
                      {senderAvatar.presetEmoji}
                    </div>
                  ) : (
                    <div
                      className="w-8 h-8 rounded-full text-white text-[11px] font-bold flex items-center justify-center shrink-0 shadow-xs"
                      style={{ backgroundColor: avatarColor }}
                      title={currentName}
                    >
                      {getInitials(currentName)}
                    </div>
                  )
                )}
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        onClick={(e) =>
          handleStyleTargetClick(
            e,
            'infoStream',
            'info:composer',
            de ? 'Eingabebereich' : 'Mesaj Yazma Alanı'
          )
        }
        style={getStyle('info:composer', { backgroundColor: '#ffffff' })}
        className="border-t border-slate-200 bg-white px-3 sm:px-4 py-3 shrink-0 space-y-2"
      >
        {error && (
          <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-1.5">
            {error}
          </div>
        )}
        {pendingAttachment && (
          <div className="flex items-center gap-2.5 p-2 rounded-xl bg-slate-50 border border-slate-200">
            <img
              src={pendingAttachment.imageDataUrl}
              alt={de ? 'Anhang-Vorschau' : 'Ek önizleme'}
              className="w-12 h-12 rounded-lg object-cover border border-slate-200 bg-white shrink-0"
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-slate-800 truncate">
                {pendingAttachment.scanMode === 'document'
                  ? de
                    ? 'Gescanntes Dokument als Nachweis'
                    : 'Taranmış belge (kanıt)'
                  : de
                    ? 'Foto als Nachweis angehängt'
                    : 'Kanıt fotoğrafı eklendi'}
              </p>
              <p className="text-[10px] text-slate-500">
                {de ? 'Optional Text hinzufügen & senden' : 'İsteğe bağlı açıklama yazıp gönderin'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPendingAttachment(null)}
              aria-label={de ? 'Anhang entfernen' : 'Eki kaldır'}
              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        <div className="flex items-end gap-2">
          <button
            type="button"
            disabled={sending || processingAttachment}
            onClick={(e) => {
              e.stopPropagation();
              setCameraOpen(true);
            }}
            title={de ? 'Foto / Nachweis hinzufügen' : 'Fotoğraf / Kanıt Ekle'}
            aria-label={de ? 'Foto / Nachweis hinzufügen' : 'Fotoğraf / Kanıt Ekle'}
            className="inline-flex items-center justify-center p-2.5 text-slate-700 bg-slate-100 border border-slate-300 rounded-xl hover:bg-slate-200 disabled:opacity-40 transition-colors shrink-0"
          >
            {processingAttachment ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Camera className="w-4 h-4" />
            )}
          </button>
          <textarea
            rows={1}
            maxLength={1500}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder={
              pendingAttachment
                ? de
                  ? 'Beschreibung zum Nachweis (optional)...'
                  : 'Kanıt için açıklama (isteğe bağlı)...'
                : t.infoPlaceholder
            }
            className="flex-1 min-w-0 resize-none px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl bg-slate-50 text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400 max-h-32"
          />
          <button
            type="submit"
            disabled={sending || processingAttachment || (!draft.trim() && !pendingAttachment)}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-semibold bg-slate-900 text-white rounded-xl hover:bg-slate-800 disabled:opacity-40 transition-colors shrink-0"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">{t.infoSend}</span>
          </button>
        </div>
      </form>

      {cameraOpen && (
        <CameraScannerModal
          lang={lang}
          title={de ? 'Nachweis-Foto für Chat' : 'Sohbet için Kanıt Fotoğrafı'}
          defaultMode="photo"
          confirmLabel={de ? 'Als Nachweis anhängen' : 'Kanıt Olarak Ekle'}
          onCapture={(file, scanMode) => handleCaptureAttachment(file, scanMode)}
          onClose={() => setCameraOpen(false)}
        />
      )}

      {lightboxImage && (
        <div
          className="fixed inset-0 z-[75] bg-slate-950/88 flex flex-col p-3 sm:p-5 no-print"
          onClick={() => {
            setLightboxImage(null);
            setLightboxZoom(1);
          }}
        >
          <div
            className="flex items-center justify-between gap-2 pb-3 text-white shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0">
              <p className="text-sm font-bold truncate">{lightboxImage.senderName}</p>
              {lightboxImage.caption && (
                <p className="text-xs text-slate-300 truncate">{lightboxImage.caption}</p>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setLightboxZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white"
                title={de ? 'Verkleinern' : 'Küçült'}
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setLightboxZoom(1)}
                className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold tabular-nums"
              >
                {Math.round(lightboxZoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setLightboxZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white"
                title={de ? 'Vergrößern' : 'Büyüt'}
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <a
                href={lightboxImage.url}
                download={`nachweis_${Date.now()}.jpg`}
                className="p-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white"
                title={de ? 'Herunterladen' : 'İndir'}
              >
                <Download className="w-4 h-4" />
              </a>
              <button
                type="button"
                onClick={() => {
                  setLightboxImage(null);
                  setLightboxZoom(1);
                }}
                aria-label={de ? 'Schließen' : 'Kapat'}
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            className="flex-1 min-h-0 overflow-auto flex items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={lightboxImage.url}
              alt={lightboxImage.caption || (de ? 'Nachweis-Foto' : 'Kanıt fotoğrafı')}
              onClick={() => setLightboxZoom((z) => (z > 1 ? 1 : 2))}
              style={{ transform: `scale(${lightboxZoom})`, transformOrigin: 'center center' }}
              className={`max-h-full max-w-full object-contain rounded-lg transition-transform duration-150 bg-white ${
                lightboxZoom > 1 ? 'cursor-zoom-out' : 'cursor-zoom-in'
              }`}
            />
          </div>
        </div>
      )}

      {activeColorTarget && (
        <ColorPopover
          lang={lang}
          targetLabel={activeColorTarget.label}
          currentStyle={cellStyles[activeColorTarget.key] || {}}
          onChange={(next) => updateStyle(activeColorTarget.key, next)}
          onReset={() => resetStyle(activeColorTarget.key)}
          onClose={() => setActiveColorTarget(null)}
        />
      )}
    </div>
  );
};
