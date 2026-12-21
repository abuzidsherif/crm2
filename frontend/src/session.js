import { createContext, useContext } from 'react';

// { user, company, currency, salesSeeAll, signOut, refresh }
export const SessionCtx = createContext(null);
export const useSession = () => useContext(SessionCtx);

/** Whether the signed-in person has a permission (Super admins have all). */
export const can = (user, perm) => !!user && (user.role === 'admin' || (user.perms || []).includes(perm));

const SCOPED = ['view', 'edit', 'delete'];

/**
 * What the role allows for a module: allow(user, 'quotes', 'edit') → false | 'own' | 'team' | 'all';
 * allow(user, 'tasks', 'deliver') → true/false. Super admins have everything.
 */
export function allow(user, mod, action = 'view') {
  if (!user) return false;
  if (user.role === 'admin') return SCOPED.includes(action) ? 'all' : true;
  const v = user.access?.m?.[mod]?.[action];
  if (SCOPED.includes(action)) return v && v !== 'none' ? v : false;
  return !!v;
}

/** Rights that are not about one module: lists, company_docs, team, settings, audit. */
export const flag = (user, f) => !!user && (user.role === 'admin' || (user.access?.f || []).includes(f));
