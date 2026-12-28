import React, { useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  Palette,
  Save,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserX,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AccessRequest,
  Apartment,
  CellStyleOverride,
  MemberAvatar,
  MemberPasscodeRecord,
  MemberRecord,
} from '../types/app';
import type { Lang } from '../lib/i18n';
import {
  PRESET_AVATAR_EMOJIS,
  deleteMemberAvatar,
  saveMemberAvatarEmoji,
  saveMemberAvatarPhoto,
} from '../lib/avatars';
import { ColorPopover, type ColorScope } from './ColorPopover';
import { CameraScannerModal } from './CameraScannerModal';

interface MembersAdminPageProps {
  lang: Lang;
  isAdmin: boolean;
  currentUid: string;
  currentEmail: string;
  currentMember: MemberRecord | null;
  avatars?: Record<string, MemberAvatar>;
  apartments: Apartment[];
  requests: AccessRequest[];
  members: MemberRecord[];
  memberPasscodes: Record<string, MemberPasscodeRecord>;
  myPasscode: string | null;
  hasAdminPassword: boolean;
  onSaveAdminPassword: (password: string) => Promise<void>;
  onDisableAdminPassword: () => Promise<void>;
  onSaveMemberPasscode: (
    uid: string,
    passcode: string,
    updatedBy: 'admin' | 'member'
  ) => Promise<void>;
  onDeleteMemberPasscode: (uid: string) => Promise<void>;
  onApproveRequest: (req: AccessRequest) => Promise<void>;
  onRejectRequest: (req: AccessRequest) => Promise<void>;
  onDeleteRequest: (req: AccessRequest) => Promise<void>;
  onUpdateMember: (
    member: MemberRecord,
    updates: Partial<Pick<MemberRecord, 'apartmentId' | 'status'>>
  ) => Promise<void>;
  onLogout: () => Promise<void>;
  cellStyles?: Record<string, CellStyleOverride>;
  onSaveCellStyles?: (next: Record<string, CellStyleOverride>) => Promise<void>;
}

type LoginSectionKey =
  | 'loginHeader'
  | 'loginSecurity'
  | 'loginPending'
  | 'loginMembers'
  | 'loginHistory';

