// Offers and answers of one connection. Either side may make an offer, to
// start or stop a screen share, so two offers can cross on the way. One side
// insists: it ignores the offer that crossed its own. The other gives way: it
// answers, then makes its offer again. Both apps know which one they are.

// An offer without an answer for this long never arrived, so it can't keep
// the other side's offers waiting.
const LOST_AFTER_MS = 5000;

/** @param insists whether this side keeps its offer when two cross
 * @param toDescription builds what `pc` takes from what came over the network
 * @param sendOffer,sendAnswer deliver a description to the other side */
function createNegotiation(pc, { insists, toDescription, sendOffer, sendAnswer }) {
  let line = Promise.resolve();
  let offeredAt = 0; // 0 when no offer of ours waits for an answer
  let early = []; // candidates that came before the first description

  // One step at a time, in the order things happened.
  function inTurn(step) {
    const done = line.then(step);
    line = done.catch(() => {});
    return done;
  }

  const add = (candidate) => pc.addIceCandidate(candidate).catch(() => {});

  async function takeDescription(sdp) {
    await pc.setRemoteDescription(toDescription(sdp));
    for (const candidate of early.splice(0)) await add(candidate);
  }

  function offer() {
    let sent; // waiting for the server here would hold everything else
    return inTurn(async () => {
      await pc.setLocalDescription(await pc.createOffer());
      offeredAt = Date.now();
      sent = sendOffer(pc.localDescription);
    }).then(() => sent);
  }

  return {
    offer,
    /** Runs a step once what came before it was dealt with. */
    afterwards: (step) => inTurn(async () => step()),

    receiveOffer: (sdp) => inTurn(async () => {
      const crossed = offeredAt > 0;
      if (crossed && insists() && Date.now() - offeredAt < LOST_AFTER_MS) return;
      offeredAt = 0;
      await takeDescription(sdp); // undoes an offer of ours
      await pc.setLocalDescription(await pc.createAnswer());
      sendAnswer(pc.localDescription).catch(() => {});
      if (crossed) offer().catch(() => {});
    }),

    receiveAnswer: (sdp) => inTurn(async () => {
      if (!offeredAt) return; // answers an offer already replaced
      await takeDescription(sdp);
      offeredAt = 0;
    }),

    addCandidate: (candidate) => inTurn(async () => {
      if (pc.remoteDescription) await add(candidate);
      else early.push(candidate);
    }),
  };
}

export { createNegotiation };
