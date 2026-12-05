'use client';

import { createContext, useContext } from 'react';

/**
 * The signed-in session, for screens inside the workspace that need to show it.
 *
 * This used to be a floating pill pinned to `top-3 right-3` over the whole app,
 * which sat on top of the top bar and covered the AI Coach button. The account
 * now lives in Settings → Account instead, and gets there through this context.
 *
 * `null` means there is no cloud session (demo mode, or no account service), so
 * callers can hide account-only controls.
 */
export interface AccountSession {
  email: string;
  signOut: () => Promise<void>;
}

export const AccountContext = createContext<AccountSession | null>(null);

export function useAccountSession() {
  return useContext(AccountContext);
}