export const MembersAdminPage: React.FC<MembersAdminPageProps> = ({
  lang,
  isAdmin,
  currentUid,
  currentEmail,
  currentMember,
  avatars = {},
  apartments,
  requests,
  members,
  memberPasscodes,
  myPasscode,
  hasAdminPassword,
  onSaveAdminPassword,
  onDisableAdminPassword,
  onSaveMemberPasscode,
  onDeleteMemberPasscode,
  onApproveRequest,
  onRejectRequest,
  onDeleteRequest,
  onUpdateMember,
  onLogout,
  cellStyles = {},
  onSaveCellStyles,
}) => {
  const de = lang === 'de';

  // Admin password lock form
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showAdminNewPw, setShowAdminNewPw] = useState(false);
  const [showAdminConfirmPw, setShowAdminConfirmPw] = useState(false);
  const [pwMessage, setPwMessage] = useState<string | null>(null);
  const [pwSaving, setPwSaving] = useState(false);

  // Admin per-member passcode visibility & edit state
  const [revealedUids, setRevealedUids] = useState<Record<string, boolean>>({});
  const [editingPwUid, setEditingPwUid] = useState<string | null>(null);
  const [editingPwValue, setEditingPwValue] = useState('');
  const [showEditPwValue, setShowEditPwValue] = useState(true);
  const [savingMemberPwUid, setSavingMemberPwUid] = useState<string | null>(null);
  const [memberPwFeedback, setMemberPwFeedback] = useState<string | null>(null);

  // Member self-service passcode / forgot password state
  const [showMyPw, setShowMyPw] = useState(false);
  const [myNewPw, setMyNewPw] = useState('');
  const [myNewPwConfirm, setMyNewPwConfirm] = useState('');
  const [showMyNewPw, setShowMyNewPw] = useState(false);
  const [myPwMsg, setMyPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [savingMyPw, setSavingMyPw] = useState(false);

  // Profile avatar upload/picker state
  const avatarFileInputRef = useRef<HTMLInputElement>(null);
  const [savingAvatar, setSavingAvatar] = useState(false);
  const [avatarFeedback, setAvatarFeedback] = useState<string | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [avatarCameraOpen, setAvatarCameraOpen] = useState(false);

  const myAvatar = avatars[currentUid];
  const myDisplayName = isAdmin
    ? de
      ? 'Admin'
      : 'Yönetici'
    : currentMember?.displayName || currentEmail;

  const getAvatarInitials = (name: string) => {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  const handleAvatarFileSelected = async (file: File | undefined) => {
    if (!file || !currentUid) return;
    setSavingAvatar(true);
    setAvatarFeedback(null);
    try {
      await saveMemberAvatarPhoto(currentUid, file);
      setShowEmojiPicker(false);
      setAvatarFeedback(de ? 'Profilbild gespeichert.' : 'Profil fotoğrafı kaydedildi.');
      setTimeout(() => setAvatarFeedback(null), 2500);
    } catch (err) {
      setAvatarFeedback(
        err instanceof Error
          ? err.message
          : de
            ? 'Foto konnte nicht gespeichert werden.'
            : 'Fotoğraf kaydedilemedi.'
      );
    } finally {
      setSavingAvatar(false);
    }
  };

  const handlePickAvatarEmoji = async (emoji: string) => {
    if (!currentUid) return;
    setSavingAvatar(true);
    setAvatarFeedback(null);
    try {
      await saveMemberAvatarEmoji(currentUid, emoji);
      setShowEmojiPicker(false);
      setAvatarFeedback(de ? 'Avatar gespeichert.' : 'Avatar kaydedildi.');
      setTimeout(() => setAvatarFeedback(null), 2500);
    } catch (err) {
      setAvatarFeedback(
        err instanceof Error
          ? err.message
          : de
            ? 'Avatar konnte nicht gespeichert werden.'
            : 'Avatar kaydedilemedi.'
      );
    } finally {
      setSavingAvatar(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (!currentUid) return;
    setSavingAvatar(true);
    setAvatarFeedback(null);
    try {
      await deleteMemberAvatar(currentUid);
      setAvatarFeedback(de ? 'Profilbild entfernt.' : 'Profil fotoğrafı kaldırıldı.');
      setTimeout(() => setAvatarFeedback(null), 2500);
    } finally {
      setSavingAvatar(false);
    }
  };

  const renderAvatarCircle = (uid: string, label: string, sizeClass = 'w-8 h-8 text-xs') => {
    const av = avatars[uid];
    if (av?.avatarDataUrl) {
      return (
        <img
          src={av.avatarDataUrl}
          alt={label}
          className={`${sizeClass} rounded-full object-cover border border-slate-200 shrink-0`}
        />
      );
    }
    if (av?.presetEmoji) {
      return (
        <span
          className={`${sizeClass} rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0 leading-none ${
            sizeClass.includes('w-14') ? 'text-2xl' : 'text-base'
          }`}
        >
          {av.presetEmoji}
        </span>
      );
    }
    return (
      <span
        className={`${sizeClass} rounded-full bg-slate-800 text-white font-bold flex items-center justify-center shrink-0`}
      >
        {getAvatarInitials(label)}
      </span>
    );
  };

  const renderMyAvatarCard = () => (
    <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
      <input
        ref={avatarFileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          void handleAvatarFileSelected(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {renderAvatarCircle(currentUid, myDisplayName, 'w-14 h-14 text-base')}
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900">
              {de ? 'Profilbild / Avatar' : 'Profil Fotoğrafı / Avatar'}
            </h2>
            <p className="text-xs text-slate-500 truncate">
              {de
                ? 'Sichtbar im Info-Chat, in der Mitgliederliste und oben im Profil.'
                : 'Info sohbetinde, üye listesinde ve üst başlıkta görünür.'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={savingAvatar}
            onClick={() => setAvatarCameraOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50"
          >
            {savingAvatar ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Camera className="w-3.5 h-3.5" />
            )}
            {de ? 'Foto hochladen' : 'Fotoğraf Yükle'}
          </button>
          <button
            type="button"
            disabled={savingAvatar}
            onClick={() => setShowEmojiPicker((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
          >
            {de ? 'Avatar wählen' : 'Avatar Seç'}
          </button>
          {(myAvatar?.avatarDataUrl || myAvatar?.presetEmoji) && (
            <button
              type="button"
              disabled={savingAvatar}
              onClick={() => void handleRemoveAvatar()}
              className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg border border-slate-200"
              title={de ? 'Entfernen' : 'Kaldır'}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {showEmojiPicker && (
        <div className="pt-2 border-t border-slate-100 grid grid-cols-6 sm:grid-cols-10 gap-1.5">
          {PRESET_AVATAR_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              disabled={savingAvatar}
              onClick={() => void handlePickAvatarEmoji(emoji)}
              className={`h-9 rounded-lg border text-lg flex items-center justify-center transition-colors ${
                myAvatar?.presetEmoji === emoji
                  ? 'border-emerald-500 bg-emerald-50'
                  : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
              }`}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      {avatarFeedback && (
        <div className="text-xs font-medium text-emerald-700">{avatarFeedback}</div>
      )}
    </section>
  );

  // Color palette state
  const [activePaletteSection, setActivePaletteSection] =
    useState<LoginSectionKey | null>(null);
  const [colorScope, setColorScope] = useState<ColorScope>('cell');
  const [activeColorTarget, setActiveColorTarget] = useState<{
    key: string;
    label: string;
    rowKeys?: string[];
    colKeys?: string[];
  } | null>(null);

  const pending = requests.filter((r) => r.status === 'pending');
  const history = requests.filter((r) => r.status !== 'pending');

  const getAptName = (id: string) =>
    apartments.find((a) => a.id === id)?.name || id;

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

  const getBorderStyle = (sectionKey: LoginSectionKey): React.CSSProperties => {
    const ov = cellStyles[`login:border:${sectionKey}`];
    return ov?.border ? { borderColor: ov.border } : {};
  };

  const handleStyleTargetClick = (
    e: React.MouseEvent,
    section: LoginSectionKey,
    key: string,
    label: string,
    rowKeys?: string[],
    colKeys?: string[]
  ) => {
    if (activePaletteSection !== section || !isAdmin || !onSaveCellStyles) return;
    e.stopPropagation();
    setActiveColorTarget({ key, label, rowKeys, colKeys });
  };

  const updateCellStylesBatch = async (
    keys: string[],
    next: CellStyleOverride
  ) => {
    if (!onSaveCellStyles) return;
    const nextStyles = { ...cellStyles };
    keys.forEach((k) => {
      nextStyles[k] = next;
    });
    await onSaveCellStyles(nextStyles);
  };

  const resetCellStylesBatch = async (keys: string[]) => {
    if (!onSaveCellStyles) return;
    const nextStyles = { ...cellStyles };
    keys.forEach((k) => {
      delete nextStyles[k];
    });
    await onSaveCellStyles(nextStyles);
    setActiveColorTarget(null);
  };

  const renderPaletteBtn = (section: LoginSectionKey, label: string) => {
    if (!isAdmin || !onSaveCellStyles) return null;
    const active = activePaletteSection === section;
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setActivePaletteSection(active ? null : section);
        }}
        title={`${label} · ${de ? 'Farbpalette' : 'Renk Paleti'}`}
        className={`p-1.5 rounded-lg border transition-colors ${
          active
            ? 'bg-amber-100 border-amber-400 text-amber-900'
            : 'bg-white/90 border-slate-300 text-slate-700 hover:bg-slate-100'
        }`}
      >
        <Palette className="w-3.5 h-3.5" />
      </button>
    );
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMessage(null);
    if (newPassword.trim().length < 4) {
      setPwMessage(
        de
          ? 'Das Passwort muss mindestens 4 Zeichen lang sein.'
          : 'Parola en az 4 karakter olmalıdır.'
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwMessage(
        de
          ? 'Die Passwörter stimmen nicht überein.'
          : 'Girilen parolalar eşleşmiyor.'
      );
      return;
    }
    setPwSaving(true);
    try {
      await onSaveAdminPassword(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      setPwMessage(
        de
          ? 'Admin-Passwort wurde gespeichert.'
          : 'Admin parolanız başarıyla kaydedildi.'
      );
    } finally {
      setPwSaving(false);
    }
  };

  const handleSaveEditedMemberPw = async (uid: string) => {
    const clean = editingPwValue.trim();
    if (clean.length < 4 || clean.length > 64) {
      setMemberPwFeedback(
        de
          ? 'Das Passwort muss 4 bis 64 Zeichen lang sein.'
          : 'Parola 4 ile 64 karakter arasında olmalıdır.'
      );
      return;
    }
    setSavingMemberPwUid(uid);
    setMemberPwFeedback(null);
    try {
      await onSaveMemberPasscode(uid, clean, 'admin');
      setEditingPwUid(null);
      setEditingPwValue('');
      setRevealedUids((prev) => ({ ...prev, [uid]: true }));
      setMemberPwFeedback(
        de
          ? 'Mitglieder-Passwort wurde aktualisiert.'
          : 'Üye parolası başarıyla güncellendi.'
      );
      setTimeout(() => setMemberPwFeedback(null), 3000);
    } finally {
      setSavingMemberPwUid(null);
    }
  };

  const handleMyPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentMember) return;
    setMyPwMsg(null);
    const clean = myNewPw.trim();
    if (clean.length < 4 || clean.length > 64) {
      setMyPwMsg({
        ok: false,
        text: de
          ? 'Das Passwort muss 4 bis 64 Zeichen lang sein.'
          : 'Parola 4 ile 64 karakter arasında olmalıdır.',
      });
      return;
    }
    if (clean !== myNewPwConfirm.trim()) {
      setMyPwMsg({
        ok: false,
        text: de
          ? 'Die Passwörter stimmen nicht überein.'
          : 'Girilen parolalar eşleşmiyor.',
      });
      return;
    }
    setSavingMyPw(true);
    try {
      await onSaveMemberPasscode(currentMember.uid, clean, 'member');
      setMyNewPw('');
      setMyNewPwConfirm('');
      setMyPwMsg({
        ok: true,
        text: de
          ? 'Ihr neues App-Passwort wurde gespeichert.'
          : 'Yeni uygulama parolanız başarıyla kaydedildi.',
      });
    } catch (err) {
      setMyPwMsg({
        ok: false,
        text:
          err instanceof Error
            ? err.message
            : de
              ? 'Speichern fehlgeschlagen.'
              : 'Kayıt sırasında hata oluştu.',
      });
    } finally {
      setSavingMyPw(false);
    }
  };

  // MEMBER SELF-SERVICE VIEW (Login tab when signed in as approved member)
  if (!isAdmin) {
    return (
      <div className="space-y-5 max-w-2xl mx-auto">
        <div
          className="bg-white border border-slate-200 rounded-xl px-5 py-4 space-y-1"
          style={{
            ...getStyle('login:header', { backgroundColor: '#ffffff' }),
            ...getBorderStyle('loginHeader'),
          }}
        >
          <p className="text-xs opacity-70">
            {de ? 'Mein Konto & Zugangscode' : 'Hesabım & Giriş Parolam'}
          </p>
          <h1 className="text-lg font-bold">
            {currentMember?.displayName || currentEmail}
          </h1>
          <div className="text-xs opacity-80 flex flex-wrap gap-x-3 gap-y-1">
            <span>{currentEmail}</span>
            {currentMember && (
              <span>
                · <strong>{getAptName(currentMember.apartmentId)}</strong>
              </span>
            )}
          </div>
        </div>

        {renderMyAvatarCard()}

        <section
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
          style={getBorderStyle('loginSecurity')}
        >
          <div
            className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2"
            style={getStyle('login:security:header', { backgroundColor: '#f8fafc' })}
          >
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-slate-700" />
              <h2 className="text-sm font-bold">
                {de ? 'App-Passwort / Passwort vergessen' : 'Uygulama Parolam / Parolamı Unuttum'}
              </h2>
            </div>
          </div>

          <div className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs">
              <div>
                <span className="text-slate-500 block">
                  {de ? 'Aktuelles App-Passwort:' : 'Mevcut Uygulama Parolanız:'}
                </span>
                {myPasscode ? (
                  <span className="font-mono-num text-sm font-bold text-slate-900">
                    {showMyPw ? myPasscode : '••••••••'}
                  </span>
                ) : (
                  <span className="text-slate-500 italic">
                    {de ? 'Noch kein Passwort festgelegt' : 'Henüz parola belirlenmedi'}
                  </span>
                )}
              </div>
              {myPasscode && (
                <button
                  type="button"
                  onClick={() => setShowMyPw((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 font-medium"
                >
                  {showMyPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {showMyPw ? (de ? 'Verbergen' : 'Gizle') : (de ? 'Anzeigen' : 'Göster')}
                </button>
              )}
            </div>

            <form onSubmit={handleMyPasswordSubmit} className="space-y-3">
              <p className="text-xs text-slate-600">
                {de
                  ? 'Passwort vergessen? Sie können hier jederzeit ein neues App-Passwort festlegen (getrennt von Ihrem Google-Passwort).'
                  : 'Parolanızı mı unuttunuz? Buradan istediğiniz zaman yeni bir uygulama parolası oluşturabilirsiniz (Google şifrenizden ayrıdır).'}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1 text-xs block">
                  <span className="font-medium text-slate-700">
                    {de ? 'Neues Passwort' : 'Yeni Parola'}
                  </span>
                  <div className="relative">
                    <input
                      type={showMyNewPw ? 'text' : 'password'}
                      required
                      minLength={4}
                      maxLength={64}
                      value={myNewPw}
                      onChange={(e) => setMyNewPw(e.target.value)}
                      placeholder={de ? 'Min. 4 Zeichen' : 'En az 4 karakter'}
                      className="w-full pl-3 pr-9 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => setShowMyNewPw((v) => !v)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800"
                      aria-label={showMyNewPw ? 'Gizle' : 'Göster'}
                    >
                      {showMyNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </label>

                <label className="space-y-1 text-xs block">
                  <span className="font-medium text-slate-700">
                    {de ? 'Passwort bestätigen' : 'Parolayı Doğrula'}
                  </span>
                  <input
                    type={showMyNewPw ? 'text' : 'password'}
                    required
                    minLength={4}
                    maxLength={64}
                    value={myNewPwConfirm}
                    onChange={(e) => setMyNewPwConfirm(e.target.value)}
                    placeholder={de ? 'Wiederholen' : 'Tekrar girin'}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-900"
                  />
                </label>
              </div>

              {myPwMsg && (
                <div
                  className={`p-2.5 rounded-lg text-xs font-medium border ${
                    myPwMsg.ok
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {myPwMsg.text}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="submit"
                  disabled={savingMyPw}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingMyPw
                    ? de
                      ? 'Speichert...'
                      : 'Kaydediliyor...'
                    : de
                      ? 'Neues Passwort speichern'
                      : 'Yeni Parolayı Kaydet'}
                </button>

                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-rose-700 border border-rose-200 rounded-lg hover:bg-rose-50"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  {de ? 'Abmelden' : 'Çıkış Yap'}
                </button>
              </div>
            </form>
          </div>
        </section>
      </div>
    );
  }

  // ADMIN LOGIN & MEMBERS MANAGEMENT VIEW
  return (
    <div className="space-y-6">
      <div
        onClick={(e) =>
          handleStyleTargetClick(
            e,
            'loginHeader',
            'login:header',
            `${de ? 'Mitglieder & Login' : 'Üyeler & Login'} · ${de ? 'Überschrift' : 'Başlık'}`
          )
        }
        className={`bg-white border border-slate-200 rounded-xl px-5 py-4 flex flex-wrap items-start justify-between gap-3 ${
          activePaletteSection === 'loginHeader'
            ? 'cursor-pointer ring-1 ring-amber-400'
            : ''
        }`}
        style={{
          ...getStyle('login:header', { backgroundColor: '#ffffff' }),
          ...getBorderStyle('loginHeader'),
        }}
      >
        <div className="space-y-1 min-w-0">
          <p className="text-xs opacity-70">
            {de ? 'Admin-Bereich' : 'Yönetici Paneli'}
          </p>
          <h1 className="text-lg font-bold">
            {de
              ? 'Login, Mitglieder & Passwörter'
              : 'Login, Üye Talepleri & Parola Yönetimi'}
          </h1>
          <p className="text-xs opacity-75">
            {de
              ? 'Hier können Sie Mitglieder freigeben sowie deren App-Passwörter per Augensymbol anzeigen, verbergen oder ändern.'
              : 'Yeni üye başvurularını onaylayabilir, üyelerin uygulama parolalarını göz simgesiyle açıp kapatabilir ve değiştirebilirsiniz.'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
          {renderPaletteBtn('loginHeader', 'Login')}
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            <LogOut className="w-3.5 h-3.5" />
            {de ? 'Abmelden' : 'Çıkış Yap'}
          </button>
        </div>
      </div>

      {activePaletteSection && (
        <div className="px-4 py-2 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium">
              {de
                ? 'Farbmodus aktiv: Klicken Sie auf eine Überschrift, Zeile oder Zelle.'
                : 'Renk Paleti Aktif: Başlığa, satıra veya kutuya tıklayın.'}
            </span>
            <button
              type="button"
              onClick={() =>
                setActiveColorTarget({
                  key: `login:border:${activePaletteSection}`,
                  label: de ? 'Linienfarbe' : 'Çizgi Rengi',
                })
              }
              className="px-2 py-0.5 bg-white border border-amber-300 rounded font-medium hover:bg-amber-100"
            >
              {de ? 'Linienfarbe' : 'Çizgi Rengi'}
            </button>
          </div>
          <button
            type="button"
            onClick={() => setActivePaletteSection(null)}
            className="px-2.5 py-1 bg-white border border-amber-300 rounded font-medium hover:bg-amber-100"
          >
            {de ? 'Fertig' : 'Bitir'}
          </button>
        </div>
      )}

      {/* Admin Own Profile Photo / Avatar */}
      {renderMyAvatarCard()}

      {/* Admin Password Configuration */}
      <section
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        style={getBorderStyle('loginSecurity')}
      >
        <div
          onClick={(e) =>
            handleStyleTargetClick(
              e,
              'loginSecurity',
              'login:security:header',
              de ? 'Admin-Passwort Bereich' : 'Admin Parola Alanı'
            )
          }
          className={`px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3 ${
            activePaletteSection === 'loginSecurity'
              ? 'cursor-pointer ring-1 ring-inset ring-amber-400'
              : ''
          }`}
          style={getStyle('login:security:header', { backgroundColor: '#f8fafc' })}
        >
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-slate-700" />
            <h2 className="text-sm font-bold">
              {de
                ? 'Admin-Passwortsperre (nur für Admin)'
                : 'Admin Özel Parola Kilidi (Sadece Admin İçin)'}
            </h2>
          </div>
          <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
            <span className="text-xs opacity-75">
              {hasAdminPassword
                ? de
                  ? 'Aktiv'
                  : 'Parola Kilidi Aktif'
                : de
                  ? 'Nicht gesetzt'
                  : 'Henüz Ayarlanmadı'}
            </span>
            {renderPaletteBtn('loginSecurity', 'Admin Parola')}
          </div>
        </div>

        <form
          onSubmit={handlePasswordSubmit}
          className="p-5 flex flex-wrap items-end gap-3"
        >
          <label className="space-y-1 text-xs flex-1 min-w-[180px]">
            <span className="font-medium text-slate-600">
              {hasAdminPassword
                ? de
                  ? 'Neues Admin-Passwort'
                  : 'Yeni Admin Parolası'
                : de
                  ? 'Admin-Passwort festlegen'
                  : 'Admin Parolası Belirle'}
            </span>
            <div className="relative">
              <input
                type={showAdminNewPw ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={de ? 'Min. 4 Zeichen' : 'En az 4 karakter'}
                className="w-full pl-3 pr-9 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-900"
              />
              <button
                type="button"
                onClick={() => setShowAdminNewPw((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800"
                aria-label={showAdminNewPw ? 'Gizle' : 'Göster'}
              >
                {showAdminNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </label>

          <label className="space-y-1 text-xs flex-1 min-w-[180px]">
            <span className="font-medium text-slate-600">
              {de ? 'Passwort bestätigen' : 'Parolayı Doğrula'}
            </span>
            <div className="relative">
              <input
                type={showAdminConfirmPw ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder={de ? 'Wiederholen' : 'Tekrar girin'}
                className="w-full pl-3 pr-9 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-900"
              />
              <button
                type="button"
                onClick={() => setShowAdminConfirmPw((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800"
                aria-label={showAdminConfirmPw ? 'Gizle' : 'Göster'}
              >
                {showAdminConfirmPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </label>

          <button
            type="submit"
            disabled={pwSaving}
            className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50"
          >
            {pwSaving
              ? '...'
              : de
                ? 'Passwort speichern'
                : 'Parolayı Kaydet'}
          </button>

          {hasAdminPassword && (
            <button
              type="button"
              onClick={onDisableAdminPassword}
              className="px-3 py-2 text-xs font-medium text-rose-700 border border-rose-200 rounded-lg hover:bg-rose-50"
            >
              {de ? 'Entfernen' : 'Parolayı Kaldır'}
            </button>
          )}
        </form>
        {pwMessage && (
          <div className="px-5 pb-4 text-xs font-medium text-emerald-700">
            {pwMessage}
          </div>
        )}
      </section>

      {/* Pending Requests */}
      <section
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        style={getBorderStyle('loginPending')}
      >
        <div
          onClick={(e) =>
            handleStyleTargetClick(
              e,
              'loginPending',
              'login:pending:header',
              de ? 'Offene Anfragen' : 'Bekleyen Talepler'
            )
          }
          className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between"
          style={getStyle('login:pending:header', { backgroundColor: '#f8fafc' })}
        >
          <div className="flex items-center gap-2">
            <Mail className="w-4 h-4 text-amber-600" />
            <h2 className="text-sm font-bold">
              {de ? 'Offene Beitrittsanfragen' : 'Bekleyen Giriş Talepleri'} ({pending.length})
            </h2>
          </div>
          {renderPaletteBtn('loginPending', de ? 'Anfragen' : 'Bekleyen Talepler')}
        </div>

        {pending.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">
            {de
              ? 'Derzeit keine offenen Anfragen.'
              : 'Şu anda bekleyen yeni üyelik talebi bulunmuyor.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {pending.map((req) => (
              <div
                key={req.uid}
                className="p-5 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="text-sm font-bold text-slate-900">
                    {req.displayName} ·{' '}
                    <span className="font-normal text-slate-600">{req.email}</span>
                  </div>
                  <div className="text-xs text-slate-600">
                    {de ? 'Wohnung' : 'Talep Edilen Daire'}:{' '}
                    <strong>{getAptName(req.apartmentId)}</strong>
                  </div>
                  {req.note && (
                    <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 mt-1">
                      &ldquo;{req.note}&rdquo;
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onDeleteRequest(req)}
                    className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                    title={de ? 'Löschen' : 'Talebi Sil'}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRejectRequest(req)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white border border-rose-300 text-rose-700 rounded-lg hover:bg-rose-50"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    {de ? 'Ablehnen' : 'Reddet'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onApproveRequest(req)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-emerald-600 text-white rounded-lg hover:bg-emerald-700"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {de ? 'Freigeben' : 'Onayla'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Approved Members with App Passcode Eye Toggle & Edit */}
      <section
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        style={getBorderStyle('loginMembers')}
      >
        <div
          onClick={(e) =>
            handleStyleTargetClick(
              e,
              'loginMembers',
              'login:members:header',
              de ? 'Mitgliederliste' : 'Kayıtlı Üyeler'
            )
          }
          className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2"
          style={getStyle('login:members:header', { backgroundColor: '#f8fafc' })}
        >
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-emerald-600" />
            <h2 className="text-sm font-bold">
              {de ? 'Registrierte Mitglieder' : 'Kayıtlı Üyeler'} ({members.length})
            </h2>
          </div>
          <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
            {members.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const anyHidden = members.some(
                    (m) => memberPasscodes[m.uid] && !revealedUids[m.uid]
                  );
                  const next: Record<string, boolean> = {};
                  members.forEach((m) => {
                    next[m.uid] = anyHidden;
                  });
                  setRevealedUids(next);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                title={
                  de
                    ? 'Alle Passwörter anzeigen / verbergen'
                    : 'Tüm Parolaları Göster / Gizle'
                }
              >
                {members.some((m) => memberPasscodes[m.uid] && !revealedUids[m.uid]) ? (
                  <Eye className="w-3.5 h-3.5 text-blue-700" />
                ) : (
                  <EyeOff className="w-3.5 h-3.5 text-slate-700" />
                )}
                <span>
                  {members.some((m) => memberPasscodes[m.uid] && !revealedUids[m.uid])
                    ? de
                      ? 'Alle zeigen'
                      : 'Tümünü Göster'
                    : de
                      ? 'Alle verbergen'
                      : 'Tümünü Gizle'}
                </span>
              </button>
            )}
            {renderPaletteBtn('loginMembers', de ? 'Mitglieder' : 'Üyeler')}
          </div>
        </div>

        {memberPwFeedback && (
          <div className="px-5 py-2.5 bg-emerald-50 border-b border-emerald-200 text-xs font-medium text-emerald-800">
            {memberPwFeedback}
          </div>
        )}

        <div className="px-5 py-2 bg-slate-50/70 border-b border-slate-200 text-[11px] text-slate-500">
          {de
            ? 'Hinweis: Hier verwaltete Passwörter sind App-Zugangscodes (nicht Google-Passwörter). Nur Sie als Admin und das jeweilige Mitglied sehen den Code.'
            : 'Not: Buradaki parolalar uygulama erişim şifreleridir (Google şifresi değildir). Yalnızca Admin ve ilgili üyenin kendisi görebilir.'}
        </div>

        {members.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">
            {de
              ? 'Noch keine freigegebenen Mitglieder.'
              : 'Henüz onaylanmış üye yok.'}
          </div>
        ) : (
          <>
          {/* Mobile-friendly Member Cards with Always-Visible Eye Toggle */}
          <div className="md:hidden divide-y divide-slate-200">
            {members.map((m) => {
              const pwRec = memberPasscodes[m.uid];
              const isRevealed = Boolean(revealedUids[m.uid]);
              const isEditingThis = editingPwUid === m.uid;

              return (
                <div
                  key={`mob-${m.uid}`}
                  onClick={(e) =>
                    handleStyleTargetClick(
                      e,
                      'loginMembers',
                      `login:member:${m.uid}`,
                      m.displayName
                    )
                  }
                  style={getStyle(`login:member:${m.uid}`)}
                  className="p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {renderAvatarCircle(m.uid, m.displayName, 'w-9 h-9 text-xs')}
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900 truncate">
                          {m.displayName}
                        </div>
                        <div className="text-xs text-slate-500 truncate">{m.email}</div>
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-semibold shrink-0 ${
                        m.status === 'approved' ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {m.status === 'approved'
                        ? de
                          ? 'Aktiv'
                          : 'Onaylı'
                        : de
                          ? 'Gesperrt'
                          : 'Askıda'}
                    </span>
                  </div>

                  {/* Password row with prominent Eye button */}
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                    <span className="text-[11px] font-semibold text-slate-600">
                      {de ? 'App-Passwort:' : 'Parola:'}
                    </span>
                    {isEditingThis ? (
                      <div className="flex items-center gap-1.5 flex-1 justify-end">
                        <div className="relative">
                          <input
                            type={showEditPwValue ? 'text' : 'password'}
                            value={editingPwValue}
                            onChange={(e) => setEditingPwValue(e.target.value)}
                            placeholder={de ? 'Min. 4' : 'Min 4'}
                            className="w-28 pl-2 pr-7 py-1.5 text-xs border border-slate-300 rounded bg-white text-slate-900 font-mono-num"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => setShowEditPwValue((v) => !v)}
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-600"
                            aria-label={showEditPwValue ? 'Gizle' : 'Göster'}
                          >
                            {showEditPwValue ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                        <button
                          type="button"
                          disabled={savingMemberPwUid === m.uid}
                          onClick={() => handleSaveEditedMemberPw(m.uid)}
                          className="p-1.5 rounded bg-emerald-600 text-white"
                        >
                          <Save className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPwUid(null);
                            setEditingPwValue('');
                          }}
                          className="p-1.5 rounded text-slate-500 hover:bg-slate-200"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        {pwRec ? (
                          <span className="font-mono-num text-xs font-semibold bg-white border border-slate-300 px-2.5 py-1 rounded">
                            {isRevealed ? pwRec.passcode : '••••••'}
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-500 italic bg-white border border-dashed border-slate-300 px-2 py-1 rounded">
                            {de ? 'Nicht gesetzt' : 'Belirlenmedi'}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (pwRec) {
                              setRevealedUids((prev) => ({
                                ...prev,
                                [m.uid]: !prev[m.uid],
                              }));
                            } else {
                              setEditingPwUid(m.uid);
                              setEditingPwValue('');
                              setShowEditPwValue(true);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 bg-white text-slate-800 font-medium text-xs hover:bg-slate-100"
                          title={
                            pwRec
                              ? isRevealed
                                ? de
                                  ? 'Verbergen'
                                  : 'Gizle'
                                : de
                                  ? 'Anzeigen'
                                  : 'Göster'
                              : de
                                ? 'Noch kein Passwort — klicken zum Setzen'
                                : 'Parola yok — belirlemek için tıklayın'
                          }
                          aria-label={isRevealed ? 'Gizle' : 'Göster'}
                        >
                          {pwRec && isRevealed ? (
                            <EyeOff className="w-4 h-4 text-slate-700" />
                          ) : (
                            <Eye className="w-4 h-4 text-blue-700" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPwUid(m.uid);
                            setEditingPwValue(pwRec?.passcode || '');
                            setShowEditPwValue(true);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded border border-slate-300 bg-white text-slate-700"
                        >
                          <KeyRound className="w-3 h-3" />
                          {pwRec
                            ? de
                              ? 'Ändern'
                              : 'Değiştir'
                            : de
                              ? 'Setzen'
                              : 'Belirle'}
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <select
                      value={m.apartmentId}
                      onChange={(e) =>
                        onUpdateMember(m, { apartmentId: e.target.value })
                      }
                      className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-900"
                    >
                      {apartments.map((apt) => (
                        <option key={apt.id} value={apt.id}>
                          {apt.name}
                        </option>
                      ))}
                    </select>
                    {m.status === 'approved' ? (
                      <button
                        type="button"
                        onClick={() => onUpdateMember(m, { status: 'revoked' })}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-700 border border-rose-200 rounded-lg"
                      >
                        <UserX className="w-3.5 h-3.5" />
                        {de ? 'Sperren' : 'Kaldır'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onUpdateMember(m, { status: 'approved' })}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-700 border border-emerald-200 rounded-lg"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {de ? 'Aktivieren' : 'Onayla'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-600 text-xs border-b border-slate-200">
                  <th className="text-left font-semibold px-4 py-2.5">
                    {de ? 'Name' : 'Ad Soyad'}
                  </th>
                  <th className="text-left font-semibold px-4 py-2.5">
                    {de ? 'E-Mail' : 'E-Posta'}
                  </th>
                  <th className="text-left font-semibold px-4 py-2.5">
                    {de ? 'Wohnung' : 'Daire'}
                  </th>
                  <th className="text-left font-semibold px-4 py-2.5">
                    {de ? 'App-Passwort' : 'Parola'}
                  </th>
                  <th className="text-left font-semibold px-4 py-2.5">
                    {de ? 'Status' : 'Durum'}
                  </th>
                  <th className="text-right font-semibold px-4 py-2.5">
                    {de ? 'Aktion' : 'İşlem'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {members.map((m) => {
                  const pwRec = memberPasscodes[m.uid];
                  const isRevealed = Boolean(revealedUids[m.uid]);
                  const isEditingThis = editingPwUid === m.uid;

                  return (
                    <tr
                      key={m.uid}
                      onClick={(e) =>
                        handleStyleTargetClick(
                          e,
                          'loginMembers',
                          `login:member:${m.uid}`,
                          m.displayName
                        )
                      }
                      style={getStyle(`login:member:${m.uid}`)}
                    >
                      <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">
                        <div className="flex items-center gap-2.5">
                          {renderAvatarCircle(m.uid, m.displayName, 'w-8 h-8 text-[11px]')}
                          <span>{m.displayName}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-600 text-xs whitespace-nowrap">
                        {m.email}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <select
                          value={m.apartmentId}
                          onChange={(e) =>
                            onUpdateMember(m, { apartmentId: e.target.value })
                          }
                          className="px-2.5 py-1 text-xs border border-slate-300 rounded bg-white text-slate-900"
                        >
                          {apartments.map((apt) => (
                            <option key={apt.id} value={apt.id}>
                              {apt.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {isEditingThis ? (
                          <div className="inline-flex items-center gap-1.5">
                            <div className="relative">
                              <input
                                type={showEditPwValue ? 'text' : 'password'}
                                value={editingPwValue}
                                onChange={(e) => setEditingPwValue(e.target.value)}
                                placeholder={de ? 'Min. 4' : 'Min 4'}
                                className="w-28 pl-2 pr-7 py-1 text-xs border border-slate-300 rounded bg-white text-slate-900 font-mono-num"
                                autoFocus
                              />
                              <button
                                type="button"
                                onClick={() => setShowEditPwValue((v) => !v)}
                                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800"
                              >
                                {showEditPwValue ? (
                                  <EyeOff className="w-3 h-3" />
                                ) : (
                                  <Eye className="w-3 h-3" />
                                )}
                              </button>
                            </div>
                            <button
                              type="button"
                              disabled={savingMemberPwUid === m.uid}
                              onClick={() => handleSaveEditedMemberPw(m.uid)}
                              className="p-1 rounded bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                              title={de ? 'Speichern' : 'Kaydet'}
                            >
                              <Save className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPwUid(null);
                                setEditingPwValue('');
                              }}
                              className="p-1 rounded text-slate-500 hover:bg-slate-100"
                              title={de ? 'Abbrechen' : 'İptal'}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            {pwRec ? (
                              <span className="font-mono-num text-xs bg-slate-100 border border-slate-200 px-2 py-0.5 rounded min-w-[74px] text-center">
                                {isRevealed ? pwRec.passcode : '••••••'}
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-500 italic bg-slate-50 border border-dashed border-slate-300 px-2 py-0.5 rounded">
                                {de ? 'Nicht gesetzt' : 'Yok'}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                if (pwRec) {
                                  setRevealedUids((prev) => ({
                                    ...prev,
                                    [m.uid]: !prev[m.uid],
                                  }));
                                } else {
                                  setEditingPwUid(m.uid);
                                  setEditingPwValue('');
                                  setShowEditPwValue(true);
                                }
                              }}
                              className="p-1.5 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                              title={
                                pwRec
                                  ? isRevealed
                                    ? de
                                      ? 'Verbergen'
                                      : 'Parolayı Gizle'
                                    : de
                                      ? 'Anzeigen'
                                      : 'Parolayı Göster'
                                  : de
                                    ? 'Noch kein Passwort — klicken zum Setzen'
                                    : 'Henüz parola yok — belirlemek için tıklayın'
                              }
                            >
                              {pwRec && isRevealed ? (
                                <EyeOff className="w-4 h-4 text-slate-700" />
                              ) : (
                                <Eye className="w-4 h-4 text-blue-700" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPwUid(m.uid);
                                setEditingPwValue(pwRec?.passcode || '');
                                setShowEditPwValue(true);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                              title={de ? 'Passwort ändern' : 'Parolayı Değiştir'}
                            >
                              <KeyRound className="w-3 h-3" />
                              <span>
                                {pwRec
                                  ? de
                                    ? 'Ändern'
                                    : 'Değiştir'
                                  : de
                                    ? 'Setzen'
                                    : 'Belirle'}
                              </span>
                            </button>
                            {pwRec && (
                              <button
                                type="button"
                                onClick={() => onDeleteMemberPasscode(m.uid)}
                                className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                                title={de ? 'Passwort entfernen' : 'Parolayı Kaldır'}
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap">
                        {m.status === 'approved' ? (
                          <span className="text-emerald-700 font-semibold">
                            {de ? 'Aktiv' : 'Onaylı'}
                          </span>
                        ) : (
                          <span className="text-rose-700 font-semibold">
                            {de ? 'Gesperrt' : 'Askıda'}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {m.status === 'approved' ? (
                          <button
                            type="button"
                            onClick={() => onUpdateMember(m, { status: 'revoked' })}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-rose-700 border border-rose-200 rounded-lg hover:bg-rose-50"
                          >
                            <UserX className="w-3.5 h-3.5" />
                            {de ? 'Sperren' : 'Erişimi Kaldır'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onUpdateMember(m, { status: 'approved' })}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-emerald-700 border border-emerald-200 rounded-lg hover:bg-emerald-50"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {de ? 'Aktivieren' : 'Yeniden Onayla'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>

      {/* Request History */}
      {history.length > 0 && (
        <section
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
          style={getBorderStyle('loginHistory')}
        >
          <div
            onClick={(e) =>
              handleStyleTargetClick(
                e,
                'loginHistory',
                'login:history:header',
                de ? 'Verlauf' : 'İşlem Geçmişi'
              )
            }
            className="px-5 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2"
            style={getStyle('login:history:header', { backgroundColor: '#f8fafc' })}
          >
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-slate-500" />
              <h2 className="text-xs font-semibold">
                {de ? 'Verlauf' : 'İşlem Geçmişi'} ({history.length})
              </h2>
            </div>
            {renderPaletteBtn('loginHistory', de ? 'Verlauf' : 'Geçmiş')}
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {history.map((h) => (
              <div
                key={h.uid}
                className="px-5 py-2.5 flex items-center justify-between text-slate-600"
              >
                <span>
                  {h.displayName} ({h.email}) · {getAptName(h.apartmentId)}
                </span>
                <div className="flex items-center gap-3">
                  <span
                    className={
                      h.status === 'approved'
                        ? 'text-emerald-700 font-medium'
                        : 'text-rose-700 font-medium'
                    }
                  >
                    {h.status === 'approved'
                      ? de
                        ? 'Freigegeben'
                        : 'Onaylandı'
                      : de
                        ? 'Abgelehnt'
                        : 'Reddedildi'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onDeleteRequest(h)}
                    className="text-slate-400 hover:text-rose-600"
                    title={de ? 'Löschen' : 'Kaydı Sil'}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {activeColorTarget && (
        <ColorPopover
          lang={lang}
          targetLabel={activeColorTarget.label}
          currentStyle={cellStyles[activeColorTarget.key] || {}}
          scope={colorScope}
          hasRowScope={Boolean(activeColorTarget.rowKeys?.length)}
          hasColScope={Boolean(activeColorTarget.colKeys?.length)}
          onScopeChange={setColorScope}
          onChange={(next) => {
            const keys =
              colorScope === 'row' && activeColorTarget.rowKeys?.length
                ? activeColorTarget.rowKeys
                : colorScope === 'col' && activeColorTarget.colKeys?.length
                  ? activeColorTarget.colKeys
                  : [activeColorTarget.key];
            updateCellStylesBatch(keys, next);
          }}
          onReset={() => {
            const keys =
              colorScope === 'row' && activeColorTarget.rowKeys?.length
                ? activeColorTarget.rowKeys
                : colorScope === 'col' && activeColorTarget.colKeys?.length
                  ? activeColorTarget.colKeys
                  : [activeColorTarget.key];
            resetCellStylesBatch(keys);
          }}
          onClose={() => setActiveColorTarget(null)}
        />
      )}
      {avatarCameraOpen && (
        <CameraScannerModal
          lang={lang}
          title={de ? 'Profilbild aufnehmen oder wählen' : 'Profil Fotoğrafı Çek veya Seç'}
          defaultMode="photo"
          showFormatToggle={false}
          confirmLabel={de ? 'Als Profilbild speichern' : 'Profil Fotoğrafı Yap'}
          onCapture={(file) => handleAvatarFileSelected(file)}
          onClose={() => setAvatarCameraOpen(false)}
        />
      )}
    </div>
  );
};
