export const searches = {
  Carpool: 'CAR_POOL',
  'Office commute': 'OFFICE_COMMUTE',
  Bus: 'BUS',
} as const;
export type Service = keyof typeof searches | 'Instant rides' | 'Parcel';

type Point = { lat:number; lng:number };
export function compareRides(a:Point,b:Point) {
  const d = Math.PI / 180;
  const distance = 12742 * Math.asin(Math.min(1,Math.sqrt(
    Math.sin((a.lat-b.lat)*d/2)**2 +
    Math.cos(a.lat*d)*Math.cos(b.lat*d)*Math.sin((a.lng-b.lng)*d/2)**2
  )));
  if (!(distance >= 0.1 && distance <= 3000)) return [];
  // Match DispatchController's test tariff and drop-off estimate. Server re-prices on request.
  return (['Bike','Auto','Cab'] as const).map((vehicle,i)=>({
    vehicle, seats:[1,3,4][i], fare:Math.round(30+distance*1.25*[8,11,16][i]),
    minutes:Math.ceil(8+distance*75/22)
  }));
}
export function voiceDecision(p:{granted:boolean;canAskAgain?:boolean}){
  return p.granted?'start':p.canAskAgain===false?'settings':'retry';
}
