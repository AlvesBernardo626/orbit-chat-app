// What to tell phones that are not connected, and who gets it. An alert
// passes through Google: it says who and where, never what was written.
const MESSAGE_TTL_S = 24 * 60 * 60;

/** @param awake answers whether someone has the app open on any device */
function createAlerts({ push, db, awake }) {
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
