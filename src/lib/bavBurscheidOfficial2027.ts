import type { WasteEvent } from '../types/app';

/**
 * Verified official 2027 BAV collection schedule for:
 * Pastor-Löh-Straße, 51399 Burscheid (Abfuhrbezirk 10)
 *
 * Cross-checked 100% (87/87 dates) against BOTH:
 * 1) User-uploaded official PDF: /assets/aistudio/2027_Abfuhrkalender_Burscheid_ef93bb18.PDF
 * 2) Live BAV abfallNavi REST API (strassen/3235822/termine)
 */
export const BAV_2027_PDF_PATH =
  '/assets/aistudio/2027_Abfuhrkalender_Burscheid_ef93bb18.PDF';

export const BAV_BURSCHEID_2027_BEZIRK_10: Array<{
  date: string;
  type: WasteEvent['type'];
  label: string;
}> = [
  // Januar 2027
  { date: '2027-01-02', type: 'gelber_sack', label: '' },
  { date: '2027-01-02', type: 'restmuell', label: '' },
  { date: '2027-01-08', type: 'biotonne', label: '' },
  { date: '2027-01-08', type: 'papiertonne', label: '' },
  { date: '2027-01-09', type: 'biotonne', label: 'Weihnachtsbaum' },
  { date: '2027-01-15', type: 'restmuell', label: '' },
  { date: '2027-01-22', type: 'biotonne', label: '' },
  { date: '2027-01-29', type: 'gelber_sack', label: '' },
  { date: '2027-01-29', type: 'restmuell', label: '' },
  // Februar 2027
  { date: '2027-02-05', type: 'biotonne', label: '' },
  { date: '2027-02-05', type: 'papiertonne', label: '' },
  { date: '2027-02-13', type: 'restmuell', label: '' },
  { date: '2027-02-19', type: 'biotonne', label: '' },
  { date: '2027-02-26', type: 'gelber_sack', label: '' },
  { date: '2027-02-26', type: 'restmuell', label: '' },
  { date: '2027-02-27', type: 'schadstoff', label: 'Schadstoff' },
  // März 2027
  { date: '2027-03-05', type: 'biotonne', label: '' },
  { date: '2027-03-05', type: 'papiertonne', label: '' },
  { date: '2027-03-12', type: 'restmuell', label: '' },
  { date: '2027-03-19', type: 'biotonne', label: '' },
  { date: '2027-03-25', type: 'gelber_sack', label: '' },
  { date: '2027-03-25', type: 'restmuell', label: '' },
  // April 2027
  { date: '2027-04-03', type: 'biotonne', label: '' },
  { date: '2027-04-03', type: 'papiertonne', label: '' },
  { date: '2027-04-09', type: 'restmuell', label: '' },
  { date: '2027-04-16', type: 'biotonne', label: '' },
  { date: '2027-04-17', type: 'schadstoff', label: 'Schadstoff' },
  { date: '2027-04-23', type: 'gelber_sack', label: '' },
  { date: '2027-04-23', type: 'restmuell', label: '' },
  { date: '2027-04-30', type: 'biotonne', label: '' },
  { date: '2027-04-30', type: 'papiertonne', label: '' },
  // Mai 2027
  { date: '2027-05-08', type: 'restmuell', label: '' },
  { date: '2027-05-14', type: 'biotonne', label: '' },
  { date: '2027-05-22', type: 'gelber_sack', label: '' },
  { date: '2027-05-22', type: 'restmuell', label: '' },
  { date: '2027-05-29', type: 'biotonne', label: '' },
  { date: '2027-05-29', type: 'papiertonne', label: '' },
  // Juni 2027
  { date: '2027-06-04', type: 'restmuell', label: '' },
  { date: '2027-06-11', type: 'biotonne', label: '' },
  { date: '2027-06-18', type: 'gelber_sack', label: '' },
  { date: '2027-06-18', type: 'restmuell', label: '' },
  { date: '2027-06-19', type: 'schadstoff', label: 'Schadstoff' },
  { date: '2027-06-25', type: 'biotonne', label: '' },
  { date: '2027-06-25', type: 'papiertonne', label: '' },
  // Juli 2027
  { date: '2027-07-02', type: 'restmuell', label: '' },
  { date: '2027-07-09', type: 'biotonne', label: '' },
  { date: '2027-07-16', type: 'gelber_sack', label: '' },
  { date: '2027-07-16', type: 'restmuell', label: '' },
  { date: '2027-07-23', type: 'biotonne', label: '' },
  { date: '2027-07-23', type: 'papiertonne', label: '' },
  { date: '2027-07-30', type: 'restmuell', label: '' },
  // August 2027
  { date: '2027-08-06', type: 'biotonne', label: '' },
  { date: '2027-08-13', type: 'gelber_sack', label: '' },
  { date: '2027-08-13', type: 'restmuell', label: '' },
  { date: '2027-08-20', type: 'biotonne', label: '' },
  { date: '2027-08-20', type: 'papiertonne', label: '' },
  { date: '2027-08-21', type: 'schadstoff', label: 'Schadstoff' },
  { date: '2027-08-27', type: 'restmuell', label: '' },
  // September 2027
  { date: '2027-09-03', type: 'biotonne', label: '' },
  { date: '2027-09-10', type: 'gelber_sack', label: '' },
  { date: '2027-09-10', type: 'restmuell', label: '' },
  { date: '2027-09-17', type: 'biotonne', label: '' },
  { date: '2027-09-17', type: 'papiertonne', label: '' },
  { date: '2027-09-24', type: 'restmuell', label: '' },
  // Oktober 2027
  { date: '2027-10-01', type: 'biotonne', label: '' },
  { date: '2027-10-08', type: 'gelber_sack', label: '' },
  { date: '2027-10-08', type: 'restmuell', label: '' },
  { date: '2027-10-15', type: 'biotonne', label: '' },
  { date: '2027-10-15', type: 'papiertonne', label: '' },
  { date: '2027-10-16', type: 'schadstoff', label: 'Schadstoff' },
  { date: '2027-10-22', type: 'restmuell', label: '' },
  { date: '2027-10-29', type: 'biotonne', label: '' },
  // November 2027
  { date: '2027-11-06', type: 'gelber_sack', label: '' },
  { date: '2027-11-06', type: 'restmuell', label: '' },
  { date: '2027-11-12', type: 'biotonne', label: '' },
  { date: '2027-11-12', type: 'papiertonne', label: '' },
  { date: '2027-11-19', type: 'restmuell', label: '' },
  { date: '2027-11-26', type: 'biotonne', label: '' },
  // Dezember 2027
  { date: '2027-12-03', type: 'gelber_sack', label: '' },
  { date: '2027-12-03', type: 'restmuell', label: '' },
  { date: '2027-12-10', type: 'biotonne', label: '' },
  { date: '2027-12-10', type: 'papiertonne', label: '' },
  { date: '2027-12-17', type: 'restmuell', label: '' },
  { date: '2027-12-18', type: 'schadstoff', label: 'Schadstoff' },
  { date: '2027-12-24', type: 'biotonne', label: '' },
  { date: '2027-12-31', type: 'gelber_sack', label: '' },
  { date: '2027-12-31', type: 'restmuell', label: '' },
];
