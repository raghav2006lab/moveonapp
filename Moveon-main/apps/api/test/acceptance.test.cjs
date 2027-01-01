process.env.AWS_EC2_METADATA_DISABLED='true';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');
const { pgcrypto } = require('@electric-sql/pglite/contrib/pgcrypto');
const load = (p) => require('../dist/apps/api/src/' + p);

// Disposable database and loopback only. Never inherit provider keys from a developer's shell.
async function setup(t, preview = false, extra = "") {
  const original = process.env;
  process.env = {
    NODE_ENV: 'test', AWS_EC2_METADATA_DISABLED:'true',
    JWT_SECRET: randomUUID(),
    TRIP_OTP_SECRET: randomUUID(),
    OUTBOX_WORKER: 'off',
  };
  t.after(() => {
    process.env = original;
  });
  let phones;
  if (preview) {
    const config = {
      DATABASE_URL: 'postgresql://localhost/neondb?sslmode=require',
      MOVEON_SEARCH_PREVIEW: 'true',
      MOVEON_HEALTH_ONLY: 'true',
      MOVEON_OTP_TEST_PHONE: '9000000000',
      MOVEON_UAT_DRIVER_PHONE: '9000000001',
      MOVEON_UAT_EXTRA_DRIVERS: extra,
      TWOFACTOR_API_KEY: 'stub',
      PAYMENT_WEBHOOK_SECRET: randomUUID(),
    };
    const { configureRidePreview } = load('ride-preview');
    Object.assign(process.env, config);
    assert.throws(() => configureRidePreview({ ...process.env, MOVEON_HEALTH_ONLY: 'false' }));
    assert.throws(() =>
      configureRidePreview({ ...process.env, MOVEON_UAT_DRIVER_PHONE: config.MOVEON_OTP_TEST_PHONE }),
    );
    phones = configureRidePreview(process.env);
    if(preview==="open"){load("sandbox").enableSandbox();delete require.cache[require.resolve("../dist/apps/api/src/ride-preview.module")];}
    assert.equal(new URL(process.env.DATABASE_URL).pathname, '/moveon_uat');
    assert.equal(process.env.PAYMENT_WEBHOOK_SECRET, undefined);
  }
  const db = new PGlite({ extensions: { pgcrypto } });
  const sql = async (statement, args) => {
    const r = await db.query(statement, args);
    return { ...r, rowCount: r.rows.length || r.affectedRows };
  };
  const id = async (...args) => (await sql(...args)).rows[0].id;
  const dir = __dirname + '/../db/';
  for (const f of fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort())
    await db.exec('BEGIN;' + fs.readFileSync(dir + f, 'utf8') + '\nCOMMIT;');
  const app = await require('@nestjs/core').NestFactory.create(
    preview ? load('ride-preview.module').RidePreviewModule : load('app.module').AppModule,
    { logger: false, abortOnError: false, rawBody: true },
  );
  t.after(async () => {
    await app.close();
    await db.close();
  });
  const pool = app.get(load('db/db.module').PG_POOL);
  pool.query = sql;
  pool.connect = async () => ({ query: sql, release() {} });
  if (preview) {
    const { seedRidePreview } = load('ride-preview');
    await db.exec(
      "CREATE TABLE schema_migrations(name TEXT PRIMARY KEY); INSERT INTO schema_migrations VALUES('015_dropoff.sql')",
    );
    await assert.rejects(seedRidePreview(pool, phones), /Refusing/);
    // Only substitute the isolated PGlite database name after checking the refusal.
    const fixture = {
      connect: async () => ({
        release() {},
        query: (q, args) => sql(q.replace('current_database()', "'moveon_uat'"), args),
      }),
    };
    await seedRidePreview(fixture, phones);
    await seedRidePreview(fixture, phones);
  }
  const codes = new Map();
  app.get(load('modules/auth/sms.provider').SMS_PROVIDER).send = async (phone, code) => codes.set(phone, code);
  app.useGlobalFilters(new (load('common/app-exception.filter').AppExceptionFilter)());
  await app.listen(0, '127.0.0.1');
  const url = await app.getUrl();
  const accounts = {};
  async function api(role, path, body, status = body ? 201 : 200) {
    const { statusCode: responseStatus, data } = await new Promise((resolve, reject) => {
      const req = require('node:http').request(
        url + '/' + path,
        {
          method: path==='profile' && body ? 'PATCH' : body ? 'POST' : 'GET',
          headers: {
            'Content-Type': 'application/json',
            ...(role ? { Authorization: 'Bearer ' + accounts[role].token } : {}),
          },
        },
        (res) => {
          let raw = '';
          res.on('data', (chunk) => (raw += chunk));
          res.on('end', () => {
            try {
              resolve({ statusCode: res.statusCode, data: JSON.parse(raw || 'null') });
            } catch (e) {
              reject(e);
            }
          });
        },
      );
      req.on('error', reject);
      req.end(body ? JSON.stringify(body) : undefined);
    });
    assert.equal(
      responseStatus,
      status,
      role + ' ' + path + ' returned ' + responseStatus + ' ' + (data?.message || ''),
    );
    return data;
  }
  return { api, accounts, id, sql, codes, phones,url, app };
}
test('MoveOn role acceptance over HTTP', async (t) => {
  const { api, accounts, id, sql, codes } = await setup(t);
  await t.test('Google requires a verified phone before the first session',async()=>{
    process.env.GOOGLE_WEB_CLIENT_ID='test-client';
    t.mock.method(require('google-auth-library').OAuth2Client.prototype,'verifyIdToken',async({audience,idToken})=>{
      if(audience!=='test-client'||idToken!=='valid')throw Error();
      return {getPayload:()=>({sub:'example',email_verified:true,email:'Google@example.org',name:'Test Google'})};
    });
    await api(null,'auth/google',{idToken:'wrong'},401);
    assert.deepEqual(await api(null,'auth/google',{idToken:'valid'}),{phoneRequired:true});
    const phone='+919999123456';
    await api(null,'auth/otp/request',{phone});
    const r=await api(null,'auth/otp/verify',{phone,code:codes.get(phone),googleToken:'valid'});
    accounts.google=r;
    const profile=await api('google','profile');
    assert.equal(profile.full_name,'Test Google');
    assert.equal(profile.email,'google@example.org');
    await sql("UPDATE users SET full_name='Saved name',email=null WHERE id=$1",[r.userId]);
    assert.equal((await api(null,'auth/google',{idToken:'valid'})).userId,r.userId);
    const saved=await api('google','profile');
    assert.equal(saved.full_name,'Saved name');
    assert.equal(saved.email,'google@example.org');
    delete accounts.google;
  });
  const roles = [
    'PASSENGER',
    'CARPOOL_PUBLISHER',
    'TAXI_DRIVER',
    'BIKE_PUBLISHER',
    'BUS_OPERATOR',
    'COMMUTE_COORDINATOR',
    'ADMIN',
    'SUPPORT',
    'VERIFICATION_STAFF',
  ];
  for (const [i, role] of roles.entries()) {
    const phone = '+91900000000' + i;
    const uid = await id('INSERT INTO users(phone) VALUES($1) RETURNING id', [phone]);
    if (i) await sql("INSERT INTO user_roles(user_id,role,status) VALUES($1,$2,'VERIFIED')", [uid, role]);
    await api(null, 'auth/otp/request', { phone });
    const login = await api(null, 'auth/otp/verify', { phone, code: codes.get(phone) });
    assert.equal(login.userId, uid);
    assert.ok(login.roles.includes(role));
    accounts[role] = login;
  }
  const rider = 'PASSENGER',
    owner = 'CARPOOL_PUBLISHER',
    other = 'COMMUTE_COORDINATOR';
  const search = 'search?fromLat=28.61&fromLng=77.2&toLat=30.73&toLng=76.78&seats=1&sort=price';
  await t.test('guest and staff access matrix', async () => {
    await api(null, search, null, 401);
    for (const role of roles) {
      await api(role, 'admin/settings/cities', null, role === 'ADMIN' ? 200 : 403);
      await api(
        role,
        'admin/verification/queue',
        null,
        ['ADMIN', 'VERIFICATION_STAFF'].includes(role) ? 200 : 403,
      );
      await api(role, 'admin/chats/support', null, ['ADMIN', 'SUPPORT'].includes(role) ? 200 : 403);
    }
  });
  await t.test('commercial application requires documents and rejects duplicate registration',async()=>{
    const car={vehicleType:'CAR',registrationNumber:'CH 01 AB 7462',isCommercial:true,seats:4};
    await sql('UPDATE users SET flagged_duplicate=true WHERE id=$1',[accounts.SUPPORT.userId]);
    await api('SUPPORT','vehicles',car,403);
    await api('SUPPORT','verification/roles',{role:'TAXI_DRIVER'},403);
    await sql('UPDATE users SET flagged_duplicate=false WHERE id=$1',[accounts.SUPPORT.userId]);
    await api('SUPPORT','vehicles',car);
    await api('PASSENGER','vehicles',{...car,registrationNumber:'ch01-ab7462'},409);
    const result=await api('SUPPORT','verification/roles',{role:'TAXI_DRIVER'});
    assert.notEqual(result.status,'VERIFIED');
    assert.ok(result.requirements.vehicle.includes('PERMIT'));
    await api('SUPPORT','instant',{role:'driver',action:'status'},404);
  });
  const cityId = await id("INSERT INTO cities(name,state,active) VALUES('Delhi','Delhi',true) RETURNING id");
  await sql("UPDATE users SET full_name='Test user', email=id::text||'@example.org'");
  const route = {
    locationAllowed:true,
    cityId,
    origin: { name: 'Delhi', lat: 28.61, lng: 77.2 },
    dest: { name: 'Chandigarh', lat: 30.73, lng: 76.78 },
    pricePerSeat: 20000,
    totalSeats: 1,
    departsAt: new Date(Date.now() + 600000).toISOString(),
  };
  const listings = {};
  const publish = async (role, category) => {
    await sql('INSERT INTO city_categories(city_id,category,enabled) VALUES($1,$2,true)', [cityId, category]);
    const dto = { ...route, category };
    if (category === 'BUS') {
      dto.operatorId = await id(
        "INSERT INTO bus_operators(owner_user_id,company_name,status) VALUES($1,'Test bus','VERIFIED') returning id",
        [accounts[role].userId],
      );
      dto.seatLabels = ['A1'];dto.preferences={ac:true};
      await sql(
        "INSERT INTO fee_rules(category,operator_id,kind,basis_points) VALUES('BUS',$1,'OPERATOR_PERCENT',500)",
        [dto.operatorId],
      );
    } else {
      dto.vehicleId = await id(
        "INSERT INTO vehicles(owner_id,vehicle_type,registration_number,seats,status,is_commercial) VALUES($1,$2,$3,$4,'VERIFIED',$5) returning id",
        [
          accounts[role].userId,
          category === 'BIKE_POOL' ? 'BIKE' : 'CAR',
          category,
          category === 'BIKE_POOL' ? 2 : 4,
          category === 'TAXI',
        ],
      );
    }
    if(dto.vehicleId){
      await api(role,'profile/vehicles/details',{vehicleId:dto.vehicleId,make:'Test',model:'One',colour:'Blue',style:category==='BIKE_POOL'?'Bike':'Sedan'});
      await sql("UPDATE vehicles SET status='VERIFIED' WHERE id=$1",[dto.vehicleId]);
      await sql("INSERT INTO documents(user_id,doc_type,storage_key,status,expires_on) VALUES ($1,'LICENCE',$2,'VERIFIED',CURRENT_DATE+30),($1,'DRIVER_PHOTO',$3,'VERIFIED',null)",[accounts[role].userId,randomUUID(),randomUUID()]);
    }
    if(dto.vehicleId)await sql("INSERT INTO documents(user_id,vehicle_id,doc_type,storage_key,status) SELECT owner_id,id,'VEHICLE_PHOTO',id::text,'VERIFIED' FROM vehicles WHERE id=$1",[dto.vehicleId]);
    await api(rider, 'listings', dto, 403);
    if(category==='BIKE_POOL'){await api(role,'listings',dto,403);return}
    if(category==='BUS'){await api(role,'listings',dto,403);await api(rider,'operator/listings',dto,403)}
    if(category==='OFFICE_COMMUTE')dto.weekdays=[0,1,2,3,4,5,6];
    if (category === 'CAR_POOL') {
      const wrong = await id(
        "INSERT INTO vehicles(owner_id,vehicle_type,registration_number,seats,status) VALUES($1,$2,$3,2,'VERIFIED') RETURNING id",
        [accounts[role].userId, category === 'BIKE_POOL' ? 'CAR' : 'BIKE', 'ALT' + category],
      );
      await api(role, 'listings', { ...dto, vehicleId: wrong }, 400);
    }
    const { listingId,listingIds } = await api(role, category==='BUS'?'operator/listings':'listings', dto);
    if(category==='OFFICE_COMMUTE'){
      assert.equal(listingIds.length,14);
      listings.extra=listingIds.slice(1,3);
    }
    listings[category] = listingId;
    assert.ok((await api(rider, search)).some((x) => x.listingId === listingId));
    assert.ok(!(await api(role, search)).some((x) => x.listingId === listingId));
    await api(
      role,
      'checkout/bookings',
      { listingId, seats: 1, seatLabels: ['A1'], idempotencyKey: randomUUID() },
      403,
    );
  };
  for (const [index, cat] of ['CAR_POOL', 'TAXI', 'BIKE_POOL', 'BUS', 'OFFICE_COMMUTE'].entries())
    await t.test('publish, discover and prevent self-booking ' + cat, () =>
      publish(index === 4 ? owner : roles[index + 1], cat),
    );
  const book = (role, category, status = 201, key = randomUUID()) =>
    api(
      role,
      'checkout/bookings',
      { listingId: listings[category], seats: 1, seatLabels: ['A1'], idempotencyKey: key },
      status,
    );
  await t.test('office weekdays, taxi separation and bus filters use real inventory',async()=>{
    const office=await api(rider,search+'&category=OFFICE_COMMUTE&weekdays=1,3,5');
    assert.equal(office.length,6);
    assert.equal(office[0].departures.length,14);
    assert.ok(office.every(x=>[1,3,5].includes(new Date(Date.parse(x.departsAt)+19800000).getUTCDay())));
    assert.equal((await api(rider,search+'&category=TAXI'))[0].listingId,listings.TAXI);
    assert.equal((await api(rider,search+'&category=CAR_POOL'))[0].listingId,listings.CAR_POOL);
    const bus=search+'&category=BUS&ac=true';
    assert.equal((await api(rider,bus)).length,1);
    assert.equal((await api(rider,bus+'&maxPrice=1')).length,0);
    await sql("WITH lay AS (INSERT INTO bus_layouts(operator_id,name,cells) SELECT operator_id,'Lower',$2::jsonb FROM listings WHERE id=$1 RETURNING id) UPDATE listings SET layout_id=(SELECT id FROM lay) WHERE id=$1",[listings.BUS,JSON.stringify([{label:'A1',row:1,col:1,kind:'SEAT',deck:1}])]);
    assert.equal((await api(rider,bus+'&kind=SEAT')).length,1);
    assert.equal((await api(rider,bus+'&kind=SLEEPER')).length,0);
    await api(rider,bus+'&kind=wrong',null,400);
  });
  await t.test('bus seat reservation, manifest privacy and duplicate seat', async () => {
    const results=await Promise.allSettled([book(rider,'BUS'),book(other,'BUS')]);
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    const rejected=results.find(r=>r.status==='rejected');
    assert.match(String(rejected.reason),/409/);
    const manifest = 'bus/listings/' + listings.BUS + '/manifest';
    await api('BUS_OPERATOR', manifest);
    await api(rider, manifest, null, 403);
  });
  await t.test('office commuter reserves a seat and can cancel it',async()=>{
    const dto={listingId:listings.OFFICE_COMMUTE,seats:1,extraDates:listings.extra,idempotencyKey:randomUUID()};
    await api(rider,'checkout/bookings',{...dto,extraDates:[listings.CAR_POOL]},400);
    const taken=await api(other,'checkout/bookings',{listingId:listings.extra[1],seats:1,idempotencyKey:randomUUID()});
    await api(rider,'checkout/bookings',dto,409);
    assert.equal((await sql("SELECT count(*)::int n FROM bookings WHERE listing_id=$1",[dto.listingId])).rows[0].n,0);
    await api(other,'bookings/'+taken.bookingId+'/cancel',{});
    const {bookingId,bookingIds}=await api(rider,'checkout/bookings',dto);
    assert.equal(bookingIds.length,3);
    assert.deepEqual((await api(rider,'checkout/bookings',dto)).bookingIds,bookingIds);
    assert.ok(bookingId);
    await api(rider,'bookings/'+bookingId+'/cancel',{});
  });
  await t.test('cancellation returns inventory', async () => {
    const { bookingId } = await book(rider, 'TAXI');
    await api(other, 'bookings/' + bookingId + '/cancel', {}, 403);
    await api(rider, 'bookings/' + bookingId + '/cancel', {});
    await book(other, 'TAXI');
  });
  await t.test('private booking, chat, pickup PIN, fare consent and cash settlement', async () => {
    const key = randomUUID();
    const { bookingId: b } = await book(rider, 'CAR_POOL', 201, key);
    assert.equal((await book(rider, 'CAR_POOL', 201, key)).bookingId, b);
    await book(other, 'CAR_POOL', 409);
    await api(rider, 'my/bookings/' + b);
    await api(other, 'my/bookings/' + b, null, 404);
    const { conversationId } = await api(rider, 'chats/bookings/' + b, {});
    const messages = 'chats/' + conversationId + '/messages';
    await api(rider,messages,{text:'98',clientId:randomUUID()},400);
    await api(rider, messages, { text: 'Where should I wait?', clientId: randomUUID() });
    const inbox = async role => (await api(role, 'chats')).find(c => c.bookingId === b);
    assert.equal((await inbox(owner)).unread, 1);
    assert.equal((await inbox(owner)).id, conversationId);
    assert.equal((await api(owner, 'chats/bookings/' + b, {})).conversationId, conversationId);
    const [incoming] = await api(owner, messages);
    assert.equal(incoming.mine, false);
    assert.equal(incoming.body, 'Where should I wait?');
    assert.equal(await inbox(other), undefined);
    await api(owner, 'chats/' + conversationId + '/read', {upTo: incoming.id});
    assert.equal((await api(rider,'chats/'+conversationId+'/receipt')).seenThrough,incoming.id);
    await api(other,'chats/'+conversationId+'/receipt',null,404);
    assert.equal((await inbox(owner)).unread, 0);
    await api(owner, messages, { text: 'At pickup', clientId: randomUUID() });
    assert.equal((await inbox(rider)).unread, 1);
    assert.equal((await api(rider, messages))[1].body, 'At pickup');
    await api(other, messages, null, 404);
    const pin = 'trips/' + b + '/otp',
      verify = 'trips/' + b + '/verify-otp';
    await api(owner, pin, null, 404);
    const { otp } = await api(rider, pin);
    await api(rider, verify, { code: otp }, 403);
    assert.equal((await api(owner, verify, { code: otp === '0000' ? '1111' : '0000' })).verified, false);
    await api(owner, verify, { code: otp });
    const pay = (role, action, data = {}, status = 201) => api(role, 'payments/' + b + '/' + action, data, status);
    await pay(owner, 'offer', { extra: 2000, stop: 'New stop' });
    const { version } = (await pay(rider, 'status')).proposal;
    await pay(rider, 'accept', { version });
    await pay(rider, 'accept', { version }, 409);
    await api(rider, 'bookings/' + b + '/complete', {}, 403);
    await api(owner, 'bookings/' + b + '/complete', {});
    await pay(rider, 'cash', { amount: 22000 }, 409);
    assert.equal((await pay(owner, 'cash', { amount: 22000 })).due, 1100);
    assert.ok((await pay(rider, 'status')).paid);
  });
});

