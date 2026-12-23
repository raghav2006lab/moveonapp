const test = require('node:test');
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');

const {verifyReceipt}=require('../dist/apps/api/src/modules/checkout/payment.gateway');
test('only signed INR success for the configured merchant is accepted',()=>{
const key='x'.repeat(40);
process.env.PAYMENT_WEBHOOK_SECRET=key;
process.env.UPI_MERCHANT_VPA='test@bank';
const verify=(overrides={},secret=key)=>{
const raw=Buffer.from(JSON.stringify({amount:10000,transaction:'12345678',ref:'b'.repeat(32),currency:'INR',status:'SUCCESS',vpa:'test@bank',...overrides}));
return verifyReceipt(raw,createHmac('sha256',secret).update(raw).digest('hex'));
};
assert.equal(verify().amount,10000);
assert.throws(()=>verify({},'bad'));
for(const fields of [{currency:'USD'},{status:'PENDING'},{vpa:'other@bank'},{amount:0}])assert.throws(()=>verify(fields));
});
test('SMS failures are never reported as sent', async t => {
  const { Fast2SmsSender } = require('../dist/apps/api/src/modules/outbox/fast2sms');
  Object.assign(process.env,{FAST2SMS_API_KEY:'fake',FAST2SMS_SENDER_ID:'MOVETR',FAST2SMS_SOS_MESSAGE_ID:'40002',TWOFACTOR_API_KEY:'fixture',TWOFACTOR_OTP_TEMPLATE:''});
  const send=t.mock.method(global,'fetch',async () => new Response(null,{status:429}));
  const sender=new Fast2SmsSender();
  assert.equal(await sender.send('+919876543210','Test triggered an SOS on MoveOn. Please contact them now.'),'RETRY');
  assert.equal(await sender.send('+919876543210','Unapproved text'),'FAILED');
  send.mock.mockImplementation(async()=>Response.json({Status:'Error',Details:'fixture'}));
  await assert.rejects(new (require('../dist/apps/api/src/modules/auth/twofactor').TwoFactorOtp)().send('+919876543210','012345'),/unavailable/);
  assert.equal(send.mock.callCount(),2);
});

test('route and ETA share a request and convert coordinates', async t => {
  const { MapboxRoutingProvider } = require('../dist/apps/api/src/modules/tracking/routing.provider');
  const mock = t.mock.method(global,'fetch',async () => Response.json({routes:[{distance:100,duration:90,geometry:{coordinates:[[76,30],[77,31]]}}]}));
  const maps = new MapboxRoutingProvider();
  const a={lat:30,lng:76}, b={lat:31,lng:77};
  const [eta,route] = await Promise.all([maps.eta(a,b),maps.route(a,b)]);
  assert.equal(mock.mock.callCount(),1);
  assert.deepEqual(route,[a,b]);
  assert.equal(eta.durationSeconds,90);
});

test('private S3 upload policy limits file size, encryption and key', async () => {
  Object.assign(process.env,{AWS_REGION:'ap-south-1',AWS_ACCESS_KEY_ID:'test',AWS_SECRET_ACCESS_KEY:'test',S3_BUCKET:'test-private-docs'});
  const {S3Storage} = require('../dist/apps/api/src/modules/verification/s3.provider');
  const storage = new S3Storage();
  const {fields} = await storage.presignUpload({key:'docs/test/file',contentType:'image/png',maxBytes:8000000});
  const policy = JSON.parse(Buffer.from(fields.Policy,'base64').toString());
  assert.ok(policy.conditions.some(c => JSON.stringify(c)==='["content-length-range",1,8000000]'));
  assert.equal(fields.key,'docs/test/file');
  assert.equal(fields['x-amz-server-side-encryption'],'AES256');
});

test('production checks flag test mode and missing worker without printing credentials', () => {
  const {missingConfiguration} = require('../dist/apps/api/src/readiness');
  const issues = missingConfiguration({ JWT_SECRET: 'fixture' });
  assert.ok(issues.includes('UPI_MERCHANT_VPA'));
  assert.ok(issues.includes('OUTBOX_WORKER'));
  assert.ok(issues.includes('JWT_SECRET'));
  assert.ok(!JSON.stringify(issues).includes('fixture'));
});

test('readiness fails when migrations are missing and succeeds when present', async () => {
  const {HealthController} = require('../dist/apps/api/src/health.controller');
  const health = new HealthController({query:async()=>({rowCount:0})});
  await assert.rejects(health.ready(), /migrations pending/);
  assert.deepEqual(await new HealthController({query:async()=>({rowCount:1})}).ready(),{status:'ready'});
});

test('restricted provider checks use a sample route and read back the uploaded marker', async t => {
  const {checkProviders} = require('../dist/apps/api/src/provider-check');
  const env={MAPBOX_TOKEN:'example',AWS_REGION:'test',S3_BUCKET:'test',AWS_ACCESS_KEY_ID:'example',AWS_SECRET_ACCESS_KEY:'example'};
  const maps={eta:async()=>({distanceMeters:200,durationSeconds:60}),route:async()=>[{},{}]};
  const storage={presignUpload:async()=>({uploadUrl:'upload',fields:{key:'docs/_moveon-check/connection.txt'}}),presignDownload:async()=>'read'};
  let marker;
  const request=t.mock.method(global,'fetch',async(url,opts)=>{
    if(url==='upload'){
      marker=await opts.body.get('file').text();
      return new Response(null,{status:204});
    }
    return new Response(marker);
  });
  assert.equal(await checkProviders(maps,storage,{}),'MoveOn checks | Mapbox=MISSING | S3=MISSING');
  assert.equal(request.mock.callCount(),0);
  assert.equal(await checkProviders(maps,storage,env),'MoveOn checks | Mapbox=OK | S3=OK');
  assert.equal(marker,'MoveOn storage check');
  request.mock.mockImplementation(async()=>new Response(null,{status:403}));
  maps.eta=async()=>{throw Error('secret token')};
  assert.equal(await checkProviders(maps,storage,env),'MoveOn checks | Mapbox=FAILED | S3=FAILED');
});

test('search preview rejects stale tokens and requires explicit opt-in', async t => {
  const { SearchService } = require('../dist/apps/api/src/modules/listings/search.service');
  const prev = process.env;
  t.after(() => { process.env = prev; });
  process.env = {...prev, MOVEON_HEALTH_ONLY:'true', MOVEON_OTP_TEST_PHONE:'9876543210', MOVEON_SEARCH_PREVIEW:'false'};
  let calls = 0;
  const service = new SearchService({query:async (_, args) => {
    calls++;
    assert.deepEqual(args,['old-user','+919876543210']);
    return {rowCount:0};
  }});
  await assert.rejects(service.search('old-user',{}), /preview restricted/);
  assert.equal(calls,0);
  process.env.MOVEON_SEARCH_PREVIEW='true';
  await assert.rejects(service.search('old-user',{}), /preview restricted/);
  assert.equal(calls,1);
});
