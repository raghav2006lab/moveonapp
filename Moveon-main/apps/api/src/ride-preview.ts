import { createHmac } from 'crypto';
import { Pool } from 'pg';
import { normalizePhone, trialDrivers } from './modules/auth/auth.service';
import { withTransaction } from './db/tx';

// Called before Nest constructs any providers. No default database or production tokens in UAT.
export function configureRidePreview(env: NodeJS.ProcessEnv) {
  const passenger = normalizePhone(env.MOVEON_OTP_TEST_PHONE);
  const driver = normalizePhone(env.MOVEON_UAT_DRIVER_PHONE);
  if (
    env.MOVEON_HEALTH_ONLY !== 'true' ||
    env.MOVEON_SEARCH_PREVIEW !== 'true' ||
    !env.TWOFACTOR_API_KEY?.trim() ||
    !driver ||
    !passenger ||
    driver === passenger ||
    ![driver, passenger].every((p) => /^\+91[6-9]\d{9}$/.test(p)) ||
    !env.JWT_SECRET ||
    env.JWT_SECRET.trim().length < 32 ||
    !env.DATABASE_URL
  )
    throw new Error(
      'Ride preview requires restricted search, two distinct Indian test phones, OTP, database and JWT settings',
    );
  const drivers=trialDrivers(env);
  const db = new URL(env.DATABASE_URL);
  if (
    !['postgresql:', 'postgres:'].includes(db.protocol) ||
    db.pathname !== '/neondb' ||
    db.searchParams.has('database') ||
    db.searchParams.has('dbname')
  )
    throw new Error('Ride preview requires the original Neon neondb connection');
  db.pathname = '/moveon_uat';
  env.DATABASE_URL = db.toString();
  const derive = (scope: string) =>
    createHmac('sha256', env.JWT_SECRET!)
      .update(JSON.stringify([scope, passenger, ...drivers]))
      .digest('hex');
  env.TRIP_OTP_SECRET = derive('uat-trip');
  env.JWT_SECRET = derive('uat-login');
  delete env.UPI_MERCHANT_VPA;
  delete env.PAYMENT_WEBHOOK_SECRET;
  delete env.EXPO_ACCESS_TOKEN;
  env.OUTBOX_WORKER = 'off';
  return { passenger, driver, ...Object.fromEntries(drivers.slice(1).map((n,i)=>[`extra${i}`,n])) };
}

export async function seedRidePreview(pool: Pool, phones: { passenger: string; driver: string }) {
  await withTransaction(pool, async (c) => {
    const check = await c.query(
      "SELECT current_database() AS db, EXISTS(SELECT FROM schema_migrations WHERE name='015_dropoff.sql') AS ready",
    );
    if (check.rows[0]?.db !== 'moveon_uat' || !check.rows[0].ready)
      throw new Error('Refusing to seed outside migrated moveon_uat');
    await c.query('SELECT pg_advisory_xact_lock(529841)');
    const existing = await c.query("SELECT phone, is_demo AND EXISTS(SELECT 1 FROM documents d WHERE d.user_id=users.id AND d.storage_key='uat/fleet/'||users.id::text) AS extra FROM users");
    const prior = await c.query(
      "SELECT phone FROM users JOIN vehicles ON users.id=vehicles.owner_id WHERE registration_number='UAT-CAR'",
    );
    if (prior.rows.length && prior.rows[0].phone !== phones.driver) throw new Error('Use the original UAT driver');
    if (existing.rows.some((row) => ![phones.driver,phones.passenger].includes(row.phone) && !row.extra))
      throw new Error('Use the original UAT tester pair');
    for(const [key,phone] of Object.entries(phones)){
      if(!key.startsWith('extra')) continue;
      const {rows}=await c.query("INSERT INTO users(phone,full_name,is_demo) VALUES($1,$2,true) ON CONFLICT(phone) DO UPDATE SET phone=EXCLUDED.phone WHERE users.is_demo RETURNING id",[phone,'Test fleet '+key]);
      if(!rows.length)throw Error('Refusing to convert a real account');
      const id=rows[0].id;
      await c.query("INSERT INTO vehicles(owner_id,vehicle_type,registration_number,seats,status) VALUES($1,'CAR',$2,4,'VERIFIED') ON CONFLICT DO NOTHING",[id,'UAT-'+id.slice(0,8)]);
      await c.query(`INSERT INTO documents(user_id,doc_type,storage_key,status,expires_on)
        SELECT $1,'LICENCE',$2,'VERIFIED',CURRENT_DATE+365
        WHERE NOT EXISTS(SELECT 1 FROM documents WHERE user_id=$1 AND doc_type='LICENCE')`,[id,'uat/fleet/'+id]);
    }
    const driver = (
      await c.query(
        "INSERT INTO users(phone,full_name,is_demo) VALUES($1,'Test driver',true) ON CONFLICT(phone) DO UPDATE SET is_demo=true RETURNING id",
        [phones.driver],
      )
    ).rows[0].id;
    await c.query(
      "INSERT INTO users(phone,full_name,is_demo) VALUES($1,'Test passenger',true) ON CONFLICT(phone) DO NOTHING",
      [phones.passenger],
    );
    await c.query(
      "INSERT INTO user_roles(user_id,role,status) VALUES($1,'CARPOOL_PUBLISHER','VERIFIED') ON CONFLICT DO NOTHING",
      [driver],
    );
    await c.query(
      "INSERT INTO vehicles(owner_id,vehicle_type,registration_number,seats,status) VALUES($1,'CAR','UAT-CAR',4,'VERIFIED') ON CONFLICT DO NOTHING",
      [driver],
    );
    // Synthetic only, inside the database and test-pair checks above.
    await c.query(`INSERT INTO documents(user_id,doc_type,storage_key,status,expires_on)
      SELECT $1,'LICENCE','uat/simulated-licence','VERIFIED',CURRENT_DATE+365
      WHERE NOT EXISTS (SELECT 1 FROM documents WHERE user_id=$1 AND doc_type='LICENCE')`,[driver]);
    for (const [name, state] of [
      ['Delhi', 'Delhi'],
      ['Chandigarh', 'Chandigarh'],
      ['Sirsa', 'Haryana'],
    ]) {
      await c.query(
        'INSERT INTO cities(name,state,active) SELECT $1,$2,true WHERE NOT EXISTS(SELECT 1 FROM cities WHERE name=$1)',
        [name, state],
      );
      await c.query(
        "INSERT INTO city_categories(city_id,category,enabled) SELECT id,'CAR_POOL',true FROM cities WHERE name=$1 ON CONFLICT DO NOTHING",
        [name],
      );
    }
  });
}
