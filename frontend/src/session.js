import { createContext, useContext } from 'react';

// { user, company, currency, salesSeeAll, signOut, refresh }
export const SessionCtx = createContext(null);
export const useSession = () => useContext(SessionCtx);

/** Whether the signed-in person has a permission (Super admins have all). */
export const can = (user, perm) => !!user && (user.role === 'admin' || (user.perms || []).includes(perm));
