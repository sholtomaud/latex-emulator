/**
 * p-values from test statistics, for lint/test-statistic. The incomplete
 * beta and gamma functions follow the usual continued fraction and series
 * (Lentz's method; Lanczos's approximation for ln Γ), good to far more than
 * the three decimals papers report.
 */

const EPS = 1e-14;
const TINY = 1e-300;
const MAX_STEPS = 1000;

const LANCZOS = [
  676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012,
  9.9843695780195716e-6, 1.5056327351493116e-7,
];

/** ln Γ(x) for x ≥ 0.5: degrees of freedom are at least 1. */
function lnGamma(x: number): number {
  const y = x - 1;
  const t = y + LANCZOS.length - 0.5;
  const sum = LANCZOS.reduce(
    (s, c, i) => s + c / (y + i + 1),
    0.99999999999980993
  );
  return (
    0.5 * Math.log(2 * Math.PI) + (y + 0.5) * Math.log(t) - t + Math.log(sum)
  );
}

const nonZero = (v: number) => (Math.abs(v) < TINY ? TINY : v);

/** Lentz's method for b0 + a1/(b1 + a2/(b2 + …)), given b0 ≠ 0. */
function continuedFraction(
  b0: number,
  term: (i: number) => [a: number, b: number]
): number {
  let f = nonZero(b0);
  let c = f;
  let d = 0;
  for (let i = 1; i <= MAX_STEPS; i++) {
    const [a, b] = term(i);
    d = 1 / nonZero(b + a * d);
    c = nonZero(b + a / c);
    f *= c * d;
    if (Math.abs(c * d - 1) < EPS) break;
  }
  return f;
}

/** The regularised incomplete beta function I_x(a, b). */
function betaI(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  // The fraction converges fast only below the mean.
  if (x > (a + 1) / (a + b + 2)) return 1 - betaI(1 - x, b, a);
  const front = Math.exp(
    lnGamma(a + b) -
      lnGamma(a) -
      lnGamma(b) +
      a * Math.log(x) +
      b * Math.log(1 - x)
  );
  const fraction = continuedFraction(1, (i) => {
    const m = Math.floor(i / 2);
    const num =
      i % 2 === 0
        ? (m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m))
        : (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1));
    return [num, 1];
  });
  return front / (a * fraction);
}

/** The regularised upper incomplete gamma function Q(a, x). */
function gammaQ(a: number, x: number): number {
  if (x <= 0) return 1;
  const front = Math.exp(a * Math.log(x) - x - lnGamma(a));
  if (x < a + 1) {
    let term = 1 / a;
    let sum = term;
    for (let n = 1; n <= MAX_STEPS && term > sum * EPS; n++) {
      term *= x / (a + n);
      sum += term;
    }
    return 1 - front * sum;
  }
  return (
    front /
    continuedFraction(x + 1 - a, (i) => [-i * (i - a), x + 2 * i + 1 - a])
  );
}

/** Two-tailed p of Student's t. */
export const tP = (t: number, df: number): number =>
  betaI(df / (df + t * t), df / 2, 0.5);

/** Two-tailed p of a standard normal z. */
export const zP = (z: number): number => gammaQ(0.5, (z * z) / 2);

/** Upper-tail p of F. */
export const fP = (f: number, df1: number, df2: number): number =>
  betaI(df2 / (df2 + df1 * f), df2 / 2, df1 / 2);

/** Upper-tail p of chi-squared. */
export const chiSquaredP = (x: number, df: number): number =>
  gammaQ(df / 2, x / 2);
