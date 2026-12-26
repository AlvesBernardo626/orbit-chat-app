// What to tell phones that are not connected, and who gets it. An alert
// passes through Google: it says who and where, never what was written.
const crypto = require('crypto');

const CALL_TTL_S = 45; // as long as callers wait
const MESSAGE_TTL_S = 24 * 60 * 60;

/** @param awake answers whether someone has the app open on any device
 * @param awakeDevice the same, about one device */
function createAlerts({ push, db, awake, awakeDevice }) {
  /** Phones ringing: "userId kind id" -> { ticket, over, sent: Promise<targets> } */
  const rings = new Map();
  /** ticket -> { userId, kind, id }. Whoever has one may decline that call
   * and nothing else, so a phone can do it without opening the app. */
  const tickets = new Map();
  const ringKey = ({ userId, kind, id }) => [userId, kind, id].join(' ');

  function forgetRing(call) {
    const ring = rings.get(ringKey(call));
    if (!ring) return null;
    clearTimeout(ring.timer);
    rings.delete(ringKey(call));
    tickets.delete(ring.ticket);
    ring.over = true;
    return ring;
  }
  async function send(targets, data, options) {
    if (!targets.length) return [];
    const { delivered, gone } = await push.send(targets.map((t) => t.pushId), data, options);
    if (gone.length) await db.forgetPushIds(gone);
    return targets.filter((t) => delivered.includes(t.pushId));
  }

  async function message(user, about) {
    if (!user || user.status === 'dnd' || awake(user.id)) return;
    await send(await db.pushIds(user.id), { type: 'message', ...about }, { ttlSeconds: MESSAGE_TTL_S });
  }

  /** The message was already delivered: nobody waits for this, or fails with it. */
  function quietly(work) {
    if (!push.enabled) return;
    work().catch((err) => console.error('[orbit] Aviso não enviado:', err.message));
  }

  return {
    /** Rings the phones where this person does not have the app open.
     * Answers whether any could be reached. */
    async ring({ userId, kind, id, title, text }) {
      if (!push.enabled) return false;
      const call = { userId, kind, id };
      forgetRing(call);
      const ring = { ticket: crypto.randomBytes(32).toString('hex'), over: false };
      ring.timer = setTimeout(() => forgetRing(call), CALL_TTL_S * 1000);
      ring.timer.unref?.();
      ring.sent = (async () => {
        const targets = (await db.pushIds(userId)).filter((t) => !awakeDevice(t.device));
        if (ring.over) return [];
        return send(targets, { type: 'call', kind, id, title, text, ticket: ring.ticket }, { ttlSeconds: CALL_TTL_S });
      })().catch((err) => {
        console.error('[orbit] Aviso não enviado:', err.message);
        return [];
      });
      rings.set(ringKey(call), ring);
      tickets.set(ring.ticket, call);
      return (await ring.sent).length > 0;
    },

    /** @param device the one that took the call, which already knows */
    ringOver({ userId, kind, id, device }) {
      const ring = forgetRing({ userId, kind, id });
      if (!ring) return;
      quietly(async () => {
        const targets = (await ring.sent).filter((t) => t.device !== device);
        await send(targets, { type: 'callOver', kind, id, ticket: ring.ticket }, { ttlSeconds: CALL_TTL_S });
      });
    },

    /** The call a ticket is for, while it rings. */
    ticketFor: (ticket) => tickets.get(ticket) || null,

    directMessage(from, toId) {
      quietly(async () => message(await db.getUserById(toId), {
        kind: 'dm', id: from, title: (await db.getUserById(from)).username, text: 'Enviou uma mensagem',
      }));
    },
    groupMessage(from, group) {
      quietly(async () => {
        const { username } = await db.getUserById(from);
        await Promise.all(group.members.filter((id) => id !== from).map(async (id) => message(await db.getUserById(id), {
          kind: 'group', id: group.id, title: group.name, text: `${username} enviou uma mensagem`,
        })));
      });
    },
  };
}

module.exports = { createAlerts };
