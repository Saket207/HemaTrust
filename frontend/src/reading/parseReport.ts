/**
 * Finds the details of a blood count report in its text. No network, no guessing:
 * what is not clearly there stays empty, and doubtful finds come with a warning.
 */
import { BLOOD_VALUES, type ValueKey } from '../utils/bloodValues';

export interface ReportDetails {
  patientId: string | null;
  /** YYYY-MM-DD */
  born: string | null;
  sex: 'MALE' | 'FEMALE' | null;
  /** Day the blood was taken, YYYY-MM-DD */
  takenOn: string | null;
  lab: string | null;
  reportNo: string | null;
  values: Partial<Record<ValueKey, string>>;
  /** Plain sentences about anything a person should look at twice */
  warnings: string[];
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DATE = String.raw`(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/. ]+(?:[A-Za-z]{3,9}|\d{1,2})[-/., ]+\d{4})`;

function readDate(text: string): string | null {
  let y: number, m: number, d: number;
  const iso = /^(\d{4})\D(\d{1,2})\D(\d{1,2})$/.exec(text);
  const other = /^(\d{1,2})[-/. ]+([A-Za-z]{3,9}|\d{1,2})[-/., ]+(\d{4})$/.exec(text);
  if (iso) [y, m, d] = [+iso[1], +iso[2], +iso[3]];
  else if (other) {
    [d, y] = [+other[1], +other[3]];
    m = /\d/.test(other[2]) ? +other[2] : MONTHS.indexOf(other[2].slice(0, 3).toLowerCase()) + 1;
  } else return null;
  const real = new Date(Date.UTC(y, m - 1, d));
  if (y < 1900 || real.getUTCMonth() !== m - 1 || real.getUTCDate() !== d) return null;
  return real.toISOString().slice(0, 10);
}

/** First match that also reads as a real date. */
function findDate(text: string, labels: string): string | null {
  const re = new RegExp(String.raw`(?:${labels})[^\d\n]{0,25}?${DATE}`, 'gi');
  for (const hit of text.matchAll(re)) {
    const date = readDate(hit[1].trim());
    if (date) return date;
  }
  return null;
}

/** Numbers and ids always hold at least one digit, so a word such as "Date" is never taken for one. */
function findId(text: string, labels: string): string | null {
  const re = new RegExp(String.raw`(?:${labels})[^A-Z0-9\n]{0,8}([A-Z0-9][A-Z0-9/_-]{2,40})`, 'gi');
  for (const hit of text.matchAll(re)) if (/\d/.test(hit[1]) && !readDate(hit[1])) return hit[1].toUpperCase();
  return null;
}

/** Order matters: "Hemoglobin per cell" must be seen before "Hemoglobin". */
const NAMES: [ValueKey, RegExp][] = [
  ['mch', /\bM\.?C\.?H\b\.?(?!\s*C)|h(?:a)?emoglobin per cell|mean (?:corpuscular|cell(?:ular)?) h(?:a)?emoglobin/i],
  ['rdw', /\bRDW(?:\s*-?\s*CV)?\b|red cell (?:size spread|distribution)/i],
  ['mcv', /\bM\.?C\.?V\b|mean (?:corpuscular|cell(?:ular)?) volume|red cell size/i],
  ['rbc', /\bR\.?B\.?C\b|red (?:blood )?cells?(?: count)?|erythrocytes?/i],
  ['wbc', /\bW\.?B\.?C\b|\bTLC\b|white (?:blood )?cells?(?: count)?|total leu[ck]ocytes?|leu[ck]ocytes?/i],
  ['platelets', /platelets?|\bPLT\b/i],
  ['hemoglobin', /h(?:a)?emoglobin|\bHGB\b|\bHb\b/i],
];
/** Lines about other tests that share a word with ours */
const OTHER_TEST = /\bMCHC\b|concentration|\bMPV\b|\bPDW\b|\bPCT\b|P-?LCR|mean platelet|RDW\s*-?\s*SD|HbA1c|A1c|glyc|nucleated|\bNRBC\b|reticul|fetal|foetal|morpholog/i;

interface Found { value: number; note?: string }

function readValue(key: ValueKey, line: string, nameEnd: number): Found | null {
  // Behind the name: "(MCV)", flags such as H or L, then the result.
  const rest = line.slice(nameEnd).replace(/^[^)\d]{0,30}\)/, ' ').replace(/(?:x|×|\*)?\s*10\s*\^?\s*[369]\s*\/\s*\S*/gi, ' ');
  const hit = /(?<![\d.-])(\d{1,3}(?:,\d{2,3})+|\d+(?:[.,]\d+)?)(?!\s*[-–]\s*\d)/.exec(rest);
  if (!hit) return null;
  let value = Number(/^\d{1,3}(,\d{2,3})+$/.test(hit[1]) && !/^\d{1,2},\d{2}$/.test(hit[1]) ? hit[1].replace(/,/g, '') : hit[1].replace(',', '.'));
  const units = rest.slice(hit.index + hit[1].length);
  let note: string | undefined;
  if (key === 'hemoglobin' && /\bg\s*\/\s*L\b/.test(units)) {
    value /= 10;
    note = 'The hemoglobin was printed in g/L. It is shown here in g/dL.';
  } else if (key === 'platelets' && /lakh|lac\b/i.test(units)) {
    value *= 100;
    note = 'The platelets were printed in lakhs. They are shown here in thousands (K/µL).';
  } else if ((key === 'platelets' && value > 2500) || (key === 'wbc' && value > 400)) {
    value /= 1000;
    note = `The ${key === 'wbc' ? 'white cells' : 'platelets'} were printed as a full count. They are shown here in thousands (K/µL).`;
  }
  return Number.isFinite(value) ? { value, note } : null;
}

