/** Minimal exact rational arithmetic on BigInt. Denominator is always positive. */
export type Fraction = { n: bigint; d: bigint };

const gcd = (a: bigint, b: bigint): bigint => {
  a = a < 0n ? -a : a;
  while (b) [a, b] = [b, a % b];
  return a < 0n ? -a : a;
};

export const frac = (n: bigint | number, d: bigint | number = 1n): Fraction => {
  let num = BigInt(n);
  let den = BigInt(d);
  if (den === 0n) throw new Error("division by zero");
  if (den < 0n) [num, den] = [-num, -den];
  const g = gcd(num, den) || 1n;
  return { n: num / g, d: den / g };
};

export const ZERO: Fraction = { n: 0n, d: 1n };
export const add = (a: Fraction, b: Fraction) => frac(a.n * b.d + b.n * a.d, a.d * b.d);
export const sub = (a: Fraction, b: Fraction) => frac(a.n * b.d - b.n * a.d, a.d * b.d);
export const floor = (a: Fraction): bigint => {
  const q = a.n / a.d;
  return a.n % a.d !== 0n && a.n < 0n ? q - 1n : q;
};
/** Round half away from zero, the way a spreadsheet displays numbers. */
export const roundHalfUp = (a: Fraction): number => {
  const abs = a.n < 0n ? -a.n : a.n;
  const r = (2n * abs + a.d) / (2n * a.d);
  return Number(a.n < 0n ? -r : r);
};

/**
 * Largest-remainder rounding: integer parts that add up to the rounded total.
 * Ties go to the earlier item, so the result is deterministic.
 */
export const roundPreservingTotal = (parts: Fraction[]): number[] => {
  const total = BigInt(roundHalfUp(parts.reduce(add, ZERO)));
  const floors = parts.map(floor);
  let left = total - floors.reduce((s, v) => s + v, 0n);
  const order = parts
    .map((p, i) => ({ i, rem: sub(p, frac(floors[i]!)) }))
    .sort((a, b) => {
      const c = sub(b.rem, a.rem).n;
      return c > 0n ? 1 : c < 0n ? -1 : a.i - b.i;
    });
  for (const { i } of order) {
    if (left <= 0n) break;
    floors[i]! += 1n;
    left -= 1n;
  }
  return floors.map(Number);
};