test('restricted two-phone preview from login to reservation', async (t) => {
  const { api, accounts, codes, phones,url, sql } = await setup(t, true);
  await api(null, 'auth/otp/request', { phone: '9000000009' }, 401);
  for (const [role, phone] of Object.entries(phones)) {
    await api(null, 'auth/otp/request', { phone });
    accounts[role] = await api(null, 'auth/otp/verify', { phone, code: codes.get(phone) });
  }
  const driver = {role:'driver',action:'location',position:{lat:30.75,lng:76.76}};
  await api('passenger','instant',driver,403);
  await api('driver','admin/instant-pricing',{percent:0},403);
  const adminId=accounts.passenger.userId;
  await sql("INSERT INTO user_roles(user_id,role,status) VALUES($1,'ADMIN','VERIFIED')",[adminId]);
  accounts.testAdmin={token:load('modules/auth/jwt').signJwt(adminId,['ADMIN'])};
  const ops='admin/instant-pricing/operations';
  await api('driver',ops,null,403);
  await api('passenger',ops,{action:'pause',actor:'driver'},403);
  assert.equal((await api('testAdmin',ops)).totals.rides,0);
  await api('testAdmin',ops,{action:'pause',actor:'driver'});
  await api('driver','instant',driver,400);
  await api('testAdmin',ops,{action:'resume',actor:'driver'});
  const rates={base:31,minimum:50,perKm:12,percent:10};
  await api('testAdmin','admin/instant-pricing',{...rates,percent:-1},400);
  await api('testAdmin','admin/instant-pricing',rates);
  assert.deepEqual(await api('testAdmin','admin/instant-pricing'),rates);
  await sql("DELETE FROM user_roles WHERE user_id=$1 AND role='ADMIN'",[adminId]);
  await api('testAdmin','admin/instant-pricing',null,403);
  await sql("UPDATE documents SET expires_on=CURRENT_DATE-1 WHERE doc_type='LICENCE'");
  await api('driver','instant',driver,403);
  await sql("UPDATE documents SET expires_on=CURRENT_DATE+365 WHERE doc_type='LICENCE'");
  assert.equal((await api('driver','instant',driver)).verified,true);
  const {trip} = await api('passenger','instant',{role:'passenger',action:'request',
    from:{name:'A',lat:30.75,lng:76.76},to:{name:'B',lat:30.72,lng:76.78}});
  const accepted = await api('driver','instant',{role:'driver',action:'accept',id:trip.id});
  assert.equal(accepted.trip.pin,undefined);
  const rider = await api('passenger','instant',{role:'passenger',action:'status'});
  await api('driver','instant',{role:'driver',action:'start',id:trip.id,pin:rider.trip.pin});
  assert.equal(rider.wallet,undefined);
  const finish={role:'driver',action:'finish',id:trip.id};
  const {wallet}=await api('driver','instant',finish);
  assert.equal(wallet.gross,trip.fare*100);
  assert.equal(wallet.due,trip.fare*10);
  await api('driver','instant',finish,400);
  const settle={role:'driver',action:'settle',amount:wallet.due};
  await api('driver','instant',{...settle,amount:1},400);
  const paid=await api('driver','instant',settle);
  assert.equal(paid.wallet.due,0);
  assert.equal(paid.wallet.fees,wallet.due);
  assert.equal(paid.wallet.count,1);
  await api('driver','instant',settle,400);
  await api('passenger','instant',{role:'passenger',action:'pass',plan:'day'},400);
  const pass={role:'driver',action:'pass',plan:'week'};
  assert.equal((await api('driver','instant',pass)).wallet.planCost,29900);
  await api('driver','instant',pass,400);
  const options = await api('driver', 'listings/options');
  assert.equal(options.vehicles.length, 1);
  assert.equal(options.vehicles[0].type, 'CAR');
  assert.equal(options.cities.length, 3);
  const dto = {
    category: 'CAR_POOL',
    cityId: options.cities.find((c) => c.name === 'Delhi').id,
    vehicleId: options.vehicles[0].id,
    origin: { name: 'Delhi', lat: 28.61, lng: 77.2 },
    dest: { name: 'Chandigarh', lat: 30.73, lng: 76.78 },
    totalSeats: 2,
    pricePerSeat: 20000,
    departsAt: new Date(Date.now() + 600000).toISOString(),
  };
  await api('passenger', 'listings', dto, 403);
  dto.locationAllowed=true;
  await api('driver','listings',dto,403);
  await api('driver','profile',{fullName:'Test driver',email:'driver@example.org'},200);
  await api('driver','listings',dto,403);
  process.env.S3_BUCKET='test-bucket';
  const storage=load('modules/verification/s3.provider').S3Storage.prototype;
  t.mock.method(storage,'presignDownload',async ()=> 'https://example.invalid/approved-car');
  t.mock.method(storage,'presignUpload',async ({key})=>({fields:{key},uploadUrl:'https://example.invalid'}));
  const check=t.mock.method(storage,'check',async ()=>{});
  const photo='profile/vehicles/photo';
  const vehicleId=dto.vehicleId;
  await api('passenger',photo,{vehicleId},400);
  const {key}=await api('driver',photo,{vehicleId});
  await api('driver',photo,{vehicleId,key:'docs/another-user/file'},400);
  await api('driver',photo,{vehicleId,key});
  assert.equal(check.mock.calls.length,1);
  assert.deepEqual(check.mock.calls[0].arguments,[key,{'image/jpeg':4000000}]);
  await api('driver','listings',dto,403);
  const details={vehicleId,make:'Test',model:'Alpha',colour:'Blue',style:'Sedan'};
  await api('passenger','profile/vehicles/details',details,400);
  await api('driver','profile/vehicles/details',{...details,colour:' '},400);
  await api('driver','profile/vehicles/details',details);
  await api('driver','listings',dto,403);
  const kind='DRIVER_PHOTO';
  const portrait=await api('driver',photo,{vehicleId,kind});
  await api('driver',photo,{vehicleId,kind,key:portrait.key});
  process.env.MAPBOX_TOKEN='test-token';
  await api('driver','listings',dto,403);
  await sql("UPDATE vehicles SET status='VERIFIED' WHERE id=$1",[vehicleId]);
  await sql("UPDATE documents SET status='VERIFIED' WHERE user_id=$1 AND doc_type IN ('DRIVER_PHOTO','VEHICLE_PHOTO')",[accounts.driver.userId]);
  const localFetch=target=>new Promise((resolve,reject)=>require('node:http').get(target,res=>{let body='';res.on('data',c=>body+=c);res.on('end',()=>resolve({status:res.statusCode,text:()=>body}));}).on('error',reject));
  assert.match(await (await localFetch(url+'/map/leaflet.js')).text(),/Leaflet/);
  assert.match(await (await localFetch(url+'/map/leaflet.css')).text(),/leaflet-container/);
  t.mock.method(globalThis,'fetch',async url=>{
    if(url.includes('tiles/256/8/128/135?'))return new Response('tile',{headers:{'Content-Type':'image/png'}});
    if(url.includes('geocode/v6/forward'))return Response.json({features:[{geometry:{coordinates:[77,28]},properties:{full_address:'Test gate'}}]});
    if(url.includes('directions/v5/'))return Response.json({routes:[{distance:1500,duration:90,geometry:{coordinates:[[77,28],[78,29]]}}]});
    if(url.includes('tilequery/'))return Response.json({features:[{properties:{name:'Local park',tilequery:{distance:52}}}]});
    if(url.includes('geocode/v6/reverse'))return Response.json({features:[{properties:{full_address:'Test gate'}}]});
    assert.match(url,/static\/77,28,12\/512x512/);
    return new Response('tile');
  });
  assert.equal((await api(null,'map/reverse',{lat:28,lng:77})).address,'Test gate');
  const garden=await api(null,'map/reverse',{lat:30.75961,lng:76.77074});
  assert.match(garden.address,/University Rose Garden/);
  assert.ok(garden.alternatives.includes('Test gate'));
  await api(null,'map/reverse',{lat:90,lng:77},400);
  assert.equal(await (await localFetch(url+'/map/tiles/8/128/135')).text(),'tile');
  assert.equal((await localFetch(url+'/map/tiles/8/300/135')).status,400);
  const tile=await api('driver','map',{lat:28,lng:77,zoom:12});
  assert.equal(tile.image,'data:image/png;base64,dGlsZQ==');
  await api('driver','listings',{...dto,locationAllowed:false},403);
  assert.equal((await api('driver','profile/vehicles'))[0].photo,true);
  assert.equal((await api(null,'map/suggest',{text:'Test gate'}))[0].lat,28);
  assert.deepEqual(await api(null,'map/route',{points:[{lat:28,lng:77},{lat:29,lng:78}]}),{km:1.5,minutes:2,line:[[28,77],[29,78]]});
  await api('driver','map',{lat:91,lng:0,zoom:12},400);
  const from={name:'Karnal',lat:29.68,lng:76.99},to={name:'Ambala',lat:30.38,lng:76.78};
  dto.stops=[from,to];
  const { listingId } = await api('driver', 'listings', dto);
  const [segment]=await api(null,'browse/search?fromLat=29.68&fromLng=76.99&toLat=30.38&toLng=76.78&radiusKm=3');
  assert.ok(segment.boarding && segment.alighting);
  assert.deepEqual(await api(null,'browse/search?toLat=29.68&toLng=76.99&fromLat=30.38&fromLng=76.78&radiusKm=3'),[]);
  assert.equal((await api('passenger','ride-summary?id='+listingId+'&boarding='+segment.boarding+'&alighting='+segment.alighting)).origin,'Karnal');
  await api('passenger','ride-requests',{from,to,seats:2});
  const [watch]=(await api('passenger','ride-updates')).routes;
  assert.equal(watch.rides[0].listingId,listingId);
  await api('driver','ride-requests/remove',{id:watch.id});
  assert.equal((await api('passenger','ride-updates')).routes.length,1);
  assert.equal((await api('passenger','explore?category=CAR_POOL&verifiedOnly=true'))[0].listingId,listingId);
  assert.deepEqual(await api('driver','explore'),[]);
  assert.deepEqual(await api('passenger','explore?category=BUS'),[]);
  await api('passenger','explore?category=invalid',null,400);
  await api(null,'explore',null,401);
  assert.equal((await api(null,'browse/explore'))[0].listingId,listingId);
  assert.equal((await api('passenger','ride-summary?id='+listingId)).listingId,listingId);
  await api(null,'ride-summary?id='+listingId,null,401);
  assert.deepEqual((await api(null,'browse/listings/options')).vehicles,[]);
  await api(null,'listings',dto,401);
  await api('passenger','checkout/bookings',{listingId,seats:1,idempotencyKey:randomUUID()},403);
  await api('passenger','profile',{fullName:'Test rider',email:'rider@example.org'},200);
  assert.deepEqual(await api('driver', 'search?fromLat=28.61&fromLng=77.2&toLat=30.73&toLng=76.78&seats=2'), []);
  const [match] = await api('passenger', 'search?fromLat=28.61&fromLng=77.2&toLat=30.73&toLng=76.78&seats=2');
  assert.equal(match.listingId, listingId);
  await api('passenger','checkout/bookings',{listingId,seats:1,idempotencyKey:randomUUID(),boarding:segment.alighting,alighting:segment.boarding},400);
  const { bookingId } = await api('passenger', 'checkout/bookings', {
    listingId,boarding:segment.boarding,alighting:segment.alighting,
    seats: 2,
    idempotencyKey: randomUUID(),
  });
  const own=(await api("passenger","my/bookings"))[0];
  assert.equal(own.origin,"Karnal");
  assert.equal(own.destination,"Ambala");
  assert.equal((await api("passenger","ride-updates")).routes[0].rides.length,0);
  assert.ok((await api("driver","ride-updates")).notices.length);
  assert.deepEqual(await api('passenger','explore'),[]);
  assert.deepEqual(await api('passenger','my/bookings/published'),[]);
  assert.equal((await api('driver','my/bookings/published'))[0].bookings,1);
  assert.equal((await api('passenger','my/bookings'))[0].bookingId,bookingId);
  assert.equal((await api('driver', 'tracking/mine'))[0].passengers.length, 1);
  assert.equal((await api('passenger', 'my/bookings/' + bookingId)).listingId, listingId);
  assert.equal((await api('passenger', 'payments/' + bookingId + '/status', {})).enabled, false);
  await api('passenger', 'admin/settings/cities', null, 404);
  const pin = await api('passenger', 'trips/' + bookingId + '/otp');
  assert.equal((await api('driver', 'trips/' + bookingId + '/verify-otp', { code: pin.otp })).verified, true);
  await api('driver', 'bookings/' + bookingId + '/complete', {});
  await api('passenger', 'payments/' + bookingId + '/upi', {}, 409);
  assert.equal((await api('driver', 'payments/' + bookingId + '/cash', { amount: 40000 })).due, 2000);
});

