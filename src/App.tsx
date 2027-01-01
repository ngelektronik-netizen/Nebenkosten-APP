import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  Calendar,
  Check,
  Clock,
  Eye,
  EyeOff,
  FolderArchive,
  History,
  KeyRound,
  LogIn,
  LogOut,
  MessageSquare,
  Palette,
  Receipt,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  User,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  waitForPendingWrites,
  writeBatch,
} from 'firebase/firestore';
import {
  OperationType,
  PRIMARY_ADMIN_EMAIL,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  isPrimaryAdminEmail,
} from './lib/firebase';
import {
  DEFAULT_BUILDING_CONFIG,
  createDefaultNebenkostenYear,
  createDefaultWasteCalendarYear,
} from './lib/defaults';
import { generateBurscheidScheduleEvents, getWasteTypeLabel } from './lib/nrwCalendar';
import type {
  AccessRequest,
  ArchivDoc,
  BuildingConfig,
  CellStyleOverride,
  InfoMessage,
  KasseEntry,
  KasseEntryType,
  MemberAvatar,
  MemberPasscodeRecord,
  MemberRecord,
  NebenkostenYearData,
  PresenceRecord,
  PrintSelection,
  RevisionPage,
  RevisionRecord,
  WasteCalendarYearData,
  WasteEvent,
} from './types/app';
import { PRESENCE_HEARTBEAT_MS, filterOnlineUsers } from './lib/presence';
import { NebenkostenPage } from './components/NebenkostenPage';
import { WasteCalendarPage } from './components/WasteCalendarPage';
import { KassePage } from './components/KassePage';
import { ArchivPage } from './components/ArchivPage';
import { InfoChatPage } from './components/InfoChatPage';
import { MembersAdminPage } from './components/MembersAdminPage';
import { ColorPopover } from './components/ColorPopover';
import { PrintModal } from './components/PrintModal';
import { PrintSheet } from './components/PrintSheet';
import { RevisionModal } from './components/RevisionModal';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { getCanonicalAppUrl } from './lib/appUrl';
import { type Lang, useT } from './lib/i18n';
import { deleteReceiptPhoto } from './lib/receipts';
import {
  ACTIVE_TAB_STORAGE_KEY,
  SELECTED_YEAR_STORAGE_KEY,
  getDefaultYears,
  resolveFallbackSelectedYear,
  resolveInitialActiveTab,
  resolveInitialSelectedYear,
} from './lib/yearSelection';

type ActiveTab = 'nebenkosten' | 'waste' | 'kasse' | 'archiv' | 'info' | 'members';

const VALID_TABS: readonly ActiveTab[] = [
  'nebenkosten',
  'waste',
  'kasse',
  'archiv',
  'info',
  'members',
];

const DEFAULT_YEARS = getDefaultYears();

