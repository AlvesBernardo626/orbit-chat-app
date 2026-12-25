import { createContext, useContext } from 'react';

/** { api, session, chat, account }: what the screens read and act on. */
export const AppContext = createContext(null);

export const useApp = () => useContext(AppContext);
