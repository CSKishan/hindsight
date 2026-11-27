/**
 * A simple English number-to-words rule (SPEC §8.2, §8.6). Used to (a) weigh numbers in duration
 * estimates and (b) normalise numbers on both sides of alignment so "1998" matches
 * "nineteen ninety-eight". Output is lowercase words separated by spaces (no hyphens).
 */
const ONES = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES: Array<[number, string]> = [
  [1e12, 'trillion'],
  [1e9, 'billion'],
  [1e6, 'million'],
  [1e3, 'thousand'],
];

function under100(n: number): string {
  if (n < 20) return ONES[n] as string;
  const t = TENS[Math.floor(n / 10)] as string;
  return n % 10 ? `${t} ${ONES[n % 10]}` : t;
}

function under1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  if (!h) return under100(r);
  return r ? `${ONES[h]} hundred ${under100(r)}` : `${ONES[h]} hundred`;
}

/** Cardinal reading of a non-negative integer: 4000 → "four thousand". */
export function cardinal(n: number): string {
  if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n))
    throw new Error(`Not a whole number: ${n}`);
  if (n < 1000) return under1000(n);
  const parts: string[] = [];
  let rest = n;
  for (const [value, name] of SCALES) {
    if (rest >= value) {
      parts.push(`${cardinal(Math.floor(rest / value))} ${name}`);
      rest %= value;
    }
  }
  if (rest) parts.push(under1000(rest));
  return parts.join(' ');
}

/** Year reading: 1871 → "eighteen seventy one", 1900 → "nineteen hundred", 1905 → "nineteen oh five". */
export function year(n: number): string {
  const hi = Math.floor(n / 100);
  const lo = n % 100;
  if (lo === 0) return `${under100(hi)} hundred`;
  if (lo < 10) return `${under100(hi)} oh ${ONES[lo]}`;
  return `${under100(hi)} ${under100(lo)}`;
}

/**
 * Reads one numeric token. Four-digit numbers 1100–1999 and 2010–2099 written without a
 * thousands separator read as years; everything else reads as a cardinal ("2009" →
 * "two thousand nine", "4,000" → "four thousand"). Ordinal suffixes ("3rd") and decimals
 * ("2.5" → "two point five") are handled; a token that is not a number returns null.
 */
export function numberToWords(token: string): string | null {
  const m = token.match(/^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(st|nd|rd|th|s)?$/i);
  if (!m) return null;
  const intPart = (m[1] as string).replace(/,/g, '');
  const hasSep = (m[1] as string).includes(',');
  const n = Number(intPart);
  let words: string;
  if (intPart.length > 1 && intPart.startsWith('0')) {
    words = [...intPart].map((d) => ONES[Number(d)]).join(' ');
  } else if (
    !hasSep &&
    intPart.length === 4 &&
    ((n >= 1100 && n <= 1999) || (n >= 2010 && n <= 2099))
  ) {
    words = year(n);
  } else {
    words = cardinal(n);
  }
  if (m[2]) words += ' point ' + [...m[2]].map((d) => ONES[Number(d)]).join(' ');
  const suffix = m[3]?.toLowerCase();
  if (suffix === 's') words += 's';
  else if (suffix) words = ordinalise(words);
  return words;
}

function ordinalise(words: string): string {
  const irregular: Record<string, string> = {
    one: 'first',
    two: 'second',
    three: 'third',
    five: 'fifth',
    eight: 'eighth',
    nine: 'ninth',
    twelve: 'twelfth',
  };
  const parts = words.split(' ');
  const last = parts.pop() as string;
  let ord = irregular[last];
  if (!ord) ord = last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`;
  return [...parts, ord].join(' ');
}
