// Who is in a call, and on which of their devices. A device is a login
// session, so it stays the same through reconnections. Kept in memory: after
// a restart calls go on between the apps, but nobody here knows about them.

/** @param onExpired called with a 1:1 call that ran out of time
 * @param onRingOver called with { userId, kind, id, device } when a call no
 * longer rings for someone, `device` being the one that took it. Not called
 * for a group that nobody answered in time: phones stop by themselves. */
function createCallRegistry({
  onExpired, onRingOver = () => {}, ringLimitMs = 60000, groupRingMs = 45000, graceMs = 35000,
}) {
  /** userId -> the 1:1 call they are in: { from: { userId, device },
   * to: { userId, device }, answered }. While it rings `to.device` is null. */
  const direct = new Map();
  /** groupId -> Map<userId, { device, socketId }> */
  const groups = new Map();
  /** groupId -> who is being called to it: { fromId, waiting: Set<userId>, timer } */
  const groupRings = new Map();
  /** device -> timer, for those that lost their connection during a call */
  const missing = new Map();
  const ringTimers = new Map(); // call -> timer

  const later = (fn, ms) => {
    const timer = setTimeout(fn, ms);
    timer.unref?.();
    return timer;
  };
  const sides = (call, userId) => (call.from.userId === userId ? [call.from, call.to] : [call.to, call.from]);

  const directRingOver = ({ from, to }, device) => (
    onRingOver({ userId: to.userId, kind: 'direct', id: from.userId, device }));

  function stopGroupRing(groupId, userId, device) {
    const ring = groupRings.get(groupId);
    if (!ring?.waiting.delete(userId)) return;
    if (!ring.waiting.size) endGroupRing(groupId);
    onRingOver({ userId, kind: 'group', id: groupId, device });
  }

  function endGroupRing(groupId) {
    clearTimeout(groupRings.get(groupId)?.timer);
    groupRings.delete(groupId);
  }

  function stopWholeGroupRing(groupId) {
    [...(groupRings.get(groupId)?.waiting || [])].forEach((userId) => stopGroupRing(groupId, userId));
  }

  /** Whoever gets into a call is no longer called to any group. */
  function stopGroupRings(userId, device) {
    [...groupRings.keys()].forEach((groupId) => stopGroupRing(groupId, userId, device));
  }

  function forget(call) {
    clearTimeout(ringTimers.get(call));
    ringTimers.delete(call);
    direct.delete(call.from.userId);
    direct.delete(call.to.userId);
    if (!call.answered) directRingOver(call);
  }

  function expire(call) {
    forget(call);
    onExpired(call);
  }

  /** The call between the two, if this device may speak for `userId` in it. */
  function between(userId, device, otherId) {
    const call = direct.get(userId);
    if (!call) return null;
    const [mine, other] = sides(call, userId);
    if (other.userId !== otherId || (mine.device && mine.device !== device)) return null;
    return call;
  }

  function groupOf(userId) {
    for (const [groupId, people] of groups) {
      if (people.has(userId)) return { groupId, ...people.get(userId) };
    }
    return null;
  }

  function remove(groupId, userId) {
    const people = groups.get(groupId);
    people.delete(userId);
    if (people.size > 0) return;
    groups.delete(groupId);
    stopWholeGroupRing(groupId);
  }

  return {
    busy: (userId) => direct.has(userId) || !!groupOf(userId),

    /** Whether that call, 1:1 or in a group, is on this device. */
    isOn(userId, device) {
      const call = direct.get(userId);
      return (!!call && sides(call, userId)[0].device === device) || groupOf(userId)?.device === device;
    },

    /** Whether the two are in a 1:1 call, ringing included. */
    together(userId, otherId) {
      const call = direct.get(userId);
      return !!call && sides(call, userId)[1].userId === otherId;
    },

    /** Ends what this device was in, because it is starting something else.
     * Returns { call } or { groupId }, or null if there was nothing. */
    clear(userId, device) {
      const call = direct.get(userId);
      if (call && sides(call, userId)[0].device === device) {
        forget(call);
        return { call };
      }
      const group = groupOf(userId);
      if (!group || group.device !== device) return null;
      remove(group.groupId, userId);
      return { groupId: group.groupId };
    },

    invite(from, toId) {
      const call = { from: { ...from }, to: { userId: toId, device: null }, answered: false };
      direct.set(from.userId, call);
      direct.set(toId, call);
      ringTimers.set(call, later(() => expire(call), ringLimitMs));
      stopGroupRings(from.userId, from.device);
      return call;
    },

    /** Takes back an invitation that could not be delivered, if it is still that. */
    withdraw(call) {
      if (direct.get(call.from.userId) !== call || call.answered) return false;
      forget(call);
      return true;
    },

    ringGroup(groupId, fromId, userIds) {
      endGroupRing(groupId);
      groupRings.set(groupId, { fromId, waiting: new Set(userIds), timer: later(() => endGroupRing(groupId), groupRingMs) });
    },
    stopGroupRing,

    /** The call waiting for this person's answer: { kind, id, fromId } or null. */
    ringingFor(userId) {
      const call = direct.get(userId);
      if (call) return !call.answered && call.to.userId === userId ? { kind: 'direct', id: call.from.userId, fromId: call.from.userId } : null;
      const [groupId, ring] = [...groupRings].find(([, { waiting }]) => waiting.has(userId)) || [];
      return ring ? { kind: 'group', id: groupId, fromId: ring.fromId } : null;
    },

    /** Only the first device to answer gets the call; the others get null. */
    answer(userId, device, callerId) {
      const call = between(userId, device, callerId);
      if (!call || call.answered || call.to.userId !== userId) return null;
      clearTimeout(ringTimers.get(call));
      ringTimers.delete(call);
      call.to.device = device;
      call.answered = true;
      directRingOver(call, device);
      stopGroupRings(userId, device);
      return call;
    },

    /** Cancelled, declined or hung up. Null if this device is not in it. */
    finish(userId, device, otherId) {
      const call = between(userId, device, otherId);
      if (call) forget(call);
      return call;
    },

    /** Where a signal should go: the device in the call, everywhere the person
     * is logged in (a call from before a restart), or nowhere: there is
     * nothing to say to someone who has not answered. */
    route(userId, device, toId) {
      const call = between(userId, device, toId);
      if (call) {
        const [, other] = sides(call, userId);
        return other.device && { device: other.device };
      }
      return direct.has(userId) || direct.has(toId) ? null : { userId: toId };
    },

    join(groupId, userId, device, socketId) {
      if (!groups.has(groupId)) groups.set(groupId, new Map());
      groups.get(groupId).set(userId, { device, socketId });
      stopGroupRings(userId, device);
    },

    leave(groupId, userId, device) {
      if (groups.get(groupId)?.get(userId)?.device !== device) return false;
      remove(groupId, userId);
      return true;
    },

    closeGroup(groupId) {
      groups.delete(groupId);
      stopWholeGroupRing(groupId);
    },

    participants: (groupId) => [...(groups.get(groupId) || [])].map(([userId, { device }]) => ({ userId, device })),

    /** A dead connection may only be noticed long after its replacement
     * joined, so people leave with the socket they joined with. */
    dropSocket(socketId) {
      const left = [];
      for (const [groupId, people] of [...groups]) {
        for (const [userId, person] of [...people]) {
          if (person.socketId !== socketId) continue;
          remove(groupId, userId);
          left.push({ groupId, userId });
        }
      }
      return left;
    },

    /** 1:1 calls survive a lost connection to the server for a while. */
    deviceGone(device) {
      clearTimeout(missing.get(device));
      missing.set(device, later(() => {
        missing.delete(device);
        const calls = new Set([...direct.values()].filter((c) => c.from.device === device || c.to.device === device));
        calls.forEach(expire);
      }, graceMs));
    },

    deviceBack(device) {
      clearTimeout(missing.get(device));
      missing.delete(device);
    },
  };
}

module.exports = { createCallRegistry };
