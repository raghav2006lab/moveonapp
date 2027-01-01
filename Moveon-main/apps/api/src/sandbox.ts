// Activated only after configureRidePreview has rewritten the database URL.
export let sandbox = false;
export function enableSandbox() {
  if (
    new URL(process.env.DATABASE_URL!).pathname !== '/moveon_uat' ||
    process.env.MOVEON_HEALTH_ONLY !== 'true'
  )
    throw Error('Expected isolated test database');
  sandbox = true;
}
export async function sandboxQR(id: string, paise: number) {
  return require('qrcode').toDataURL(
    JSON.stringify({
      app: 'MoveOn',
      mode: 'TEST_ONLY',
      reference: id,
      amountPaise: paise,
      currency: 'INR',
      payable: false,
    }),
    { width: 460, margin: 4 },
  );
}
