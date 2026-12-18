import { createContext, useContext } from 'react';

// { user, company, currency, salesSeeAll, signOut, refresh }
export const SessionCtx = createContext(null);
export const useSession = () => useContext(SessionCtx);