test('trial pass eligibility locks at acceptance and pricing locks at request',()=>{
  const {TrialDispatch}=load('instant');
  for(const [plan,days,cost] of [['day',1,4900],['week',7,29900],['month',30,99900]]){
    const d=new TrialDispatch();
    const from={lat:30,lng:75,name:'A'},to={...from,lat:30.01,name:'B'};
    const start=1000;
    const {wallet}=d.run(true,{action:'pass',plan},start);
    assert.equal(wallet.planCost,cost);
    const end=start+days*86400000;
    assert.equal(wallet.pass.until,end);
    d.run(true,{action:'location',position:from},end-3000);
    const {trip}=d.run(false,{action:'request',from,to},end-2000);
    d.state.pricing={base:200,minimum:200,perKm:20,percent:15};
    d.run(true,{action:'accept',id:trip.id},end-1000);
    const pin=d.run(false,{action:'status'},end).trip.pin;
    d.run(true,{action:'start',id:trip.id,pin},end+1);
    const done=d.run(true,{action:'finish',id:trip.id},end+2);
    assert.equal(done.wallet.gross,trip.fare*100);
    assert.equal(done.wallet.fees,0);
    assert.equal(done.wallet.pass,undefined);
    const next=d.run(false,{action:'request',from,to},end+3).trip;
    assert.ok(next.fare>=200);
    assert.equal(d.run(true,{action:'accept',id:next.id},end+4).trip.percent,15);
  }
});

