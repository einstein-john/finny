-- Per-address cap on emailed sign-in codes (src/otpLimit.ts). email_key is an HMAC, never the address.
create table otp_send_limit (email_key text primary key, window_start integer not null, count integer not null);
