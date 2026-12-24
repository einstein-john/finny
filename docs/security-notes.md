# Security notes (src/security)

Status: implemented and unit-tested against fakes; NOT yet verified on a real device.

## Threat model summary
Assets: transaction/budget data (SQLCipher DB), receipt images, DB key, PIN.
Attacker-controlled inputs: the PIN string typed on the lock screen; anything in device storage if the
device is rooted/jailbroken or backed up; the system clock; app kill/restart timing.
Trust boundaries: JS app code -> OS secure store (Keychain / Android Keystore via expo-secure-store);
app -> SQLCipher DB file; app -> biometric prompt (OS decides, we only get a boolean).
Out of scope: malware with root, compromised OS, shoulder-surfing, a user with the unlocked device.

## What is protected
- DB at rest: SQLCipher; the 256-bit key (64 hex) is random, held only in the secure store
  (WHEN_UNLOCKED_THIS_DEVICE_ONLY: not backed up, not migrated).
- PIN: never stored. Stored value is scrypt(N=16384, r=8, p=1) with a random 16-byte salt per set;
  params and version are stored with the record so they can be upgraded. Constant-time compare.
- Brute force: 5 free attempts, then PROPOSED delays 30s, 1m, 5m, 15m, 15m cap. Counter and lockout-until are
  persisted; the attempt is counted before the hash is evaluated, so killing the app cannot refund it.
  Verifications are serialised. During lockout the PIN is not evaluated.
- Fail closed: unusable PIN record or missing/corrupt counter => locked_out (never success, never
  no_pin_set, since "set a new PIN" would be a bypass). Recovery is resetPinAfterBiometric.
- Clock rollback cannot shorten a lockout (absolute lockout-until, max() on escalation). Remaining time is
  capped at 15 min so a wrong clock cannot brick the app.

## What is NOT protected
- The lock screen alone encrypts nothing; confidentiality comes from SQLCipher + the secure-store key.
- A 6-digit PIN has 1M values. If an attacker can read secure-store contents offline (rooted device), scrypt
  only slows them (minutes), it does not stop them. The real barrier is the hardware-backed store plus the
  lockout counter, which an attacker with storage write access can reset.
- Moving the clock FORWARD shortens a lockout (no monotonic trusted clock in JS). Accepted limitation.
- DB key is not derived from the PIN, so the PIN gates the UI, not decryption. Deriving it is a future option.
- Receipt images are covered by ADR-013, not by this module.
- Screenshots / app-switcher snapshots are not handled here.

## Known limitations
- scrypt runs in pure JS (@noble/hashes scryptAsync, 16 MiB). ~50ms in Node 22; estimated 0.3-0.8s on a mid
  phone, UNMEASURED. Tune N if too slow (stored params allow rehash on next successful login; not yet built).
- Rejected weak PINs (all same digit, straight ascending/descending) is our rule; the design is silent on it.
- Jest cannot load ESM @noble/hashes (jest.config.js is outside this module); pinService tests mock scrypt with
  node:crypto scrypt (checked byte-identical to noble for one vector). Fix by adding noble to
  transformIgnorePatterns, then drop the mock.
- Lock grace period lives in memory only; a process kill while backgrounded starts locked (fail closed).

## Needs real-device verification
- SQLCipher key API: how the 64-hex key is passed (PRAGMA key = "x'...'" raw-key form vs passphrase).
- iOS Keychain items survive app uninstall; use hasKey() plus a non-keychain install marker (build-plan D9).
- Android: Keystore behaviour after OS backup/restore and after changing screen lock.
- Biometric: behaviour when enrolment changes or is removed; disableDeviceFallback semantics per OS;
  authenticate() returns false on any error or when not enrolled.
- scrypt wall time and memory on low-end Android (Hermes).

## Known gaps from the independent review (not fixed, need a device or a product decision)
- **PIN lockout uses the device clock.** Moving the clock forward skips the delay (the failure count still rises). A real fix needs a monotonic source (time since boot) or a hard cap that forces biometrics or erase after N failures. Needs a product decision.
- **Balances can appear in the app switcher and screenshots.** No FLAG_SECURE or snapshot cover yet. Needs a native module (e.g. expo-screen-capture) and device testing.
- **Server:** no account/data deletion endpoint, sign-out does not revoke the server session, tombstones are never purged (see `docs/server.md`).
- **Fixed after the review:** Forgot-PIN now honours the biometrics setting; model ids and prompt names are sanitised; sync, server and backup findings are tracked in `docs/server.md` and the commit history.

## Receipt OCR (`modules/finny-ocr`)
- Images and recognised text are processed on the device. The module accepts only local `file:` (iOS) or
  `file:`/`content:` (Android) URIs.
- Android uses ML Kit, which sends Google performance and usage metrics (device and app information, latency),
  not the input. ML Kit's terms require telling users; do this in the privacy notice and the Play data safety form
  before release. See https://developers.google.com/ml-kit/android-data-disclosure.
