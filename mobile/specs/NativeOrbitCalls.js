// @flow strict-local
import type { TurboModule } from 'react-native/Libraries/TurboModule/RCTExport';
import type { EventEmitter } from 'react-native/Libraries/Types/CodegenTypes';
import { TurboModuleRegistry } from 'react-native';

export type Route = {
  id: string,
  kind: string, // 'speaker' | 'earpiece' | 'wired' | 'bluetooth'
  name: string,
};

export interface Spec extends TurboModule {
  /** Keeps the app alive with the screen off, shows the notification of the
   * call and takes over the sound. Fails if Android does not allow the
   * microphone in the background; the call must not go on then. */
  +start: (title: string) => Promise<void>;
  /** What the notification shows. connectedAt 0: still calling.
   * sharing: this phone's screen is being shared. */
  +update: (title: string, muted: boolean, connectedAt: number, sharing: boolean) => void;
  +stop: () => void;
  +setRoute: (id: string) => void;
  /** Sound and vibration, by a notification if the app is not in front.
   * kind: 'direct', id being who calls, or 'group'. */
  +ring: (title: string, text: string, kind: string, id: string) => void;
  +stopRinging: () => void;
  /** Whether the screen stays lit while the app is in front. */
  +keepScreenOn: (on: boolean) => void;
  /** The ways to hear changed. Comes right after start, too. */
  +onRoutes: EventEmitter<{ routes: Array<Route> }>;
  /** A button of the notification: 'mute' | 'stopSharing' | 'hangUp'. */
  +onAction: EventEmitter<string>;
  /** A regular phone call started or ended. */
  +onHold: EventEmitter<boolean>;
}

export default (TurboModuleRegistry.getEnforcing<Spec>('OrbitCalls'): Spec);