test('synthetic fleet: scheduled offer, notification, handoff, payment verification and privacy',async t=>{
  const {api,accounts,sql,codes,phones,app}=await setup(t,true,'9000000002');
  const {trialDrivers}=load('modules/auth/auth.service');
  assert.throws(()=>trialDrivers({...process.env,MOVEON_UAT_EXTRA_DRIVERS:'+91 9000000001'}));
  assert.throws(()=>trialDrivers({...process.env,MOVEON_UAT_EXTRA_DRIVERS:phones.passenger}));
  for(const [role,phone] of Object.entries(phones)){
    await api(null,'auth/otp/request',{phone});
    accounts[role]=await api(null,'auth/otp/verify',{phone,code:codes.get(phone)});
  }
  const call=(who,action,b={},expected=201)=>api(who,'instant',{role:who==='passenger'?'passenger':'driver',action,...b},expected);
  const from={lat:30.75,lng:76.76,name:'Gate 1'},to={...from,lat:30.77,name:'Gate 2'};
  await sql('UPDATE users SET flagged_duplicate=true WHERE id=$1',[accounts.extra0.userId]);
  await call('extra0','location',{position:to},403);
  await sql('UPDATE users SET flagged_duplicate=false WHERE id=$1',[accounts.extra0.userId]);
  await call('extra0','location',{position:to});
  await call('driver','location',{position:from});
  await api('driver','community/device',{token:'ExpoPushToken[test-driver]'});
  await call('passenger','schedule',{from,to,days:0,at:Date.now()+120000});
  await sql("UPDATE instant_trial SET state=jsonb_set(state,'{plans,0,at}',to_jsonb($1::bigint))",[Date.now()-1000]);
  process.env.MOVEON_UAT_EXPO_TOKEN='stub';
  let pushes=0,created=false,amount,reference,paid=0;
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    if(url==='https://exp.host/--/api/v2/push/send'){
      pushes++;
      assert.equal(JSON.parse(opts.body)[0].to,'ExpoPushToken[test-driver]');
      return Response.json({data:[{status:'ok'}]});
    }
    assert.ok(url.startsWith('https://sandbox.cashfree.com/pg/links'));
    if(opts.method==='POST'){
      const input=JSON.parse(opts.body);
      amount=input.link_amount;reference=input.link_id;created=true;
    }
    if(!created)return new Response('',{status:404});
    return Response.json({link_id:reference,link_currency:'INR',link_amount:amount,link_amount_paid:paid,
      link_status:paid?'PAID':'ACTIVE',link_url:'https://payments-test.cashfree.com/links/mock'});
  });
  const worker=app.get(load('trial-worker').TrialWorker);
  await worker.tick();
  await worker.tick();
  assert.equal(pushes,1);
  const {id,fare}= (await call('driver','status')).trip;
  assert.equal((await call('extra0','status')).trip,undefined);
  await call('driver','cancel',{id});
  await call('extra0','accept',{id});
  const pin=(await call('passenger','status')).trip.pin;
  await call('extra0','start',{id,pin});
  await call('extra0','checkout',{id},400);
  process.env.CASHFREE_SANDBOX_ID='stub';process.env.CASHFREE_SANDBOX_SECRET='stub';
  await call('extra0','checkout',{id});
  await call('extra0','finish',{id,paymentVerified:true},400);
  assert.ok((await call('passenger','pay',{id,amount:1})).link);
  assert.equal(amount,fare);
  await call('passenger','verify',{id,paid:true},400);
  paid=amount-1;
  await call('passenger','verify',{id},400);
  paid=amount;
  const done=await call('passenger','verify',{id});
  assert.equal(done.trip.phase,'completed');
  assert.equal(done.wallet,undefined);
  await call('passenger','verify',{id},400);
  await call('passenger','review',{id,stars:5,comment:'Test trip'});
  const driver=await call('extra0','status');
  assert.equal(driver.wallet.digital,fare*100);
  assert.equal(driver.wallet.due,0);
  assert.equal(driver.wallet.count,1);
  assert.equal(driver.reviews.length,1);
  assert.equal((await call('driver','status')).reviews,undefined);
  assert.equal((await call('driver','status')).wallet.count,0);
});

