// @flow strict-local
import type { TurboModule } from 'react-native/Libraries/TurboModule/RCTExport';
import { TurboModuleRegistry } from 'react-native';

export interface Spec extends TurboModule {
  /** A photo cut and shrunk to fit width x height, as a JPEG data: address.
   * Animated ones go whole; over maxBytes they are refused ("too_large"). */
  +toDataUrl: (uri: string, width: number, height: number, maxBytes: number) => Promise<string>;
}

export default (TurboModuleRegistry.getEnforcing<Spec>('OrbitImages'): Spec);
