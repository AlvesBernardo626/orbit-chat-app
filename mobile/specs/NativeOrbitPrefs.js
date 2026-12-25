// @flow strict-local
import type { TurboModule } from 'react-native/Libraries/TurboModule/RCTExport';
import { TurboModuleRegistry } from 'react-native';

export interface Spec extends TurboModule {
  /** Small choices kept on this phone. Nothing secret goes here. */
  +get: (key: string) => ?string;
  +set: (key: string, value: ?string) => void;
}

export default (TurboModuleRegistry.getEnforcing<Spec>('OrbitPrefs'): Spec);