function findLab(lines: string[]): string | null {
  const named = /^\s*(?:lab(?:oratory)?|hospital|cent(?:re|er)) name\s*[:-]\s*(.{3,80})$/im.exec(lines.join('\n'));
  if (named) return named[1].trim();
  const line = lines.slice(0, 8).find(
    (l) => /\b(?:labs?|laborator(?:y|ies)|diagnostics?|patholog(?:y|ical)|hospitals?|clinics?|medical|healthcare|scans?)\b/i.test(l) && !/report no|patient|ref(?:erred|\.)|made-up/i.test(l),
  );
  return line?.replace(/\s*\b(?:complete )?(?:blood count|haematology|hematology|laboratory|lab|test)?\s*(?:test )?report\b.*$/i, '').replace(/^[^A-Za-z]+/, '').trim() || null;
}

export function parseReport(lines: string[]): ReportDetails {
  const clean = lines.map((l) => l.replace(/[|¦]/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
  const text = clean.join('\n');
  const warnings: string[] = [];
  const numbers: Partial<Record<ValueKey, number>> = {};

  for (const line of clean) {
    if (OTHER_TEST.test(line)) continue;
    for (const [key, name] of NAMES) {
      const hit = name.exec(line);
      if (!hit) continue;
      if (numbers[key] === undefined) {
        const found = readValue(key, line, hit.index + hit[0].length);
        if (found) {
          numbers[key] = found.value;
          if (found.note) warnings.push(found.note);
        }
      }
      break;
    }
  }

  const values: ReportDetails['values'] = {};
  for (const meta of BLOOD_VALUES) {
    const n = numbers[meta.key];
    if (n === undefined) continue;
    values[meta.key] = String(Number(n.toFixed(2)));
    if (n < meta.possible[0] || n > meta.possible[1]) {
      warnings.push(`${meta.name} was read as ${values[meta.key]}. That is not possible for a living person. Look at the paper.`);
    }
  }
  // Hemoglobin per cell can be worked out from two other values. A lost decimal point shows up here.
  const { hemoglobin: hb, rbc, mch } = numbers;
  if (hb && rbc && mch && Math.abs((hb * 10) / rbc / mch - 1) > 0.08) {
    warnings.push('Hemoglobin, red cell count and hemoglobin per cell do not belong together. One of them may be read wrongly, or printed wrongly.');
  }

  const born = findDate(text, 'date of birth|birth date|d\\.?\\s?o\\.?\\s?b\\.?|born');
  const takenOn = findDate(
    text,
    'blood taken|(?:sample |specimen )?collect(?:ed|ion)(?: on| at| date| time|/| and)*|(?:sample|specimen) (?:date|taken|drawn)|drawn|date of (?:collection|sample)',
  );
  const sexHit = /\b(?:sex|gender)\b[^A-Za-z\n]{0,4}(?:.{0,12}?[/,: ])?\s*(female|male|f|m)\b/i.exec(text);
  return {
    patientId: findId(text, 'patient (?:number|no|id)|patient|UHID(?: no)?|MRN|(?:registration|reg)\\.? (?:number|no|id)|hospital (?:number|no|id)'),
    born,
    sex: sexHit ? (/^f/i.test(sexHit[1]) ? 'FEMALE' : 'MALE') : null,
    takenOn: takenOn === born ? null : takenOn,
    lab: findLab(clean),
    reportNo: findId(text, 'report (?:number|no|id)|accession (?:number|no)|lab (?:number|no|id)|(?:bill|sample|specimen|barcode) (?:number|no|id)'),
    values,
    warnings,
  };
}
