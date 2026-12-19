-- Auth hardening: remember which IP asked for a code (per-IP limit against SMS abuse / OTP pumping)
ALTER TABLE otp_codes ADD COLUMN ip TEXT;
CREATE INDEX idx_otp_ip ON otp_codes (ip, created_at DESC) WHERE ip IS NOT NULL;
