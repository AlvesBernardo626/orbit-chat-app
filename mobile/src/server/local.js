// Test builds only (ORBIT_SERVER=local): the server on the computer, reached
// through `adb reverse tcp:4732 tcp:4732`. See npm run server:test.
export const SERVER_URL = 'http://localhost:4732';
/** Served by test/e2e/phoneUpdate.js. */
export const RELEASES_URL = 'http://localhost:4733';
