// @flow strict-local
import type { TurboModule } from 'react-native/Libraries/TurboModule/RCTExport';
import type { EventEmitter } from 'react-native/Libraries/Types/CodegenTypes';
import { TurboModuleRegistry } from 'react-native';

export type Opening = {
  action: string, // 'answer' | 'call' | 'conversation'
  kind: string, // 'direct' or 'group' for a call, 'dm' or 'group' for a conversation
  id: string,
};

export interface Spec extends TurboModule {
  /** Lets this phone be told of calls and messages while the app is closed.
   * Gives the id the server needs for it, or null if it can't be: no Google
   * Play, or a build without Firebase. */
  +register: (serverUrl: string) => Promise<?string>;
  +unregister: () => Promise<void>;
  /** Google gave this phone another id. */
  +onRegistered: EventEmitter<string>;
  /** What was tapped in a notification to open the app, once. */
  +takeOpening: () => ?Opening;
  /** There is one to take, the app being already open. */
  +onOpening: EventEmitter<void>;
  +isLocked: () => boolean;
  +onLocked: EventEmitter<boolean>;
  /** Android asks for the password of the phone, if it has one. */
  +askUnlock: () => void;
  /** Whether the app may be seen with the phone locked. */
  +callOverLock: (on: boolean) => void;
  /** What this phone lacks to be told of calls: 'google' (Google Play, or a
   * build without Firebase), 'notifications', 'calls' and 'messages' (each
   * kind of notification), 'fullScreen' (over the lock) and 'battery'. */
  +getMissing: () => Promise<Array<string>>;
  /** Opens the page of the phone's settings for one of those. */
  +openSetting: (name: string) => void;
  /** Takes away the notifications of messages. */
  +clearMessages: () => void;
}

export default (TurboModuleRegistry.getEnforcing<Spec>('OrbitAlerts'): Spec);
