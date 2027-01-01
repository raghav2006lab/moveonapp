import {placeProvider} from '../src/places';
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
    expect(train({ ...examples, TAXI: [...examples.TAXI, 'chauffeur'] })('I need a chauffeur')).toEqual(['TAXI']);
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

import { predict, guidance } from '../src/assistant/intent';
import { shortlist, queryFor } from '../src/assistant/search';
import type { Trip } from '../src/assistant/trip';
import type { Ride } from '../src/api/listings';

describe('MoveOn model · independent phrasing', () => {
  const cases = {
    search: ['book me a taxi to Delhi', 'mujhe kal sirsa jana hai', 'कल बस चाहिए'],
    cancel: ['please cancel this ride', 'ticket cancel karna hai', 'मेरी यात्रा रद्द करो'],
    publish: ['publish a new trip', 'ride publish karni hai', 'मेरी सीट खाली है'],
    report: ['I want to make a complaint', 'driver abhi tak nahi aaya', 'यात्री अभी नहीं आया'],
    track: ['where is the driver now', 'bhai driver kahan hai ab', 'गाड़ी कहाँ है'],
    change: ['change the drop point', 'mera drop badlo', 'मुझे आगे उतरना है'],
    payment: ['can I pay in cash', 'upi payment kaise karu', 'पैसे कट गए क्या करूं'],
    bookings: ['show my bookings', 'mera pickup pin kya hai', 'मेरी बुकिंग दिखाओ'],
    saved: ['open favourite routes', 'dobara book karna hai', 'पसंदीदा रास्ते दिखाओ'],
    fare: ['compare ticket price', 'sabse sasta option', 'कितना किराया लगेगा'],
  };
  for (const [intent, items] of Object.entries(cases))
    for (const item of items) it(item, () => expect(predict(item)).toBe(intent));
  it('recognises the shortcuts', () => {
    for (const label of ['Track my ride', 'Publish my ride', 'My bookings', 'Saved routes'])
      expect(guidance(label), label).toBeDefined();
  });
  it('does not act on unknown and negative requests', () => {
    for (const text of [
      'quantum physics',
      'please',
      'do not cancel my ride',
      'cancel',
      'reset',
      'constructor',
      '2',
      'do',
      'दो',
      'kal',
      'tomorrow',
      'Delhi',
      'bus',
      'car',
      'bike',
      'any time',
      'subah',
      '2 seats',
    ])
      expect(guidance(text), text).toBeUndefined();
  });
  it('compares whole-party prices without selecting a ride', () => {
    const q = chat(
      'Bhai kal Delhi jaana hai',
      'Chandigarh se',
      'jo sabse sasti ho 2 bande hain',
      'subah 8 baje',
      'under ₹500',
    ) as Trip;
    expect(missing(q)).toBeUndefined();
    expect(queryFor(q)).toMatchObject({ category: undefined, sort: 'price', seats: 2, startMinute: 480 });
    const ride = {
      departsAt: q.date + 'T08:10:00+05:30',
      availableSeats: 3,
      pricePerSeat: 25000,
      category: 'TAXI',
      isDemo: false,
    } as Ride;
    expect(
      shortlist(
        q,
        [
          ride,
          { ...ride, pricePerSeat: 25001 },
          { ...ride, isDemo: true },
          { ...ride, category: 'BIKE_POOL' },
          { ...ride, pricePerSeat: 14000, category: 'BUS' },
        ],
        true,
      ).map((r) => r.pricePerSeat),
    ).toEqual([14000, 25000]);
    expect(interpret(q, 'taxi', now).q.category).toBe('TAXI');
    expect(interpret(q, 'remove budget', now).q.budgetPaise).toBeUndefined();
  });
});

import {mergeMessages} from '../src/chat';
it('merges chat replies, repeated sends and older pages without duplicates',()=>{
  const msg=(id:number)=>({id,createdAt:'2026-12-24T12:00:00Z',mine:false,body:String(id)});
  const first=mergeMessages([msg(2)],[msg(2),msg(3)]);
  expect(mergeMessages(first,[msg(1),msg(2)]).map(m=>m.id)).toEqual([3,2,1]);
});

import {matchesBooking} from '../src/bookingFilter';
it('separates active, completed and cancelled reservations',()=>{
  expect(matchesBooking('COMPLETED','Completed')).toBe(true);
  expect(matchesBooking('CONFIRMED','Completed')).toBe(false);
  expect(matchesBooking('CANCELLED','Active')).toBe(false);
  expect(matchesBooking('REQUESTED','Active')).toBe(true);
  expect(matchesBooking('CANCELLED','Cancelled')).toBe(true);
});

