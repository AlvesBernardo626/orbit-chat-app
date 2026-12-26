// @flow strict-local
import type { TurboModule } from 'react-native/Libraries/TurboModule/RCTExport';
import type { EventEmitter } from 'react-native/Libraries/Types/CodegenTypes';
import { TurboModuleRegistry } from 'react-native';

export type Version = { version: string, versionCode: number };

export interface Spec extends TurboModule {
  +current: () => Version;
  /** Keeps the new version, once it is whole. Fails with 'network',
   * 'damaged' (not the size or the hash expected) or 'space'. */
  +download: (url: string, size: number, sha256: string) => Promise<void>;
  /** 0 to 1. */
  +onProgress: EventEmitter<number>;
  +mayInstall: () => boolean;
  /** Opens the page where Android gives this app the permission to install. */
  +askToInstall: () => void;
  /** Opens Android's installer, which closes the app when it is done. Fails
   * with 'cancelled' or 'refused'. */
  +install: () => Promise<void>;
}

export default (TurboModuleRegistry.getEnforcing<Spec>('OrbitUpdates'): Spec);
