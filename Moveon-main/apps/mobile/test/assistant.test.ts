import { describe, it, expect } from 'vitest';
import { interpret, missing, selection, type Draft } from '../src/assistant/trip';
import { modes, train, examples } from '../src/assistant/transport';

const now = Date.parse('2026-12-20T10:00:00+05:30');
function chat(...answers: string[]) {
  let q: Draft = {};
  for (const value of answers) q = interpret(q, value, now).q;
  return q;
}
describe('MoveOn trip assistant', () => {
  it('takes only the details still missing', () => {
    expect(missing(chat('Delhi'))).toBe('from');
    expect(missing(chat('Delhi', 'Hisar', 'Bus', 'Tomorrow', 'Any time', '2'))).toBeUndefined();
  });
  it('extracts a multi-slot request in English', () => {
    expect(chat('I need a cab to Delhi from Sirsa tomorrow at 8:30 pm for two people')).toMatchObject({
      from: { name: 'Sirsa' },
      to: { name: 'Delhi' },
      category: 'TAXI',
      date: '2026-12-21',
      time: { start: 1230, end: 1290 },
      seats: 2,
    });
  });
  it('understands Hinglish', () => {
    expect(chat('Hisar se Chandigarh kal subah taxi, 2 seats')).toMatchObject({
      from: { name: 'Hisar' },
      to: { name: 'Chandigarh' },
      category: 'TAXI',
      time: { start: 300, end: 720 },
      seats: 2,
    });
  });
  it('accepts Hindi speech transcripts', () => {
    expect(chat('हिसार से दिल्ली कल सुबह ८ बजे बस दो सीट')).toMatchObject({
      from: { name: 'Hisar' },
      to: { name: 'Delhi' },
      category: 'BUS',
      time: { start: 480 },
      seats: 2,
    });
  });
  it('handles all five categories and alternate names', () => {
    expect(['shared car', 'cab', 'sleeper', 'scooter', 'work commute'].map((x) => modes(x)[0])).toEqual([
      'CAR_POOL',
      'TAXI',
      'BUS',
      'BIKE_POOL',
      'OFFICE_COMMUTE',
    ]);
    expect(chat('Bangalore to Gurgaon')).toMatchObject({
      from: { name: 'Bengaluru' },
      to: { name: 'Gurugram' },
    });
  });
  it('can retrain with reviewed examples', () => {
    expect(train({ ...examples, TAXI: [...examples.TAXI, 'chauffeur'] })('I need a chauffeur')).toEqual([
      'TAXI',
    ]);
  });
  it('does not guess missing or conflicting transport', () => {
    expect(chat('Delhi by train').category).toBeUndefined();
    expect(chat('taxi or bus').category).toBeUndefined();
  });
  it('rejects invalid dates, elapsed times and impossible seats', () => {
    expect(chat('2026-02-30').date).toBeUndefined();
    expect(chat('2027-02-30').date).toBeUndefined();
    expect(chat('today at 7 am').time).toBeUndefined();
    expect(chat('bike for 2 people').seats).toBeUndefined();
    expect(chat('11 seats').seats).toBeUndefined();
  });
  it('keeps trip context on correction', () => {
    expect(chat('Delhi to Hisar by bus tomorrow evening for 2 seats', 'taxi', 'from Sirsa')).toMatchObject({
      category: 'TAXI',
      from: { name: 'Sirsa' },
      to: { name: 'Hisar' },
      seats: 2,
    });
    expect(chat('Delhi', 'reset')).toEqual({});
  });
  it('uses India time near midnight and never crosses the end of a day', () => {
    expect(interpret({}, 'today at 11:45 pm', Date.parse('2026-12-20T19:00:00Z')).q).toMatchObject({
      date: '2026-12-21',
      time: { start: 1425, end: 1440 },
    });
  });
});

it('only accepts explicit selections of displayed results', () => {
  expect(selection('book the first ride')).toBe(0);
  expect(selection('option 2')).toBe(1);
  expect(selection('2 seats')).toBeUndefined();
  expect(selection('do not book the first ride')).toBeUndefined();
});
