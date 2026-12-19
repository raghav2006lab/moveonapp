const IST_MS = 5.5 * 3600e3; // Indian Standard Time, no daylight saving
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n: number) => String(n).padStart(2, '0');

/** Today (or a later day) as YYYY-MM-DD in India, which is the date format the search expects. */
export function dateIST(addDays = 0): string {
  return new Date(Date.now() + IST_MS + addDays * 864e5).toISOString().slice(0, 10);
}

export function formatDeparture(iso: string): string {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return 'Time unavailable';
  const d = new Date(t + IST_MS);
  return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} \u00b7 ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
}

export const rupees = (paise: number) => `\u20b9${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
