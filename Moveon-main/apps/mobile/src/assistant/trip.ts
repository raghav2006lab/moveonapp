import { CITIES, type Place } from '../places';
import { modes } from './transport';
import type { CategoryKey } from '../theme';

export type Window = { label: string; start: number; end: number };
export type Trip = {
  to: Place;
  from: Place;
  category: CategoryKey | 'ANY';
  cheapest?: boolean;
  budgetPaise?: number;
  date: string;
  time: Window;
  seats: number;
};
export type Draft = Partial<Trip>;
export const fields = ['to', 'from', 'category', 'date', 'time', 'seats'] as const;
export const missing = (q: Draft) => fields.find((k) => q[k] === undefined);
export const questions = {
  to: 'Where would you like to go?',
  from: 'Which city are you leaving from?',
  category: 'How would you like to travel?',
  date: 'Which day do you want to leave?',
  time: 'What time works for you? You can say “8 am” or “evening”.',
  seats: 'How many seats do you need?',
};
export const aliases: Record<string, string> = {
  gurgaon: 'Gurugram',
  bangalore: 'Bengaluru',
  dilli: 'Delhi',
  दिल्ली: 'Delhi',
  हिसार: 'Hisar',
  सिरसा: 'Sirsa',
  चंडीगढ़: 'Chandigarh',
  चंडीगढ़: 'Chandigarh',
  गुरुग्राम: 'Gurugram',
  नोएडा: 'Noida',
  फरीदाबाद: 'Faridabad',
  सोनीपत: 'Sonipat',
  रोहतक: 'Rohtak',
  भिवानी: 'Bhiwani',
  जींद: 'Jind',
  पानीपत: 'Panipat',
  करनाल: 'Karnal',
  कुरुक्षेत्र: 'Kurukshetra',
  अंबाला: 'Ambala',
  लुधियाना: 'Ludhiana',
  अमृतसर: 'Amritsar',
  देहरादून: 'Dehradun',
  जयपुर: 'Jaipur',
  आगरा: 'Agra',
  लखनऊ: 'Lucknow',
  अहमदाबाद: 'Ahmedabad',
  मुंबई: 'Mumbai',
  पुणे: 'Pune',
  हैदराबाद: 'Hyderabad',
  बेंगलुरु: 'Bengaluru',
  चेन्नई: 'Chennai',
  कोलकाता: 'Kolkata',
};
const numbers: Record<string, string> = {
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  ek: '1',
  do: '2',
  teen: '3',
  char: '4',
  paanch: '5',
  chhe: '6',
  एक: '1',
  दो: '2',
  तीन: '3',
  चार: '4',
  पांच: '5',
  छह: '6',
};
const days = 'sunday monday tuesday wednesday thursday friday saturday'.split(' ');
const months = 'january february march april may june july august september october november december'.split(' ');
export const slots: Window[] = [
  { label: 'Morning', start: 300, end: 720 },
  { label: 'Afternoon', start: 720, end: 1020 },
  { label: 'Evening', start: 1020, end: 1260 },
  { label: 'Night', start: 1260, end: 1440 },
  { label: 'Any time', start: 0, end: 1440 },
];
const pad = (v: number) => String(v).padStart(2, '0');
const clock = (m: number) => pad(Math.floor(m / 60)) + ':' + pad(m % 60);
export function interpret(old: Draft, input: string, now = Date.now()) {
  const q = { ...old };
  const fail = (notice: string) => ({ q, notice });
  const today = new Date(now + 19800000);
  const day = (offset: number) => new Date(today.getTime() + offset * 86400000).toISOString().slice(0, 10);
  const text = input
    .toLowerCase()
    .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 2406))
    .replace(/([ap])\.m\.?/g, '$1m')
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/[,.!?।]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (/^(start over|restart|reset|cancel|stop)$/.test(text))
    return { q: {}, notice: 'Search cleared. No bookings changed.' };
  if (/\b(cancel|refund|not|except|nahi|nahin)\b/.test(text))
    return fail('I can help find a ride. Tap a detail to change it or start again.');
  const tokens = text
    .split(' ')
    .map((w) => (Object.prototype.hasOwnProperty.call(aliases, w) ? aliases[w].toLowerCase() : w));
  const cities = tokens.flatMap((token, i) => {
    const city = CITIES.find((c) => c.name.toLowerCase() === token);
    return city ? [{ city, i }] : [];
  });
  if (cities.length > 2) return fail('Please give one departure and one destination city.');
  if (cities.length === 2) {
    const [a, b] = cities;
    const reversed = tokens[b.i - 1] === 'from' || ['se', 'से'].includes(tokens[b.i + 1]);
    q.from = reversed ? b.city : a.city;
    q.to = reversed ? a.city : b.city;
  } else if (cities.length === 1) {
    const { city, i } = cities[0];
    const origin = tokens[i - 1] === 'from' || ['se', 'से'].includes(tokens[i + 1]);
    const destination = tokens[i - 1] === 'to' || ['tak', 'तक'].includes(tokens[i + 1]);
    if (origin || (!destination && missing(q) === 'from')) q.from = city;
    else q.to = city;
  }
  if (q.to && q.to.name === q.from?.name) {
    delete q.to;
    return fail('Choose a destination different from your pickup city.');
  }
  const labels = modes(text);
  const cheap = /\b(cheap|cheapest|cheaper|sasti|sasta|saste|lowest price|lowest fare)\b|सस्ती|सस्ता|सस्ते/.test(text);
  const budget = text.match(
    /(?:₹|\brs\s*|\binr\s*|\bunder |\bbudget (?:of )?|\bup to |\bmax )\s*(\d+)|(?:^| )(\d+)\s*(?:rupees|rs\b|rupaye|रुपये|रुपए)/,
  );
  if (/no budget|remove budget|any price|बजट हटाओ/.test(text)) delete q.budgetPaise;
  else if (budget) {
    const amount = Number(budget[1] ?? budget[2]);
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > 1000000)
      return fail('Enter a total budget in whole rupees.');
    q.budgetPaise = amount * 100;
  }
  if (cheap || budget) q.cheapest = true;
  if (/earliest|सबसे पहले/.test(text)) delete q.cheapest;
  if (/any transport|any mode|कोई भी साधन/.test(text) || (cheap && !q.category)) q.category = 'ANY';
  if (labels.length > 1) {
    delete q.category;
    return fail('Which one transport option should I use?');
  }
  if (labels.length === 1) q.category = labels[0];

  const explicit = text.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  const local = text.match(/\b(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})\b/);
  const named = text.match(
    /\b(\d{1,2})(?:st|nd|rd|th)? (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?: (\d{4}))?\b/,
  );
  const dow = days.findIndex((d) => tokens.includes(d));
  if (explicit || local || named) {
    const month = explicit
      ? +explicit[2]
      : local
        ? +local[2]
        : months.findIndex((m) => m.startsWith(named![2])) + 1;
    const dom = explicit ? +explicit[3] : local ? +local[1] : +named![1];
    const year = explicit?.[1] ?? local?.[3] ?? named?.[3];
    const suffix = '-' + pad(month) + '-' + pad(dom);
    q.date = (year ?? String(today.getUTCFullYear() + (suffix < day(0).slice(4) ? 1 : 0))) + suffix;
  } else if (/day after tomorrow|\bparso\b|परसों/.test(text)) q.date = day(2);
  else if (/\b(tomorrow|kal|tmrw)\b|कल/.test(text)) q.date = day(1);
  else if (/\b(today|aaj|now)\b|आज/.test(text)) q.date = day(0);
  else if (dow >= 0) q.date = day((dow - today.getUTCDay() + 7) % 7 || 7);
  if (
    q.date &&
    (q.date < day(0) ||
      q.date > day(90) ||
      !Number.isFinite(Date.parse(q.date)) ||
      new Date(q.date).toISOString().slice(0, 10) !== q.date)
  ) {
    delete q.date;
    return fail('Choose a valid date within the next 90 days, such as ' + day(1) + '.');
  }
  const period = [
    /morning|subah|सुबह/,
    /afternoon|dopahar|दोपहर/,
    /evening|shaam|sham|शाम/,
    /night|raat|रात/,
    /any ?time|any time|whenever|kabhi bhi|\bnow\b/,
  ].findIndex((r) => r.test(text));
  const remaining = text.replace(explicit?.[0] ?? local?.[0] ?? named?.[0] ?? '', '').trim();
  const when =
    remaining.match(/(?:^|\s)(\d{1,2})(?::(\d{2}))?\s*(am|pm|baje|बजे)(?=\s|$)/) ||
    remaining.match(/\b(\d{1,2}):(\d{2})\b/);
  if (when) {
    let h = +when[1];
    const m = Number(when[2] ?? 0);
    const mer = when[3];
    if (h > 23 || m > 59 || (mer && (h === 0 || h > 12))) {
      delete q.time;
      return fail('Please enter a valid time, like 08:30 or 6 pm.');
    }
    if (mer === 'am' || mer === 'pm') h = (h % 12) + (mer === 'pm' ? 12 : 0);
    else if (mer && period < 0) {
      delete q.time;
      return fail('Please include AM or PM, for example 8 am.');
    } else if (period > 0 && period < 4 && h < 12) h += 12;
    const start = h * 60 + m;
    const end = /\bafter\b/.test(remaining) ? 1440 : Math.min(start + 60, 1440);
    q.time = { start, end, label: clock(start) + '–' + clock(end) };
  } else if (period >= 0) q.time = slots[period];
  else if (/\bat \d+\b/.test(remaining) && !remaining.includes('seat')) {
    delete q.time;
    return fail('Please include AM or PM.');
  }
  const words = remaining
    .split(' ')
    .map((w) => (Object.prototype.hasOwnProperty.call(numbers, w) ? numbers[w] : w))
    .join(' ');
  const count =
    words.match(
      /(?:^|\s)(\d+)\s*(?:seats?|passengers?|people|persons?|travellers?|bande|banda|log|सीट|लोग)(?:ों|ें)?(?= |$)/,
    ) ??
    words.match(/\bfor (\d+)$/) ??
    (missing(q) === 'seats' ? words.match(/^(?:for )?(\d+)$/) : null);
  if (count) q.seats = +count[1];
  if (q.seats !== undefined && (q.seats < 1 || q.seats > 6 || (q.category === 'BIKE_POOL' && q.seats > 1))) {
    delete q.seats;
    return fail(
      q.category === 'BIKE_POOL'
        ? 'Bike Pool allows one passenger. Choose 1 or change transport.'
        : 'Choose 1 to 6 seats.',
    );
  }
  if (q.date === day(0) && q.time && q.time.end <= today.getUTCHours() * 60 + today.getUTCMinutes()) {
    delete q.time;
    return fail('That time has passed in India. Pick a later time or change the date.');
  }
  if (JSON.stringify(old) === JSON.stringify(q))
    return fail('I couldn’t understand that. Try a suggested answer below.');
  return { q, notice: '' };
}

// A selection can only refer to the numbered results already shown to the passenger.
export function selection(text: string) {
  const reply = text
    .trim()
    .toLowerCase()
    .replace(/[.!?।]+$/, '');
  const m = reply.match(
    /^(?:(?:show|select|book|choose|open) )?(?:the )?(?:(?:option|ride|number) )?(\d+|first|second|third|one|two|three|pehli|dusri|पहली|दूसरी)(?: ride| one| option)?$/,
  );
  if (!m) return undefined;
  const ordinals: Record<string, number> = {
    first: 1,
    second: 2,
    third: 3,
    one: 1,
    two: 2,
    three: 3,
    pehli: 1,
    dusri: 2,
    पहली: 1,
    दूसरी: 2,
  };
  return (ordinals[m[1]] ?? Number(m[1])) - 1;
}
