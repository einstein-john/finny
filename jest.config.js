/** Unit tests cover pure TS only (src/domain, db, services, chat, receipts, security, core). No React Native runtime. */
const tsOptions = { module: 'commonjs', target: 'es2020', strict: true, esModuleInterop: true, skipLibCheck: true, allowJs: true };
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/src', '<rootDir>/server/src'],
  testMatch: ['**/*.test.ts'],
  // @noble/hashes, @noble/ciphers and uuid ship ESM only; transform them so tests exercise the real libraries.
  transform: { '^.+\\.(t|j)s$': ['ts-jest', { tsconfig: tsOptions }] },
  transformIgnorePatterns: ['/node_modules/(?!(@noble/hashes|@noble/ciphers|uuid)/)'],
};
