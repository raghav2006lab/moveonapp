import type { CategoryKey } from '../theme';

// Reviewed examples only. The app fits a nearest-neighbour text classifier once at startup.
// No passenger messages or microphone data are used for training.
export const examples: Record<CategoryKey, string[]> = {
  BUS: [
    'bus',
    'coach',
    'sleeper',
    'volvo',
    'buses',
    'bus ticket',
    'take a bus',
    'sleeper coach',
    'bus se jaana hai',
    'bus chahiye',
    'बस',
  ],
  TAXI: [
    'taxi',
    'cab',
    'taxies',
    'private taxi',
    'book a cab',
    'commercial taxi',
    'cab karni hai',
    'taxi chahiye',
    'टैक्सी',
    'कैब',
  ],
  CAR_POOL: [
    'car pool',
    'carpool',
    'carpooling',
    'pool car',
    'shared car',
    'share a car',
    'car sharing',
    'car se',
    'car',
    'कार',
  ],
  BIKE_POOL: ['bike pool', 'bike', 'scooter', 'two wheeler', 'motorcycle', 'bike pooling', 'bike se', 'बाइक'],
  OFFICE_COMMUTE: [
    'office commute',
    'office',
    'work commute',
    'commute',
    'office jaana hai',
    'office shuttle',
    'ऑफिस',
  ],
};

const stop = new Set(
  'i need want a to the book se hai karni jaana jana chahiye by take please ticket private two shared share commercial pool pooling sharing work'.split(
    ' ',
  ),
);
const words = (s: string) => [
  ...new Set(
    s
      .toLowerCase()
      .split(/[^a-z0-9\u0900-\u097f]+/)
      .filter((w) => w && !stop.has(w)),
  ),
];

export function train(data: typeof examples) {
  const docs = (Object.keys(data) as CategoryKey[]).flatMap((label) =>
    data[label].map((text) => ({ label, tokens: words(text) })),
  );
  const frequency = new Map<string, number>();
  for (const doc of docs) for (const w of doc.tokens) frequency.set(w, (frequency.get(w) ?? 0) + 1);
  const weight = (w: string) => Math.log((docs.length + 1) / (1 + frequency.get(w)!)) ** 2;
  const norm = (v: string[]) => Math.sqrt(v.reduce((n, w) => n + weight(w), 0));
  return (text: string) => {
    const tokens = words(text).filter((w) => frequency.has(w));
    const scores = new Map<CategoryKey, number>();
    if (!tokens.length) return [];
    for (const { label, tokens: v } of docs) {
      const overlap = v.filter((w) => tokens.includes(w));
      if (!overlap.length) continue;
      const similarity = norm(overlap) ** 2 / (norm(v) * norm(tokens));
      scores.set(label, Math.max(scores.get(label) ?? 0, similarity));
    }
    return [...scores.keys()].sort((a, b) => scores.get(b)! - scores.get(a)!);
  };
}
export const modes = train(examples);
