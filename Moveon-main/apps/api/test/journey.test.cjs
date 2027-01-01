const { PGlite } = require('@electric-sql/pglite');
const { pgcrypto } = require('@electric-sql/pglite/contrib/pgcrypto');
const fs = require('fs'),
  assert = require('node:assert/strict');
const load = (p) => require(__dirname + '/../dist/apps/api/src/modules/' + p);
require('node:test')('migrated database: settings, booking, driver tools and completion', async (t) => {
  const db = new PGlite({ extensions: { pgcrypto } });
  t.after(() => db.close());
  for (const f of fs
    .readdirSync(__dirname + '/../db')
    .filter((x) => x.endsWith('.sql'))
    .sort()) {
    await db.exec('BEGIN;' + fs.readFileSync(__dirname + '/../db/' + f, 'utf8') + '\nCOMMIT;');
  }
  const pool = {
    connect: async () => pool,
    release() {},
    query: async (q, args) => {
      const r = await db.query(q, args);
      return { ...r, rowCount: r.rows.length || r.affectedRows };
    },
  };
  const { SettingsController } = load('admin/settings.controller');
  const settings = new SettingsController(pool);
  const user = {
    sub: (await db.query("insert into users(phone) values ('+919999999999') returning id")).rows[0].id,
  };
  const save = (section, value) => settings.save(user, section, { reason: 'integration test', ...value });
  await save('cities', { create: true, name: 'Delhi', state: 'Delhi' });
  const cities = (await settings.list('cities')).rows;
  assert.equal(cities.length, 5);
  await save('cities', { ...cities[0], enabled: true });
  await save('cashback', { create: true, name: 'Welcome' });
  await save('cashback', {
    id: (await settings.list('cashback')).rows[0].id,
    reward: 10000,
    minimum: 5000,
    enabled: true,
  });
  await save('commissions', { category: 'CAR_POOL', value: 500 });
  assert.equal((await settings.list('commissions')).rows.length, 1);
  assert.equal((await db.query('SELECT * FROM audit_logs')).rows.length, 5);
  const { TrackingService } = load('tracking/tracking.service');
  assert.deepEqual(await new TrackingService(pool).mine(user.sub), []);

  const driver = user.sub;
  const host = {sub:(await db.query("INSERT INTO users(phone,created_at) VALUES('+917777777777',now()-interval '1 day') RETURNING id")).rows[0].id};
  const rider = (await db.query("INSERT INTO users(phone) VALUES('+918888888888') RETURNING id")).rows[0].id;
  await db.query("INSERT INTO user_roles(user_id,role,status) VALUES($1,'CARPOOL_PUBLISHER','VERIFIED')", [
    driver,
  ]);
  const vehicleId = (
    await db.query(
      "INSERT INTO vehicles(owner_id,vehicle_type,registration_number,seats,status) VALUES($1,'CAR','TEST123',4,'VERIFIED') RETURNING id",
      [driver],
    )
  ).rows[0].id;
  const fees = new (load('platform-fees/platform-fees.service').PlatformFeesService)();
  const listings = new (load('listings/listings.service').ListingsService)(pool, fees);
  await db.query("UPDATE users SET full_name='Test user', email=id::text||'@example.org'");
  await db.query("INSERT INTO documents(user_id,vehicle_id,doc_type,storage_key,status) SELECT owner_id,id,'VEHICLE_PHOTO',id::text,'VERIFIED' FROM vehicles WHERE id=$1",[vehicleId]);
  await db.query("UPDATE vehicles SET make='Test',model='A',colour='Black',body_style='Sedan' WHERE id=$1",[vehicleId]);
  await db.query("INSERT INTO documents(user_id,doc_type,storage_key,status,expires_on) VALUES ($1,'DRIVER_PHOTO','driver','VERIFIED',null),($1,'LICENCE','licence','VERIFIED',CURRENT_DATE+60)",[driver]);
  const { listingId } = await listings.publish(driver, {
    locationAllowed:true,
    category: 'CAR_POOL',
    vehicleId,
    cityId: cities[0].id,
    origin: { name: 'Delhi', lat: 28.61, lng: 77.2 },
    dest: { name: 'Chandigarh', lat: 30.73, lng: 76.78 },
    totalSeats: 2,
    pricePerSeat: 20000,
    departsAt: new Date(Date.now() + 600000).toISOString(),
  });
  const checkout = new (load('checkout/checkout.service').CheckoutService)(
    pool,
    fees,
  );
  const community=new (load('my-bookings/community').Community)(pool);
  const passenger={sub:rider};
  const code=(await community.profile(host)).invite_code;
  process.env.ENABLE_REFERRALS='true';
  await assert.rejects(community.join(host,{code}));
  await community.join(passenger,{code});
  await assert.rejects(community.join(passenger,{code}));
  await community.route(passenger,{id:listingId,seats:2});
  assert.equal((await community.profile(passenger)).routes[0].seats,2);
  await community.route(passenger,{id:listingId,remove:true});
  assert.equal((await community.profile(passenger)).routes.length,0);
  await db.query("UPDATE listings SET departs_at=now()+interval '1 hour' WHERE id=$1",[listingId]);
  const previewSearch = new (load('listings/search.service').SearchService)(pool);
  const previous = process.env;
  let selected;
  try {
    process.env = { ...previous, MOVEON_HEALTH_ONLY:'true', MOVEON_SEARCH_PREVIEW:'true',
      MOVEON_OTP_TEST_PHONE:'8888888888' };
    const route = { fromLat:28.61, fromLng:77.2, toLat:30.73, toLng:76.78, seats:1, sort:'price' };
    await assert.rejects(previewSearch.search(driver, route), /preview restricted/);
    [selected] = await previewSearch.search(rider, route);
    assert.equal(selected?.listingId, listingId);
    assert.equal(selected.availableSeats, 2);
    assert.equal(selected.pricePerSeat, 20000);
  } finally {
    process.env = previous;
  }
  const dto = { listingId: selected.listingId, seats: 1, idempotencyKey: 'test-booking' };
  const { bookingId, payable } = await checkout.createBooking(rider, dto);
  assert.equal(payable, 20000);
  assert.equal((await checkout.createBooking(rider, dto)).replay, true);
  const pay = (await db.query('SELECT id FROM payments WHERE booking_id=$1', [bookingId])).rows[0];
  const bookings = new (load('bookings/bookings.service').BookingsService)(
    pool,
    fees,
    null,
    new (load('cashback/cashback.service').CashbackService)(),
  );
  assert.equal((await db.query('SELECT payment_status FROM bookings WHERE id=$1',[bookingId])).rows[0].payment_status,'PENDING');
  await assert.rejects(community.review(passenger,{id:bookingId,rating:5}));
  assert.equal((await db.query("select * from ride_alerts where kind='REMINDER'")).rows.length,2);
  await community.register(passenger,{token:'ExponentPushToken[abcde]'});
  const alerts=new (load('my-bookings/alerts').Alerts)(pool);
  process.env.EXPO_ACCESS_TOKEN='mock';
  t.mock.method(global,'fetch',async(url,options)=>{
    assert.equal(JSON.parse(options.body)[0].to,'ExponentPushToken[abcde]');
    return {ok:true,json:async()=>({data:[{status:'ok'}]})};
  });
  await alerts.flush();
  assert.equal(global.fetch.mock.callCount(),1);

  const detail=await new (load('my-bookings/my-bookings.service').MyBookingsService)(pool).one(rider,bookingId);
  assert.equal(detail.listingId,listingId);
  assert.equal(detail.from.lat,28.61);
  await db.query("UPDATE ride_alerts SET due=now() WHERE kind='REMINDER'");
  await alerts.flush();
  assert.equal(global.fetch.mock.callCount(),1);
  await community.register(passenger,{token:'ExponentPushToken[abcde]',remove:true});
  const bus = { publish() {} };
  const tracking = new TrackingService(
    pool,
    bus,
    new (load('tracking/routing.provider').DevRoutingProvider)(),
  );
  assert.equal((await tracking.mine(driver))[0].passengers.length, 1);
  assert.equal((await tracking.mine(rider)).length, 0);
  await tracking.start(driver, listingId);
  await tracking.ping(driver, listingId, { lat: 28.6, lng: 77.1 });
  assert.equal((await tracking.passengerSnapshot(rider, bookingId)).vehicle.lat, 28.6);
  const chat = new (load('chat/chat.service').ChatService)(pool, bus);
  const { conversationId } = await chat.openForBooking(rider, bookingId);
  await chat.send(driver, conversationId, { text: 'At pickup', clientId: 'message-123' });
  assert.equal((await chat.messages(rider, conversationId, {}))[0].body, 'At pickup');
  const trips = new (load('safety/trips.service').TripsService)(pool);
  await assert.rejects(bookings.dropoff(bookingId), /Verify pickup/);
  const { otp } = await trips.getOtp(rider, bookingId);
  assert.ok((await trips.verifyOtp(driver, bookingId, otp)).verified);
  await tracking.end(driver, listingId);
  await db.query("UPDATE listings SET departs_at=now()-interval '1 hour' WHERE id=$1", [listingId]);

  const controller=new (load('checkout/payments.controller').PaymentsController)(pool,bookings);
  const act=(action,sub=rider,data={})=>controller.manage(bookingId,action,{sub},data);
  process.env.UPI_MERCHANT_VPA='test@bank';
  process.env.PAYMENT_WEBHOOK_SECRET='x'.repeat(40);
  await act('offer',driver,{extra:1000,stop:'New stop'});
  const offerVersion=(await act('status')).proposal.version;
  await assert.rejects(act('accept',driver,{version:offerVersion}));
  await act('reject',rider,{version:offerVersion});
  await assert.rejects(act('upi'));
  await bookings.dropoff(bookingId);
  await assert.rejects(act('cash',rider,{amount:20000}));
  await act('upi');
  await assert.rejects(act('cash',driver,{amount:20000}));
  const status=await act('status');
  assert.ok(status.qr.startsWith('data:image/png'));
  const receipt={method:'UPI',ref:pay.id.replaceAll('-',''),transaction:'txn123',amount:20000};
  await assert.rejects(bookings.collect(bookingId,{...receipt,amount:1}));
  assert.equal((await bookings.collect(bookingId,receipt)).platformFee,1000);
  assert.ok((await bookings.collect(bookingId,receipt)).alreadyCompleted);

  assert.equal((await community.profile(user)).pending[0].id,bookingId);
  await assert.rejects(community.review(host,{id:bookingId,rating:5}));
  await community.review(user,{id:bookingId,rating:5,comment:'On time'});
  await community.review(passenger,{id:bookingId,rating:4});
  await assert.rejects(community.review(passenger,{id:bookingId,rating:3}));
  assert.equal((await community.profile(passenger)).received[0].comment,'On time');
  assert.equal((await community.profile(host)).earned,1);
  const safety = new (load('safety/safety.service').SafetyService)(pool);
  assert.ok((await safety.sos(rider, { bookingId })).sosId);
  const wallet = new (load('wallet/wallet.service').WalletService)(pool);
  assert.equal((await wallet.summary(rider)).available, 10000);
  assert.equal(await wallet.balance(host.sub),2000);
  const analytics = new (load('analytics/analytics.service').AnalyticsService)(pool);
  assert.equal((await analytics.overview('30')).bookings.platformRevenue, 1000);

  const settlements = new (load('settlements/settlements.service').SettlementsService)(pool);
  const [item] = await settlements.queue();
  assert.equal(Number(item.net), 19000);
  await db.query("UPDATE bookings SET completed_at=now()-interval '90 days' WHERE id=$1", [bookingId]);
  await db.query(
    "INSERT INTO disputes(booking_id,opened_by,against_user,kind,details) VALUES($1,$2,$3,'OTHER','Test dispute')",
    [bookingId, rider, driver],
  );
  assert.equal(await settlements.releaseDue(), 0);
  assert.equal((await settlements.queue())[0].held, true);
  await db.query("UPDATE disputes SET status='REJECTED',outcome='NO_REFUND'");
  assert.equal(await settlements.releaseDue(), 1);
  await db.query("UPDATE disputes SET status='RESOLVED',outcome='MANUAL_FINANCE_REVIEW'");
  await assert.rejects(settlements.markPaid(driver, [item.id], 'test-ref'), /finance holds/);
  await db.query("UPDATE disputes SET status='REJECTED',outcome='NO_REFUND'");
  assert.equal((await settlements.markPaid(driver, [item.id], 'test-ref')).amount, 19000);
  await assert.rejects(settlements.markPaid(driver, [item.id], 'test-ref'), /available/);

  await db.query("INSERT INTO user_roles(user_id,role,status) VALUES($1,'TAXI_DRIVER','VERIFIED')", [driver]);
  const taxi = (
    await db.query(
      "INSERT INTO vehicles(owner_id,vehicle_type,registration_number,seats,is_commercial,status) VALUES($1,'CAR','TAXI123',5,true,'VERIFIED') RETURNING id",
      [driver],
    )
  ).rows[0];
  await save('cities', { id: cities[0].id, category: 'TAXI', enabled: true });
  await db.query("INSERT INTO documents(user_id,vehicle_id,doc_type,storage_key,status) SELECT owner_id,id,'VEHICLE_PHOTO',id::text,'VERIFIED' FROM vehicles WHERE id=$1",[taxi.id]);
  await db.query("UPDATE vehicles SET make='Test',model='B',colour='White',body_style='Sedan' WHERE id=$1",[taxi.id]);
  const ride = await listings.publish(driver, {
    locationAllowed:true,
    category: 'TAXI',
    vehicleId: taxi.id,
    cityId: cities[0].id,
    allowsFullVehicle: true,
    origin: { name: 'Delhi', lat: 28.61, lng: 77.2 },
    dest: { name: 'Chandigarh', lat: 30.73, lng: 76.78 },
    totalSeats: 4,
    pricePerSeat: 20000,
    departsAt: new Date(Date.now() + 600000).toISOString(),
  });
  const search = new (load("listings/search.service").SearchService)(pool);
  const [offer] = await search.search(rider,{category:"TAXI",fromLat:28.61,fromLng:77.2,toLat:30.73,toLng:76.78});
  const localDeparture = new Date(Date.parse(offer.departsAt)+19800000);
  const minute = localDeparture.getUTCHours()*60 + localDeparture.getUTCMinutes();
  const query = {category:'TAXI',fromLat:28.61,fromLng:77.2,toLat:30.73,toLng:76.78,date:localDeparture.toISOString().slice(0,10)};
  assert.equal((await search.search(rider,{...query,startMinute:minute,endMinute:minute+1})).length,1);
  const other=(minute+10)%1440;
  assert.equal((await search.search(rider,{...query,startMinute:other,endMinute:other+1})).length,0);
  await assert.rejects(search.search(rider,{...query,startMinute:400,endMinute:300}),/departure window/);
  assert.equal(offer.rating,4);
  assert.equal(offer.totalSeats,4);
  assert.equal(offer.availableSeats,4);
  assert.equal(offer.allowsFullVehicle,true);
  const taxiCheckout = new (load('checkout/checkout.service').CheckoutService)(
    pool,
    fees,
    wallet,
  );
  const order = await taxiCheckout.createBooking(rider, {
    listingId: ride.listingId,
    seats: 4,
    fullVehicle: true,
    applyCashback: true,
    idempotencyKey: 'whole-taxi',
  });
  assert.equal(order.payable, 70000);
  await assert.rejects(
    checkout.createBooking(rider, { listingId: ride.listingId, seats: 1, idempotencyKey: 'extra-seat' }),
    /Not enough seats/,
  );

  const fresh=async key=>{
   const listing=await listings.publish(driver, {
    locationAllowed:true,
    category: 'TAXI',
    vehicleId: taxi.id,
    cityId: cities[0].id,
    allowsFullVehicle: true,
    origin: { name: 'Delhi', lat: 28.61, lng: 77.2 },
    dest: { name: 'Chandigarh', lat: 30.73, lng: 76.78 },
    totalSeats: 4,
    pricePerSeat: 20000,
    departsAt: new Date(Date.now() + 600000).toISOString(),
  });

   return (await checkout.createBooking(rider,{listingId:listing.listingId,seats:1,idempotencyKey:key})).bookingId;
  };
  const board=async id=>{
    const {otp}=await trips.getOtp(rider,id);
    assert.ok((await trips.verifyOtp(driver,id,otp)).verified);
  };
  const cashId=await fresh('cash-test');
  await board(cashId);
  const change=(action,sub,data={})=>controller.manage(cashId,action,{sub},data);
  await change('offer',driver,{extra:2000,stop:'Bus stand'});
  const {version}=(await change('status',rider)).proposal;
  await change('accept',rider,{version});
  await assert.rejects(change('accept',rider,{version}));
  await bookings.dropoff(cashId);
  const cash=await change('cash',driver,{amount:22000});
  assert.equal(cash.net,0);
  assert.equal(cash.due,1100);
  assert.equal((await change('cash',driver,{amount:22000})).alreadyCompleted,true);
  const online=await fresh('next-test');
  await board(online);
  await bookings.dropoff(online);
  await controller.manage(online,'upi',passenger,{});
  const ref=(await db.query('select gateway_order_id as ref from payments where booking_id=$1',[online])).rows[0].ref;
  const paid=await bookings.collect(online,{method:'UPI',transaction:'test-next',amount:20000,ref});
  assert.equal(paid.net,17900);
  assert.equal(paid.due,0);
  const absent=await fresh('missed-test');
  const report=()=>controller.manage(absent,'report',user,{note:'Waited at pickup'});
  await assert.rejects(report());
  await db.query("UPDATE listings SET departs_at=now()-interval '15 minutes' WHERE id=(select listing_id from bookings where id=$1)",[absent]);
  await report();
  await assert.rejects(report());
  await assert.rejects(controller.review(absent,user,{fine:3000,decision:'self review'}));
  await controller.review(absent,host,{fine:2000,decision:'Confirmed after review'});
  assert.equal((await controller.manage(absent,'status',passenger,{})).fine,2000);
  await db.query("UPDATE bookings SET payment_status='REFUNDED' WHERE id=$1",[bookingId]);
  assert.equal(await wallet.balance(host.sub),0);
});

