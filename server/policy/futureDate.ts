// Does an email mention a date that has not happened yet? Used by decide() to keep mail about
// something upcoming (a flight, a deadline, a delivery) out of auto-archive.
// Heuristic: US month/day order for numeric dates, English month and weekday names only.

const DAY = 86400000;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const MONTH_DAY = new RegExp(`\\b${MONTH_RE}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`, 'gi');
const DAY_MONTH = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_RE}\\b\\.?(?:,?\\s+(\\d{4}))?`, 'gi');
const NUMERIC = /(?<![\d/.$-])(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?(?![\d/]|\s*(?:cups?|tsp|tbsp|of\b|inch|oz\b|lbs?\b|%))/gi;
const ISO = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
const WEEKDAY = new RegExp(`\\b(?:this|next|on)\\s+(${WEEKDAYS.join('|')})\\b`, 'gi');

const utc = (y: number, m: number, d: number): number | undefined => {
  const t = Date.UTC(y, m, d);
  const x = new Date(t);
  return x.getUTCMonth() === m && x.getUTCDate() === d ? t : undefined;
};
const startOfDay = (t: number): number => t - (((t % DAY) + DAY) % DAY);
const monthIndex = (name: string): number => MONTHS.indexOf(name.slice(0, 3).toLowerCase());

export function hasUpcomingDate(text: string, sentIso: string, now: Date): boolean {
  const sent = Date.parse(sentIso);
  if (Number.isNaN(sent)) return false;
  const today = startOfDay(now.getTime());
  const sentDay = startOfDay(sent);
  const horizon = today + 366 * DAY;
  const upcoming = (t: number | undefined): boolean => t !== undefined && t >= today && t <= horizon;

  // A date without a year is read in the year the mail was sent, or the next year if that is already well behind it.
  const noYear = (m: number, d: number): number | undefined => {
    const y = new Date(sent).getUTCFullYear();
    const t = utc(y, m, d);
    if (t === undefined) return undefined;
    if (t < sentDay - 45 * DAY) return utc(y + 1, m, d);
    if (t > sentDay + 320 * DAY) return utc(y - 1, m, d); // a Dec date in January mail is last December
    return t;
  };
  const withYear = (y: string | undefined, m: number, d: number): number | undefined => {
    if (y === undefined) return noYear(m, d);
    const n = Number(y);
    return utc(y.length === 2 ? 2000 + n : n, m, d);
  };

  // "may" is a month only when written "May"; lower case is the verb.
  const isMonth = (name: string): boolean => name.toLowerCase() !== 'may' || name[0] === 'M';
  for (const x of text.matchAll(MONTH_DAY)) if (isMonth(x[1]) && upcoming(withYear(x[3], monthIndex(x[1]), Number(x[2])))) return true;
  for (const x of text.matchAll(DAY_MONTH)) if (isMonth(x[2]) && upcoming(withYear(x[3], monthIndex(x[2]), Number(x[1])))) return true;
  for (const x of text.matchAll(ISO)) if (upcoming(utc(Number(x[1]), Number(x[2]) - 1, Number(x[3])))) return true;
  for (const x of text.matchAll(NUMERIC)) {
    const a = Number(x[1]), b = Number(x[2]);
    const [m, d] = a <= 12 ? [a - 1, b] : [b - 1, a];
    if (m >= 0 && m < 12 && upcoming(withYear(x[3], m, d))) return true;
  }
  if (/\b(?:tomorrow|tonight)\b/i.test(text) && upcoming(sentDay + DAY)) return true;
  for (const x of text.matchAll(WEEKDAY)) {
    const target = WEEKDAYS.indexOf(x[1].toLowerCase());
    const ahead = ((target - new Date(sentDay).getUTCDay() + 6) % 7) + 1; // 1..7 days after the send day
    if (upcoming(sentDay + ahead * DAY)) return true;
  }
  return false;
}
