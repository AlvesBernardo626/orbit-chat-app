// The calls as the screens see them, and everything Android has to do around
// one: the service that keeps it alive, the ringing, where it is heard.
import { nextRoute } from '../platform/audioRoutes';
import { saveScreenVolume, saveVolume, screenVolumeOf, volumeOf } from './volumes';

const NONE = {
  kind: null, phase: 'idle', entity: null, from: null, people: [], micMuted: false, deafened: false, held: false,
  connectedAt: null, routes: [], route: '', sharing: false, shareCut: false, screens: [],
};

const nameOf = ({ name, username }) => name || username;

/** @param calls from shared/client/calls.js
 * @param native specs/NativeOrbitCalls.js
 * @param askMicrophone answers whether the person allows it
 * @param share where the capture reads the chosen quality
 * @param shareChoice from platform/shareChoice.js */
export function createCallStore({ calls, native, prefs, account, askMicrophone, share, shareChoice, notify }) {
  const { direct, group } = calls;
  let state = NONE;
  let routes = null; // the ways to hear, null until the call has any
  let route = '';
  let serviceOn = false;
  let preparing = false;
  let givenUp = 0; // goes up on hanging up, for a call still being prepared
  let changingCall = false;
  let quiet = false; // being answered from its notification: no need to ring
  let shareCut = false; // this screen stopped being shared without the person asking
  let watchable = []; // ids of who is sharing, first come first
  const listeners = new Set();

  function peopleIn(manager) {
    const seen = (id, user, muted, sharing) => ({ id, user: account.person(id) || user, muted, sharing });
    const others = manager === direct
      ? [seen(direct.peer.id, direct.peer, direct.remoteMicMuted, direct.remoteSharing)]
      : group.participantList().map(({ user, micMuted, remoteSharing }) => seen(user.id, user, micMuted, remoteSharing));
    if (manager.state !== 'connected') return others;
    const { me } = account.get();
    return [seen(me.id, me, manager.micMuted, manager.sharingLocal), ...others];
  }

  const connectionTo = (id) => (direct.peer?.id === id ? direct : group.peers.get(id));

  function screensIn(manager) {
    const now = new Map();
    const others = manager === direct ? [direct] : group.participantList();
    others.forEach((other) => {
      const user = other.peer || other.user;
      if (other.remoteSharing && other.remoteScreenStream?.getVideoTracks().length) {
        now.set(user.id, { id: user.id, user: account.person(user.id) || user, url: other.remoteScreenStream.toURL() });
      }
    });
    watchable = [...new Set([...watchable, ...now.keys()])].filter((id) => now.has(id));
    return watchable.map((id) => now.get(id));
  }

  function read() {
    const manager = calls.active();
    if (!manager) return NONE;
    const isGroup = manager === group;
    return {
      kind: isGroup ? 'group' : 'direct',
      phase: manager.state,
      entity: isGroup
        ? { ...group.group, ...account.get().groups.find((g) => g.id === group.groupId) }
        : account.person(direct.peer.id) || direct.peer,
      from: (isGroup && group.ringingFrom) || null,
      people: peopleIn(manager),
      micMuted: manager.micMuted,
      deafened: manager.deafened,
      held: manager.held,
      connectedAt: manager.connectedAt,
      routes: routes || [],
      route,
      sharing: manager.sharingLocal,
      shareCut,
      screens: screensIn(manager),
    };
  }

  function stopService() {
    if (!serviceOn) return;
    serviceOn = false;
    routes = null;
    route = '';
    native.stop();
  }

  function ring() {
    const text = state.from ? `${state.from.username} iniciou uma chamada em grupo` : 'Chamada de voz';
    native.ring(nameOf(state.entity), text, state.kind, state.entity.id);
  }

  function changed() {
    if (changingCall) return;
    const before = state;
    const over = !calls.active() && !preparing;
    if (over) {
      stopService();
      shareCut = false;
      watchable = [];
    }
    state = read();
    if (state.phase === 'ringing' && before.phase !== 'ringing') {
      if (!quiet) ring();
    } else if (before.phase === 'ringing' && state.phase !== 'ringing') {
      native.stopRinging();
    }
    if (serviceOn && (state.phase === 'calling' || state.phase === 'connected')) {
      native.update(nameOf(state.entity), state.micMuted, state.connectedAt || 0, state.sharing);
    }
    if (over) calls.hold(false); // the next call starts fresh
    listeners.forEach((listener) => listener());
  }
  direct.onUpdate(changed);
  group.onUpdate(changed);

  function setRoute(id) {
    route = id;
    native.setRoute(id);
    changed();
  }

  native.onRoutes(({ routes: now }) => {
    if (!serviceOn) return;
    const next = nextRoute(routes, now, route);
    routes = now;
    setRoute(next); // again even if the same: Android may have moved it by itself
  });
  native.onHold((held) => { if (serviceOn) calls.hold(held); });
  native.onAction((action) => {
    if (action === 'mute') toggleMic();
    else if (action === 'hangUp') hangUp();
    else if (action === 'stopSharing') stopSharing();
  });

  /** What has to be ready before the microphone may open. Android can take
   * as long as the person does, so `wanted` is asked again after each wait. */
  async function prepare(title, wanted) {
    if (preparing) return false;
    preparing = true;
    const mine = givenUp;
    const stillWanted = () => mine === givenUp && wanted();
    let ready = false;
    try {
      if (!await askMicrophone()) {
        notify('O Orbit precisa do microfone para a chamada');
      } else if (stillWanted()) {
        serviceOn = true;
        await native.start(title);
        ready = stillWanted();
      }
    } catch {
      serviceOn = false; // it never started, or Android already ended it
      if (stillWanted()) notify('O Android não deixou a chamada começar. Tente de novo.');
    }
    preparing = false;
    if (!ready) {
      stopService(); // even if someone else is calling by now
      changed();
    }
    return ready;
  }

  const none = () => !calls.active();

  /** Whether the person is now in that call. */
  async function callFriend(friend) {
    if (group.state !== 'idle') { notify('Você já está em uma chamada em grupo'); return false; }
    if (direct.state !== 'idle') {
      if (direct.peer.id !== friend.id) { notify('Você já está em uma chamada'); return false; }
      return direct.state === 'ringing' ? accept() : true;
    }
    if (!await prepare(friend.username, none)) return false;
    direct.startCall(friend);
    return true;
  }

  async function callGroup(wanted) {
    if (direct.state !== 'idle') { notify('Encerre a chamada atual primeiro'); return false; }
    if (group.state !== 'idle') {
      if (group.groupId !== wanted.id) { notify('Você já está em uma chamada em grupo'); return false; }
      return group.state === 'ringing' ? accept() : true;
    }
    if (!await prepare(wanted.name, none)) return false;
    const now = account.get().groups.find((g) => g.id === wanted.id) || wanted;
    if (now.activeCallMemberIds?.length) group.joinActiveCall(now);
    else group.startGroupCall(now);
    return true;
  }

  async function accept() {
    const manager = calls.active();
    if (!manager || manager.state !== 'ringing') return false;
    const { id } = state.entity;
    const stillRinging = () => calls.active() === manager && manager.state === 'ringing' && state.entity.id === id;
    if (!await prepare(nameOf(state.entity), stillRinging)) return false;
    manager.acceptIncoming();
    return true;
  }

  function hangUp() {
    givenUp += 1;
    calls.hangUp();
  }

  function toggleMic() {
    calls.active()?.toggleMic();
  }

  const sharing = () => calls.active()?.sharingLocal;

  /** Android asks the person before anything is captured. */
  async function shareScreen(quality) {
    const manager = calls.active();
    if (manager?.state !== 'connected' || sharing()) return;
    share.quality = quality;
    shareChoice.save(quality);
    dismissShareCut();
    await manager.toggleScreenShare();
  }

  function stopSharing() {
    if (sharing()) calls.active().toggleScreenShare();
  }

  function dismissShareCut() {
    if (!shareCut) return;
    shareCut = false;
    changed();
  }

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    callFriend,
    callGroup,
    accept,
    decline: hangUp,
    /** Whether a call that comes now makes no sound. */
    setQuiet(on) {
      if (quiet && !on && state.phase === 'ringing') ring();
      quiet = on;
    },
    /** Stops what may still ring of a call the app never heard of. */
    silence: () => native.stopRinging(),
    hangUp,
    toggleMic,
    toggleDeafen() { calls.active()?.toggleDeafen(); },
    setRoute,
    /** Which quality to offer first, and whether mobile data would pay. */
    shareOptions: () => shareChoice.initial(),
    shareScreen,
    stopSharing,
    dismissShareCut,
    /** Android ended it: the phone was locked, or the person used its own notice. */
    shareEnded() {
      shareCut = true;
      changed();
    },
    /** Android plays it by itself; this only controls how loud. */
    screenSound(id, track) { track._setVolume(screenVolumeOf(prefs, id)); },
    screenVolumeOf: (id) => screenVolumeOf(prefs, id),
    setScreenVolume(id, volume) {
      saveScreenVolume(prefs, id, volume);
      connectionTo(id)?.remoteScreenStream?.getAudioTracks().forEach((track) => track._setVolume(volume));
    },
    keepScreenOn: (on) => native.keepScreenOn(on),
    volumeOf: (id) => volumeOf(prefs, id),
    setVolume(id, volume) {
      saveVolume(prefs, id, volume);
      if (direct.peer?.id === id) direct.setRemoteVolume(volume);
      group.setPeerVolume(id, volume);
    },
    isSpeaking(id) {
      const manager = calls.active();
      if (!manager) return false;
      if (id === account.get().me?.id) return manager.isLocalSpeaking();
      return manager === direct ? direct.isRemoteSpeaking() : group.isPeerSpeaking(id);
    },
    /** Moves a 1:1 call to a group just made from it. Says no if the call
     * ended while the person was choosing who else to bring. */
    makeGroup(made) {
      if (direct.state !== 'connected') return false;
      changingCall = true; // the same service and sound go on
      calls.hangUp();
      changingCall = false;
      group.startGroupCall(made);
      return true;
    },
  };
}
