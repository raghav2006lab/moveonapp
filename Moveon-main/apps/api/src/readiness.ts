export function missingConfiguration(env: NodeJS.ProcessEnv) {
  const required = ['DATABASE_URL','JWT_SECRET','TRIP_OTP_SECRET','RAZORPAY_KEY_ID','RAZORPAY_KEY_SECRET',
    'PAYMENT_WEBHOOK_SECRET','FAST2SMS_API_KEY','FAST2SMS_SENDER_ID','FAST2SMS_OTP_MESSAGE_ID',
    'FAST2SMS_SOS_MESSAGE_ID','FAST2SMS_SOS_LOCATION_MESSAGE_ID',
    'MAPBOX_TOKEN','AWS_REGION','S3_BUCKET','PUBLIC_BASE_URL','ADMIN_ORIGIN'];
  const invalid = new Set(required.filter(k => !env[k]?.trim()));
  for (const k of ['JWT_SECRET','TRIP_OTP_SECRET']) {
    if ((env[k]?.trim().length ?? 0) < 32) invalid.add(k);
  }
  if (env.JWT_SECRET === env.TRIP_OTP_SECRET) invalid.add('TRIP_OTP_SECRET');
  if (env.RAZORPAY_LIVE !== 'true') invalid.add('RAZORPAY_LIVE');
  if (!env.RAZORPAY_KEY_ID?.startsWith('rzp_live_')) invalid.add('RAZORPAY_KEY_ID');
  if (env.OUTBOX_WORKER !== 'on') invalid.add('OUTBOX_WORKER');
  for (const key of ['ADMIN_ORIGIN','PUBLIC_BASE_URL']) {
    try {
      const url = new URL(env[key]!);
      if (url.protocol !== 'https:' || url.origin !== env[key]) invalid.add(key);
    } catch { invalid.add(key); }
  }
  return [...invalid];
}

if (require.main === module) {
  const missing = missingConfiguration(process.env);
  if (missing.length) {
    console.error('Missing or invalid production settings:',missing.join(', '));
    process.exitCode = 1;
  } else console.log('Production settings present. Provider connectivity has not been checked.');
}
