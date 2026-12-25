// How far each person has read in each conversation. Keys are `dm:<other
// person's id>` and `group:<group id>`, always from the reader's side.
const NO_ID = { projection: { _id: 0 } };

function createReads(db) {
  const reads = db.collection('reads');
  const messages = db.collection('messages');
  const settings = db.collection('settings');

  async function init() {
    await reads.createIndex({ userId: 1, key: 1 }, { unique: true });
    // Everything from before unread counts existed is taken as read.
    await settings.updateOne({ id: 'unreadSince' }, { $setOnInsert: { at: Date.now() } }, { upsert: true });
  }

  async function readUpTo(userId, key) {
    const mark = await reads.findOne({ userId, key }, NO_ID);
    if (mark) return mark.at;
    const since = await settings.findOne({ id: 'unreadSince' }, NO_ID);
    return since.at;
  }

  /** The mark only moves forward, and never past the server's own clock. */
  async function markRead(userId, key, at) {
    await reads.updateOne({ userId, key }, { $max: { at: Math.min(at, Date.now()) } }, { upsert: true });
  }

  /** scope: the query for messages other people wrote in this conversation.
   * Later messages than `upTo`, if given, are left out. */
  async function summary(userId, key, scope, upTo) {
    const unread = { ...scope, createdAt: { $gt: await readUpTo(userId, key), ...(upTo && { $lte: upTo }) } };
    const [count, mention] = await Promise.all([
      messages.countDocuments(unread),
      messages.findOne({ ...unread, $or: [{ mentions: userId }, { mentionAll: true }] }, NO_ID),
    ]);
    return { unread: count, mentioned: !!mention };
  }

  async function forget(key) {
    await reads.deleteMany({ key });
  }

  return { init, markRead, summary, forget };
}

module.exports = { createReads };