test('preview driver setup survives sign-in and isolates the same phone passenger',async t=>{
  const {api,accounts,phones,codes,sql,app}=await setup(t,true);
  const phone=phones.passenger;
  async function login(){
    await api(null,'auth/otp/request',{phone});
    accounts.passenger=await api(null,'auth/otp/verify',{phone,code:codes.get(phone)});
  }
  await login();
  const path='instant/driver-profile';
  const form={name:'Test driver',city:'Chandigarh',vehicle:'Cab',plate:'DEMO-01',model:'Sedan',colour:'Blue'};
  assert.equal((await api('passenger',path)).profile,null);
  await api('passenger',path,form,400);
  const save=()=>api('passenger',path,{...form,simulateDocuments:true});
  await save();
  await sql("UPDATE otp_codes SET created_at=now()-interval '5 minutes'");
  await login();
  assert.deepEqual((await api('passenger',path)).profile,form);
  const drive=(action,extra={})=>api('passenger','instant',{role:'driver',action,...extra});
  const position={lat:30.75,lng:76.76};
  await drive('location',{position,vehicle:'Cab'});
  await app.get(load('trial-worker').TrialWorker).tick();
  const {trip}=await api('passenger','instant',{role:'passenger',action:'request',from:{...position,name:'Gate'},to:{lat:30.72,lng:76.78,name:'Station'}});
  const id=trip.id;
  assert.equal((await drive('status')).trip.id,id);
  assert.equal((await drive('accept',{id})).trip.pin,undefined);
  await api('passenger',path,{...form,simulateDocuments:true},400);
  const rider=await api('passenger','instant',{role:'passenger',action:'status'});
  assert.equal(rider.wallet,undefined);
  await drive('start',{id,pin:rider.trip.pin});
  assert.equal((await drive('finish',{id})).wallet.gross,trip.fare*100);
});

