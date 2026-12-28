/** Reports in the layouts of different labs. All made up. */
import assert from 'node:assert/strict';
import { parseReport } from '../../reading/parseReport';

const typical = parseReport([
  'CITY DIAGNOSTICS PVT LTD',
  'Patient Name : Mrs. SAMPLE   UHID No : KA-88213',
  'Age / Sex : 38 Y / Female   DOB : 04/03/1988',
  'Lab No : 250917   Report Date : 18-Sep-2026 10:02',
  'Sample Collected On : 17-Sep-2026 08:41',
  'Haemoglobin (Hb) 118 g/L 120 - 150 L',
  'Total Leucocyte Count (TLC) 7,200 /cumm 4000 - 11000',
  'RBC Count 4.21 mill/cumm 3.8 - 4.8',
  'Mean Corpuscular Volume (MCV) 84.0 fL 83 - 101',
  'Mean Corpuscular Hemoglobin (MCH) 28.0 pg 27 - 32',
  'Mean Corpuscular Hemoglobin Concentration (MCHC) 33.4 g/dL 31.5 - 34.5',
  'RDW-SD 44.1 fL 39 - 46',
  'RDW-CV 13.9 % 11.6 - 14.0',
  'Platelet Count 2.45 lakhs/cumm 1.5 - 4.1',
  'Mean Platelet Volume (MPV) 9.8 fL',
]);
assert.deepEqual(typical.values, { hemoglobin: '11.8', wbc: '7.2', rbc: '4.21', mcv: '84', mch: '28', rdw: '13.9', platelets: '245' });
assert.equal(typical.patientId, 'KA-88213');
assert.equal(typical.born, '1988-03-04');
assert.equal(typical.sex, 'FEMALE');
assert.equal(typical.takenOn, '2026-09-17');
assert.equal(typical.reportNo, '250917');
assert.equal(typical.lab, 'CITY DIAGNOSTICS PVT LTD');

const other = parseReport([
  'Northside Hospital Laboratory', 'MRN: 100214  Gender: M', 'Date of birth: 1971-11-30', 'Accession no. NH-7781', 'Collection date: 2026-02-09',
  'WBC 6.1 x10^3/uL 4.0-11.0', 'RBC 4.90 x10^6/uL 4.2-5.8', 'HGB 14.6 g/dL 13.0-17.0', 'MCV 89.2 fL', 'MCH 29.8 pg', 'MCHC 33.4 g/dL', 'RDW 13.0 %', 'PLT 231 x10^3/uL',
]);
assert.deepEqual(other.values, { wbc: '6.1', rbc: '4.9', hemoglobin: '14.6', mcv: '89.2', mch: '29.8', rdw: '13', platelets: '231' });
assert.deepEqual([other.patientId, other.born, other.sex, other.takenOn, other.reportNo], ['100214', '1971-11-30', 'MALE', '2026-02-09', 'NH-7781']);
assert.deepEqual(other.warnings, []);

// What is not there stays empty, and a lost decimal point is noticed.
const poor = parseReport(['Hemoglobin 146 g/dL', 'RBC 4.90', 'MCH 29.8', 'Platelets pending', 'Report date: 01 May 2026']);
assert.equal(poor.values.platelets, undefined);
assert.equal(poor.takenOn, null);
assert.equal(poor.patientId, null);
assert.equal(poor.warnings.length, 2);
console.log('Reading reports: all layouts OK');
