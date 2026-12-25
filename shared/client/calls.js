import { CallManager } from './call.js';
import { GroupCallManager } from './groupCall.js';

/** The calls of one app. Only one happens at a time, 1:1 or in a group.
 * @param platform what each app provides: see renderer/js/services.js */
function createCalls(platform) {
  const direct = new CallManager(platform);
  const group = new GroupCallManager(platform);
  direct.otherCall = () => group.state !== 'idle';
  group.otherCall = () => direct.state !== 'idle';

  platform.on('group:deleted', ({ groupId }) => {
    if (group.groupId === groupId) group.leaveCall();
  });

  const active = () => [direct, group].find((manager) => manager.state !== 'idle') || null;

  return {
    direct,
    group,
    active,
    /** Silence both ways while the person is on a regular phone call. */
    hold(on) {
      direct.setHeld(on);
      group.setHeld(on);
    },
    /** Ends, declines or gives up on whatever is going on. */
    hangUp() {
      if (direct.state === 'ringing') direct.declineIncoming();
      else if (direct.state === 'calling') direct.cancelOutgoing();
      else if (direct.state === 'connected') direct.endCall();
      if (group.state === 'ringing') group.declineIncoming();
      else if (group.state === 'connected') group.leaveCall();
    },
    /** Logged in again after losing the server. `restart`: the network
     * changed, so the 1:1 connection is certainly gone too. */
    restored({ restart = false } = {}) {
      group.rejoin();
      if (restart) direct.reconnect();
    },
  };
}

export { createCalls };