function isUnlockFlagSet(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1' || sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function setUnlockFlag(key: string, remember: boolean): void {
  try {
    if (remember) {
      localStorage.setItem(key, '1');
      sessionStorage.removeItem(key);
    } else {
      sessionStorage.setItem(key, '1');
      localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors in restricted webviews
  }
}

function clearUnlockFlag(key: string): void {
  try {
    localStorage.removeItem(key);
    sessionStorage.removeItem(key);
  } catch {
    // ignore
  }
}

interface UndoSnapshot {
  year: number;
  building: BuildingConfig;
  yearData: NebenkostenYearData;
  calendarData: WasteCalendarYearData;
  wasteEvents: WasteEvent[];
}

interface AdminSettingsDoc {
  uid: string;
  passwordHash: string;
  salt: string;
  enabled: boolean;
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminSettings, setAdminSettings] = useState<AdminSettingsDoc | null>(null);
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const [rememberAdmin, setRememberAdmin] = useState(true);
  const [adminUnlockInput, setAdminUnlockInput] = useState('');
  const [adminUnlockError, setAdminUnlockError] = useState<string | null>(null);
  const [showAdminUnlockPw, setShowAdminUnlockPw] = useState(false);
  const [showFirstAdminPwPrompt, setShowFirstAdminPwPrompt] = useState(false);
  const [firstAdminPw, setFirstAdminPw] = useState('');
  const [firstAdminPwConfirm, setFirstAdminPwConfirm] = useState('');
  const [firstAdminPwMsg, setFirstAdminPwMsg] = useState<string | null>(null);

  const [memberRecord, setMemberRecord] = useState<MemberRecord | null>(null);
  const [myRequest, setMyRequest] = useState<AccessRequest | null>(null);
  const [myPasscodeRecord, setMyPasscodeRecord] = useState<MemberPasscodeRecord | null>(null);
  const [memberUnlocked, setMemberUnlocked] = useState(true);
  const [rememberMember, setRememberMember] = useState(true);
  const [memberUnlockInput, setMemberUnlockInput] = useState('');
  const [memberUnlockError, setMemberUnlockError] = useState<string | null>(null);
  const [showMemberUnlockPw, setShowMemberUnlockPw] = useState(false);
  const [showForgotPwForm, setShowForgotPwForm] = useState(false);
  const [forgotNewPw, setForgotNewPw] = useState('');
  const [forgotNewPwConfirm, setForgotNewPwConfirm] = useState('');
  const [showForgotNewPw, setShowForgotNewPw] = useState(false);
  const [forgotPwMsg, setForgotPwMsg] = useState<string | null>(null);
  const [savingForgotPw, setSavingForgotPw] = useState(false);
  const [roleLoading, setRoleLoading] = useState(true);

  // Global app chrome color palette state
  const [globalPaletteOpen, setGlobalPaletteOpen] = useState(false);
  const [globalColorTarget, setGlobalColorTarget] = useState<{
    key: string;
    label: string;
  } | null>(null);

  const [lang, setLang] = useState<Lang>(() => {
    if (typeof window === 'undefined') return 'de';
    return localStorage.getItem('app_lang_v2') === 'tr' ? 'tr' : 'de';
  });
  const t = useT(lang);

  const handleChangeLang = (next: Lang) => {
    setLang(next);
    localStorage.setItem('app_lang_v2', next);
  };

  const [syncing, setSyncing] = useState(false);
  const [syncPanelOpen, setSyncPanelOpen] = useState(false);
  const [syncResult, setSyncResult] = useState<{
    ok: boolean;
    time: string;
    error?: string;
  } | null>(null);
  const [githubStatus, setGithubStatus] = useState<{
    checkedAt: string;
    hasLocalGit: boolean;
    remoteConfigured: boolean;
    repo: string | null;
    branch: string | null;
    localCommit: string | null;
    remoteCommit: string | null;
    remoteCommitMessage?: string | null;
    remoteCommitDate?: string | null;
    dirtyCount: number;
    state: 'synced' | 'local_changes' | 'out_of_sync' | 'remote_ok' | 'not_configured' | 'error';
    message: string;
  } | null>(null);
  const [autoSyncToast, setAutoSyncToast] = useState<string | null>(null);
  const autoSyncTimerRef = useRef<number | null>(null);
  const autoSyncToastTimerRef = useRef<number | null>(null);

  // Global Speichern button handler registered by the active page
  const globalSaveHandlerRef = useRef<(() => Promise<boolean | void>) | null>(null);
  const registerGlobalSave = useCallback(
    (handler: (() => Promise<boolean | void>) | null) => {
      globalSaveHandlerRef.current = handler;
    },
    []
  );
  const [globalSaving, setGlobalSaving] = useState(false);
  const [globalSavedFlash, setGlobalSavedFlash] = useState(false);

  // Real-time Online Presence state
  const [presenceRecords, setPresenceRecords] = useState<PresenceRecord[]>([]);
  const [onlinePanelOpen, setOnlinePanelOpen] = useState(false);
  const [presenceNowMs, setPresenceNowMs] = useState<number>(() => Date.now());

  // Waste pickup push notifications & targeted family alert state
  const [notificationsEnabled, setNotificationsEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      localStorage.getItem('waste_notify_enabled') === '1' &&
      'Notification' in window &&
      Notification.permission === 'granted'
    );
  });
  const [notificationNotice, setNotificationNotice] = useState<string | null>(null);
  const [wasteAlert, setWasteAlert] = useState<{
    isToday: boolean;
    date: string;
    labels: string[];
    responsibleAptId: string;
    responsibleName: string;
  } | null>(null);
  const [wasteAlertDismissed, setWasteAlertDismissed] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>(() => {
    if (typeof window === 'undefined') return 'nebenkosten';
    try {
      return resolveInitialActiveTab(
        localStorage.getItem(ACTIVE_TAB_STORAGE_KEY),
        VALID_TABS,
        'nebenkosten'
      );
    } catch {
      return 'nebenkosten';
    }
  });
  const [availableYears, setAvailableYears] = useState<number[]>(DEFAULT_YEARS);
  const [selectedYear, setSelectedYear] = useState<number>(() => {
    if (typeof window === 'undefined') return resolveInitialSelectedYear(null);
    try {
      return resolveInitialSelectedYear(
        localStorage.getItem(SELECTED_YEAR_STORAGE_KEY)
      );
    } catch {
      return resolveInitialSelectedYear(null);
    }
  });
  const [selectedMonth, setSelectedMonth] = useState<number>(
    new Date().getMonth() + 1
  );

  useEffect(() => {
    try {
      localStorage.setItem(SELECTED_YEAR_STORAGE_KEY, String(selectedYear));
    } catch {
      // ignore storage errors in restricted webviews
    }
  }, [selectedYear]);

  useEffect(() => {
    try {
      localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, activeTab);
    } catch {
      // ignore storage errors in restricted webviews
    }
  }, [activeTab]);

  const [building, setBuilding] = useState<BuildingConfig>(DEFAULT_BUILDING_CONFIG);
  const [yearData, setYearData] = useState<NebenkostenYearData>(() =>
    createDefaultNebenkostenYear(selectedYear)
  );
  const [editingBlanko, setEditingBlanko] = useState(false);
  const [blankoData, setBlankoData] = useState<NebenkostenYearData>(() => ({
    ...createDefaultNebenkostenYear(2000),
  }));
  const [previousYearData, setPreviousYearData] =
    useState<NebenkostenYearData | null>(null);
  const [allYearsNebenkostenData, setAllYearsNebenkostenData] = useState<
    NebenkostenYearData[]
  >([]);
  const [calendarData, setCalendarData] = useState<WasteCalendarYearData>(() =>
    createDefaultWasteCalendarYear(selectedYear)
  );
  const [wasteEvents, setWasteEvents] = useState<WasteEvent[]>([]);
  const [kasseEntries, setKasseEntries] = useState<KasseEntry[]>([]);
  const [archivDocs, setArchivDocs] = useState<ArchivDoc[]>([]);
  const [memberAvatars, setMemberAvatars] = useState<Record<string, MemberAvatar>>({});
  const [infoMessages, setInfoMessages] = useState<InfoMessage[]>([]);
  const [kasseToast, setKasseToast] = useState<string | null>(null);
  const infoInitialLoadedRef = useRef(false);
  const lastSeenInfoMsgIdRef = useRef<string | null>(null);
  const [undoStack, setUndoStack] = useState<UndoSnapshot[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  // Admin management lists
  const [allRequests, setAllRequests] = useState<AccessRequest[]>([]);
  const [allMembers, setAllMembers] = useState<MemberRecord[]>([]);
  const [allMemberPasscodes, setAllMemberPasscodes] = useState<
    Record<string, MemberPasscodeRecord>
  >({});

  // Request form state for non-approved users
  const [reqName, setReqName] = useState('');
  const [reqApartmentId, setReqApartmentId] = useState('nihat');
  const [reqNote, setReqNote] = useState('');
  const [submittingReq, setSubmittingReq] = useState(false);

  // Print & Screenshot state
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [printModalMode, setPrintModalMode] = useState<'print' | 'screenshot'>('print');
  const [printMode, setPrintMode] = useState(false);
  const [autoScreenshot, setAutoScreenshot] = useState(false);
  const [printSelection, setPrintSelection] = useState<PrintSelection>({
    monthly: true,
    providers: true,
    quarterly: true,
    quarterlySettlement: true,
    settlement: true,
    steuererklaerung: false,
    wasteMonthly: false,
    wasteYearly: false,
    kasse: false,
  });

  // Revision History state (Admin only)
  const [showRevisionModal, setShowRevisionModal] = useState(false);
  const [revisionFilter, setRevisionFilter] = useState<RevisionPage | 'all'>('all');
  const [revisions, setRevisions] = useState<RevisionRecord[]>([]);
  const [revisionsLoading, setRevisionsLoading] = useState(false);
  const [restoringRevisionId, setRestoringRevisionId] = useState<string | null>(null);
  const [savingManualRevision, setSavingManualRevision] = useState(false);
  const lastRevisionWriteAtRef = useRef<Record<string, number>>({});

  const openExportModal = (
    mode: 'print' | 'screenshot',
    preset: PrintSelection
  ) => {
    setPrintModalMode(mode);
    setPrintSelection(preset);
    setShowPrintModal(true);
  };

  const seededYearsRef = useRef<Set<string>>(new Set());

  const formatAuthError = (err: unknown): string => {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code: unknown }).code)
        : '';
    const msg = err instanceof Error ? err.message : String(err);

    if (code === 'auth/popup-blocked') {
      return 'Tarayıcı açılır pencereyi (popup) engelledi. Lütfen popup izni verin veya aşağıdaki "Yeni Sekmede Aç" seçeneğini kullanın.';
    }
    if (code === 'auth/popup-closed-by-user') {
      return 'Giriş penceresi tamamlanmadan kapatıldı. Tekrar deneyin.';
    }
    if (code === 'auth/unauthorized-domain') {
      return `Bu alan adı (${window.location.hostname}) Firebase yetkili alan adlarında tanımlı değil. Lütfen uygulamayı yeni sekmede açmayı deneyin veya Firebase Console > Authentication > Settings > Authorized domains bölümüne ekleyin.`;
    }
    if (code === 'auth/operation-not-allowed') {
      return 'Firebase Console üzerinde Google ile Giriş (Sign-in provider) etkinleştirilmemiş.';
    }
    if (code === 'auth/network-request-failed') {
      return 'Ağ bağlantısı hatası. İnternet bağlantınızı kontrol edip tekrar deneyin.';
    }
    return `Giriş yapılamadı (${code || 'hata'}): ${msg}`;
  };

  const handlePopupLogin = async () => {
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      console.error('Google signInWithPopup error:', err);
      setAuthError(formatAuthError(err));
    } finally {
      setSigningIn(false);
    }
  };

  const handleRedirectLogin = async () => {
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInWithRedirect(auth, googleProvider);
    } catch (err) {
      console.error('Google signInWithRedirect error:', err);
      setAuthError(formatAuthError(err));
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    if (user?.uid) {
      if (hasAppAccess) {
        try {
          await updateDoc(doc(db, 'presence', user.uid), {
            online: false,
            lastSeenAt: serverTimestamp(),
          });
        } catch {
          // ignore if offline or already signed out
        }
      }
      clearUnlockFlag(`admin_unlocked_${user.uid}`);
      clearUnlockFlag(`member_unlocked_${user.uid}`);
    }
    setAdminUnlocked(false);
    setMemberUnlocked(true);
    await signOut(auth);
  };

  // 1. Auth Listener + Redirect Result
  useEffect(() => {
    getRedirectResult(auth).catch((err) => {
      console.error('getRedirectResult error:', err);
      setAuthError(formatAuthError(err));
    });

    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
      if (u) {
        setAuthError(null);
        setReqName(u.displayName || u.email?.split('@')[0] || '');
      }
    });
    return unsub;
  }, []);

  // 2. Role & Approval Status Listener
  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setIsAdmin(false);
      setMemberRecord(null);
      setMyRequest(null);
      setMyPasscodeRecord(null);
      setMemberUnlocked(true);
      setRoleLoading(false);
      return;
    }

    setRoleLoading(true);
    let cancelled = false;
    let unsubMember: (() => void) | undefined;
    let unsubReq: (() => void) | undefined;

    const checkRoles = async () => {
      try {
        const isPrimary =
          isPrimaryAdminEmail(user.email) && user.emailVerified;

        let adminDocExists = false;
        if (!isPrimary) {
          try {
            const admSnap = await getDoc(doc(db, 'admins', user.uid));
            adminDocExists = admSnap.exists();
          } catch {
            adminDocExists = false;
          }
        }

        if (cancelled) return;
        const adminFlag = isPrimary || adminDocExists;
        setIsAdmin(adminFlag);

        if (adminFlag) {
          try {
            const settingsSnap = await getDoc(doc(db, 'adminSettings', user.uid));
            if (settingsSnap.exists()) {
              const sData = settingsSnap.data() as AdminSettingsDoc;
              setAdminSettings(sData);
              const unlockedBefore = isUnlockFlagSet(`admin_unlocked_${user.uid}`);
              setAdminUnlocked(!sData.enabled || unlockedBefore);
              setShowFirstAdminPwPrompt(false);
            } else {
              setAdminSettings(null);
              setAdminUnlocked(true);
              setShowFirstAdminPwPrompt(true);
            }
          } catch {
            setAdminSettings(null);
            setAdminUnlocked(true);
          }
          setRoleLoading(false);
          return;
        }

        unsubMember = onSnapshot(
          doc(db, 'members', user.uid),
          (snap) => {
            setMemberRecord(
              snap.exists() ? (snap.data() as MemberRecord) : null
            );
            setRoleLoading(false);
          },
          (err) => {
            handleFirestoreError(err, OperationType.GET, `members/${user.uid}`);
          }
        );

        unsubReq = onSnapshot(
          doc(db, 'accessRequests', user.uid),
          (snap) => {
            setMyRequest(
              snap.exists() ? (snap.data() as AccessRequest) : null
            );
          },
          (err) => {
            handleFirestoreError(
              err,
              OperationType.GET,
              `accessRequests/${user.uid}`
            );
          }
        );
      } catch (err) {
        console.error('Role resolution error:', err);
        setRoleLoading(false);
      }
    };

    checkRoles();

    return () => {
      cancelled = true;
      if (unsubMember) unsubMember();
      if (unsubReq) unsubReq();
    };
  }, [authReady, user]);

  const isApprovedMember = memberRecord?.status === 'approved';
  const hasAppAccess = isAdmin || isApprovedMember;

  // 3. Admin live listeners for Access Requests, Members & Member Passcodes
  useEffect(() => {
    if (!authReady || !user || !isAdmin) {
      setAllRequests([]);
      setAllMembers([]);
      setAllMemberPasscodes({});
      return;
    }

    const reqQuery = query(collection(db, 'accessRequests'), limit(50));
    const unsubReqs = onSnapshot(
      reqQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as AccessRequest);
        setAllRequests(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'accessRequests');
      }
    );

    const memQuery = query(collection(db, 'members'), limit(50));
    const unsubMems = onSnapshot(
      memQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as MemberRecord);
        setAllMembers(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'members');
      }
    );

    const pwQuery = query(collection(db, 'memberPasscodes'), limit(50));
    const unsubPws = onSnapshot(
      pwQuery,
      (snap) => {
        const map: Record<string, MemberPasscodeRecord> = {};
        snap.docs.forEach((d) => {
          const data = d.data() as MemberPasscodeRecord;
          map[data.uid] = data;
        });
        setAllMemberPasscodes(map);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'memberPasscodes');
        } catch {
          // logged by handleFirestoreError
        }
      }
    );

    return () => {
      unsubReqs();
      unsubMems();
      unsubPws();
    };
  }, [authReady, user, isAdmin]);

  // 3b. Approved member's own passcode listener
  useEffect(() => {
    if (!authReady || !user || isAdmin || !isApprovedMember) {
      setMyPasscodeRecord(null);
      setMemberUnlocked(true);
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'memberPasscodes', user.uid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as MemberPasscodeRecord;
          setMyPasscodeRecord(data);
          const unlockedBefore = isUnlockFlagSet(`member_unlocked_${user.uid}`);
          setMemberUnlocked(unlockedBefore);
        } else {
          setMyPasscodeRecord(null);
          setMemberUnlocked(true);
        }
      },
      () => {
        setMyPasscodeRecord(null);
        setMemberUnlocked(true);
      }
    );
    return unsub;
  }, [authReady, user, isAdmin, isApprovedMember]);

  // Auto-unlock member passcode on mobile autofill
  useEffect(() => {
    if (isAdmin || !isApprovedMember || !myPasscodeRecord || memberUnlocked || !user) return;
    if (memberUnlockInput.length < 4) return;
    if (memberUnlockInput === myPasscodeRecord.passcode) {
      setUnlockFlag(`member_unlocked_${user.uid}`, rememberMember);
      setMemberUnlocked(true);
      setMemberUnlockInput('');
      setMemberUnlockError(null);
    }
  }, [memberUnlockInput, myPasscodeRecord, isAdmin, isApprovedMember, memberUnlocked, user, rememberMember]);

  // 4. Load Building Config
  useEffect(() => {
    if (!authReady || !user || !hasAppAccess) return;

    const configRef = doc(db, 'buildingConfig', 'main');
    const unsub = onSnapshot(
      configRef,
      async (snap) => {
        if (snap.exists()) {
          const data = snap.data() as BuildingConfig;
          setBuilding(data);
          // One-time order update: Wohnung 1 Emre, Wohnung 2 Nihat, Wohnung 3 Mevlüt
          const migKey = 'nebenkosten_apt_order_emre_v1';
          const alreadyMigrated = (() => {
            try {
              return localStorage.getItem(migKey) === '1';
            } catch {
              return false;
            }
          })();
          if (
            isAdmin &&
            !alreadyMigrated &&
            !seededYearsRef.current.has(migKey) &&
            Array.isArray(data.apartments)
          ) {
            seededYearsRef.current.add(migKey);
            const ids = data.apartments.map((a) => a.id);
            if (
              ids.length === 3 &&
              ids[0] === 'nihat' &&
              ids[1] === 'mevlut' &&
              ids[2] === 'emre'
            ) {
              const reordered = [
                data.apartments[2],
                data.apartments[0],
                data.apartments[1],
              ];
              setBuilding({ ...data, apartments: reordered });
              try {
                await updateDoc(configRef, {
                  apartments: reordered,
                  updatedAt: serverTimestamp(),
                  updatedBy: user.uid,
                });
                try {
                  localStorage.setItem(migKey, '1');
                } catch {
                  // ignore storage restriction
                }
              } catch {
                // non-fatal, admin can reorder manually in modal
              }
            } else {
              try {
                localStorage.setItem(migKey, '1');
              } catch {
                // ignore storage restriction
              }
            }
          }
        } else if (isAdmin && !seededYearsRef.current.has('building')) {
          seededYearsRef.current.add('building');
          try {
            await setDoc(configRef, {
              ...DEFAULT_BUILDING_CONFIG,
              updatedAt: serverTimestamp(),
              updatedBy: user.uid,
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, 'buildingConfig/main');
          }
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, 'buildingConfig/main');
      }
    );

    return unsub;
  }, [authReady, user, hasAppAccess, isAdmin]);

  // 4b. Discover all persisted years in Firestore (respecting building.deletedYears)
  useEffect(() => {
    if (!authReady || !user || !hasAppAccess) return;
    let cancelled = false;
    const deletedSet = new Set<number>(building.deletedYears || []);
    const loadYears = async () => {
      try {
        const snap = await getDocs(
          query(collection(db, 'nebenkostenYears'), limit(30))
        );
        if (cancelled) return;
        const set = new Set<number>(
          DEFAULT_YEARS.filter((yr) => !deletedSet.has(yr))
        );
        const collectedYearsData: NebenkostenYearData[] = [];
        snap.docs.forEach((d) => {
          const num = parseInt(d.id, 10);
          if (Number.isFinite(num) && num >= 2020 && num <= 2100 && !deletedSet.has(num)) {
            set.add(num);
            const raw = d.data() as NebenkostenYearData;
            if (raw && typeof raw.year === 'number') {
              collectedYearsData.push(raw);
            }
          }
        });
        collectedYearsData.sort((a, b) => a.year - b.year);
        setAllYearsNebenkostenData(collectedYearsData);
        const sorted = Array.from(set).sort((a, b) => a - b);
        if (sorted.length > 0) {
          setAvailableYears(sorted);
          setSelectedYear((cur) => resolveFallbackSelectedYear(cur, sorted));
        }
      } catch {
        // non-fatal, keep defaults
      }
    };
    loadYears();
    return () => {
      cancelled = true;
    };
  }, [authReady, user, hasAppAccess, building.deletedYears]);

  // 5. Load Nebenkosten Year Data
  useEffect(() => {
    if (!authReady || !user || !hasAppAccess) return;

    setDataLoading(true);
    const yearKey = String(selectedYear);
    const docRef = doc(db, 'nebenkostenYears', yearKey);

    const unsub = onSnapshot(
      docRef,
      async (snap) => {
        if (snap.exists()) {
          const loaded = snap.data() as NebenkostenYearData;
          setYearData(loaded);
          setDataLoading(false);
          // Auto-inherit 2026 color combination onto any empty-styled year (Admin only)
          if (
            isAdmin &&
            selectedYear !== 2026 &&
            Object.keys(loaded.cellStyles || {}).length === 0 &&
            !seededYearsRef.current.has(`nk_col_${yearKey}`)
          ) {
            seededYearsRef.current.add(`nk_col_${yearKey}`);
            try {
              const ref2026 = await getDoc(doc(db, 'nebenkostenYears', '2026'));
              if (ref2026.exists()) {
                const styles2026 = (ref2026.data() as NebenkostenYearData).cellStyles;
                if (styles2026 && Object.keys(styles2026).length > 0) {
                  await updateDoc(docRef, {
                    cellStyles: styles2026,
                    updatedAt: serverTimestamp(),
                    updatedBy: user.uid,
                  });
                }
              }
            } catch {
              // non-fatal auto-sync fallback
            }
          }
        } else {
          const def = createDefaultNebenkostenYear(selectedYear);
          setYearData(def);
          setDataLoading(false);
          if (isAdmin && !seededYearsRef.current.has(`nk_${yearKey}`)) {
            seededYearsRef.current.add(`nk_${yearKey}`);
            try {
              await setDoc(docRef, {
                ...def,
                updatedAt: serverTimestamp(),
                updatedBy: user.uid,
              });
            } catch (err) {
              handleFirestoreError(
                err,
                OperationType.CREATE,
                `nebenkostenYears/${yearKey}`
              );
            }
          }
        }
      },
      (err) => {
        setDataLoading(false);
        setDataError(
          err instanceof Error ? err.message : 'Veriler yüklenirken hata oluştu.'
        );
        try {
          handleFirestoreError(
            err,
            OperationType.GET,
            `nebenkostenYears/${yearKey}`
          );
        } catch {
          // logged by handleFirestoreError
        }
      }
    );

    return unsub;
  }, [authReady, user, hasAppAccess, isAdmin, selectedYear]);

  // 5b. Load Previous Year Data (used as default basis for Guthaben / Nachzahlung)
  useEffect(() => {
    if (!authReady || !user || !hasAppAccess) {
      setPreviousYearData(null);
      return;
    }
    const prevKey = String(selectedYear - 1);
    const prevRef = doc(db, 'nebenkostenYears', prevKey);
    const unsub = onSnapshot(
      prevRef,
      (snap) => {
        if (snap.exists()) {
          setPreviousYearData(snap.data() as NebenkostenYearData);
        } else {
          setPreviousYearData(null);
        }
      },
      () => {
        setPreviousYearData(null);
      }
    );
    return unsub;
  }, [authReady, user, hasAppAccess, selectedYear]);

  // 6. Load Waste Calendar Year & Months
  const loadWasteMonths = useCallback(async (yearKey: string) => {
    try {
      const q = query(
        collection(db, 'wasteCalendarYears', yearKey, 'months'),
        limit(12)
      );
      const snap = await getDocs(q);
      const merged: WasteEvent[] = [];
      snap.docs.forEach((d) => {
        const mData = d.data() as { events?: WasteEvent[] };
        if (Array.isArray(mData.events)) {
          merged.push(...mData.events);
        }
      });
      setWasteEvents(merged.sort((a, b) => a.date.localeCompare(b.date)));
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.LIST,
        `wasteCalendarYears/${yearKey}/months`
      );
    }
  }, []);

  useEffect(() => {
    if (!authReady || !user || !hasAppAccess) return;
    const yearKey = String(selectedYear);
    const calRef = doc(db, 'wasteCalendarYears', yearKey);

    const unsub = onSnapshot(
      calRef,
      async (snap) => {
        if (snap.exists()) {
          const data = snap.data() as WasteCalendarYearData;
          setCalendarData({
            ...createDefaultWasteCalendarYear(selectedYear),
            ...data,
            snowWeeklyAssignments: data.snowWeeklyAssignments ?? {},
            snowColor: data.snowColor ?? '#0284c7',
            cellStyles: data.cellStyles ?? {},
          });
          await loadWasteMonths(yearKey);
        } else {
          const defCal = createDefaultWasteCalendarYear(selectedYear);
          const defEvents = generateBurscheidScheduleEvents(selectedYear);
          setCalendarData(defCal);
          setWasteEvents(defEvents);

          if (isAdmin && !seededYearsRef.current.has(`wc_${yearKey}`)) {
            seededYearsRef.current.add(`wc_${yearKey}`);
            try {
              const batch = writeBatch(db);
              batch.set(calRef, {
                ...defCal,
                updatedAt: serverTimestamp(),
                updatedBy: user.uid,
              });
              for (let m = 1; m <= 12; m++) {
                const mKey = String(m).padStart(2, '0');
                const prefix = `${yearKey}-${mKey}-`;
                const mEvents = defEvents.filter((e) => e.date.startsWith(prefix));
                batch.set(
                  doc(db, 'wasteCalendarYears', yearKey, 'months', mKey),
                  {
                    monthKey: mKey,
                    events: mEvents,
                    updatedAt: serverTimestamp(),
                  }
                );
              }
              await batch.commit();
            } catch (err) {
              handleFirestoreError(
                err,
                OperationType.WRITE,
                `wasteCalendarYears/${yearKey}`
              );
            }
          }
        }
      },
      (err) => {
        handleFirestoreError(
          err,
          OperationType.GET,
          `wasteCalendarYears/${yearKey}`
        );
      }
    );

    return unsub;
  }, [authReady, user, hasAppAccess, isAdmin, selectedYear, loadWasteMonths]);

  // 6b. Load Kasse Entries
  useEffect(() => {
    if (!authReady || !user || !hasAppAccess) {
      setKasseEntries([]);
      return;
    }
    const q = query(collection(db, 'kasseEntries'), limit(500));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as KasseEntry);
        setKasseEntries(list);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'kasseEntries');
        } catch {
          // logged by handleFirestoreError
        }
      }
    );
    return unsub;
  }, [authReady, user, hasAppAccess]);

  // 6b-2. Load Archiv PDF Docs (real-time)
  useEffect(() => {
    if (!authReady || !user || !hasAppAccess) {
      setArchivDocs([]);
      return;
    }
    const q = query(
      collection(db, 'archivDocs'),
      orderBy('seq', 'desc'),
      limit(200)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setArchivDocs(snap.docs.map((d) => d.data() as ArchivDoc));
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'archivDocs');
        } catch {
          // logged by handleFirestoreError
        }
      }
    );
    return unsub;
  }, [authReady, user, hasAppAccess]);

  // 6b-3. Load Member Profile Avatars (real-time)
  useEffect(() => {
    if (!authReady || !user || !hasAppAccess) {
      setMemberAvatars({});
      return;
    }
    const q = query(collection(db, 'memberAvatars'), limit(100));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const map: Record<string, MemberAvatar> = {};
        snap.docs.forEach((d) => {
          const data = d.data() as MemberAvatar;
          map[data.uid || d.id] = data;
        });
        setMemberAvatars(map);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'memberAvatars');
        } catch {
          // logged by handleFirestoreError
        }
      }
    );
    return unsub;
  }, [authReady, user, hasAppAccess]);

  // 6b-4. Online Presence heartbeat + real-time listener (bounded limit 30)
  useEffect(() => {
    if (!authReady || !user || !hasAppAccess) {
      setPresenceRecords([]);
      return;
    }

    const displayName = (
      isAdmin
        ? user.displayName || user.email?.split('@')[0] || 'Admin'
        : memberRecord?.displayName || user.displayName || user.email?.split('@')[0] || 'Mitglied'
    ).slice(0, 100);
    const apartmentId = isAdmin ? 'admin' : (memberRecord?.apartmentId || '').slice(0, 64);
    const role: 'admin' | 'member' = isAdmin ? 'admin' : 'member';
    const presRef = doc(db, 'presence', user.uid);

    const writePresence = (online: boolean) => {
      void setDoc(
        presRef,
        {
          uid: user.uid,
          displayName,
          apartmentId,
          role,
          online,
          lastSeenAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {
        // non-fatal heartbeat failure (e.g., offline)
      });
    };

    writePresence(true);

    const heartbeatTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        writePresence(true);
      }
      setPresenceNowMs(Date.now());
    }, PRESENCE_HEARTBEAT_MS);

    const tickTimer = window.setInterval(() => {
      setPresenceNowMs(Date.now());
    }, 30_000);

    const onVisibility = () => {
      writePresence(document.visibilityState === 'visible');
      setPresenceNowMs(Date.now());
    };
    const onBeforeUnload = () => {
      writePresence(false);
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('beforeunload', onBeforeUnload);

    const q = query(collection(db, 'presence'), limit(30));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setPresenceRecords(snap.docs.map((d) => d.data() as PresenceRecord));
        setPresenceNowMs(Date.now());
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'presence');
        } catch {
          // logged by handleFirestoreError
        }
      }
    );

    return () => {
      window.clearInterval(heartbeatTimer);
      window.clearInterval(tickTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beforeunload', onBeforeUnload);
      unsub();
    };
  }, [authReady, user, hasAppAccess, isAdmin, memberRecord?.displayName, memberRecord?.apartmentId]);

  // 6c. Load Info Chatroom Messages (real-time for all approved members & admins) + live Kasse alerts
  useEffect(() => {
    if (!authReady || !user || !hasAppAccess) {
      setInfoMessages([]);
      infoInitialLoadedRef.current = false;
      lastSeenInfoMsgIdRef.current = null;
      return;
    }
    const q = query(
      collection(db, 'infoMessages'),
      orderBy('createdAt', 'desc'),
      limit(150)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as InfoMessage);
        setInfoMessages(list);

        if (list.length > 0) {
          const newest = list[0];
          if (!infoInitialLoadedRef.current) {
            infoInitialLoadedRef.current = true;
            lastSeenInfoMsgIdRef.current = newest.id;
          } else if (newest.id !== lastSeenInfoMsgIdRef.current) {
            lastSeenInfoMsgIdRef.current = newest.id;
            if (newest.senderUid !== user.uid && newest.text.startsWith('💶')) {
              setKasseToast(newest.text);
              sendBrowserNotification(
                lang === 'de' ? 'Kasse aktualisiert' : 'Kasa Güncellendi',
                newest.text,
                `kasse_${newest.id}`
              );
            }
          }
        } else if (!infoInitialLoadedRef.current) {
          infoInitialLoadedRef.current = true;
        }
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'infoMessages');
        } catch {
          // logged by handleFirestoreError
        }
      }
    );
    return unsub;
  }, [authReady, user, hasAppAccess, lang]);

  // 6c-2. Load reusable Blanko template (stored inside nebenkostenYears/blanko with year: 2000)
  useEffect(() => {
    if (!authReady || !user || !hasAppAccess || !isAdmin) return;
    const ref = doc(db, 'nebenkostenYears', 'blanko');
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          setBlankoData(snap.data() as NebenkostenYearData);
        }
      },
      () => {
        // non-fatal if blanko doesn't exist yet
      }
    );
    return unsub;
  }, [authReady, user, hasAppAccess, isAdmin]);

  // 6d. Today/Tomorrow Waste Pickup Reminder Check (targeted to responsible family's members + Admin)
  useEffect(() => {
    if (!authReady || !user || !hasAppAccess) {
      setWasteAlert(null);
      return;
    }
    let cancelled = false;
    const checkUpcomingPickup = async () => {
      try {
        const now = new Date();
        const tomorrow = new Date(now);
        tomorrow.setDate(now.getDate() + 1);
        const fmt = (d: Date) =>
          `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const todayIso = fmt(now);
        const tomorrowIso = fmt(tomorrow);
        const curYear = String(now.getFullYear());
        const curMonth = String(now.getMonth() + 1).padStart(2, '0');
        const tomYear = String(tomorrow.getFullYear());
        const tomMonth = String(tomorrow.getMonth() + 1).padStart(2, '0');

        const [calSnap, curMonthSnap] = await Promise.all([
          getDoc(doc(db, 'wasteCalendarYears', curYear)),
          getDoc(doc(db, 'wasteCalendarYears', curYear, 'months', curMonth)),
        ]);
        if (cancelled || !calSnap.exists()) return;

        const calDoc = calSnap.data() as WasteCalendarYearData;
        const eventsPool: WasteEvent[] = [];
        if (curMonthSnap.exists()) {
          const mData = curMonthSnap.data() as { events?: WasteEvent[] };
          if (Array.isArray(mData.events)) eventsPool.push(...mData.events);
        }
        if (tomYear !== curYear || tomMonth !== curMonth) {
          const tomSnap = await getDoc(
            doc(db, 'wasteCalendarYears', tomYear, 'months', tomMonth)
          );
          if (tomSnap.exists()) {
            const tmData = tomSnap.data() as { events?: WasteEvent[] };
            if (Array.isArray(tmData.events)) eventsPool.push(...tmData.events);
          }
        }

        const todayEvents = eventsPool.filter((e) => e.date === todayIso);
        const tomorrowEvents = eventsPool.filter((e) => e.date === tomorrowIso);
        const hitEvents = todayEvents.length > 0 ? todayEvents : tomorrowEvents;
        if (hitEvents.length === 0) {
          setWasteAlert(null);
          return;
        }
        const isToday = todayEvents.length > 0;
        const hitDate = isToday ? todayIso : tomorrowIso;
        const hitMonthKey = hitDate.slice(5, 7);
        const responsibleAptId = calDoc.monthlyAssignments?.[hitMonthKey] || '';
        const myAptId = memberRecord?.apartmentId || '';

        // Deliver alert only to the responsible family's members (or Admin)
        if (!isAdmin && (!responsibleAptId || myAptId !== responsibleAptId)) {
          setWasteAlert(null);
          return;
        }

        const aptObj = building.apartments.find((a) => a.id === responsibleAptId);
        const responsibleName = aptObj?.name || responsibleAptId || '—';
        const labels = Array.from(
          new Set(hitEvents.map((e) => getWasteTypeLabel(e.type, lang)))
        );

        setWasteAlert({
          isToday,
          date: hitDate,
          labels,
          responsibleAptId,
          responsibleName,
        });

        // Fire native Android/Browser Notification once per day when enabled & granted
        if (
          typeof window !== 'undefined' &&
          'Notification' in window &&
          Notification.permission === 'granted' &&
          localStorage.getItem('waste_notify_enabled') === '1'
        ) {
          const dedupeKey = `waste_notified_${hitDate}_${isToday ? 't' : 'tm'}`;
          if (localStorage.getItem(dedupeKey) !== '1') {
            localStorage.setItem(dedupeKey, '1');
            await sendBrowserNotification(
              lang === 'de' ? 'Müllabfuhr-Erinnerung' : 'Çöp Çıkarma Hatırlatması',
              `${isToday ? t.wasteAlertToday : t.wasteAlertTomorrow} ${labels.join(', ')} — ${t.wasteAlertResponsible} ${responsibleName}`,
              dedupeKey
            );
          }
        }
      } catch {
        // non-fatal reminder check failure
      }
    };
    checkUpcomingPickup();
    return () => {
      cancelled = true;
    };
  }, [authReady, user, hasAppAccess, isAdmin, memberRecord?.apartmentId, building.apartments, lang]);

  const sendBrowserNotification = async (
    title: string,
    body: string,
    tag?: string
  ) => {
    if (
      typeof window === 'undefined' ||
      !('Notification' in window) ||
      Notification.permission !== 'granted' ||
      localStorage.getItem('waste_notify_enabled') !== '1'
    ) {
      return;
    }
    try {
      // Android Chrome PWA requires ServiceWorkerRegistration.showNotification()
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && typeof reg.showNotification === 'function') {
          await reg.showNotification(title, {
            body,
            icon: '/icons/icon-192x192.png',
            badge: '/icons/icon-96x96.png',
            tag: tag || 'nebenkosten-alert',
          });
          return;
        }
      }
      new Notification(title, {
        body,
        icon: '/icons/icon-192x192.png',
      });
    } catch {
      // non-fatal fallback
    }
  };

  const handleToggleNotifications = async () => {
    setNotificationNotice(null);
    if (typeof window === 'undefined') return;
    const inIframe = window.self !== window.top;
    if (!('Notification' in window)) {
      setNotificationNotice(inIframe ? t.notifyIframe : t.notifyUnsupported);
      return;
    }
    if (notificationsEnabled) {
      localStorage.setItem('waste_notify_enabled', '0');
      setNotificationsEnabled(false);
      return;
    }
    if (Notification.permission === 'denied') {
      setNotificationsEnabled(false);
      setNotificationNotice(t.notifyDenied);
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      if (perm === 'granted') {
        localStorage.setItem('waste_notify_enabled', '1');
        setNotificationsEnabled(true);
        await sendBrowserNotification(
          'Nebenkosten_App',
          t.notifyTestBody,
          'nebenkosten-test'
        );
      } else if (perm === 'denied') {
        localStorage.setItem('waste_notify_enabled', '0');
        setNotificationsEnabled(false);
        setNotificationNotice(inIframe ? t.notifyIframe : t.notifyDenied);
      } else {
        setNotificationsEnabled(false);
        setNotificationNotice(inIframe ? t.notifyIframe : t.notifyUnsupported);
      }
    } catch {
      setNotificationNotice(inIframe ? t.notifyIframe : t.notifyUnsupported);
    }
  };

  const checkGithubSyncStatus = async () => {
    try {
      const res = await fetch('/api/github-sync-status', { cache: 'no-store' });
      if (!res.ok) {
        setGithubStatus({
          checkedAt: new Date().toISOString(),
          hasLocalGit: false,
          remoteConfigured: false,
          repo: null,
          branch: null,
          localCommit: null,
          remoteCommit: null,
          dirtyCount: 0,
          state: 'error',
          message: `HTTP ${res.status}`,
        });
        return null;
      }
      const data = await res.json();
      setGithubStatus(data);
      return data;
    } catch (err) {
      const fallback = {
        checkedAt: new Date().toISOString(),
        hasLocalGit: false,
        remoteConfigured: false,
        repo: null,
        branch: null,
        localCommit: null,
        remoteCommit: null,
        dirtyCount: 0,
        state: 'error' as const,
        message: err instanceof Error ? err.message : 'GitHub Check fehlgeschlagen',
      };
      setGithubStatus(fallback);
      return fallback;
    }
  };

  const handleSyncNow = async (options?: { silent?: boolean; skipSwUpdate?: boolean }) => {
    const silent = Boolean(options?.silent);
    const skipSwUpdate = Boolean(options?.skipSwUpdate);
    if (syncing || !user || !hasAppAccess) return;
    setSyncing(true);
    if (!silent) {
      setSyncPanelOpen(true);
      setSyncResult(null);
    }
    const yearKey = String(selectedYear);
    const prevKey = String(selectedYear - 1);
    try {
      // Flush queued local writes to Firestore AND check GitHub sync status in parallel
      const [ghCheck] = await Promise.all([
        checkGithubSyncStatus(),
        Promise.race([
          waitForPendingWrites(db),
          new Promise((resolve) => setTimeout(resolve, 2500)),
        ]),
      ]);

      const [
        bSnap,
        yearsSnap,
        nkSnap,
        prevSnap,
        calSnap,
        kasseSnap,
        archivSnap,
        avatarSnap,
        infoSnap,
      ] = await Promise.all([
        getDoc(doc(db, 'buildingConfig', 'main')),
        getDocs(query(collection(db, 'nebenkostenYears'), limit(30))),
        getDoc(doc(db, 'nebenkostenYears', yearKey)),
        getDoc(doc(db, 'nebenkostenYears', prevKey)),
        getDoc(doc(db, 'wasteCalendarYears', yearKey)),
        getDocs(query(collection(db, 'kasseEntries'), limit(500))),
        getDocs(query(collection(db, 'archivDocs'), orderBy('seq', 'desc'), limit(200))),
        getDocs(query(collection(db, 'memberAvatars'), limit(100))),
        getDocs(
          query(
            collection(db, 'infoMessages'),
            orderBy('createdAt', 'desc'),
            limit(150)
          )
        ),
        loadWasteMonths(yearKey),
      ]);

      let nextDeletedYears: number[] = building.deletedYears || [];
      if (bSnap.exists()) {
        const bData = bSnap.data() as BuildingConfig;
        setBuilding(bData);
        nextDeletedYears = bData.deletedYears || [];
      }

      const deletedSet = new Set<number>(nextDeletedYears);
      const yearSet = new Set<number>(DEFAULT_YEARS.filter((yr) => !deletedSet.has(yr)));
      const collectedYearsData: NebenkostenYearData[] = [];
      yearsSnap.docs.forEach((d) => {
        const num = parseInt(d.id, 10);
        if (Number.isFinite(num) && num >= 2020 && num <= 2100 && !deletedSet.has(num)) {
          yearSet.add(num);
          const raw = d.data() as NebenkostenYearData;
          if (raw && typeof raw.year === 'number') {
            collectedYearsData.push(raw);
          }
        }
      });
      collectedYearsData.sort((a, b) => a.year - b.year);
      setAllYearsNebenkostenData(collectedYearsData);
      const sortedYears = Array.from(yearSet).sort((a, b) => a - b);
      if (sortedYears.length > 0) {
        setAvailableYears(sortedYears);
      }

      if (nkSnap.exists()) {
        setYearData(nkSnap.data() as NebenkostenYearData);
      }
      setPreviousYearData(
        prevSnap.exists() ? (prevSnap.data() as NebenkostenYearData) : null
      );

      if (calSnap.exists()) {
        const cData = calSnap.data() as WasteCalendarYearData;
        setCalendarData({
          ...createDefaultWasteCalendarYear(selectedYear),
          ...cData,
          snowWeeklyAssignments: cData.snowWeeklyAssignments ?? {},
          snowColor: cData.snowColor ?? '#0284c7',
          cellStyles: cData.cellStyles ?? {},
        });
      }

      setKasseEntries(kasseSnap.docs.map((d) => d.data() as KasseEntry));
      setArchivDocs(archivSnap.docs.map((d) => d.data() as ArchivDoc));
      const avMap: Record<string, MemberAvatar> = {};
      avatarSnap.docs.forEach((d) => {
        const av = d.data() as MemberAvatar;
        avMap[av.uid || d.id] = av;
      });
      setMemberAvatars(avMap);
      setInfoMessages(infoSnap.docs.map((d) => d.data() as InfoMessage));

      if (isAdmin) {
        const [reqSnap, memSnap, pwSnap] = await Promise.all([
          getDocs(query(collection(db, 'accessRequests'), limit(50))),
          getDocs(query(collection(db, 'members'), limit(50))),
          getDocs(query(collection(db, 'memberPasscodes'), limit(50))),
        ]);
        setAllRequests(reqSnap.docs.map((d) => d.data() as AccessRequest));
        setAllMembers(memSnap.docs.map((d) => d.data() as MemberRecord));
        const pwMap: Record<string, MemberPasscodeRecord> = {};
        pwSnap.docs.forEach((d) => {
          const data = d.data() as MemberPasscodeRecord;
          pwMap[data.uid] = data;
        });
        setAllMemberPasscodes(pwMap);
      }

      // Only trigger SW update check & cache cleanup on manual refresh (never on save/auto-sync)
      if (!silent && !skipSwUpdate && typeof window !== 'undefined') {
        try {
          if ('serviceWorker' in navigator) {
            const regs = await navigator.serviceWorker.getRegistrations();
            await Promise.all(regs.map((r) => r.update()));
          }
          if ('caches' in window) {
            const keys = await caches.keys();
            await Promise.all(keys.map((k) => caches.delete(k)));
          }
        } catch {
          // non-fatal cache cleanup fallback
        }
      }

      const nowStr = new Date().toLocaleTimeString(
        lang === 'de' ? 'de-DE' : 'tr-TR',
        { hour: '2-digit', minute: '2-digit', second: '2-digit' }
      );
      setSyncResult({ ok: true, time: nowStr });
      if (silent) {
        const ghLabel =
          ghCheck?.state === 'synced'
            ? lang === 'de'
              ? 'GitHub synchron'
              : 'GitHub senkron'
            : ghCheck?.state === 'remote_ok'
              ? lang === 'de'
                ? `GitHub OK (${ghCheck.remoteCommit || 'main'})`
                : `GitHub bağlı (${ghCheck.remoteCommit || 'main'})`
              : ghCheck?.state === 'local_changes' || ghCheck?.state === 'out_of_sync'
                ? lang === 'de'
                  ? 'GitHub offen'
                  : 'GitHub bekliyor'
                : lang === 'de'
                  ? 'GitHub geprüft'
                  : 'GitHub kontrol edildi';
        setAutoSyncToast(
          lang === 'de'
            ? `Synchronisiert (${nowStr}) · ${ghLabel}`
            : `Senkronize edildi (${nowStr}) · ${ghLabel}`
        );
        if (autoSyncToastTimerRef.current) {
          window.clearTimeout(autoSyncToastTimerRef.current);
        }
        autoSyncToastTimerRef.current = window.setTimeout(() => {
          setAutoSyncToast(null);
        }, 3500);
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : String(err);
      const nowStr = new Date().toLocaleTimeString(
        lang === 'de' ? 'de-DE' : 'tr-TR',
        { hour: '2-digit', minute: '2-digit', second: '2-digit' }
      );
      setSyncResult({ ok: false, time: nowStr, error: msg });
    } finally {
      setSyncing(false);
    }
  };

  const scheduleAutoSync = (immediate = false) => {
    if (autoSyncTimerRef.current) {
      window.clearTimeout(autoSyncTimerRef.current);
      autoSyncTimerRef.current = null;
    }
    if (immediate) {
      void handleSyncNow({ silent: true });
      return;
    }
    autoSyncTimerRef.current = window.setTimeout(() => {
      autoSyncTimerRef.current = null;
      void handleSyncNow({ silent: true });
    }, 800);
  };

  const handleForceReloadApp = async () => {
    try {
      localStorage.setItem(SELECTED_YEAR_STORAGE_KEY, String(selectedYear));
      localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, activeTab);
    } catch {
      // ignore storage errors
    }
    try {
      if (typeof window !== 'undefined' && 'caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch {
      // continue to reload
    }
    window.location.reload();
  };

  const handleSendInfoMessage = async (
    text: string,
    attachment?: { imageDataUrl: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp' }
  ) => {
    if (!user || !hasAppAccess) return;
    const cleanText = text.trim().slice(0, 1500);
    if (!cleanText && !attachment?.imageDataUrl) return;
    const id = `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const senderName = (
      isAdmin
        ? user.displayName || t.admin
        : memberRecord?.displayName || user.displayName || user.email?.split('@')[0] || 'Mitglied'
    )
      .trim()
      .slice(0, 100);
    const apartmentId = isAdmin ? 'admin' : memberRecord?.apartmentId || '';
    try {
      await setDoc(doc(db, 'infoMessages', id), {
        id,
        text: cleanText,
        ...(attachment?.imageDataUrl
          ? {
              imageDataUrl: attachment.imageDataUrl,
              mimeType: attachment.mimeType,
            }
          : {}),
        senderUid: user.uid,
        senderName,
        senderRole: isAdmin ? 'admin' : 'member',
        apartmentId,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `infoMessages/${id}`);
    }
  };

  const handleDeleteInfoMessage = async (messageId: string) => {
    if (!user || !hasAppAccess) return;
    try {
      await deleteDoc(doc(db, 'infoMessages', messageId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `infoMessages/${messageId}`);
    }
  };

  const notifyKasseEvent = async (
    kind: 'in' | 'out' | 'update' | 'delete',
    details: { type: KasseEntryType; amount: number; date: string; note: string }
  ) => {
    const amountStr = details.amount.toLocaleString(
      lang === 'de' ? 'de-DE' : 'tr-TR',
      { minimumFractionDigits: 2, maximumFractionDigits: 2 }
    );
    const dateStr = details.date.split('-').reverse().join('.');
    const sign = details.type === 'in' ? '+' : '−';
    const notePart = details.note.trim() ? ` — ${details.note.trim()}` : '';
    let label = '';
    if (kind === 'in') {
      label = lang === 'de' ? 'Einnahme' : 'Giriş';
    } else if (kind === 'out') {
      label = lang === 'de' ? 'Ausgabe' : 'Çıkış';
    } else if (kind === 'update') {
      label = lang === 'de' ? 'Geändert' : 'Güncellendi';
    } else {
      label = lang === 'de' ? 'Gelöscht' : 'Silindi';
    }
    const text = `💶 Kasse · ${label}: ${sign}${amountStr} € (${dateStr})${notePart}`;
    try {
      await handleSendInfoMessage(text);
    } catch {
      // non-fatal auto-chat error
    }
    setKasseToast(text);
    await sendBrowserNotification(
      lang === 'de' ? 'Kasse aktualisiert' : 'Kasa Güncellendi',
      text,
      `kasse_local_${Date.now()}`
    );
  };

  const sanitizeForSnapshot = (value: unknown): unknown =>
    JSON.parse(
      JSON.stringify(value, (_k, v) => (v === undefined ? undefined : v))
    );

  const compactKasseSnapshot = (entries: KasseEntry[]) => ({
    entries: entries.slice(0, 250).map((e) => ({
      id: e.id,
      type: e.type,
      amount: e.amount,
      date: e.date,
      note: e.note,
      year: e.year,
      ...(e.receiptId ? { receiptId: e.receiptId } : {}),
    })),
  });

  const recordRevision = async (
    page: RevisionPage,
    targetKey: string,
    summary: string,
    snapshot: Record<string, unknown>,
    force = false
  ) => {
    if (!user || !isAdmin) return;
    const throttleKey = `${page}:${targetKey}`;
    const nowMs = Date.now();
    // Coalesce ultra-rapid edits (e.g. color slider/clicks) within 1.5s unless forced
    if (!force && nowMs - (lastRevisionWriteAtRef.current[throttleKey] || 0) < 1500) {
      return;
    }
    lastRevisionWriteAtRef.current[throttleKey] = nowMs;

    const cleanTargetKey = targetKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'main';
    const id = `rev_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
    const authorName = (
      user.displayName ||
      user.email?.split('@')[0] ||
      'Admin'
    ).slice(0, 100);
    const authorEmail = (user.email || PRIMARY_ADMIN_EMAIL).slice(0, 160);
    const cleanSummary = summary.trim().slice(0, 300) || 'Gespeichert';
    const savedAtIso = new Date().toISOString();

    try {
      const cleanSnap = sanitizeForSnapshot(snapshot) as Record<string, unknown>;
      await setDoc(doc(db, 'revisions', id), {
        id,
        page,
        targetKey: cleanTargetKey,
        summary: cleanSummary,
        authorUid: user.uid,
        authorName,
        authorEmail,
        savedAtIso,
        snapshot: cleanSnap,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      console.warn('Revision log skipped:', err);
    }
  };

  const loadRevisions = async () => {
    if (!user || !isAdmin) return;
    setRevisionsLoading(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'revisions'), orderBy('createdAt', 'desc'), limit(40))
      );
      setRevisions(snap.docs.map((d) => d.data() as RevisionRecord));
    } catch (err) {
      console.error('Failed to load revisions:', err);
    } finally {
      setRevisionsLoading(false);
    }
  };

  const handleOpenRevision = (filter: RevisionPage | 'all' = 'all') => {
    setRevisionFilter(filter);
    setShowRevisionModal(true);
    loadRevisions();
  };

  const handleSaveManualRevision = async () => {
    if (!user || !isAdmin) return;
    setSavingManualRevision(true);
    try {
      if (activeTab === 'nebenkosten') {
        if (editingBlanko) {
          await recordRevision(
            'blanko',
            'blanko',
            lang === 'de'
              ? 'Manueller Stand: Blanko (Vorlage)'
              : 'Manuel Kayıt: Blanko (Şablon)',
            { yearData: blankoData },
            true
          );
        } else {
          await recordRevision(
            'nebenkosten',
            String(selectedYear),
            lang === 'de'
              ? `Manueller Stand: Nebenkosten ${selectedYear}`
              : `Manuel Kayıt: Yan Giderler ${selectedYear}`,
            { yearData },
            true
          );
        }
      } else if (activeTab === 'waste') {
        await recordRevision(
          'waste',
          String(selectedYear),
          lang === 'de'
            ? `Manueller Stand: Müllkalender ${selectedYear}`
            : `Manuel Kayıt: Çöp Takvimi ${selectedYear}`,
          { calendarData, events: wasteEvents },
          true
        );
      } else if (activeTab === 'kasse') {
        await recordRevision(
          'kasse',
          'kasse',
          lang === 'de'
            ? `Manueller Stand: Kasse (${kasseEntries.length} Einträge)`
            : `Manuel Kayıt: Kasa (${kasseEntries.length} kayıt)`,
          compactKasseSnapshot(kasseEntries),
          true
        );
      } else {
        await recordRevision(
          'building',
          'main',
          lang === 'de'
            ? 'Manueller Stand: Gebäude & Farben'
            : 'Manuel Kayıt: Bina ve Renkler',
          { building },
          true
        );
      }
      await loadRevisions();
    } finally {
      setSavingManualRevision(false);
    }
  };

  const handleRestoreRevision = async (rev: RevisionRecord) => {
    if (!user || !isAdmin) return;
    setRestoringRevisionId(rev.id);
    try {
      const restoreLabel =
        lang === 'de'
          ? `Wiederhergestellt aus Revision: ${rev.summary}`
          : `Revizyondan geri yüklendi: ${rev.summary}`;

      if (rev.page === 'nebenkosten' && rev.snapshot.yearData) {
        const snapYear = rev.snapshot.yearData as NebenkostenYearData;
        // Backup current state first
        await recordRevision(
          'nebenkosten',
          String(selectedYear),
          lang === 'de'
            ? `Auto-Sicherung vor Wiederherstellung (${selectedYear})`
            : `Geri yükleme öncesi otomatik yedek (${selectedYear})`,
          { yearData },
          true
        );
        setEditingBlanko(false);
        setSelectedYear(snapYear.year);
        setYearData(snapYear);
        setAllYearsNebenkostenData((prev) => {
          const map = new Map<number, NebenkostenYearData>(prev.map((y) => [y.year, y]));
          map.set(snapYear.year, snapYear);
          return Array.from(map.values()).sort((a, b) => a.year - b.year);
        });
        await setDoc(doc(db, 'nebenkostenYears', String(snapYear.year)), {
          year: snapYear.year,
          monthlyItems: snapYear.monthlyItems || [],
          quarterlyItems: snapYear.quarterlyItems || [],
          settlementMode: snapYear.settlementMode || 'guthaben',
          ...(snapYear.personCounts
            ? { personCounts: snapYear.personCounts }
            : {}),
          settlementPersonOverrides: snapYear.settlementPersonOverrides || {},
          settlementItems: snapYear.settlementItems || [],
          ...(snapYear.quarterlySettlementModes
            ? { quarterlySettlementModes: snapYear.quarterlySettlementModes }
            : {}),
          ...(snapYear.quarterlySettlementItems !== undefined
            ? { quarterlySettlementItems: snapYear.quarterlySettlementItems }
            : {}),
          ...(snapYear.quarterlyPaymentRows !== undefined
            ? { quarterlyPaymentRows: snapYear.quarterlyPaymentRows }
            : {}),
          ...(snapYear.sectionTitles
            ? { sectionTitles: snapYear.sectionTitles }
            : {}),
          ...(snapYear.sectionOrder
            ? { sectionOrder: snapYear.sectionOrder }
            : {}),
          ...(snapYear.consumptionMetrics
            ? { consumptionMetrics: snapYear.consumptionMetrics }
            : {}),
          cellStyles: snapYear.cellStyles || {},
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
        });
        await recordRevision(
          'nebenkosten',
          String(snapYear.year),
          restoreLabel,
          { yearData: snapYear },
          true
        );
        setActiveTab('nebenkosten');
      } else if (rev.page === 'blanko' && rev.snapshot.yearData) {
        const snapBlanko = {
          ...(rev.snapshot.yearData as NebenkostenYearData),
          year: 2000,
        };
        setBlankoData(snapBlanko);
        await setDoc(doc(db, 'nebenkostenYears', 'blanko'), {
          year: 2000,
          monthlyItems: snapBlanko.monthlyItems || [],
          quarterlyItems: snapBlanko.quarterlyItems || [],
          settlementMode: snapBlanko.settlementMode || 'guthaben',
          ...(snapBlanko.personCounts
            ? { personCounts: snapBlanko.personCounts }
            : {}),
          settlementPersonOverrides: snapBlanko.settlementPersonOverrides || {},
          settlementItems: snapBlanko.settlementItems || [],
          ...(snapBlanko.quarterlySettlementModes
            ? { quarterlySettlementModes: snapBlanko.quarterlySettlementModes }
            : {}),
          ...(snapBlanko.quarterlySettlementItems !== undefined
            ? { quarterlySettlementItems: snapBlanko.quarterlySettlementItems }
            : {}),
          ...(snapBlanko.quarterlyPaymentRows !== undefined
            ? { quarterlyPaymentRows: snapBlanko.quarterlyPaymentRows }
            : {}),
          ...(snapBlanko.sectionTitles
            ? { sectionTitles: snapBlanko.sectionTitles }
            : {}),
          ...(snapBlanko.sectionOrder
            ? { sectionOrder: snapBlanko.sectionOrder }
            : {}),
          cellStyles: snapBlanko.cellStyles || {},
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
        });
        await recordRevision(
          'blanko',
          'blanko',
          restoreLabel,
          { yearData: snapBlanko },
          true
        );
        setEditingBlanko(true);
        setActiveTab('nebenkosten');
      } else if (rev.page === 'waste' && rev.snapshot.calendarData) {
        const snapCal = rev.snapshot.calendarData as WasteCalendarYearData;
        const snapEvents = (rev.snapshot.events || []) as WasteEvent[];
        const yearKey = String(snapCal.year);
        await recordRevision(
          'waste',
          String(selectedYear),
          lang === 'de'
            ? `Auto-Sicherung vor Wiederherstellung (${selectedYear})`
            : `Geri yükleme öncesi otomatik yedek (${selectedYear})`,
          { calendarData, events: wasteEvents },
          true
        );
        setSelectedYear(snapCal.year);
        setCalendarData(snapCal);
        setWasteEvents(snapEvents);
        await setDoc(doc(db, 'wasteCalendarYears', yearKey), {
          year: snapCal.year,
          monthlyAssignments: snapCal.monthlyAssignments || {},
          customHolidays: snapCal.customHolidays || [],
          sourceLabel: snapCal.sourceLabel || '',
          snowWeeklyAssignments: snapCal.snowWeeklyAssignments || {},
          snowColor: snapCal.snowColor || '#0284c7',
          cellStyles: snapCal.cellStyles || {},
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
        });
        if (snapEvents.length > 0) {
          const batch = writeBatch(db);
          for (let m = 1; m <= 12; m++) {
            const mKey = String(m).padStart(2, '0');
            const prefix = `${yearKey}-${mKey}-`;
            batch.set(doc(db, 'wasteCalendarYears', yearKey, 'months', mKey), {
              monthKey: mKey,
              events: snapEvents.filter((e) => e.date.startsWith(prefix)).slice(0, 45),
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        }
        await recordRevision(
          'waste',
          yearKey,
          restoreLabel,
          { calendarData: snapCal, events: snapEvents },
          true
        );
        setActiveTab('waste');
      } else if (rev.page === 'kasse' && Array.isArray(rev.snapshot.entries)) {
        const snapEntries = rev.snapshot.entries as KasseEntry[];
        await recordRevision(
          'kasse',
          'kasse',
          lang === 'de'
            ? `Auto-Sicherung vor Wiederherstellung (${kasseEntries.length} Einträge)`
            : `Geri yükleme öncesi otomatik yedek (${kasseEntries.length} kayıt)`,
          compactKasseSnapshot(kasseEntries),
          true
        );
        const batch = writeBatch(db);
        const snapIds = new Set(snapEntries.map((e) => e.id));
        kasseEntries.forEach((cur) => {
          if (!snapIds.has(cur.id)) {
            batch.delete(doc(db, 'kasseEntries', cur.id));
          }
        });
        snapEntries.forEach((entry) => {
          batch.set(doc(db, 'kasseEntries', entry.id), {
            id: entry.id,
            type: entry.type,
            amount: Number(entry.amount) || 0.01,
            date: entry.date,
            note: (entry.note || '').slice(0, 300),
            year: Number(entry.year) || parseInt(entry.date.slice(0, 4), 10) || selectedYear,
            ...(entry.receiptId ? { receiptId: entry.receiptId } : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            createdBy: user.uid,
            updatedBy: user.uid,
          });
        });
        await batch.commit();
        await recordRevision(
          'kasse',
          'kasse',
          restoreLabel,
          compactKasseSnapshot(snapEntries),
          true
        );
        setActiveTab('kasse');
      } else if (rev.page === 'building' && rev.snapshot.building) {
        const snapB = rev.snapshot.building as BuildingConfig;
        setBuilding(snapB);
        await setDoc(doc(db, 'buildingConfig', 'main'), {
          address: snapB.address,
          city: snapB.city,
          activeYear: snapB.activeYear,
          apartments: snapB.apartments,
          providers: snapB.providers,
          cellStyles: snapB.cellStyles || {},
          deletedYears: snapB.deletedYears || [],
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
        });
        await recordRevision(
          'building',
          'main',
          restoreLabel,
          { building: snapB },
          true
        );
      }

      await loadRevisions();
      scheduleAutoSync(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `revisions/restore/${rev.id}`);
    } finally {
      setRestoringRevisionId(null);
    }
  };

  const handleDeleteRevision = async (rev: RevisionRecord) => {
    if (!user || !isAdmin) return;
    try {
      await deleteDoc(doc(db, 'revisions', rev.id));
      setRevisions((prev) => prev.filter((r) => r.id !== rev.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `revisions/${rev.id}`);
    }
  };

  const handleSaveKasseSnapshot = async () => {
    if (!user || !isAdmin) return;
    try {
      await waitForPendingWrites(db);
    } catch {
      // continue writing revision even if offline cache is pending
    }
    const nowTotal = kasseEntries.reduce(
      (sum, e) => sum + (e.type === 'in' ? e.amount : -e.amount),
      0
    );
    await recordRevision(
      'kasse',
      'kasse',
      lang === 'de'
        ? `Kasse gespeichert (${kasseEntries.length} Einträge · Saldo ${nowTotal.toFixed(2)} €)`
        : `Kasa kaydedildi (${kasseEntries.length} kayıt · Bakiye ${nowTotal.toFixed(2)} €)`,
      compactKasseSnapshot(kasseEntries),
      true
    );
    scheduleAutoSync(true);
  };

  const handleAddKasseEntry = async (entry: {
    type: KasseEntryType;
    amount: number;
    date: string;
    note: string;
    receiptId?: string;
  }) => {
    if (!user || !isAdmin) return;
    const id = `k_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const year = parseInt(entry.date.slice(0, 4), 10) || selectedYear;
    const cleanAmount = Math.round(entry.amount * 100) / 100;
    const cleanNote = entry.note.trim().slice(0, 300);
    try {
      const nextEntry: KasseEntry = {
        id,
        type: entry.type,
        amount: cleanAmount,
        date: entry.date,
        note: cleanNote,
        year,
        ...(entry.receiptId ? { receiptId: entry.receiptId } : {}),
      };
      await setDoc(doc(db, 'kasseEntries', id), {
        ...nextEntry,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: user.uid,
        updatedBy: user.uid,
      });
      await recordRevision(
        'kasse',
        'kasse',
        `Kasse ${entry.type === 'in' ? '+' : '−'}${cleanAmount.toFixed(2)} €${cleanNote ? ` · ${cleanNote}` : ''}`,
        compactKasseSnapshot([nextEntry, ...kasseEntries]),
        true
      );
      await notifyKasseEvent(entry.type, {
        type: entry.type,
        amount: cleanAmount,
        date: entry.date,
        note: cleanNote,
      });
      scheduleAutoSync(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `kasseEntries/${id}`);
    }
  };

  const handleUpdateKasseEntry = async (
    entry: KasseEntry,
    updates: {
      type: KasseEntryType;
      amount: number;
      date: string;
      note: string;
      receiptId?: string;
    }
  ) => {
    if (!user || !isAdmin) return;
    const year = parseInt(updates.date.slice(0, 4), 10) || entry.year;
    const cleanAmount = Math.round(updates.amount * 100) / 100;
    const cleanNote = updates.note.trim().slice(0, 300);
    try {
      const payload: Record<string, unknown> = {
        type: updates.type,
        amount: cleanAmount,
        date: updates.date,
        note: cleanNote,
        year,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      };
      if (updates.receiptId !== undefined) {
        payload.receiptId = updates.receiptId;
      }
      await updateDoc(doc(db, 'kasseEntries', entry.id), payload);
      const nextList = kasseEntries.map((e) =>
        e.id === entry.id
          ? {
              ...e,
              type: updates.type,
              amount: cleanAmount,
              date: updates.date,
              note: cleanNote,
              year,
              ...(updates.receiptId !== undefined ? { receiptId: updates.receiptId } : {}),
            }
          : e
      );
      await recordRevision(
        'kasse',
        'kasse',
        lang === 'de'
          ? `Kasse geändert: ${updates.type === 'in' ? '+' : '−'}${cleanAmount.toFixed(2)} €${cleanNote ? ` · ${cleanNote}` : ''}`
          : `Kasa düzenlendi: ${updates.type === 'in' ? '+' : '−'}${cleanAmount.toFixed(2)} €${cleanNote ? ` · ${cleanNote}` : ''}`,
        compactKasseSnapshot(nextList),
        true
      );
      await notifyKasseEvent('update', {
        type: updates.type,
        amount: cleanAmount,
        date: updates.date,
        note: cleanNote,
      });
      scheduleAutoSync(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `kasseEntries/${entry.id}`);
    }
  };

  const handleDeleteKasseEntry = async (entryId: string) => {
    if (!user || !isAdmin) return;
    const existing = kasseEntries.find((e) => e.id === entryId);
    try {
      await deleteDoc(doc(db, 'kasseEntries', entryId));
      const nextList = kasseEntries.filter((e) => e.id !== entryId);
      if (existing) {
        await recordRevision(
          'kasse',
          'kasse',
          lang === 'de'
            ? `Kasse gelöscht: ${existing.type === 'in' ? '+' : '−'}${existing.amount.toFixed(2)} €${existing.note ? ` · ${existing.note}` : ''}`
            : `Kasa silindi: ${existing.type === 'in' ? '+' : '−'}${existing.amount.toFixed(2)} €${existing.note ? ` · ${existing.note}` : ''}`,
          compactKasseSnapshot(nextList),
          true
        );
        await notifyKasseEvent('delete', {
          type: existing.type,
          amount: existing.amount,
          date: existing.date,
          note: existing.note,
        });
      }
      scheduleAutoSync(true);
      if (existing?.receiptId) {
        try {
          await deleteReceiptPhoto(existing.receiptId);
        } catch {
          // non-fatal cleanup error
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `kasseEntries/${entryId}`);
    }
  };

  const pushUndoSnapshot = useCallback(() => {
    setUndoStack((prev) => [
      ...prev.slice(-24),
      {
        year: selectedYear,
        building: JSON.parse(JSON.stringify(building)) as BuildingConfig,
        yearData: JSON.parse(JSON.stringify(yearData)) as NebenkostenYearData,
        calendarData: JSON.parse(
          JSON.stringify(calendarData)
        ) as WasteCalendarYearData,
        wasteEvents: JSON.parse(JSON.stringify(wasteEvents)) as WasteEvent[],
      },
    ]);
  }, [selectedYear, building, yearData, calendarData, wasteEvents]);

  // Handlers for saving data (Admin only)
  const handleSaveBuilding = async (next: BuildingConfig) => {
    if (!user || !isAdmin) return;
    pushUndoSnapshot();
    setBuilding(next);
    try {
      await setDoc(doc(db, 'buildingConfig', 'main'), {
        address: next.address,
        city: next.city,
        activeYear: next.activeYear,
        apartments: next.apartments,
        providers: next.providers,
        cellStyles: next.cellStyles || {},
        deletedYears: next.deletedYears || [],
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
      await recordRevision(
        'building',
        'main',
        lang === 'de'
          ? 'Gebäude / Anbieter / App-Farben gespeichert'
          : 'Bina / Sağlayıcılar / Genel renkler kaydedildi',
        { building: next }
      );
      scheduleAutoSync();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'buildingConfig/main');
    }
  };

  const handleSaveBuildingCellStyles = async (
    nextStyles: Record<string, CellStyleOverride>
  ) => {
    if (!user || !isAdmin) return;
    const next: BuildingConfig = {
      ...building,
      cellStyles: nextStyles,
    };
    await handleSaveBuilding(next);
  };

  const handleSaveYearData = async (next: NebenkostenYearData) => {
    if (!user || !isAdmin) return;
    if (editingBlanko) {
      const normalizedBlanko: NebenkostenYearData = { ...next, year: 2000 };
      setBlankoData(normalizedBlanko);
      try {
        await setDoc(doc(db, 'nebenkostenYears', 'blanko'), {
          year: 2000,
          monthlyItems: normalizedBlanko.monthlyItems,
          quarterlyItems: normalizedBlanko.quarterlyItems,
          settlementMode: normalizedBlanko.settlementMode,
          ...(normalizedBlanko.personCounts
            ? { personCounts: normalizedBlanko.personCounts }
            : {}),
          settlementPersonOverrides: normalizedBlanko.settlementPersonOverrides,
          settlementItems: normalizedBlanko.settlementItems,
          ...(normalizedBlanko.quarterlySettlementModes
            ? { quarterlySettlementModes: normalizedBlanko.quarterlySettlementModes }
            : {}),
          ...(normalizedBlanko.quarterlySettlementItems !== undefined
            ? { quarterlySettlementItems: normalizedBlanko.quarterlySettlementItems }
            : {}),
          ...(normalizedBlanko.quarterlyPaymentRows !== undefined
            ? { quarterlyPaymentRows: normalizedBlanko.quarterlyPaymentRows }
            : {}),
          ...(normalizedBlanko.sectionTitles
            ? { sectionTitles: normalizedBlanko.sectionTitles }
            : {}),
          ...(normalizedBlanko.sectionOrder
            ? { sectionOrder: normalizedBlanko.sectionOrder }
            : {}),
          cellStyles: normalizedBlanko.cellStyles,
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
        });
        await recordRevision(
          'blanko',
          'blanko',
          lang === 'de'
            ? 'Blanko (Vorlage) aktualisiert'
            : 'Blanko (Şablon) güncellendi',
          { yearData: normalizedBlanko }
        );
        scheduleAutoSync();
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.WRITE,
          'nebenkostenYears/blanko'
        );
      }
      return;
    }

    pushUndoSnapshot();
    setYearData(next);
    setAllYearsNebenkostenData((prev) => {
      const map = new Map<number, NebenkostenYearData>(prev.map((y) => [y.year, y]));
      map.set(next.year, next);
      return Array.from(map.values()).sort((a, b) => a.year - b.year);
    });
    const yearKey = String(next.year);
    try {
      await setDoc(doc(db, 'nebenkostenYears', yearKey), {
        year: next.year,
        monthlyItems: next.monthlyItems,
        quarterlyItems: next.quarterlyItems,
        settlementMode: next.settlementMode,
        ...(next.personCounts
          ? { personCounts: next.personCounts }
          : {}),
        settlementPersonOverrides: next.settlementPersonOverrides,
        settlementItems: next.settlementItems,
        ...(next.quarterlySettlementModes
          ? { quarterlySettlementModes: next.quarterlySettlementModes }
          : {}),
        ...(next.quarterlySettlementItems !== undefined
          ? { quarterlySettlementItems: next.quarterlySettlementItems }
          : {}),
        ...(next.quarterlyPaymentRows !== undefined
          ? { quarterlyPaymentRows: next.quarterlyPaymentRows }
          : {}),
        ...(next.sectionTitles
          ? { sectionTitles: next.sectionTitles }
          : {}),
        ...(next.sectionOrder
          ? { sectionOrder: next.sectionOrder }
          : {}),
        ...(next.consumptionMetrics
          ? { consumptionMetrics: next.consumptionMetrics }
          : {}),
        cellStyles: next.cellStyles,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
      await recordRevision(
        'nebenkosten',
        yearKey,
        lang === 'de'
          ? `Nebenkosten ${yearKey} gespeichert (${next.monthlyItems.length} M. / ${next.quarterlyItems.length} Q. / ${next.settlementItems.length} G.)`
          : `Yan Giderler ${yearKey} kaydedildi (${next.monthlyItems.length} A. / ${next.quarterlyItems.length} 3A. / ${next.settlementItems.length} G.)`,
        { yearData: next }
      );
      scheduleAutoSync();
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.WRITE,
        `nebenkostenYears/${yearKey}`
      );
    }
  };

  const handleSaveCalendarData = async (next: WasteCalendarYearData) => {
    if (!user || !isAdmin) return;
    pushUndoSnapshot();
    const normalized: WasteCalendarYearData = {
      ...next,
      snowWeeklyAssignments: next.snowWeeklyAssignments ?? {},
      snowColor: next.snowColor ?? '#0284c7',
      cellStyles: next.cellStyles ?? {},
    };
    setCalendarData(normalized);
    const yearKey = String(normalized.year);
    try {
      await setDoc(doc(db, 'wasteCalendarYears', yearKey), {
        year: normalized.year,
        monthlyAssignments: normalized.monthlyAssignments,
        customHolidays: normalized.customHolidays,
        sourceLabel: normalized.sourceLabel,
        snowWeeklyAssignments: normalized.snowWeeklyAssignments,
        snowColor: normalized.snowColor,
        cellStyles: normalized.cellStyles,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
      await recordRevision(
        'waste',
        yearKey,
        lang === 'de'
          ? `Müll- & Winterkalender ${yearKey} gespeichert`
          : `Çöp & Kış Takvimi ${yearKey} kaydedildi`,
        { calendarData: normalized, events: wasteEvents }
      );
      scheduleAutoSync();
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.WRITE,
        `wasteCalendarYears/${yearKey}`
      );
    }
  };

  const handleSaveWasteEvents = async (
    nextEvents: WasteEvent[],
    sourceLabel?: string
  ) => {
    if (!user || !isAdmin) return;
    pushUndoSnapshot();
    const yearKey = String(selectedYear);
    setWasteEvents(nextEvents);
    try {
      const batch = writeBatch(db);
      if (sourceLabel) {
        batch.update(doc(db, 'wasteCalendarYears', yearKey), {
          sourceLabel,
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
        });
      }
      for (let m = 1; m <= 12; m++) {
        const mKey = String(m).padStart(2, '0');
        const prefix = `${yearKey}-${mKey}-`;
        const mEvents = nextEvents
          .filter((e) => e.date.startsWith(prefix))
          .slice(0, 45);
        batch.set(doc(db, 'wasteCalendarYears', yearKey, 'months', mKey), {
          monthKey: mKey,
          events: mEvents,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      await recordRevision(
        'waste',
        yearKey,
        lang === 'de'
          ? `Abfuhrtermine ${yearKey} aktualisiert (${nextEvents.length} Termine)`
          : `Çöp tarihleri ${yearKey} güncellendi (${nextEvents.length} tarih)`,
        { calendarData, events: nextEvents }
      );
      scheduleAutoSync();
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.WRITE,
        `wasteCalendarYears/${yearKey}/months`
      );
    }
  };

  const handleUndo = async () => {
    if (!user || !isAdmin || undoStack.length === 0) return;
    const snap = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));

    if (snap.year !== selectedYear) {
      setSelectedYear(snap.year);
    }
    setBuilding(snap.building);
    setYearData(snap.yearData);
    setCalendarData(snap.calendarData);
    setWasteEvents(snap.wasteEvents);

    const yearKey = String(snap.year);
    try {
      await setDoc(doc(db, 'buildingConfig', 'main'), {
        address: snap.building.address,
        city: snap.building.city,
        activeYear: snap.building.activeYear,
        apartments: snap.building.apartments,
        providers: snap.building.providers,
        cellStyles: snap.building.cellStyles || {},
        deletedYears: snap.building.deletedYears || [],
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
      await setDoc(doc(db, 'nebenkostenYears', yearKey), {
        year: snap.yearData.year,
        monthlyItems: snap.yearData.monthlyItems,
        quarterlyItems: snap.yearData.quarterlyItems,
        settlementMode: snap.yearData.settlementMode,
        ...(snap.yearData.personCounts
          ? { personCounts: snap.yearData.personCounts }
          : {}),
        settlementPersonOverrides: snap.yearData.settlementPersonOverrides,
        settlementItems: snap.yearData.settlementItems,
        ...(snap.yearData.quarterlySettlementModes
          ? { quarterlySettlementModes: snap.yearData.quarterlySettlementModes }
          : {}),
        ...(snap.yearData.quarterlySettlementItems !== undefined
          ? { quarterlySettlementItems: snap.yearData.quarterlySettlementItems }
          : {}),
        ...(snap.yearData.quarterlyPaymentRows !== undefined
          ? { quarterlyPaymentRows: snap.yearData.quarterlyPaymentRows }
          : {}),
        ...(snap.yearData.sectionTitles
          ? { sectionTitles: snap.yearData.sectionTitles }
          : {}),
        ...(snap.yearData.sectionOrder
          ? { sectionOrder: snap.yearData.sectionOrder }
          : {}),
        ...(snap.yearData.consumptionMetrics
          ? { consumptionMetrics: snap.yearData.consumptionMetrics }
          : {}),
        cellStyles: snap.yearData.cellStyles,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
      await setDoc(doc(db, 'wasteCalendarYears', yearKey), {
        year: snap.calendarData.year,
        monthlyAssignments: snap.calendarData.monthlyAssignments,
        customHolidays: snap.calendarData.customHolidays,
        sourceLabel: snap.calendarData.sourceLabel,
        snowWeeklyAssignments: snap.calendarData.snowWeeklyAssignments ?? {},
        snowColor: snap.calendarData.snowColor ?? '#0284c7',
        cellStyles: snap.calendarData.cellStyles ?? {},
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
      const batch = writeBatch(db);
      for (let m = 1; m <= 12; m++) {
        const mKey = String(m).padStart(2, '0');
        const prefix = `${yearKey}-${mKey}-`;
        const mEvents = snap.wasteEvents
          .filter((e) => e.date.startsWith(prefix))
          .slice(0, 45);
        batch.set(doc(db, 'wasteCalendarYears', yearKey, 'months', mKey), {
          monthKey: mKey,
          events: mEvents,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `undo/${yearKey}`);
    }
  };

  const handleAddYear = async (newYear: number) => {
    if (!user || !isAdmin) return;
    if ((building.deletedYears || []).includes(newYear)) {
      const nextDeleted = (building.deletedYears || []).filter((y) => y !== newYear);
      await handleSaveBuilding({ ...building, deletedYears: nextDeleted });
    }
    if (!availableYears.includes(newYear)) {
      setAvailableYears((prev) =>
        Array.from(new Set([...prev, newYear])).sort((a, b) => a - b)
      );
    }

    const yearKey = String(newYear);
    const nkRef = doc(db, 'nebenkostenYears', yearKey);
    const existing = await getDoc(nkRef);
    if (!existing.exists()) {
      const def = createDefaultNebenkostenYear(newYear);
      const personSnap: Record<string, number> = {};
      building.apartments.forEach((a) => {
        personSnap[a.id] = a.persons;
      });
      // Seed new years from the reusable Blanko template first (fallback to 2026 -> current year)
      let templateSource: NebenkostenYearData | null = null;
      try {
        const blankoSnap = await getDoc(doc(db, 'nebenkostenYears', 'blanko'));
        if (blankoSnap.exists()) {
          templateSource = blankoSnap.data() as NebenkostenYearData;
        } else {
          const snap2026 = await getDoc(doc(db, 'nebenkostenYears', '2026'));
          if (snap2026.exists()) {
            templateSource = snap2026.data() as NebenkostenYearData;
          }
        }
      } catch {
        // fallback to current yearData
      }
      const source = templateSource || yearData;
      const seededNk: NebenkostenYearData = {
        ...def,
        year: newYear,
        monthlyItems: JSON.parse(JSON.stringify(source.monthlyItems)),
        quarterlyItems: JSON.parse(JSON.stringify(source.quarterlyItems)),
        settlementMode: source.settlementMode || def.settlementMode,
        ...(source.quarterlySettlementModes
          ? {
              quarterlySettlementModes: JSON.parse(
                JSON.stringify(source.quarterlySettlementModes)
              ),
            }
          : {}),
        ...(source.sectionTitles
          ? {
              sectionTitles: JSON.parse(JSON.stringify(source.sectionTitles)),
            }
          : {}),
        ...(source.sectionOrder
          ? {
              sectionOrder: JSON.parse(JSON.stringify(source.sectionOrder)),
            }
          : {}),
        personCounts: JSON.parse(
          JSON.stringify(
            source.personCounts && Object.keys(source.personCounts).length > 0
              ? { ...personSnap, ...source.personCounts }
              : personSnap
          )
        ),
        settlementPersonOverrides: personSnap,
        cellStyles: JSON.parse(JSON.stringify(source.cellStyles || {})),
      };
      seededYearsRef.current.add(`nk_${yearKey}`);
      await setDoc(nkRef, {
        ...seededNk,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
    }

    const calRef = doc(db, 'wasteCalendarYears', yearKey);
    const existingCal = await getDoc(calRef);
    if (!existingCal.exists()) {
      const defCal = createDefaultWasteCalendarYear(newYear);
      const defEvents = generateBurscheidScheduleEvents(newYear);
      seededYearsRef.current.add(`wc_${yearKey}`);
      const batch = writeBatch(db);
      batch.set(calRef, {
        ...defCal,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
      for (let m = 1; m <= 12; m++) {
        const mKey = String(m).padStart(2, '0');
        const prefix = `${yearKey}-${mKey}-`;
        const mEvents = defEvents.filter((e) => e.date.startsWith(prefix));
        batch.set(doc(db, 'wasteCalendarYears', yearKey, 'months', mKey), {
          monthKey: mKey,
          events: mEvents,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    setEditingBlanko(false);
    setSelectedYear(newYear);
    scheduleAutoSync(true);
  };

  const handleDeleteYear = async (targetYear: number) => {
    if (!user || !isAdmin) return;
    const remaining = availableYears.filter((y) => y !== targetYear);
    if (remaining.length === 0) return;

    const yearKey = String(targetYear);
    try {
      await recordRevision(
        'nebenkosten',
        yearKey,
        lang === 'de'
          ? `Jahr ${targetYear} gelöscht (Sicherung vorher)`
          : `${targetYear} yılı silindi (önceki yedek)`,
        { yearData },
        true
      );
    } catch {
      // non-fatal backup error
    }

    try {
      await deleteDoc(doc(db, 'nebenkostenYears', yearKey));
    } catch {
      // doc might not exist yet
    }

    try {
      const batch = writeBatch(db);
      for (let m = 1; m <= 12; m++) {
        const mKey = String(m).padStart(2, '0');
        batch.delete(doc(db, 'wasteCalendarYears', yearKey, 'months', mKey));
      }
      batch.delete(doc(db, 'wasteCalendarYears', yearKey));
      await batch.commit();
    } catch {
      // waste docs might not exist yet
    }

    const nextDeleted = Array.from(
      new Set([...(building.deletedYears || []), targetYear])
    ).sort((a, b) => a - b);
    await handleSaveBuilding({ ...building, deletedYears: nextDeleted });

    setAvailableYears(remaining);
    setAllYearsNebenkostenData((prev) => prev.filter((y) => y.year !== targetYear));
    if (selectedYear === targetYear) {
      const nearest = remaining[remaining.length - 1];
      setSelectedYear(nearest);
    }
    scheduleAutoSync(true);
  };

  const handleOpenBlanko = async () => {
    if (!user || !isAdmin) return;
    const blankoRef = doc(db, 'nebenkostenYears', 'blanko');
    try {
      const snap = await getDoc(blankoRef);
      if (snap.exists()) {
        setBlankoData(snap.data() as NebenkostenYearData);
      } else {
        // Initialize Blanko from 2026 (exact structure + color combination)
        let source: NebenkostenYearData = yearData;
        const snap2026 = await getDoc(doc(db, 'nebenkostenYears', '2026'));
        if (snap2026.exists()) {
          source = snap2026.data() as NebenkostenYearData;
        }
        const initial: NebenkostenYearData = {
          year: 2000,
          monthlyItems: JSON.parse(JSON.stringify(source.monthlyItems)),
          quarterlyItems: JSON.parse(JSON.stringify(source.quarterlyItems)),
          settlementMode: source.settlementMode || 'guthaben',
          ...(source.personCounts
            ? { personCounts: JSON.parse(JSON.stringify(source.personCounts)) }
            : {}),
          settlementPersonOverrides: JSON.parse(
            JSON.stringify(source.settlementPersonOverrides || {})
          ),
          settlementItems: JSON.parse(JSON.stringify(source.settlementItems || [])),
          ...(source.quarterlySettlementModes
            ? {
                quarterlySettlementModes: JSON.parse(
                  JSON.stringify(source.quarterlySettlementModes)
                ),
              }
            : {}),
          ...(source.quarterlySettlementItems !== undefined
            ? {
                quarterlySettlementItems: JSON.parse(
                  JSON.stringify(source.quarterlySettlementItems)
                ),
              }
            : {}),
          ...(source.quarterlyPaymentRows !== undefined
            ? {
                quarterlyPaymentRows: JSON.parse(
                  JSON.stringify(source.quarterlyPaymentRows)
                ),
              }
            : {}),
          ...(source.sectionTitles
            ? {
                sectionTitles: JSON.parse(JSON.stringify(source.sectionTitles)),
              }
            : {}),
          ...(source.sectionOrder
            ? {
                sectionOrder: JSON.parse(JSON.stringify(source.sectionOrder)),
              }
            : {}),
          cellStyles: JSON.parse(JSON.stringify(source.cellStyles || {})),
        };
        setBlankoData(initial);
        await setDoc(blankoRef, {
          ...initial,
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
        });
      }
    } catch {
      // still allow opening local draft
    }
    setEditingBlanko(true);
  };

  const handleSaveAsBlanko = async () => {
    if (!user || !isAdmin) return;
    const snapshot: NebenkostenYearData = {
      year: 2000,
      monthlyItems: JSON.parse(JSON.stringify(yearData.monthlyItems)),
      quarterlyItems: JSON.parse(JSON.stringify(yearData.quarterlyItems)),
      settlementMode: yearData.settlementMode || 'guthaben',
      ...(yearData.personCounts
        ? { personCounts: JSON.parse(JSON.stringify(yearData.personCounts)) }
        : {}),
      settlementPersonOverrides: JSON.parse(
        JSON.stringify(yearData.settlementPersonOverrides || {})
      ),
      settlementItems: JSON.parse(JSON.stringify(yearData.settlementItems || [])),
      ...(yearData.quarterlySettlementModes
        ? {
            quarterlySettlementModes: JSON.parse(
              JSON.stringify(yearData.quarterlySettlementModes)
            ),
          }
        : {}),
      ...(yearData.quarterlySettlementItems !== undefined
        ? {
            quarterlySettlementItems: JSON.parse(
              JSON.stringify(yearData.quarterlySettlementItems)
            ),
          }
        : {}),
      ...(yearData.quarterlyPaymentRows !== undefined
        ? {
            quarterlyPaymentRows: JSON.parse(
              JSON.stringify(yearData.quarterlyPaymentRows)
            ),
          }
        : {}),
      ...(yearData.sectionTitles
        ? {
            sectionTitles: JSON.parse(JSON.stringify(yearData.sectionTitles)),
          }
        : {}),
      ...(yearData.sectionOrder
        ? {
            sectionOrder: JSON.parse(JSON.stringify(yearData.sectionOrder)),
          }
        : {}),
      cellStyles: JSON.parse(JSON.stringify(yearData.cellStyles || {})),
    };
    setBlankoData(snapshot);
    await setDoc(doc(db, 'nebenkostenYears', 'blanko'), {
      ...snapshot,
      updatedAt: serverTimestamp(),
      updatedBy: user.uid,
    });
    scheduleAutoSync(true);
  };

  const handleSync2026ColorsToAllYears = async () => {
    if (!user || !isAdmin) return;
    let sourceStyles: Record<string, CellStyleOverride> =
      editingBlanko
        ? blankoData.cellStyles || {}
        : selectedYear === 2026
          ? yearData.cellStyles || {}
          : {};
    try {
      const blankoSnap = await getDoc(doc(db, 'nebenkostenYears', 'blanko'));
      if (blankoSnap.exists()) {
        const sBlanko = (blankoSnap.data() as NebenkostenYearData).cellStyles;
        if (sBlanko && Object.keys(sBlanko).length > 0) {
          sourceStyles = sBlanko;
        }
      } else {
        const snap2026 = await getDoc(doc(db, 'nebenkostenYears', '2026'));
        if (snap2026.exists()) {
          const s2026 = (snap2026.data() as NebenkostenYearData).cellStyles;
          if (s2026 && Object.keys(s2026).length > 0) {
            sourceStyles = s2026;
          }
        }
      }
    } catch {
      // use in-memory fallback
    }
    for (const yr of availableYears) {
      const ref = doc(db, 'nebenkostenYears', String(yr));
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, {
          cellStyles: sourceStyles,
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
        });
      } else {
        const def = createDefaultNebenkostenYear(yr);
        await setDoc(ref, {
          ...def,
          cellStyles: sourceStyles,
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
        });
      }
    }
    setYearData((prev) => ({ ...prev, cellStyles: sourceStyles }));
    scheduleAutoSync(true);
  };

  // Member request submission
  const handleSubmitAccessRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !reqName.trim()) return;
    setSubmittingReq(true);
    try {
      const ref = doc(db, 'accessRequests', user.uid);
      if (myRequest) {
        await updateDoc(ref, {
          displayName: reqName.trim().slice(0, 100),
          apartmentId: reqApartmentId,
          note: reqNote.trim().slice(0, 400),
          status: 'pending',
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          uid: user.uid,
          email: user.email || '',
          displayName: reqName.trim().slice(0, 100),
          apartmentId: reqApartmentId,
          note: reqNote.trim().slice(0, 400),
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.WRITE,
        `accessRequests/${user.uid}`
      );
    } finally {
      setSubmittingReq(false);
    }
  };

  // Admin approval & rejection
  const handleApproveRequest = async (req: AccessRequest) => {
    if (!isAdmin) return;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'accessRequests', req.uid), {
        status: 'approved',
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'members', req.uid), {
        uid: req.uid,
        email: req.email,
        displayName: req.displayName,
        apartmentId: req.apartmentId,
        role: 'member',
        status: 'approved',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.WRITE,
        `members/${req.uid}`
      );
    }
  };

  const handleRejectRequest = async (req: AccessRequest) => {
    if (!isAdmin) return;
    try {
      await updateDoc(doc(db, 'accessRequests', req.uid), {
        status: 'rejected',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.UPDATE,
        `accessRequests/${req.uid}`
      );
    }
  };

  const handleDeleteRequest = async (req: AccessRequest) => {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, 'accessRequests', req.uid));
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.DELETE,
        `accessRequests/${req.uid}`
      );
    }
  };

  const handleSaveAdminPassword = async (password: string) => {
    if (!user || !isAdmin) return;
    const salt = `${user.uid.slice(0, 8)}_${Date.now()}`;
    const passwordHash = await hashPassword(password, salt);
    const payload: AdminSettingsDoc = {
      uid: user.uid,
      passwordHash,
      salt,
      enabled: true,
    };
    try {
      await setDoc(doc(db, 'adminSettings', user.uid), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
      setAdminSettings(payload);
      setAdminUnlocked(true);
      setShowFirstAdminPwPrompt(false);
      setUnlockFlag(`admin_unlocked_${user.uid}`, rememberAdmin);
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.WRITE,
        `adminSettings/${user.uid}`
      );
    }
  };

  const handleDisableAdminPassword = async () => {
    if (!user || !isAdmin) return;
    try {
      await deleteDoc(doc(db, 'adminSettings', user.uid));
      setAdminSettings(null);
      setAdminUnlocked(true);
      clearUnlockFlag(`admin_unlocked_${user.uid}`);
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.DELETE,
        `adminSettings/${user.uid}`
      );
    }
  };

  // Auto-unlock when mobile password manager autofills the admin password
  useEffect(() => {
    if (!isAdmin || !adminSettings?.enabled || adminUnlocked || !user) return;
    if (adminUnlockInput.length < 4) return;
    let cancelled = false;
    const verify = async () => {
      const hash = await hashPassword(adminUnlockInput, adminSettings.salt);
      if (cancelled) return;
      if (hash === adminSettings.passwordHash) {
        setUnlockFlag(`admin_unlocked_${user.uid}`, rememberAdmin);
        setAdminUnlocked(true);
        setAdminUnlockInput('');
        setAdminUnlockError(null);
      }
    };
    verify();
    return () => {
      cancelled = true;
    };
  }, [adminUnlockInput, adminSettings, isAdmin, adminUnlocked, user, rememberAdmin]);

  const handleUnlockAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !adminSettings) return;
    setAdminUnlockError(null);
    const hash = await hashPassword(adminUnlockInput, adminSettings.salt);
    if (hash === adminSettings.passwordHash) {
      setUnlockFlag(`admin_unlocked_${user.uid}`, rememberAdmin);
      setAdminUnlocked(true);
      setAdminUnlockInput('');
    } else {
      setAdminUnlockError(
        lang === 'de'
          ? 'Falsches Admin-Passwort. Bitte erneut versuchen.'
          : 'Admin parolası hatalı. Lütfen tekrar deneyin.'
      );
    }
  };

  const handleUpdateMember = async (
    member: MemberRecord,
    updates: Partial<Pick<MemberRecord, 'apartmentId' | 'status'>>
  ) => {
    if (!isAdmin) return;
    try {
      await updateDoc(doc(db, 'members', member.uid), {
        ...updates,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `members/${member.uid}`);
    }
  };

  const handleSaveMemberPasscode = async (
    uid: string,
    passcode: string,
    updatedBy: 'admin' | 'member'
  ) => {
    if (!user) return;
    const clean = passcode.trim();
    if (clean.length < 4 || clean.length > 64) return;
    try {
      await setDoc(doc(db, 'memberPasscodes', uid), {
        uid,
        passcode: clean,
        updatedAt: serverTimestamp(),
        updatedBy,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `memberPasscodes/${uid}`);
    }
  };

  const handleDeleteMemberPasscode = async (uid: string) => {
    if (!user) return;
    try {
      await deleteDoc(doc(db, 'memberPasscodes', uid));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `memberPasscodes/${uid}`);
    }
  };

  const handleMemberUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !myPasscodeRecord) return;
    setMemberUnlockError(null);
    if (memberUnlockInput === myPasscodeRecord.passcode) {
      setUnlockFlag(`member_unlocked_${user.uid}`, rememberMember);
      setMemberUnlocked(true);
      setMemberUnlockInput('');
    } else {
      setMemberUnlockError(
        lang === 'de'
          ? 'Falsches App-Passwort. Nutzen Sie bei Bedarf "Passwort vergessen".'
          : 'Uygulama parolası hatalı. Gerekirse "Parolamı Unuttum" ile yeni parola oluşturun.'
      );
    }
  };

  const handleMemberForgotReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setForgotPwMsg(null);
    const clean = forgotNewPw.trim();
    if (clean.length < 4 || clean.length > 64) {
      setForgotPwMsg(
        lang === 'de'
          ? 'Das Passwort muss 4 bis 64 Zeichen lang sein.'
          : 'Parola 4 ile 64 karakter arasında olmalıdır.'
      );
      return;
    }
    if (clean !== forgotNewPwConfirm.trim()) {
      setForgotPwMsg(
        lang === 'de'
          ? 'Die Passwörter stimmen nicht überein.'
          : 'Girilen parolalar eşleşmiyor.'
      );
      return;
    }
    setSavingForgotPw(true);
    try {
      await handleSaveMemberPasscode(user.uid, clean, 'member');
      setUnlockFlag(`member_unlocked_${user.uid}`, rememberMember);
      setMemberUnlocked(true);
      setShowForgotPwForm(false);
      setForgotNewPw('');
      setForgotNewPwConfirm('');
    } finally {
      setSavingForgotPw(false);
    }
  };

  const pendingRequests = allRequests.filter(
    (r) => r.status === 'pending' && !isPrimaryAdminEmail(r.email)
  );

  // Print Mode View
  if (printMode && hasAppAccess) {
    return (
      <PrintSheet
        lang={lang}
        selection={printSelection}
        building={building}
        yearData={yearData}
        previousYearData={previousYearData}
        calendarData={calendarData}
        wasteEvents={wasteEvents}
        kasseEntries={kasseEntries}
        selectedYear={selectedYear}
        selectedMonth={selectedMonth}
        autoScreenshot={autoScreenshot}
        onAutoScreenshotDone={() => setAutoScreenshot(false)}
        onExit={() => {
          setAutoScreenshot(false);
          setPrintMode(false);
        }}
      />
    );
  }

  // Loading gate
  if (!authReady || (user && roleLoading)) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm text-slate-600">
          {lang === 'de' ? 'Wird geladen...' : 'Yükleniyor...'}
        </div>
      </div>
    );
  }

  // Unauthenticated Screen
  if (!user) {
    const inIframe =
      typeof window !== 'undefined' && window.self !== window.top;
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8 space-y-5">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-slate-500">
              {lang === 'de'
                ? 'Stadt Burscheid · 3-Familien-Hausverwaltung'
                : 'Stadt Burscheid · 3 Daireli Konut Yönetimi'}
            </p>
            <h1 className="text-2xl font-bold text-slate-900">
              Pastor-Löh-Str. 37
            </h1>
            <p className="text-sm text-slate-600">
              {lang === 'de'
                ? 'Melden Sie sich mit Ihrem Google-Konto an, um auf Nebenkostenabrechnung, Müllkalender, Kasse und Info-Chat zuzugreifen.'
                : 'Nebenkosten gider dağılımları ve Müllabfuhrkalender sayfasına erişmek için Google hesabınızla giriş yapın.'}
            </p>
          </div>

          {authError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800 space-y-2">
              <p className="font-medium">{authError}</p>
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={signingIn}
              onClick={handlePopupLogin}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4" />
              {signingIn
                ? lang === 'de'
                  ? 'Anmeldung wird geöffnet...'
                  : 'Giriş penceresi açılıyor...'
                : lang === 'de'
                  ? 'Admin-Anmeldung (Verwalter)'
                  : 'İlk Admin Girişi (Yönetici)'}
            </button>

            <button
              type="button"
              disabled={signingIn}
              onClick={handlePopupLogin}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-slate-100 text-slate-900 rounded-lg hover:bg-slate-200 transition-colors disabled:opacity-50"
            >
              <LogIn className="w-4 h-4" />
              {lang === 'de'
                ? 'Mitglieder-Login / Zugriff anfragen'
                : 'Üye Girişi / Erişim Talebi'}
            </button>

            {inIframe && (
              <a
                href={getCanonicalAppUrl() || window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium bg-white border border-slate-300 text-slate-800 rounded-lg hover:bg-slate-50 transition-colors"
              >
                {lang === 'de'
                  ? 'Falls sich kein Fenster öffnet: in neuem Tab öffnen'
                  : 'Giriş Penceresi Açılmıyorsa Yeni Sekmede Aç'}
              </a>
            )}

            {!inIframe && (
              <button
                type="button"
                disabled={signingIn}
                onClick={handleRedirectLogin}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-50"
              >
                {lang === 'de'
                  ? 'Alternativ per Weiterleitung anmelden'
                  : 'Alternatif Yönlendirme ile Giriş Yap'}
              </button>
            )}

            <PWAInstallButton lang={lang} variant="card" />
          </div>

          <p className="text-xs text-slate-500 leading-relaxed">
            {lang === 'de' ? (
              <>
                Das Admin-Konto (<strong>ngelektronik@gmail.com</strong> /{' '}
                <strong>ngelektronik@googlemail.com</strong>) erhält sofort vollen
                Zugriff. Weitere Mitglieder senden eine Anfrage und warten auf Freigabe.
              </>
            ) : (
              <>
                Admin hesabınız (<strong>ngelektronik@gmail.com</strong> /{' '}
                <strong>ngelektronik@googlemail.com</strong>) ile giriş yaptığınızda
                doğrudan tam yetkiyle açılır. Diğer üyeler talep göndererek onay bekler.
              </>
            )}
          </p>
        </div>
      </div>
    );
  }

  // Admin Password Unlock Screen (Only shown if Admin configured a custom password)
  if (isAdmin && adminSettings?.enabled && !adminUnlocked) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8 space-y-5">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <KeyRound className="w-4 h-4" />
              Admin Parola Doğrulaması
            </div>
            <h1 className="text-xl font-bold text-slate-900">
              Hoş Geldiniz, Admin
            </h1>
            <p className="text-xs text-slate-600">
              Hesabınız ({user.email}) için belirlediğiniz Admin parolasını girin.
            </p>
          </div>

          {adminUnlockError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
              {adminUnlockError}
            </div>
          )}

          <form onSubmit={handleUnlockAdmin} className="space-y-3">
            <input
              type="email"
              name="username"
              autoComplete="username"
              value={user.email || ''}
              readOnly
              tabIndex={-1}
              aria-hidden="true"
              className="sr-only"
            />
            <div className="relative">
              <input
                type={showAdminUnlockPw ? 'text' : 'password'}
                name="password"
                autoComplete="current-password"
                enterKeyHint="go"
                required
                autoFocus
                value={adminUnlockInput}
                onChange={(e) => {
                  setAdminUnlockInput(e.target.value);
                  if (adminUnlockError) setAdminUnlockError(null);
                }}
                placeholder="Admin parolanız"
                className="w-full pl-3 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg"
              />
              <button
                type="button"
                onClick={() => setShowAdminUnlockPw((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800"
                aria-label={showAdminUnlockPw ? 'Gizle' : 'Göster'}
              >
                {showAdminUnlockPw ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberAdmin}
                onChange={(e) => setRememberAdmin(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span>
                {lang === 'de'
                  ? 'Angemeldet bleiben (bis zur Abmeldung)'
                  : 'Beni hatırla (çıkış yapana kadar açık kalsın)'}
              </span>
            </label>
            <button
              type="submit"
              className="w-full px-4 py-2.5 text-sm font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800"
            >
              {lang === 'de' ? 'Admin-Bereich öffnen' : 'Yönetim Panelini Aç'}
            </button>
          </form>

          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            {lang === 'de' ? 'Abmelden' : 'Çıkış Yap'}
          </button>
        </div>
      </div>
    );
  }

  // Member App Passcode Unlock & Forgot Password Screen
  if (!isAdmin && isApprovedMember && myPasscodeRecord && !memberUnlocked) {
    const de = lang === 'de';
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-7 space-y-5">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700">
              <KeyRound className="w-4 h-4" />
              {de ? 'Mitglieder-Passwort' : 'Üye Parola Doğrulaması'}
            </div>
            <h1 className="text-xl font-bold text-slate-900">
              {showForgotPwForm
                ? de
                  ? 'Neues Passwort erstellen'
                  : 'Yeni Parola Oluştur'
                : de
                  ? `Willkommen, ${memberRecord?.displayName || ''}`
                  : `Hoş Geldiniz, ${memberRecord?.displayName || ''}`}
            </h1>
            <p className="text-xs text-slate-600">
              {showForgotPwForm
                ? de
                  ? 'Legen Sie ein neues App-Passwort für Ihr Konto fest.'
                  : 'Hesabınız için yeni bir uygulama parolası belirleyin.'
                : de
                  ? `Geben Sie das App-Passwort für ${user.email} ein.`
                  : `Hesabınız (${user.email}) için uygulama parolanızı girin.`}
            </p>
          </div>

          {!showForgotPwForm ? (
            <>
              {memberUnlockError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                  {memberUnlockError}
                </div>
              )}

              <form onSubmit={handleMemberUnlock} className="space-y-3">
                <div className="relative">
                  <input
                    type={showMemberUnlockPw ? 'text' : 'password'}
                    name="password"
                    autoComplete="current-password"
                    enterKeyHint="go"
                    required
                    autoFocus
                    value={memberUnlockInput}
                    onChange={(e) => {
                      setMemberUnlockInput(e.target.value);
                      if (memberUnlockError) setMemberUnlockError(null);
                    }}
                    placeholder={de ? 'Ihr App-Passwort' : 'Uygulama parolanız'}
                    className="w-full pl-3 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => setShowMemberUnlockPw((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800"
                    aria-label={showMemberUnlockPw ? 'Gizle' : 'Göster'}
                  >
                    {showMemberUnlockPw ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberMember}
                    onChange={(e) => setRememberMember(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span>
                    {de
                      ? 'Angemeldet bleiben (bis zur Abmeldung)'
                      : 'Beni hatırla (çıkış yapana kadar açık kalsın)'}
                  </span>
                </label>

                <button
                  type="submit"
                  className="w-full px-4 py-2.5 text-sm font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800"
                >
                  {de ? 'Öffnen' : 'Giriş Yap'}
                </button>
              </form>

              <button
                type="button"
                onClick={() => {
                  setForgotPwMsg(null);
                  setShowForgotPwForm(true);
                }}
                className="w-full px-4 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100"
              >
                {de
                  ? 'Passwort vergessen? Neues Passwort erstellen'
                  : 'Parolamı Unuttum / Yeni Parola Oluştur'}
              </button>
            </>
          ) : (
            <form onSubmit={handleMemberForgotReset} className="space-y-3">
              {forgotPwMsg && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                  {forgotPwMsg}
                </div>
              )}

              <div className="relative">
                <input
                  type={showForgotNewPw ? 'text' : 'password'}
                  required
                  minLength={4}
                  maxLength={64}
                  autoFocus
                  value={forgotNewPw}
                  onChange={(e) => setForgotNewPw(e.target.value)}
                  placeholder={de ? 'Neues Passwort (min. 4)' : 'Yeni parola (en az 4 karakter)'}
                  className="w-full pl-3 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg"
                />
                <button
                  type="button"
                  onClick={() => setShowForgotNewPw((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800"
                >
                  {showForgotNewPw ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>

              <input
                type={showForgotNewPw ? 'text' : 'password'}
                required
                minLength={4}
                maxLength={64}
                value={forgotNewPwConfirm}
                onChange={(e) => setForgotNewPwConfirm(e.target.value)}
                placeholder={de ? 'Passwort bestätigen' : 'Yeni parolayı tekrar girin'}
                className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg"
              />

              <button
                type="submit"
                disabled={savingForgotPw}
                className="w-full px-4 py-2.5 text-sm font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50"
              >
                {savingForgotPw
                  ? '...'
                  : de
                    ? 'Speichern & Öffnen'
                    : 'Kaydet ve Giriş Yap'}
              </button>

              <button
                type="button"
                onClick={() => setShowForgotPwForm(false)}
                className="w-full px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                {de ? 'Zurück' : 'Geri Dön'}
              </button>
            </form>
          )}

          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full px-4 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            {de ? 'Abmelden' : 'Çıkış Yap'}
          </button>
        </div>
      </div>
    );
  }

  // Non-approved Member Request Screen
  if (!hasAppAccess) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <header className="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between gap-8">
          <span className="text-base font-bold text-slate-900 whitespace-nowrap shrink-0">
            Pastor-Löh-Str. 37
          </span>
          <div className="flex items-center gap-3 shrink-0">
            <span className="text-xs text-slate-600 hidden sm:inline">
              {user.email}
            </span>
            <button
              type="button"
              onClick={async () => {
                await handleSignOut();
                await handlePopupLogin();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 rounded-lg hover:bg-slate-200 whitespace-nowrap shrink-0"
            >
              Hesap Değiştir
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              Çıkış Yap
            </button>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 flex items-center justify-between gap-2">
              <span>
                Giriş yapılan hesap: <strong>{user.email}</strong>
              </span>
              {!user.emailVerified && (
                <span className="text-rose-700 font-semibold">Doğrulanmamış</span>
              )}
            </div>

            {myRequest?.status === 'pending' ? (
              <div className="space-y-4">
                <div className="inline-flex items-center gap-2 text-amber-700 font-semibold text-sm">
                  <Clock className="w-4 h-4" />
                  Onay Bekleniyor
                </div>
                <h2 className="text-lg font-bold text-slate-900">
                  Giriş Talebiniz İletildi
                </h2>
                <p className="text-sm text-slate-600">
                  Admin ({PRIMARY_ADMIN_EMAIL}) talebinizi gördüğünde ve onayladığında bu ekran otomatik olarak açılacaktır.
                </p>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 space-y-1">
                  <div>
                    Ad Soyad: <strong>{myRequest.displayName}</strong>
                  </div>
                  <div>
                    E-Posta: <strong>{myRequest.email}</strong>
                  </div>
                  <div>
                    Daire: <strong>{myRequest.apartmentId}</strong>
                  </div>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmitAccessRequest} className="space-y-4">
                <div className="space-y-1">
                  <h2 className="text-lg font-bold text-slate-900">
                    Üye Giriş Talebi Gönder
                  </h2>
                  <p className="text-xs text-slate-600">
                    {myRequest?.status === 'rejected'
                      ? 'Önceki talebiniz reddedildi. Bilgilerinizi güncelleyip yeniden talep gönderebilirsiniz.'
                      : 'Sayfaları görüntülemek ve Drucken yapabilmek için Admin onayı gereklidir. Admin iseniz yukarıdan ngelektronik@gmail.com hesabıyla giriş yapın.'}
                  </p>
                </div>

                <label className="block space-y-1 text-sm">
                  <span className="text-xs font-medium text-slate-600">
                    Adınız Soyadınız
                  </span>
                  <input
                    type="text"
                    required
                    value={reqName}
                    onChange={(e) => setReqName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </label>

                <label className="block space-y-1 text-sm">
                  <span className="text-xs font-medium text-slate-600">
                    Daireniz
                  </span>
                  <select
                    value={reqApartmentId}
                    onChange={(e) => setReqApartmentId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="nihat">Daire 1 · Nihat</option>
                    <option value="mevlut">Daire 2 · Mevlüt</option>
                    <option value="emre">Daire 3 · Emre</option>
                  </select>
                </label>

                <label className="block space-y-1 text-sm">
                  <span className="text-xs font-medium text-slate-600">
                    Admin&apos;e Mesaj (Opsiyonel)
                  </span>
                  <textarea
                    rows={3}
                    value={reqNote}
                    onChange={(e) => setReqNote(e.target.value)}
                    placeholder="Örn. Merhaba, yeni dönem faturalarını görmek için onay rica ediyorum."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </label>

                <button
                  type="submit"
                  disabled={submittingReq}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  {submittingReq ? 'Gönderiliyor...' : 'Giriş Talebi Gönder'}
                </button>
              </form>
            )}
          </div>
        </main>
      </div>
    );
  }

  // Global app chrome color styles (from buildingConfig.cellStyles)
  const appCellStyles = building.cellStyles || {};
  const getAppStyle = (key: string): React.CSSProperties => {
    const ov = appCellStyles[key];
    if (!ov) return {};
    return {
      ...(ov.bg ? { backgroundColor: ov.bg } : {}),
      ...(ov.text ? { color: ov.text } : {}),
      ...(ov.border ? { borderColor: ov.border } : {}),
    };
  };

  // Main Authenticated App (Admin or Approved Member)
  return (
    <div
      className="min-h-screen bg-slate-50 flex flex-col w-full"
      style={getAppStyle('app:bg')}
    >
      {/* Top Brand Bar + Always-Visible 5-Button Navigation Bar (Portrait & Landscape) */}
      <header
        className="sticky top-0 z-40 w-full bg-white border-b border-slate-200 shadow-xs shrink-0 no-print pt-[env(safe-area-inset-top)]"
        style={getAppStyle('app:header')}
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2 flex items-center justify-between gap-2">
          {/* Brand wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('nebenkosten')}
            className="text-sm sm:text-lg font-bold tracking-tight whitespace-nowrap truncate min-w-0"
          >
            Pastor-Löh-Str. 37
          </button>

          {/* Language switch + PWA install + sync + global palette (admin) + account action */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <PWAInstallButton
              lang={lang}
              variant="header"
              customStyle={getAppStyle('app:btn:install')}
              paletteHighlight={globalPaletteOpen && isAdmin}
              onPaletteClick={() => {
                if (globalPaletteOpen && isAdmin) {
                  setGlobalColorTarget({
                    key: 'app:btn:install',
                    label: lang === 'de' ? 'Installieren-Button' : 'Yükle Butonu',
                  });
                  return true;
                }
                return false;
              }}
            />
            {/* Circular Online Presence Indicator (Left of Language Toggle) */}
            {(() => {
              const onlineUsers = filterOnlineUsers(presenceRecords, presenceNowMs);
              const onlineCount = Math.max(onlineUsers.length, user ? 1 : 0);
              return (
                <div
                  className="relative"
                  onMouseEnter={() => setOnlinePanelOpen(true)}
                  onMouseLeave={() => setOnlinePanelOpen(false)}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (globalPaletteOpen && isAdmin) {
                        setGlobalColorTarget({
                          key: 'app:btn:presence',
                          label: lang === 'de' ? 'Online-Button' : 'Çevrimiçi Butonu',
                        });
                        return;
                      }
                      setOnlinePanelOpen((v) => !v);
                    }}
                    style={getAppStyle('app:btn:presence')}
                    title={
                      lang === 'de'
                        ? `${onlineCount} online`
                        : `${onlineCount} kişi çevrimiçi`
                    }
                    aria-label={
                      lang === 'de'
                        ? `Aktuell online: ${onlineCount}`
                        : `Şu an çevrimiçi: ${onlineCount}`
                    }
                    className={`relative w-7 h-7 sm:w-8 sm:h-8 rounded-full inline-flex items-center justify-center border text-[11px] font-mono-num font-bold transition-colors bg-white border-emerald-300 text-emerald-800 hover:bg-emerald-50 ${
                      globalPaletteOpen && isAdmin ? 'ring-1 ring-dashed ring-amber-500' : ''
                    }`}
                  >
                    <span>{onlineCount}</span>
                    <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border border-white" />
                  </button>

                  {onlinePanelOpen && (
                    <div className="absolute right-0 mt-2 w-60 bg-white border border-slate-200 rounded-xl shadow-xl p-3 z-50 text-xs text-slate-800 space-y-2">
                      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
                        <span className="font-bold text-slate-900 flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-emerald-500" />
                          {lang === 'de' ? 'Gerade online' : 'Şu an çevrimiçi'} ({onlineCount})
                        </span>
                      </div>
                      <ul className="space-y-1.5 max-h-56 overflow-y-auto">
                        {(onlineUsers.length > 0
                          ? onlineUsers
                          : user
                            ? [
                                {
                                  uid: user.uid,
                                  displayName:
                                    user.displayName || user.email?.split('@')[0] || 'Ich',
                                  apartmentId: isAdmin ? 'admin' : memberRecord?.apartmentId || '',
                                  role: isAdmin ? ('admin' as const) : ('member' as const),
                                  online: true,
                                },
                              ]
                            : []
                        ).map((u) => {
                          const avatar = memberAvatars[u.uid];
                          const apt = building.apartments.find((a) => a.id === u.apartmentId);
                          const initials = (u.displayName || '?')
                            .split(/\s+/)
                            .map((w) => w[0])
                            .join('')
                            .slice(0, 2)
                            .toUpperCase();
                          return (
                            <li
                              key={u.uid}
                              className="flex items-center gap-2 py-1 px-1.5 rounded-lg bg-slate-50 border border-slate-100"
                            >
                              <div className="relative shrink-0">
                                {avatar?.avatarDataUrl ? (
                                  <img
                                    src={avatar.avatarDataUrl}
                                    alt={u.displayName}
                                    className="w-7 h-7 rounded-full object-cover border border-slate-200"
                                  />
                                ) : avatar?.presetEmoji ? (
                                  <div className="w-7 h-7 rounded-full bg-white border border-slate-200 flex items-center justify-center text-sm">
                                    {avatar.presetEmoji}
                                  </div>
                                ) : (
                                  <div
                                    className="w-7 h-7 rounded-full text-white text-[10px] font-bold flex items-center justify-center"
                                    style={{
                                      backgroundColor:
                                        u.role === 'admin'
                                          ? '#059669'
                                          : apt?.accentColor || '#475569',
                                    }}
                                  >
                                    {initials}
                                  </div>
                                )}
                                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="font-semibold text-slate-900 truncate leading-tight">
                                  {u.displayName}
                                  {u.uid === user?.uid ? (lang === 'de' ? ' (Sie)' : ' (Siz)') : ''}
                                </div>
                                <div className="text-[10px] text-slate-500 truncate">
                                  {u.role === 'admin'
                                    ? 'Admin'
                                    : apt?.name || (lang === 'de' ? 'Mitglied' : 'Üye')}
                                </div>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </div>
              );
            })()}
            <div
              onClick={(e) => {
                if (globalPaletteOpen && isAdmin) {
                  e.stopPropagation();
                  setGlobalColorTarget({
                    key: 'app:btn:lang',
                    label: lang === 'de' ? 'Sprache-Button (TR/DE)' : 'Dil Butonu (TR/DE)',
                  });
                }
              }}
              style={getAppStyle('app:btn:lang')}
              className={`inline-flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 ${
                globalPaletteOpen && isAdmin ? 'ring-1 ring-dashed ring-amber-500 cursor-pointer' : ''
              }`}
            >
              <button
                type="button"
                onClick={(e) => {
                  if (globalPaletteOpen && isAdmin) {
                    e.stopPropagation();
                    setGlobalColorTarget({
                      key: 'app:btn:lang',
                      label: lang === 'de' ? 'Sprache-Button (TR/DE)' : 'Dil Butonu (TR/DE)',
                    });
                    return;
                  }
                  handleChangeLang('tr');
                }}
                className={`px-2 py-0.5 sm:py-1 text-[11px] font-semibold rounded-md transition-colors ${
                  lang === 'tr'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                TR
              </button>
              <button
                type="button"
                onClick={(e) => {
                  if (globalPaletteOpen && isAdmin) {
                    e.stopPropagation();
                    setGlobalColorTarget({
                      key: 'app:btn:lang',
                      label: lang === 'de' ? 'Sprache-Button (TR/DE)' : 'Dil Butonu (TR/DE)',
                    });
                    return;
                  }
                  handleChangeLang('de');
                }}
                className={`px-2 py-0.5 sm:py-1 text-[11px] font-semibold rounded-md transition-colors ${
                  lang === 'de'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                DE
              </button>
            </div>
            {/* Global Speichern Button (between Sprachauswahl and Aktualisieren) */}
            {isAdmin && (
              <button
                type="button"
                disabled={globalSaving || syncing}
                onClick={async () => {
                  if (globalPaletteOpen && isAdmin) {
                    setGlobalColorTarget({
                      key: 'app:btn:save',
                      label: lang === 'de' ? 'Speichern-Button' : 'Kaydet Butonu',
                    });
                    return;
                  }
                  setGlobalSaving(true);
                  try {
                    if (globalSaveHandlerRef.current) {
                      await globalSaveHandlerRef.current();
                    }
                    await handleSyncNow({ silent: false, skipSwUpdate: true });
                    setGlobalSavedFlash(true);
                    window.setTimeout(() => setGlobalSavedFlash(false), 2000);
                  } finally {
                    setGlobalSaving(false);
                  }
                }}
                style={getAppStyle('app:btn:save')}
                title={lang === 'de' ? 'Speichern & Aktualisieren' : 'Kaydet & Güncelle'}
                aria-label={lang === 'de' ? 'Speichern' : 'Kaydet'}
                className={`inline-flex items-center gap-1 px-2 sm:px-2.5 h-7 sm:h-8 rounded-lg border text-[11px] font-bold transition-colors disabled:opacity-60 ${
                  globalSavedFlash
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'bg-emerald-600 border-emerald-700 text-white hover:bg-emerald-700'
                } ${globalPaletteOpen && isAdmin ? 'ring-1 ring-dashed ring-amber-500' : ''}`}
              >
                {globalSaving ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : globalSavedFlash ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">
                  {lang === 'de' ? 'Speichern' : 'Kaydet'}
                </span>
              </button>
            )}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  if (globalPaletteOpen && isAdmin) {
                    setGlobalColorTarget({
                      key: 'app:btn:sync',
                      label: lang === 'de' ? 'Aktualisieren-Button' : 'Güncelleme Butonu',
                    });
                    return;
                  }
                  void handleSyncNow({ silent: false });
                }}
                disabled={syncing}
                style={getAppStyle('app:btn:sync')}
                title={t.syncBtnLabel}
                aria-label={t.syncBtnLabel}
                className={`relative w-7 h-7 sm:w-8 sm:h-8 rounded-full inline-flex items-center justify-center border transition-colors ${
                  syncResult?.ok && syncPanelOpen
                    ? 'bg-emerald-50 border-emerald-400 text-emerald-700'
                    : syncResult && !syncResult.ok && syncPanelOpen
                      ? 'bg-rose-50 border-rose-400 text-rose-700'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                } ${globalPaletteOpen && isAdmin ? 'ring-1 ring-dashed ring-amber-500' : ''} disabled:opacity-70`}
              >
                {syncResult?.ok && syncPanelOpen && !syncing ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`}
                  />
                )}
                {githubStatus && !syncing && (
                  <span
                    className={`absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-white ${
                      githubStatus.state === 'synced' || githubStatus.state === 'remote_ok'
                        ? 'bg-emerald-500'
                        : githubStatus.state === 'error'
                          ? 'bg-rose-500'
                          : 'bg-amber-500'
                    }`}
                  />
                )}
              </button>
              {syncPanelOpen && (
                <div className="absolute right-0 mt-2 w-72 sm:w-80 bg-white border border-slate-200 rounded-xl shadow-lg p-3.5 z-50 text-xs text-slate-700 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                      <RefreshCw
                        className={`w-3.5 h-3.5 text-slate-600 ${syncing ? 'animate-spin' : ''}`}
                      />
                      {t.syncTitle}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSyncPanelOpen(false)}
                      aria-label={t.syncCloseBtn}
                      className="p-0.5 text-slate-400 hover:text-slate-700 rounded"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {syncing ? (
                    <p className="text-slate-600">{t.syncInProgress}</p>
                  ) : syncResult?.ok ? (
                    <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 font-medium flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {t.syncDonePrefix} {syncResult.time}
                      </span>
                    </div>
                  ) : syncResult ? (
                    <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-900 font-medium">
                      {t.syncErrorPrefix} {syncResult.error}
                    </div>
                  ) : null}

                  {githubStatus && (
                    <div
                      className={`p-2 rounded-lg border text-[11px] space-y-0.5 ${
                        githubStatus.state === 'synced' || githubStatus.state === 'remote_ok'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : githubStatus.state === 'error'
                            ? 'bg-rose-50 border-rose-200 text-rose-900'
                            : 'bg-amber-50 border-amber-200 text-amber-950'
                      }`}
                    >
                      <div className="font-semibold flex items-center justify-between gap-2">
                        <span>GitHub Sync Status</span>
                        <span className="font-mono-num text-[10px]">
                          {githubStatus.remoteCommit || githubStatus.localCommit || '—'}
                        </span>
                      </div>
                      <div>{githubStatus.message}</div>
                      {githubStatus.remoteCommitMessage && (
                        <div className="text-[10px] opacity-90 truncate" title={githubStatus.remoteCommitMessage}>
                          {githubStatus.remoteCommitMessage}
                        </div>
                      )}
                      {githubStatus.repo && (
                        <div className="text-[10px] opacity-75 flex items-center justify-between gap-2">
                          <span className="truncate">
                            {githubStatus.repo} ({githubStatus.branch || 'main'})
                          </span>
                          {githubStatus.remoteCommitDate && (
                            <span className="shrink-0 font-mono-num">
                              {new Date(githubStatus.remoteCommitDate).toLocaleDateString(
                                lang === 'de' ? 'de-DE' : 'tr-TR'
                              )}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="space-y-1.5 text-[11px] leading-relaxed text-slate-600">
                    <p>
                      <strong className="text-slate-800">Firebase:</strong>{' '}
                      {t.syncFirebaseNote}
                    </p>
                    <p>
                      <strong className="text-slate-800">GitHub / Android:</strong>{' '}
                      {t.syncCodeNote}
                    </p>
                  </div>

                  <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={handleForceReloadApp}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 transition-colors"
                    >
                      {t.syncReloadBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSyncPanelOpen(false)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 font-medium hover:bg-slate-50 transition-colors"
                    >
                      {t.syncCloseBtn}
                    </button>
                  </div>
                </div>
              )}
              {autoSyncToast && !syncPanelOpen && (
                <button
                  type="button"
                  onClick={() => setSyncPanelOpen(true)}
                  className="fixed top-14 right-3 z-50 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-[11px] font-semibold shadow-lg hover:bg-emerald-800 flex items-center gap-1.5 no-print"
                >
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  <span>{autoSyncToast}</span>
                </button>
              )}
            </div>
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (globalPaletteOpen) {
                      setGlobalColorTarget({
                        key: 'app:btn:revision',
                        label: lang === 'de' ? 'Revision-Button' : 'Revizyon Butonu',
                      });
                      return;
                    }
                    handleOpenRevision('all');
                  }}
                  style={getAppStyle('app:btn:revision')}
                  title={
                    lang === 'de'
                      ? 'Revision / Änderungsverlauf'
                      : 'Revizyon Geçmişi'
                  }
                  aria-label="Revision"
                  className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 text-[11px] font-semibold transition-colors ${
                    globalPaletteOpen ? 'ring-1 ring-dashed ring-amber-500' : ''
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Revision</span>
                </button>
                <button
                  type="button"
                  onClick={() => setGlobalPaletteOpen((v) => !v)}
                  style={getAppStyle('app:btn:palette')}
                  title={lang === 'de' ? 'App-Farbpalette' : 'Genel Renk Paleti'}
                  aria-label={lang === 'de' ? 'App-Farbpalette' : 'Genel Renk Paleti'}
                  className={`p-1.5 rounded-lg border transition-colors ${
                    globalPaletteOpen
                      ? 'bg-amber-100 border-amber-400 text-amber-900'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Palette className="w-3.5 h-3.5" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('members')}
              className="hidden sm:inline-flex items-center gap-1.5 text-xs opacity-90 hover:opacity-100 whitespace-nowrap shrink-0"
              title={isAdmin ? t.admin : memberRecord?.displayName || user.displayName || ''}
            >
              {memberAvatars[user.uid]?.avatarDataUrl ? (
                <img
                  src={memberAvatars[user.uid].avatarDataUrl}
                  alt=""
                  className="w-6 h-6 rounded-full object-cover border border-slate-300 shrink-0"
                />
              ) : memberAvatars[user.uid]?.presetEmoji ? (
                <span className="w-6 h-6 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-sm leading-none shrink-0">
                  {memberAvatars[user.uid].presetEmoji}
                </span>
              ) : isAdmin ? (
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <UserCheck className="w-3.5 h-3.5 text-blue-600" />
              )}
              <span>{isAdmin ? t.admin : memberRecord?.displayName || user.displayName}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (globalPaletteOpen && isAdmin) {
                  setGlobalColorTarget({
                    key: 'app:btn:logout',
                    label: lang === 'de' ? 'Abmelden-Button' : 'Çıkış Butonu',
                  });
                  return;
                }
                void handleSignOut();
              }}
              style={getAppStyle('app:btn:logout')}
              className={`inline-flex items-center gap-1.5 px-2 sm:px-3 py-1 sm:py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 ${
                globalPaletteOpen && isAdmin ? 'ring-1 ring-dashed ring-amber-500' : ''
              }`}
              aria-label={t.logout}
              title={t.logout}
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.logout}</span>
            </button>
          </div>
        </div>

        {/* Global App Chrome Palette Toolbar (Admin only) */}
        {isAdmin && globalPaletteOpen && (
          <div className="w-full border-t border-amber-200 bg-amber-50 px-3 sm:px-6 py-2">
            <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold">
                  {lang === 'de' ? 'Farben wählen (Tab/Jahr anklicken):' : 'Renk Seç (Sekme/Yıl tıklayın):'}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setGlobalColorTarget({
                      key: 'app:header',
                      label: lang === 'de' ? 'Kopfzeile' : 'Üst Başlık Çubuğu',
                    })
                  }
                  className="px-2 py-1 rounded border border-amber-300 bg-white hover:bg-amber-100 font-medium"
                >
                  {lang === 'de' ? 'Kopfzeile' : 'Üst Çubuk'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setGlobalColorTarget({
                      key: 'app:nav',
                      label: lang === 'de' ? 'Menüleiste' : 'Menü Çubuğu',
                    })
                  }
                  className="px-2 py-1 rounded border border-amber-300 bg-white hover:bg-amber-100 font-medium"
                >
                  {lang === 'de' ? 'Register-Leiste' : 'Sekme Çubuğu'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setGlobalColorTarget({
                      key: 'app:bg',
                      label: lang === 'de' ? 'Seitenhintergrund' : 'Sayfa Arka Planı',
                    })
                  }
                  className="px-2 py-1 rounded border border-amber-300 bg-white hover:bg-amber-100 font-medium"
                >
                  {lang === 'de' ? 'Hintergrund' : 'Arka Plan'}
                </button>
                {availableYears.map((yr) => (
                  <button
                    key={`pal-yr-${yr}`}
                    type="button"
                    onClick={() =>
                      setGlobalColorTarget({
                        key: `app:year:${yr}`,
                        label: `${t.yearLabel} ${yr}`,
                      })
                    }
                    className="px-2 py-1 rounded border border-amber-300 bg-white hover:bg-amber-100 font-semibold"
                  >
                    {yr}
                  </button>
                ))}
                {(
                  [
                    { key: 'app:btn:presence', label: lang === 'de' ? 'Online' : 'Çevrimiçi' },
                    { key: 'app:btn:save', label: lang === 'de' ? 'Speichern' : 'Kaydet' },
                    { key: 'app:btn:sync', label: lang === 'de' ? 'Aktualisieren' : 'Güncelle' },
                    { key: 'app:btn:lang', label: lang === 'de' ? 'Sprache' : 'Dil' },
                    { key: 'app:btn:revision', label: 'Revision' },
                    { key: 'app:btn:palette', label: lang === 'de' ? 'Palette' : 'Palet' },
                    { key: 'app:btn:install', label: lang === 'de' ? 'Installieren' : 'Yükle' },
                    { key: 'app:btn:logout', label: t.logout },
                  ] as const
                ).map((btn) => (
                  <button
                    key={btn.key}
                    type="button"
                    onClick={() => setGlobalColorTarget({ key: btn.key, label: btn.label })}
                    style={getAppStyle(btn.key)}
                    className="px-2 py-1 rounded border border-amber-300 bg-white hover:bg-amber-100 font-medium"
                  >
                    {btn.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setGlobalPaletteOpen(false)}
                className="px-2.5 py-1 rounded border border-amber-300 bg-white hover:bg-amber-100 font-medium"
              >
                {t.finish}
              </button>
            </div>
          </div>
        )}

        {/* Excel-Style Registerkarte 6-Tab Bar — Desktop/Tablet only (mobile uses fixed bottom bar) */}
        <nav
          aria-label="Ana Menü"
          className="hidden md:block w-full border-t border-slate-200 bg-slate-200/80 pt-1.5"
          style={getAppStyle('app:nav')}
        >
          <div className="max-w-7xl mx-auto px-1 sm:px-6 grid grid-cols-6 sm:flex sm:items-end gap-0.5 sm:gap-1.5">
            {(
              [
                { id: 'nebenkosten', label: t.navNebenkosten, Icon: Receipt },
                { id: 'waste', label: t.navWaste, Icon: Calendar },
                { id: 'kasse', label: t.navKasse, Icon: Wallet },
                { id: 'archiv', label: t.navArchiv, Icon: FolderArchive },
                { id: 'info', label: t.navInfo, Icon: MessageSquare },
                { id: 'members', label: t.navMembers, Icon: Users },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = activeTab === id;
              const tabStyle = getAppStyle(`app:tab:${id}`);
              const hasCustomBg = Boolean(appCellStyles[`app:tab:${id}`]?.bg);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    if (globalPaletteOpen && isAdmin) {
                      setGlobalColorTarget({
                        key: `app:tab:${id}`,
                        label: `${lang === 'de' ? 'Registerkarte' : 'Sekme'}: ${label}`,
                      });
                      return;
                    }
                    setActiveTab(id);
                  }}
                  style={tabStyle}
                  className={`relative flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 px-1 sm:px-3.5 rounded-t-xl rounded-b-none border border-b-0 leading-tight transition-all duration-150 origin-bottom min-w-0 ${
                    active
                      ? `py-2 sm:py-2.5 text-[11px] sm:text-[13px] font-bold shadow-md z-10 scale-[1.06] sm:scale-[1.07] -translate-y-[1px] ${
                          hasCustomBg
                            ? 'border-slate-500/60 ring-1 ring-slate-900/15'
                            : 'bg-white text-slate-950 border-slate-300'
                        }`
                      : `py-1.5 text-[10px] sm:text-xs font-semibold opacity-90 hover:opacity-100 ${
                          hasCustomBg
                            ? 'border-slate-400/50'
                            : 'bg-slate-100 text-slate-700 border-slate-300/80 hover:bg-slate-50'
                        }`
                  } ${globalPaletteOpen && isAdmin ? 'ring-1 ring-dashed ring-amber-500' : ''}`}
                >
                  <Icon className={`${active ? 'w-4 h-4' : 'w-3.5 h-3.5'} shrink-0`} />
                  <span className="truncate">{label}</span>
                  {id === 'members' && isAdmin && pendingRequests.length > 0 && (
                    <span className="absolute -top-1 -right-0.5 sm:static inline-flex items-center justify-center min-w-[15px] h-[15px] px-1 rounded-full bg-amber-600 text-white text-[9px] font-bold leading-none">
                      {pendingRequests.length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>
      </header>

      {/* Live Kasse Change Toast Banner */}
      {kasseToast && (
        <div className="bg-indigo-50 border-b border-indigo-200 px-3 sm:px-6 py-2 no-print">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-2 text-xs text-indigo-950">
            <button
              type="button"
              onClick={() => {
                setActiveTab('info');
                setKasseToast(null);
              }}
              className="flex items-center gap-2 text-left font-medium truncate"
            >
              <Bell className="w-3.5 h-3.5 text-indigo-700 shrink-0" />
              <span className="truncate">{kasseToast}</span>
            </button>
            <button
              type="button"
              onClick={() => setKasseToast(null)}
              className="p-1 text-indigo-700 hover:bg-indigo-100 rounded shrink-0"
              aria-label="Schließen"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Targeted Waste Pickup Day Alert Banner (Responsible Family + Admin) */}
      {wasteAlert && !wasteAlertDismissed && (
        <div className="bg-emerald-50 border-b border-emerald-300 px-3 sm:px-6 py-2.5 no-print">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-950">
            <button
              type="button"
              onClick={() => setActiveTab('waste')}
              className="flex items-center gap-2 text-left"
            >
              <Bell className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>
                <strong>
                  {wasteAlert.isToday ? t.wasteAlertToday : t.wasteAlertTomorrow}
                </strong>{' '}
                {wasteAlert.labels.join(', ')} ({wasteAlert.date.split('-').reverse().join('.')}) ·{' '}
                {t.wasteAlertResponsible}{' '}
                <strong>{wasteAlert.responsibleName}</strong>
              </span>
            </button>
            <button
              type="button"
              onClick={() => setWasteAlertDismissed(true)}
              className="p-1 text-emerald-800 hover:bg-emerald-100 rounded"
              aria-label="Schließen"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Admin Live Notification Banner when new member requests arrive */}
      {isAdmin && pendingRequests.length > 0 && activeTab !== 'members' && (
        <div className="bg-amber-50 border-b border-amber-200 px-6 py-2.5 no-print">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                <strong>
                  {lang === 'de'
                    ? `${pendingRequests.length} neue Beitrittsanfrage(n):`
                    : `${pendingRequests.length} yeni üyelik talebi:`}
                </strong>{' '}
                {pendingRequests.map((r) => `${r.displayName} (${r.email})`).join(', ')}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('members')}
              className="px-3 py-1 bg-amber-700 text-white rounded-md font-medium hover:bg-amber-800 whitespace-nowrap"
            >
              {lang === 'de' ? 'Anfrage prüfen & freigeben' : 'Talebi İncele & Onayla'}
            </button>
          </div>
        </div>
      )}

      {/* First-time Admin Password Setup Card (Only visible to Admin) */}
      {isAdmin && showFirstAdminPwPrompt && (
        <div className="bg-slate-900 text-white px-6 py-4 no-print">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-0.5">
              <div className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5" />
                {lang === 'de'
                  ? 'Erster Admin-Zugang · Eigenes Passwort festlegen (nur für Sie)'
                  : 'İlk Admin Girişi · Kendi Parolanızı Belirleyin (Sadece Sizin İçin)'}
              </div>
              <p className="text-xs text-slate-300">
                {lang === 'de'
                  ? 'Optional können Sie ein eigenes Passwort für den Admin-Bereich festlegen. Andere Mitglieder sehen dies nicht.'
                  : 'İsterseniz Admin girişiniz için özel bir parola belirleyebilirsiniz. Diğer üyeler bu parolayı görmez.'}
              </p>
              {firstAdminPwMsg && (
                <p className="text-xs text-amber-300 pt-1">{firstAdminPwMsg}</p>
              )}
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setFirstAdminPwMsg(null);
                if (firstAdminPw.trim().length < 4) {
                  setFirstAdminPwMsg(
                    lang === 'de'
                      ? 'Das Passwort muss mindestens 4 Zeichen lang sein.'
                      : 'Parola en az 4 karakter olmalıdır.'
                  );
                  return;
                }
                if (firstAdminPw !== firstAdminPwConfirm) {
                  setFirstAdminPwMsg(
                    lang === 'de'
                      ? 'Die Passwörter stimmen nicht überein.'
                      : 'Girilen parolalar eşleşmiyor.'
                  );
                  return;
                }
                await handleSaveAdminPassword(firstAdminPw);
                setFirstAdminPw('');
                setFirstAdminPwConfirm('');
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <input
                type="password"
                value={firstAdminPw}
                onChange={(e) => setFirstAdminPw(e.target.value)}
                placeholder={lang === 'de' ? 'Ihr Passwort (min. 4 Zeichen)' : 'Parolanız (min 4 karakter)'}
                className="px-3 py-1.5 text-xs bg-slate-800 border border-slate-700 rounded-lg text-white placeholder:text-slate-400"
              />
              <input
                type="password"
                value={firstAdminPwConfirm}
                onChange={(e) => setFirstAdminPwConfirm(e.target.value)}
                placeholder={lang === 'de' ? 'Passwort bestätigen' : 'Parolayı doğrulayın'}
                className="px-3 py-1.5 text-xs bg-slate-800 border border-slate-700 rounded-lg text-white placeholder:text-slate-400"
              />
              <button
                type="submit"
                className="px-3.5 py-1.5 text-xs font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-500"
              >
                {t.save}
              </button>
              <button
                type="button"
                onClick={() => setShowFirstAdminPwPrompt(false)}
                className="px-3 py-1.5 text-xs text-slate-300 hover:text-white"
              >
                {lang === 'de' ? 'Später' : 'Şimdilik Geç'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 min-w-0 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 pb-24 md:pb-6 space-y-4">
        {dataError && (
          <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800">
            <strong>Veritabanı Hatası:</strong> {dataError}
          </div>
        )}
        {dataLoading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-sm text-slate-500">
            {t.loadingData}
          </div>
        ) : activeTab === 'nebenkosten' ? (
          <NebenkostenPage
            lang={lang}
            userId={user.uid}
            isAdmin={isAdmin}
            canUndo={undoStack.length > 0}
            onUndo={handleUndo}
            availableYears={availableYears}
            onAddYear={handleAddYear}
            onDeleteYear={isAdmin ? handleDeleteYear : undefined}
            building={building}
            yearData={editingBlanko ? blankoData : yearData}
            previousYearData={editingBlanko ? null : previousYearData}
            selectedYear={selectedYear}
            onChangeYear={setSelectedYear}
            onSaveBuilding={handleSaveBuilding}
            onSaveYearData={handleSaveYearData}
            onOpenPrintModal={() =>
              openExportModal('print', {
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
            onOpenScreenshotModal={() =>
              openExportModal('screenshot', {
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
            onOpenSteuerPrintModal={() =>
              openExportModal('print', {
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
            onSync2026Colors={isAdmin ? handleSync2026ColorsToAllYears : undefined}
            isBlanko={editingBlanko}
            onOpenBlanko={isAdmin ? handleOpenBlanko : undefined}
            onExitBlanko={() => setEditingBlanko(false)}
            onSaveAsBlanko={isAdmin ? handleSaveAsBlanko : undefined}
            appCellStyles={building.cellStyles || {}}
            globalPaletteOpen={globalPaletteOpen}
            onPickAppColor={
              isAdmin
                ? (key, label) => setGlobalColorTarget({ key, label })
                : undefined
            }
            allYearsData={allYearsNebenkostenData}
            archivDocs={archivDocs}
            registerGlobalSave={registerGlobalSave}
          />
        ) : activeTab === 'waste' ? (
          <WasteCalendarPage
            lang={lang}
            isAdmin={isAdmin}
            canUndo={undoStack.length > 0}
            onUndo={handleUndo}
            availableYears={availableYears}
            onAddYear={handleAddYear}
            onDeleteYear={isAdmin ? handleDeleteYear : undefined}
            building={building}
            selectedYear={selectedYear}
            selectedMonth={selectedMonth}
            calendarData={calendarData}
            events={wasteEvents}
            onChangeYear={setSelectedYear}
            onChangeMonth={setSelectedMonth}
            onSaveCalendarData={handleSaveCalendarData}
            onSaveEvents={handleSaveWasteEvents}
            notificationsEnabled={notificationsEnabled}
            notificationNotice={notificationNotice}
            onToggleNotifications={handleToggleNotifications}
            onSendFamilyReminder={isAdmin ? handleSendInfoMessage : undefined}
            appCellStyles={building.cellStyles || {}}
            globalPaletteOpen={globalPaletteOpen}
            onPickAppColor={
              isAdmin
                ? (key, label) => setGlobalColorTarget({ key, label })
                : undefined
            }
            onOpenPrintModal={() =>
              openExportModal('print', {
                monthly: false,
                providers: false,
                quarterly: false,
                settlement: false,
                wasteMonthly: true,
                wasteYearly: false,
                kasse: false,
              })
            }
            onOpenScreenshotModal={() =>
              openExportModal('screenshot', {
                monthly: false,
                providers: false,
                quarterly: false,
                settlement: false,
                wasteMonthly: true,
                wasteYearly: false,
                kasse: false,
              })
            }
          />
        ) : activeTab === 'kasse' ? (
          <KassePage
            lang={lang}
            userId={user.uid}
            isAdmin={isAdmin}
            building={building}
            entries={kasseEntries}
            availableYears={availableYears}
            selectedYear={selectedYear}
            onAddEntry={handleAddKasseEntry}
            onUpdateEntry={handleUpdateKasseEntry}
            onDeleteEntry={handleDeleteKasseEntry}
            onOpenPrintModal={() =>
              openExportModal('print', {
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
            onOpenScreenshotModal={() =>
              openExportModal('screenshot', {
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
            onSaveKasseSnapshot={isAdmin ? handleSaveKasseSnapshot : undefined}
            onOpenRevision={isAdmin ? () => handleOpenRevision('kasse') : undefined}
            cellStyles={building.cellStyles || {}}
            onSaveCellStyles={isAdmin ? handleSaveBuildingCellStyles : undefined}
            registerGlobalSave={registerGlobalSave}
          />
        ) : activeTab === 'archiv' ? (
          <ArchivPage
            lang={lang}
            userId={user.uid}
            isAdmin={isAdmin}
            building={building}
            entries={archivDocs}
            selectedYear={selectedYear}
            cellStyles={building.cellStyles || {}}
            onSaveCellStyles={isAdmin ? handleSaveBuildingCellStyles : undefined}
            onRefresh={() => scheduleAutoSync(true)}
            registerGlobalSave={registerGlobalSave}
          />
        ) : activeTab === 'info' ? (
          <InfoChatPage
            lang={lang}
            currentUid={user.uid}
            currentName={
              isAdmin
                ? user.displayName || t.admin
                : memberRecord?.displayName || user.displayName || user.email?.split('@')[0] || 'Mitglied'
            }
            isAdmin={isAdmin}
            building={building}
            messages={infoMessages}
            avatars={memberAvatars}
            onSendMessage={handleSendInfoMessage}
            onDeleteMessage={handleDeleteInfoMessage}
            cellStyles={building.cellStyles || {}}
            onSaveCellStyles={isAdmin ? handleSaveBuildingCellStyles : undefined}
          />
        ) : (
          <MembersAdminPage
            lang={lang}
            isAdmin={isAdmin}
            currentUid={user.uid}
            currentEmail={user.email || ''}
            currentMember={memberRecord}
            avatars={memberAvatars}
            apartments={building.apartments}
            requests={allRequests}
            members={allMembers}
            memberPasscodes={allMemberPasscodes}
            myPasscode={myPasscodeRecord?.passcode || null}
            hasAdminPassword={Boolean(adminSettings?.enabled)}
            onSaveAdminPassword={handleSaveAdminPassword}
            onDisableAdminPassword={handleDisableAdminPassword}
            onSaveMemberPasscode={handleSaveMemberPasscode}
            onDeleteMemberPasscode={handleDeleteMemberPasscode}
            onApproveRequest={handleApproveRequest}
            onRejectRequest={handleRejectRequest}
            onDeleteRequest={handleDeleteRequest}
            onUpdateMember={handleUpdateMember}
            onLogout={handleSignOut}
            cellStyles={building.cellStyles || {}}
            onSaveCellStyles={isAdmin ? handleSaveBuildingCellStyles : undefined}
          />
        )}
      </main>

      {/* Fixed Mobile Bottom Navigation Bar — Always visible in portrait & landscape */}
      <nav
        aria-label="Mobil Menü"
        className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-white/95 backdrop-blur border-t border-slate-300 shadow-[0_-4px_16px_rgba(15,23,42,0.1)] no-print pb-[max(0.45rem,env(safe-area-inset-bottom))]"
        style={getAppStyle('app:nav')}
      >
        <div className="grid grid-cols-6 gap-0.5 px-1 pt-1.5">
          {(
            [
              { id: 'nebenkosten', label: t.navNebenkosten, Icon: Receipt },
              { id: 'waste', label: t.navWaste, Icon: Calendar },
              { id: 'kasse', label: t.navKasse, Icon: Wallet },
              { id: 'archiv', label: t.navArchiv, Icon: FolderArchive },
              { id: 'info', label: t.navInfo, Icon: MessageSquare },
              { id: 'members', label: t.navMembers, Icon: Users },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 px-0.5 rounded-lg text-[10px] font-semibold leading-tight transition-colors min-w-0 ${
                  active
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate max-w-full">{label}</span>
                {id === 'members' && isAdmin && pendingRequests.length > 0 && (
                  <span className="absolute top-0.5 right-1 inline-flex items-center justify-center min-w-[14px] h-[14px] px-1 rounded-full bg-amber-600 text-white text-[9px] font-bold leading-none">
                    {pendingRequests.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {showPrintModal && (
        <PrintModal
          lang={lang}
          mode={printModalMode}
          selection={printSelection}
          selectedYear={selectedYear}
          selectedMonth={selectedMonth}
          onChange={setPrintSelection}
          onExecutePrint={() => {
            setShowPrintModal(false);
            setAutoScreenshot(false);
            setPrintMode(true);
            setTimeout(() => window.print(), 250);
          }}
          onExecuteScreenshot={() => {
            setShowPrintModal(false);
            setAutoScreenshot(true);
            setPrintMode(true);
          }}
          onClose={() => setShowPrintModal(false)}
        />
      )}

      {globalColorTarget && (
        <ColorPopover
          lang={lang}
          targetLabel={globalColorTarget.label}
          currentStyle={(building.cellStyles || {})[globalColorTarget.key] || {}}
          onChange={(next) =>
            handleSaveBuildingCellStyles({
              ...(building.cellStyles || {}),
              [globalColorTarget.key]: next,
            })
          }
          onReset={() => {
            const nextStyles = { ...(building.cellStyles || {}) };
            delete nextStyles[globalColorTarget.key];
            handleSaveBuildingCellStyles(nextStyles);
            setGlobalColorTarget(null);
          }}
          onClose={() => setGlobalColorTarget(null)}
        />
      )}

      {showRevisionModal && isAdmin && (
        <RevisionModal
          lang={lang}
          revisions={revisions}
          loading={revisionsLoading}
          restoringId={restoringRevisionId}
          savingManual={savingManualRevision}
          defaultFilter={revisionFilter}
          onRefresh={loadRevisions}
          onSaveManualSnapshot={handleSaveManualRevision}
          onRestore={handleRestoreRevision}
          onDelete={handleDeleteRevision}
          onClose={() => setShowRevisionModal(false)}
        />
      )}

      <OfflineIndicator lang={lang} />
    </div>
  );
}
