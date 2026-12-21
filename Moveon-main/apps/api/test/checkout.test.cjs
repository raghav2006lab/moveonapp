const test = require('node:test');
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
const { RazorpayGateway } = require('../dist/apps/api/src/modules/checkout/payment.gateway');
const { PaymentsController } = require('../dist/apps/api/src/modules/checkout/payments.controller');

process.env.RAZORPAY_LIVE = 'false';
process.env.RAZORPAY_KEY_ID = 'rzp_test_example';
process.env.RAZORPAY_KEY_SECRET = 'fake';
process.env.PAYMENT_WEBHOOK_SECRET = 'fixture';
const order = { amount: 20000, paymentId: 'row', bookingId: 'booking' };

test('order uses paise and the payment row as its receipt', async t => {
  t.mock.method(global, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.razorpay.com/v1/orders');
    const body = JSON.parse(options.body);
    assert.equal(body.receipt, 'row');
    assert.equal(body.amount, 20000);
    assert.equal(body.currency, 'INR');
    return Response.json({ ...body, id: 'order_123' });
  });
  assert.deepEqual(await new RazorpayGateway().createOrder(order), { orderId: 'order_123' });
});

test('rejects mismatched order amounts', async t => {
  t.mock.method(global, 'fetch', async () => Response.json({ id: 'order_123', amount: 1, currency: 'INR' }));
  await assert.rejects(new RazorpayGateway().createOrder(order), /Invalid gateway order/);
});

function capture(amount, valid = true) {
  const entity = { id: 'pay_123', order_id: 'order_123', status: 'captured', amount, currency: 'INR' };
  const rawBody = Buffer.from(JSON.stringify({ event: 'payment.captured', payload: { payment: { entity } } }));
  const signature = createHmac('sha256', 'fixture').update(rawBody).digest('hex');
  return { rawBody, headers: { 'x-razorpay-signature': valid ? signature : 'invalid' } };
}

test('only a signed capture for the stored amount confirms payment', async () => {
  const calls = [];
  const pool = { query: async (_, args) => {
    assert.deepEqual(args, ['order_123']);
    return { rows: [{ id: 'row', booking_id: 'booking', amount: 20000 }] };
  }};
  const controller = new PaymentsController(pool, { markPaymentSuccess: (...args) => calls.push(args) }, {});
  await assert.rejects(controller.webhook(capture(20000, false)), /Bad signature/);
  await assert.rejects(controller.webhook(capture(1)), /Amount mismatch/);
  assert.deepEqual(calls, []);
  await controller.webhook(capture(20000));
  assert.deepEqual(calls, [['booking', 'row', 'pay_123']]);
});

test('refund retries reuse the refund row ID and signed confirmations require a matching record', async t => {
  const { RazorpayRefunds } = require('../dist/apps/api/src/modules/refunds/razorpay');
  const entity = {id:'rfnd_123', payment_id:'pay_123', status:'processed', currency:'INR',amount:20000};
  const refundId = 'refund-row-123';
  const fetchMock = t.mock.method(global,'fetch',async (_,options) => {
    assert.equal(options.headers['X-Refund-Idempotency'],refundId);
    return Response.json(entity);
  });
  for (let i=0;i<2;i++) await new RazorpayRefunds().refund({refundId,amount:20000,gatewayPaymentId:'pay_123'});
  assert.equal(fetchMock.mock.callCount(),2);
  const calls = [];
  const pool = {query:async (_,params) => ({rows:params[2]===20000 ? [{payment_id:'row'}] : []})};
  const controller = new PaymentsController(pool,{}, {markRefunded:id => calls.push(id)});
  const callback = amount => {
    const rawBody = Buffer.from(JSON.stringify({event:'refund.processed',payload:{refund:{entity:{...entity,amount}}}}));
    return {rawBody,headers:{'x-razorpay-signature':createHmac('sha256','fixture').update(rawBody).digest('hex')}};
  };
  await assert.rejects(controller.webhook(callback(100)),/reconciliation/);
  await controller.webhook(callback(20000));
  assert.deepEqual(calls,['row']);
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
  const issues = missingConfiguration({ RAZORPAY_KEY_ID: 'rzp_test_example', JWT_SECRET: 'fixture' });
  assert.ok(issues.includes('RAZORPAY_KEY_ID'));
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
