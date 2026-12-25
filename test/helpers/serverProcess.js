// Runs the test server on its own, so an error that would kill the real
// server isn't swallowed by the test runner.
const { startTestServer } = require('./server');

startTestServer().then(({ url }) => process.send(url));