import {offsetPin} from '../src/mapPoint';
it('keeps centre taps fixed and moves north-east on a top-right tap',()=>{
 const p=offsetPin(30,77,12,0,0);
 expect(p.lat).toBeCloseTo(30);expect(p.lng).toBeCloseTo(77);
 const ne=offsetPin(30,77,12,.25,-.25);
 expect(ne.lat).toBeGreaterThan(30);expect(ne.lng).toBeCloseTo(77+90/4096,6);
});

import {orderTrips} from '../src/bookingFilter';
it('shows upcoming bookings first, then newest history without mutating the source',()=>{
 const b=(bookingStatus:string,day:number)=>({bookingStatus,departsAt:'2027-01-0'+day});
 const rows=[b('CANCELLED',1),b('CONFIRMED',5),b('COMPLETED',2),b('REQUESTED',4)];
 expect(orderTrips(rows)).toEqual([rows[3],rows[1],rows[2],rows[0]]);
 expect(rows[0].bookingStatus).toBe('CANCELLED');
});

describe('map pickup and destination pins',()=>{
  it('wraps longitude at the date line and stays within map latitude limits',()=>{
    expect(offsetPin(0,179,3,0.5,0).lng).toBeCloseTo(-158.5);
    expect(offsetPin(85,79,3,0,-0.5).lat).toBe(85);
    expect(offsetPin(-85,79,3,0,0.5).lat).toBe(-85);
  });
  it('moves half as far east for every additional zoom level',()=>{
    const move=(zoom:number)=>offsetPin(28.61,77.21,zoom,.25,0).lng-77.21;
    expect(move(15)).toBeCloseTo(2*move(16),8);
  });
  it('can reverse a tap without drifting',()=>{
    const p=offsetPin(29.5349,75.0288,12,-.3,.4);
    const back=offsetPin(p.lat,p.lng,12,.3,-.4);
    expect(back.lat).toBeCloseTo(29.5349,8);
    expect(back.lng).toBeCloseTo(75.0288,8);
  });
});

import {pinForTap} from '../src/mapPoint';
it('accepts equivalent native and pointer taps, including zero offsets',()=>{
 const centre={lat:22.5,lng:79};
 const tap=pinForTap(centre,4,335,{locationX:120,locationY:200});
 expect(tap).toEqual(pinForTap(centre,4,335,{offsetX:120,offsetY:200}));
 expect(tap!.lng).toBeLessThan(79);
 expect(tap!.lat).toBeLessThan(22.5);
 expect(pinForTap(centre,4,335,{locationX:0,locationY:0})).toBeTruthy();
});
it('rejects missing, nonfinite and out-of-bounds map taps',()=>{
 for(const e of [{},{locationX:NaN,locationY:12},{offsetX:21,offsetY:450},{offsetX:5,offsetY:-1}])
   expect(pinForTap({lat:22,lng:79},5,320,e)).toBeNull();
});

it('finds University Rose Garden as a landmark without replacing the city',async()=>{
 expect((await placeProvider.search('pu rose garden'))[0]).toMatchObject({lat:30.75961,lng:76.77074});
 expect((await placeProvider.search('chandigarh'))[0].name).toBe('Chandigarh');
});

import {compareRides, searches, voiceDecision} from '../src/rideChoices';
import {readFileSync} from 'node:fs';
describe('Passenger search and speech',()=>{
  it('retains native recording permission for both app variants',()=>{
    const config=JSON.parse(readFileSync('app.json','utf8')).expo;
    expect(config.android.permissions).toContain('android.permission.RECORD_AUDIO');
    expect(config.plugins.find((p:any)=>p[0]==='expo-image-picker')[1].microphonePermission).not.toBe(false);
    expect(config.plugins.find((p:any)=>p[0]==='expo-speech-recognition')).toBeTruthy();
  });
  it('distinguishes recoverable denial and blocked access',()=>{
    expect(voiceDecision({granted:false,canAskAgain:true})).toBe('retry');
    expect(voiceDecision({granted:false,canAskAgain:false})).toBe('settings');
    expect(voiceDecision({granted:true})).toBe('start');
  });
  it('offers no default and calculates three options only for valid routes',()=>{
    const from={lat:28.61,lng:77.2};
    expect(compareRides(from,from)).toEqual([]);
    const options=compareRides(from,{lat:28.63,lng:77.21});
    expect(options.map(x=>[x.vehicle,x.seats,x.fare])).toEqual([['Bike',1,54],['Auto',3,63],['Cab',4,79]]);
    expect(options.every(x=>x.minutes>0)).toBe(true);
  });
  it('routes each scheduled service independently',()=>{
    expect(searches).toEqual({'Office commute':'OFFICE_COMMUTE',Bus:'BUS',Carpool:'CAR_POOL'});
  });
});
