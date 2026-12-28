/**
 * Small helpers that round and print numbers exactly like Python does, so the
 * browser engine gives the same values and the same sentences as the server.
 */

/** Digits of |x| rounded half-to-even on its exact binary value, like Python. */
function fixedAbs(x: number, digits: number): string {
  const a = Math.abs(x);
  if (a >= 1e21) return BigInt(a).toString() + (digits ? '.' + '0'.repeat(digits) : '');
  const up = a.toFixed(digits); // correct except that exact ties always go up
  const exact = a.toFixed(Math.min(100, digits + 60));
  const tail = exact.slice(exact.indexOf('.') + 1 + digits);
  if (/^50*$/.test(tail)) {
    const last = Number(up[up.length - 1]);
    if (last % 2 === 1) {
      // Went up to an odd digit: the even neighbour is the number cut off here.
      const cut = exact.slice(0, exact.indexOf('.') + 1 + digits);
      return digits === 0 ? cut.slice(0, -1) : cut;
    }
  }
  return up;
}

/** Python round(x, digits). */
export function pyRound(x: number, digits: number): number {
  if (!Number.isFinite(x)) return x;
  const v = Number(fixedAbs(x, digits));
  return x < 0 ? -v : v;
}

/** Python format f"{x:.{digits}f}", with thousands commas when asked. */
export function fixed(x: number, digits: number, commas = false): string {
  if (!Number.isFinite(x)) return x > 0 ? 'inf' : x < 0 ? '-inf' : 'nan';
  let s = fixedAbs(x, digits);
  if (commas) {
    const [whole, frac] = s.split('.');
    s = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (frac ? '.' + frac : '');
  }
  return (x < 0 || Object.is(x, -0) ? '-' : '') + s;
}

/** Python format f"{x:.{digits}%}". */
export const percent = (x: number, digits: number): string => fixed(x * 100, digits) + '%';

/** Python format f"{x:g}": six significant digits, no trailing zeros. */
export function general(x: number): string {
  if (x === 0) return '0';
  const [mant, expText] = x.toExponential(5).split('e');
  const exp = Number(expText);
  if (exp < -4 || exp >= 6) {
    const m = mant.includes('.') ? mant.replace(/\.?0+$/, '') : mant;
    return `${m}e${exp < 0 ? '-' : '+'}${String(Math.abs(exp)).padStart(2, '0')}`;
  }
  const s = x.toPrecision(6);
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

/** Python str(float): a whole number keeps its ".0". */
export const floatText = (x: number): string => (Number.isInteger(x) ? `${x}.0` : String(x));
