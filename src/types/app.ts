export type DistributionKey = 'daire' | 'm2' | 'kisi';

export interface Apartment {
  id: string;
  name: string;
  sqm: number;
  persons: number;
  units: number; // Menge
  accentColor: string;
}

export interface UtilityProvider {
  id: string;
  providerName: string;
  categoryLabel: string;
  bankName: string;
  iban: string;
  kundennummer: string;
}

export interface BuildingConfig {
  address: string;
  city: string;
  activeYear: number;
  apartments: Apartment[];
  providers: UtilityProvider[];
  deletedYears?: number[];
  cellStyles?: Record<string, CellStyleOverride>;
}

export interface CostLineItem {
  id: string;
  label: string;
  amount: number;
  distributionKey: DistributionKey;
  settlementType?: SettlementMode;
  dueDate?: string; // YYYY-MM-DD (zum Datum)
  aufteilungAmount?: number; // Custom Aufteilung € (defaults to amount / 4)
  receiptId?: string;
}

export interface CellStyleOverride {
  bg?: string;
  text?: string;
  border?: string;
}

export type SettlementMode = 'guthaben' | 'nachzahlung';

export type NebenkostenSectionId =
  | 'apartments'
  | 'monthly'
  | 'quarterly'
  | 'settlement'
  | 'quarterlySettlement'
  | 'quartalzahl';

export interface SectionTitleOverride {
  title?: string;
  subtitle?: string;
}

export interface QuarterlyPaymentRow {
  id: string;
  label: string;
  dueDate: string; // YYYY-MM-DD (Datum bis)
  amount: number;
  distributionKey: DistributionKey;
  receiptId?: string;
}

export interface ConsumptionMetrics {
  gasKwh?: number;
  wasserM3?: number;
  abwasserM3?: number;
  stromKwh?: number;
}

export interface NebenkostenYearData {
  year: number;
  monthlyItems: CostLineItem[];
  quarterlyItems: CostLineItem[];
  settlementMode: SettlementMode;
  personCounts?: Record<string, number>;
  settlementPersonOverrides: Record<string, number>;
  settlementItems: CostLineItem[];
  quarterlySettlementModes?: Record<string, SettlementMode>;
  quarterlySettlementItems?: CostLineItem[];
  quarterlyPaymentRows?: QuarterlyPaymentRow[];
  sectionTitles?: Record<string, SectionTitleOverride>;
  sectionOrder?: NebenkostenSectionId[];
  consumptionMetrics?: ConsumptionMetrics;
  cellStyles: Record<string, CellStyleOverride>;
}

export type WasteType =
  | 'restmuell'
  | 'biotonne'
  | 'papiertonne'
  | 'gelber_sack'
  | 'schadstoff';

export interface WasteEvent {
  id: string;
  date: string; // YYYY-MM-DD
  type: WasteType;
  label: string;
  note?: string;
}

export interface CustomHoliday {
  id: string;
  date: string; // YYYY-MM-DD
  name: string;
  kind: 'feiertag' | 'schulferien';
}

export interface WasteCalendarYearData {
  year: number;
  monthlyAssignments: Record<string, string>; // "01".."12" -> apartmentId
  snowWeeklyAssignments?: Record<string, string>; // "01".."53" -> apartmentId
  snowColor?: string;
  cellStyles?: Record<string, CellStyleOverride>;
  customHolidays: CustomHoliday[];
  sourceLabel: string;
}

export interface AccessRequest {
  uid: string;
  email: string;
  displayName: string;
  apartmentId: string;
  note: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MemberRecord {
  uid: string;
  email: string;
  displayName: string;
  apartmentId: string;
  role: 'member';
  status: 'approved' | 'revoked';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MemberPasscodeRecord {
  uid: string;
  passcode: string;
  updatedAt?: unknown;
  updatedBy: 'admin' | 'member';
}

export interface NrwHoliday {
  date: string; // YYYY-MM-DD
  name: string;
}

export interface SchoolHolidayPeriod {
  name: string;
  start: string; // YYYY-MM-DD
  end: string; // YYYY-MM-DD
}

export interface PrintSelection {
  monthly: boolean;
  providers: boolean;
  quarterly: boolean;
  quarterlySettlement?: boolean;
  settlement: boolean;
  steuererklaerung?: boolean;
  wasteMonthly: boolean;
  wasteYearly: boolean;
  kasse?: boolean;
}

export type RevisionPage =
  | 'nebenkosten'
  | 'blanko'
  | 'waste'
  | 'kasse'
  | 'building';

export interface RevisionRecord {
  id: string;
  page: RevisionPage;
  targetKey: string;
  summary: string;
  authorUid: string;
  authorName: string;
  authorEmail: string;
  savedAtIso: string;
  snapshot: Record<string, unknown>;
  createdAt?: { seconds?: number; toDate?: () => Date } | null;
}

export type KasseEntryType = 'in' | 'out';

export interface KasseEntry {
  id: string;
  type: KasseEntryType;
  amount: number;
  date: string; // YYYY-MM-DD
  note: string;
  year: number;
  receiptId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy?: string;
  updatedBy?: string;
}

export interface ReceiptDoc {
  id: string;
  source: 'kasse' | 'nebenkosten';
  refId: string;
  label: string;
  imageDataUrl: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  createdAt?: unknown;
  createdBy: string;
}

export type ArchivSource =
  | 'nebenkosten'
  | 'kasse'
  | 'archiv'
  | 'meter_gas'
  | 'meter_wasser'
  | 'meter_strom';

export type MeterUnit = 'kWh' | 'm3' | '';

export interface ArchivDoc {
  id: string;
  archiveNumber: string; // e.g. ARCH-2026-0001
  seq: number;
  year: number;
  source: ArchivSource;
  refId: string;
  receiptId?: string;
  label: string;
  date: string; // YYYY-MM-DD
  meterValue?: number;
  meterUnit?: MeterUnit;
  imageDataUrl: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  fileName: string;
  createdAt?: { seconds?: number; toDate?: () => Date } | null;
  createdBy: string;
}

export interface MemberAvatar {
  uid: string;
  avatarDataUrl?: string;
  mimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
  presetEmoji?: string;
  updatedAt?: unknown;
}

export interface InfoMessage {
  id: string;
  text: string;
  imageDataUrl?: string;
  mimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
  senderUid: string;
  senderName: string;
  senderRole: 'admin' | 'member';
  apartmentId: string;
  createdAt?: { seconds?: number; toDate?: () => Date } | null;
}

export interface PresenceRecord {
  uid: string;
  displayName: string;
  apartmentId: string;
  role: 'admin' | 'member';
  online: boolean;
  lastSeenAt?: unknown;
}

export interface AnalyzedInvoiceResult {
  provider: string;
  category:
    | 'abwasser'
    | 'gas'
    | 'hauptwasser'
    | 'haushaltgebuehr'
    | 'papiertonne'
    | 'restmuell120'
    | 'restmuell240'
    | 'other';
  label: string;
  documentType: 'monthly_abschlag' | 'quarterly' | 'guthaben' | 'nachzahlung';
  amount: number;
  year: number;
  kundennummer: string;
  iban: string;
  billingPeriod: string;
  summary: string;
}
