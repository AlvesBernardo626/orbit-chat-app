// For what must arrive sooner or later even if the server stumbles.
const PAUSES_MS = [2000, 5000, 15000, 30000];

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Runs until it works, while `wanted()`. A lost connection ends it: whoever
 * reconnects asks for everything again. */
async function untilDone(run, { wanted, wait = pause }) {
  for (let failures = 0; ; failures += 1) {
    try {
      return await run();
    } catch (err) {
      if (err.message === 'disconnected' || !wanted()) throw err;
      await wait(PAUSES_MS[Math.min(failures, PAUSES_MS.length - 1)]);
      if (!wanted()) throw err;
    }
  }
}

export { untilDone };
