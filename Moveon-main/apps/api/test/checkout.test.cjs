const test = require('node:test');
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
const { RazorpayTestGateway } = require('../dist/apps/api/src/modules/checkout/payment.gateway');
const { PaymentsController } = require('../dist/apps/api/src/modules/checkout/payments.controller');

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
  assert.deepEqual(await new RazorpayTestGateway().createOrder(order), { orderId: 'order_123' });
});

test('rejects mismatched order amounts', async t => {
  t.mock.method(global, 'fetch', async () => Response.json({ id: 'order_123', amount: 1, currency: 'INR' }));
  await assert.rejects(new RazorpayTestGateway().createOrder(order), /Invalid gateway order/);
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
