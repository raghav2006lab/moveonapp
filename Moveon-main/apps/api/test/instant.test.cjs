const test = require('node:test');
const assert = require('node:assert/strict');
const {TrialDispatch} = require('../dist/apps/api/src/instant.js');
const from={name:'A',lat:30.75,lng:76.76};
const to={name:'B',lat:30.72,lng:76.78};
const request={action:'request',from,to};
const location={action:'location',position:from};
const status={action:'status'};

test('only a matched passenger sees the PIN and location',()=>{
  const d=new TrialDispatch();
  d.run(true,location);
  const {trip,position}=d.run(false,request);
  assert.equal(position,undefined);
  const id=trip.id;
  assert.throws(()=>d.run(false,request));
  assert.throws(()=>d.run(false,{action:'accept',id}));
  assert.throws(()=>d.run(true,{action:'accept',id:'old'}));
  assert.equal(d.run(true,{action:'accept',id}).trip.pin,undefined);
  const rider=d.run(false,status);
  assert.equal(rider.position.lat,from.lat);
  assert.match(rider.trip.pin,/^[0-9]{4}$/);
  assert.throws(()=>d.run(true,{action:'start',id,pin:'0000'}));
  assert.equal(d.run(true,{action:'start',id,pin:rider.trip.pin}).trip.phase,'riding');
  assert.throws(()=>d.run(false,{action:'cancel',id}));
  assert.equal(d.run(true,{action:'finish',id}).trip.phase,'completed');
  assert.equal(d.run(false,status).position,undefined);
});
test('offline drivers, expired offers, invalid points and cancellations',()=>{
  const d=new TrialDispatch();
  assert.throws(()=>d.run(false,{...request,to:from}));
  assert.throws(()=>d.run(true,{action:'location',position:{lat:91,lng:0}}));
  d.run(true,location,1000);
  const {id}=d.run(false,request,1000).trip;
  assert.equal(d.run(true,status,31000).trip,undefined);
  assert.throws(()=>d.run(true,{action:'accept',id},31000));
  assert.equal(d.run(false,status,121000).trip,undefined);
  const next=d.run(false,request).trip;
  assert.equal(d.run(false,{action:'cancel',id:next.id}).trip.phase,'cancelled');
});
test('five failed PIN attempts end the test ride',()=>{
  const d=new TrialDispatch();
  d.run(true,location);
  const {id}=d.run(false,request).trip;
  d.run(true,{action:'accept',id});
  for(let i=0;i<5;i++) assert.throws(()=>d.run(true,{action:'start',id,pin:'0000'}));
  assert.equal(d.run(false,status).trip.phase,'cancelled');
});