require('node:test')('restricted 2Factor.in login binds the code to one approved phone and consumes it once',async t=>{
  const db=new PGlite({extensions:{pgcrypto}});
  t.after(()=>db.close());
  for(const file of fs.readdirSync(__dirname+'/../db').filter(f=>f.endsWith('.sql')).sort())
    await db.exec(fs.readFileSync(__dirname+'/../db/'+file,'utf8'));
  const phone='+919876543210';
  let code;
  const env={MOVEON_HEALTH_ONLY:'true',MOVEON_OTP_TEST_PHONE:phone,TWOFACTOR_API_KEY:'fixture',
    TWOFACTOR_OTP_TEMPLATE:'',JWT_SECRET:'test-only-secret-'.repeat(3)};
  const old={...process.env};
  Object.assign(process.env,env);
  t.after(()=>{for(const k of Object.keys(env))if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k]});
  t.mock.method(global,'fetch',async(url,options)=>{
    assert.equal(options.method,'POST');
    assert.equal(options.redirect,'error');
    const match=/^https:\/\/2factor\.in\/API\/V1\/fixture\/SMS\/9876543210\/(\d{6})$/.exec(url);
    assert.ok(match);
    code=match[1];
    return Response.json({Status:'Success',Details:'fixture-session'});
  });
  const auth=new (load('auth/auth.service').AuthService)({query:async(...args)=>{
    const r=await db.query(...args);return {...r,rowCount:r.rows.length};
  }},new (load('auth/twofactor').TwoFactorOtp)());
  await assert.rejects(auth.requestOtp('9876543211'),/not enabled/);
  assert.equal(global.fetch.mock.callCount(),0);
  await auth.requestOtp(phone);
  await assert.rejects(auth.requestOtp(phone),/Please wait/);
  await assert.rejects(auth.verifyOtp(phone,code==='111111'?'222222':'111111'),/Incorrect/);
  assert.ok((await auth.verifyOtp(phone,code)).token);
  await assert.rejects(auth.verifyOtp(phone,code),/expired/);
});
