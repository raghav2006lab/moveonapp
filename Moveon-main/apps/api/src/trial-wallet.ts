// All ledger values are integer paise. Trial only, no payment-provider calls.
export const passes = {
  day: {days:1, cost:4900},
  week: {days:7, cost:29900},
  month: {days:30, cost:99900},
};
export const defaults = {base:30, perKm:12, minimum:50, percent:10};
export type Pricing = typeof defaults;
type Entry = {at:number; label:string; amount:number; fee:number; reference?:string};
export type Wallet = {
  digital?:number; gross:number; fees:number; due:number; planCost:number; count:number;
  pass?:{name:keyof typeof passes; until:number}; history:Entry[];
};
export function empty():Wallet {
  return {gross:0,fees:0,due:0,planCost:0,count:0,history:[]};
}
function record(w:Wallet,e:Entry) {
  w.history.unshift(e);
  w.history.length=Math.min(30,w.history.length);
}
export function manage(w:Wallet,body:any,now:number) {
  if(body.action==='pass') {
    if(w.pass && w.pass.until>now) throw Error('A pass is already active');
    const name=body.plan;
    if(name!=='day' && name!=='week' && name!=='month') throw Error('Unknown pass');
    const {days,cost}=passes[name as keyof typeof passes];
    w.pass={name,until:now+days*86400000};
    w.planCost+=cost;
    record(w,{at:now,label:days+'-day test pass',amount:-cost,fee:0});
  } else if(body.action==='settle'){
    if(!w.due || w.due!==body.amount) throw Error('Refresh the amount due');
    record(w,{at:now,label:'Test commission settlement',amount:-w.due,fee:0});
    w.due=0;
  } else throw Error('Invalid wallet action');
}
export function complete(w:Wallet,id:string,amount:number,percent:number,now:number,digital=false) {
  const fee=Math.round(amount*percent/100);
  w.count++;
  w.gross+=amount;
  w.fees+=fee;
  if(digital)w.digital=(w.digital??0)+amount;
  else w.due+=fee;
  record(w,{at:now,label:digital?'Cashfree sandbox':'Cash ride',amount,fee,reference:id});
}
