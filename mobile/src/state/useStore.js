import { useSyncExternalStore } from 'react';

/** Redraws the screen when a store ({ get, subscribe }) changes. */
export const useStore = (store) => useSyncExternalStore(store.subscribe, store.get);