test('open isolated preview: separate testers, parcels, matching, PIN, cancellation and non-payable QR',async t=>{
 const {api,accounts,codes,sql,app}=await setup(t,'open');
 for(const [i,role] of ['one','two','pilot','other'].entries()){
  const phone='+91922123456'+i;
  await api(null,'auth/otp/request',{phone:phone.slice(3)});
  assert.match(codes.get(phone),/^\d{6}$/);
  await api(null,'auth/otp/request',{phone},429);
  accounts[role]=await api(null,'auth/otp/verify',{phone,code:codes.get(phone)});
  await api(role,'profile',{fullName:'Test '+role,email:role+'@example.org'},200);
 }
 await api('one','bus/listings/invalid/seats',null,400);
 for(const cat of ['OFFICE_COMMUTE','BUS']){
   const results=await api('one','search?fromLat=28.61&fromLng=77.2&toLat=30.73&toLng=76.78&seats=1&category='+cat);
   assert.ok(Array.isArray(results));
   assert.ok(results.every(r=>r.category===cat));
 }
 const from={name:'Delhi',lat:28.61,lng:77.2},to={name:'Chandigarh',lat:30.73,lng:76.78};
 const call=(who,action,fields={},status=201)=>api(who,'dispatch',{action,role:['pilot','other'].includes(who)?'driver':'passenger',...fields},status);
 const approved=async(who,type)=>{
   const user=accounts[who].userId, plate='HR'+randomUUID().slice(0,8).toUpperCase();
   const role=type==='BIKE'?'BIKE_PUBLISHER':type==='CAR'?'CARPOOL_PUBLISHER':'TAXI_DRIVER';
   await sql("INSERT INTO user_roles(user_id,role,status) VALUES($1,$2,'VERIFIED') ON CONFLICT(user_id,role) DO UPDATE SET status='VERIFIED'",[user,role]);
   const {rows:[{id}]}=await sql("INSERT INTO vehicles(owner_id,registration_number,vehicle_type,seats,is_commercial,status,make,model,colour,body_style) VALUES($1,$2,$3,4,$4,'VERIFIED','Make','Model','Blue','Sedan') RETURNING id",[user,plate,type,role==='TAXI_DRIVER']);
   for(const kind of ['ID','LICENCE','DRIVER_PHOTO','RC','VEHICLE_PHOTO','INSURANCE','PERMIT']){
     await sql("INSERT INTO documents(user_id,vehicle_id,doc_type,storage_key,status,expires_on) VALUES($1,$2,$3,$4,'VERIFIED',CURRENT_DATE+30)",[user,['ID','LICENCE','DRIVER_PHOTO'].includes(kind)?null:id,kind,randomUUID()]);
   }
   return {id,plate};
 };
 const save=async(who,vehicle)=>api(who,'dispatch/profile',{city:'Delhi',plate:(await approved(who,vehicle==='Bike'?'BIKE':'MINI_TRUCK')).plate});
 await api('pilot','dispatch/profile',{plate:'DEMO-02',simulateDocuments:true},400);
 await api('two','dispatch/carpool',{},404);
 await call('pilot','location',{position:from},400);
 for(const d of ['pilot','other']){await save(d,'Bike');await call(d,'location',{position:from})}
 const request={kind:'ride',vehicle:'Bike',from,to};
 const {trip:{id}}=await call('one','request',request);
 await call('one','request',request,400);
 assert.equal((await call('two','status')).trip,null);
 const local={...request,kind:'local',pickupCity:'Delhi',dropCity:'Delhi',parcel:'Books 1 kg',to:{name:'Market',lat:28.66,lng:77.2}};
 const r=await call('two','request',local);
 assert.equal((await call('pilot','status')).offers.length,2);
 await call('two','cancel',{id},400);
 await call('two','cancel',{id:r.trip.id});
 const current=(await call('one','status')).trip.amount;
 await call('pilot','bid',{id,current,amount:current+1000});
 const bid=(await call('one','status')).trip.bid;
 assert.equal(bid.driver,undefined);
 await call('two','agree',{id,bidId:bid.id},400);
 await call('one','agree',{id,bidId:'stale'},400);
 assert.equal((await call('one','agree',{id,bidId:bid.id})).trip.amount,current+1000);
 assert.equal((await call('pilot','status')).trip.pin,undefined);
 await call('other','accept',{id},400);
 const {trip}=await call('one','status');
 assert.match(trip.pin,/^\d{4}$/);
 assert.equal(trip.position.lat,from.lat);
 await call('one','call',{id},403);
 const relay=load('common/relay');
 const supported=t.mock.method(relay,'relayEnabled',()=>true);
 const connect=t.mock.method(relay,'bridge',async ()=>({requested:true}));
 await call('two','call',{id},403);
 assert.deepEqual(await call('one','call',{id}),{requested:true});
 await call('pilot','call',{id},400);
 assert.equal(connect.mock.callCount(),1);
 supported.mock.restore();connect.mock.restore();
 for(const text of ['9','१२','９９','nine','੩','5 6','wa.me/foo'])await call('one','message',{id,text},400);
 await call('one','message',{id,text:'At the main gate'});
 assert.equal((await call('pilot','status')).trip.messages[0].text,'At the main gate');
 await call('two','message',{id,text:'Unrelated'},400);
 await call('pilot','start',{id,pin:trip.pin==='1000'?'1001':'1000'},400);
 await call('pilot','start',{id,pin:trip.pin});
 await call('one','cancel',{id},400);
 await call('pilot','finish',{id});
 assert.match((await call('one','qr',{id})).qr,/^data:image\/png/);
 await call('two','qr',{id},403);
 await call('pilot','settle',{id},400);
 await call('pilot','offline');
 assert.equal((await call('pilot','status')).online,false);
 for(const kind of ['local','intercity']){
  await save('pilot','Mini-truck');
  await call('pilot','location',{position:from});
  const r=await call('one','request',{...local,kind,dropCity:kind==='local'?'Delhi':'Chandigarh',vehicle:'Mini-truck',to:kind==='local'?local.to:to,at:Date.now()+60000});
  const id=r.trip.id;
  await call('pilot','accept',{id,current:r.trip.amount});
  const pin=(await call('one','status')).trip.pin;
  await call('pilot','start',{id,pin});
  await call('pilot','finish',{id});
 }
 assert.equal((await call('one','status')).history.length,3);
 const v=await approved('two','CAR');
 const options=await api('two','listings/options');
 const {listingId}=await api('two','listings',{category:'CAR_POOL',locationAllowed:true,cityId:options.cities[0].id,vehicleId:v.id,origin:from,dest:to,totalSeats:2,pricePerSeat:20000,departsAt:new Date(Date.now()+600000).toISOString()});
 assert.equal((await api('one','search?fromLat=28.61&fromLng=77.2&toLat=30.73&toLng=76.78'))[0].listingId,listingId);
 const book=()=>api('one','checkout/bookings',{listingId,seats:2,idempotencyKey:randomUUID()});
 const b=await book();
 await api('one','bookings/'+b.bookingId+'/cancel',{});
 const {bookingId}=await book();
 const {otp}=await api('one','trips/'+bookingId+'/otp');
 await api('two','trips/'+bookingId+'/verify-otp',{code:otp});
 await api('two','bookings/'+bookingId+'/complete',{});
 assert.equal((await api('one','my/bookings/'+bookingId)).bookingStatus,'COMPLETED');
 assert.match((await api('one','payments/'+bookingId+'/status',{})).qr,/^data:image/);
 await api('two','payments/'+bookingId+'/cash',{amount:40000},403);
 assert.equal((await sql("SELECT id FROM payments WHERE status='SUCCESS'")).rows.length,0);

 assert.equal((await api('one','money')).enabled,false);
 await api('one','money',{kind:'withdraw',amount:1000},403);
 await api('one','dispatch',{action:'call',role:'passenger',id},403);
 // Use only the disposable in-memory pool and a stub gateway. No credentials or real requests.
 const money=app.get(load('modules/wallet/money.controller').MoneyController);
 const gateway=load('modules/wallet/cashfree');
 const client=who=>({sub:accounts[who].userId,iat:Math.floor(Date.now()/1000)});
 t.mock.method(money,'live',async()=>true);
 t.mock.method(gateway,'cashfree',async(r,create)=>({state:create?'pending':'confirmed'}));
 const pay=(who,fields)=>money.request(client(who),fields);
 const check=async who=>pay(who,{kind:'check',id:(await money.view(client(who))).open.id});
 await assert.rejects(pay('two',{kind:'tip',trip:id,amount:2000}));
 await pay('one',{kind:'tip',trip:id,amount:2000,recipient:accounts.two.userId});
 await assert.rejects(pay('one',{kind:'tip',trip:id,amount:2000}));
 await check('one');
 assert.equal((await money.view(client('pilot'))).available,2000);
 assert.equal((await money.view(client('two'))).available,0);
 await assert.rejects(pay('one',{kind:'tip',trip:id,amount:2000}));
 await assert.rejects(pay('pilot',{kind:'withdraw',amount:2000}));
 await sql("INSERT INTO payout_beneficiaries(user_id,beneficiary_id,verified_at) VALUES($1,'local',now())",[accounts.pilot.userId]);
 await assert.rejects(pay('pilot',{kind:'withdraw',amount:3000}));
 await pay('pilot',{kind:'withdraw',amount:2000});
 await assert.rejects(pay('pilot',{kind:'withdraw',amount:2000}));
 await check('pilot');
 assert.equal((await money.view(client('pilot'))).available,0);
 await pay('one',{kind:'deposit',amount:2500});
 const old=(await money.view(client('one'))).open.id;
 await check('one');
 await assert.rejects(pay('one',{kind:'check',id:old}));
 assert.equal((await money.view(client('one'))).balance,2500);
});
test('Cashfree requires matching verified amounts and beneficiary',()=>{
 const {validateResponse}=load('modules/wallet/cashfree');
 const r={kind:'withdraw',amount:1000,id:'abc',beneficiary:'verified'};
 const p={transfer_id:'moabc',transfer_currency:'INR',transfer_amount:10,status:'SUCCESS',beneficiary_details:{beneficiary_id:'verified'}};
 assert.equal(validateResponse(r,p).state,'pending');
 assert.throws(()=>validateResponse(r,{...p,transfer_amount:20}));
 assert.throws(()=>validateResponse(r,{...p,beneficiary_details:{beneficiary_id:'wrong'}}));
 assert.equal(validateResponse(r,{...p,transfer_utr:'ref'}).state,'confirmed');
 const link={link_id:'moabc',link_currency:'INR',link_amount:10,link_amount_paid:1,link_status:'PAID'};
 assert.equal(validateResponse({...r,kind:'deposit'},link).state,'pending');
 assert.equal(validateResponse({...r,kind:'deposit'},{...link,link_amount_paid:10}).state,'confirmed');
});
test('instant fare increases reject stale prices and expired bids',()=>{
 const {dispatch}=load('dispatch.controller');
 const s={trips:[],locations:{},profiles:{d:{vehicle:'Cab'}}};
 const from={name:'Start',lat:28,lng:77},to={name:'End',lat:28.1,lng:77};
 const run=(who,now,action,extra={})=>dispatch(s,who,{role:who==='d'?'driver':'passenger',action,...extra},now);
 const {id,amount}=run('p',100,'request',{from,to,kind:'ride',vehicle:'Cab'}).trip;
 const more={id,current:amount,amount:amount+1000};
 assert.throws(()=>run('p',500,'raise',more));
 run('d',2000,'location',{position:from});
 run('d',3000,'bid',more);
 const bidId=run('p',4000,'status').trip.bid.id;
 assert.throws(()=>run('p',64000,'agree',{id,bidId}));
 run('p',65000,'raise',more);
 assert.throws(()=>run('d',66000,'accept',{id,current:amount}));
 assert.equal(run('d',67000,'accept',{id,current:more.amount}).trip.amount,more.amount);
});
