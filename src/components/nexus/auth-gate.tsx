'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import type { User } from '@supabase/supabase-js';
import { LoaderCircle, RefreshCw, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import AuthScreen, { type AuthMode } from '@/components/nexus/auth-screen';
import OnboardingWizard from '@/components/nexus/onboarding-wizard';
import PolicyConsentGate from '@/components/nexus/policy-consent-gate';
import { CloudSyncContext, type CloudSyncState } from '@/components/nexus/cloud-context';
import { AccountContext } from '@/components/nexus/account-context';
import { createEmptySnapshot, getSupabaseClient, isCloudSnapshot, snapshotForCloud } from '@/lib/supabase';
import { ensureWorkspace, saveWorkspaceProfile } from '@/lib/account/bootstrap';
import { friendlyAccountError } from '@/lib/account/messages';
import type { NexusData } from '@/lib/nexus/types';
import { useNexus } from '@/lib/nexus/store';
import { buildSeed } from '@/lib/nexus/seed';
import { applyThemeToDocument } from '@/lib/nexus/themes';
import { acceptedCurrentPolicy } from '@/lib/legal/config';
import { withFeelDefaults } from '@/lib/nexus/motion';
import { withEggDefaults } from '@/lib/nexus/easter-eggs';
import { withWardrobeDefaults } from '@/lib/nexus/wardrobe-catalog';
import { setDemoModeActive } from '@/lib/nexus/demo-mode';

type GateStatus = 'checking' | 'auth' | 'policy' | 'onboarding' | 'ready';

/**
 * Demo mode is opt-in per machine: it only turns on when
 * NEXT_PUBLIC_DEMO_MODE=1 is present at build time. Deployed builds never set
 * it, so the entry point and the unauthenticated workspace stay local.
 */
const DEMO_ENABLED = process.env.NEXT_PUBLIC_DEMO_MODE === '1';
type ProfileStatus = { exists: boolean; completed: boolean; plan: unknown };

export default function AuthGate({ children, initialMode = 'signin' }: { children: ReactNode; initialMode?: AuthMode }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const recoveryFlow = searchParams.get('flow') === 'recovery';
  const authError = searchParams.get('auth_error');
  const initialNoticeParam = searchParams.get('notice');
  const redirectError = searchParams.get('error') || searchParams.get('error_code');
  const paramNotice = authError === 'config'
    ? 'Supabase returned the email link without creating a session. Confirm that the email template links to /auth/confirm with token_hash and type.'
    : authError === 'verification' || redirectError
      ? 'That verification link is invalid or expired. Request a new email link to continue.'
      : initialNoticeParam ?? '';
  // Without a configured account service there is no signed-in session to
  // check, so start on the sign-in screen instead of a shared local workspace.
  const accountServiceReady = Boolean(getSupabaseClient());
  const [gate, setGate] = useState<GateStatus>(accountServiceReady ? 'checking' : 'auth');
  const [user, setUser] = useState<User | null>(null);
  // Demo is deliberately separate from `gate` (the auth state machine): signing
  // in or out must never stomp on it, and it must never be mistaken for a session.
  const [demo, setDemo] = useState(false);
  const [syncState, setSyncState] = useState<CloudSyncState>(accountServiceReady ? 'connecting' : 'offline');
  // Capture the URL notice once: the effect below strips the query string, and
  // the message must survive until the auth screen mounts.
  const [notice, setNotice] = useState(paramNotice);
  const [recovering, setRecovering] = useState(false);
  const [recoverError, setRecoverError] = useState('');
  const revisionRef = useRef('');
  const dirtyRef = useRef(false);
  const lastProfileRef = useRef<ProfileStatus | null>(null);
  const hydratedUserRef = useRef<string | null>(null);
  const nexusHydrated = useNexus((state) => state._hydrated);
  const displayNotice = notice;

  useEffect(() => {
    const root = document.documentElement;
    if (gate !== 'ready' && !demo) {
      root.setAttribute('data-theme', 'dark');
      root.classList.add('dark');
      root.style.colorScheme = 'dark';
    } else {
      applyThemeToDocument(useNexus.getState().settings.theme);
    }
  }, [gate, demo]);

  useEffect(() => {
    if (!authError && !initialNoticeParam && !redirectError) return;
    router.replace('/');
  }, [authError, initialNoticeParam, redirectError, router]);

  // Once a session is active (policy gate, onboarding or workspace), keep the
  // canonical root URL even when the user arrived through /login or /signup.
  useEffect(() => {
    if (gate === 'checking' || gate === 'auth' || typeof window === 'undefined') return;
    const path = window.location.pathname;
    if (path === '/login' || path === '/signup' || path === '/forgot-password') {
      window.history.replaceState(window.history.state, '', '/');
    }
  }, [gate]);

  const checkAccount = useCallback(async (current: User) => {
    if (!current.email_confirmed_at) {
      await getSupabaseClient()?.auth.signOut();
      setUser(null);
      setNotice('Please check your email to verify your account before logging in.');
      setGate('auth');
      setSyncState('offline');
      return;
    }

    setUser(current);
    setSyncState('connecting');
    const supabase = getSupabaseClient();
    let profileStatus: ProfileStatus | null = null;
    if (supabase) {
      // The profile row is created by the server with the service-role key, so
      // sign-up never depends on the browser holding GRANTs on public.profiles.
      const workspace = await ensureWorkspace();
      // User metadata is the fallback for deployments that cannot read the
      // acceptance ledger: no migration yet, or no service-role key.
      let policyVersion: string | null =
        typeof current.user_metadata?.privacy_version === 'string'
          ? current.user_metadata.privacy_version
          : null;
      if (workspace.ok) {
        profileStatus = {
          exists: true,
          completed: workspace.profile.onboardingCompleted,
          plan: workspace.profile.onboarding,
        };
        // The ledger is written by this app, never by the browser, so once it
        // exists its newest row alone decides. A metadata value cannot skip it.
        if (workspace.profile.policyLedger) policyVersion = workspace.profile.policyVersion;
      } else if (workspace.kind === 'error') {
        setSyncState('error');
        setNotice(workspace.message);
        setGate('auth');
        return;
      } else {
        // Deployment has no service-role key: read our own row directly.
        const { data, error } = await supabase
          .from('profiles')
          .select('onboarding_completed, onboarding')
          .eq('id', current.id)
          .maybeSingle();
        if (error && error.code !== 'PGRST116' && error.code !== '42P01') {
          setSyncState('error');
          setNotice(friendlyAccountError(error));
          setGate('auth');
          return;
        }
        profileStatus = data
          ? { exists: true, completed: data.onboarding_completed === true, plan: data.onboarding }
          : null;
      }

      // An account that accepted an older revision, or one created before the
      // revision was recorded, must accept the current text before any workspace
      // data is read or synced. The accepted revision was just read server-side.
      if (!acceptedCurrentPolicy(policyVersion)) {
        setSyncState('offline');
        setGate('policy');
        return;
      }

      lastProfileRef.current = profileStatus;

      const { data: cloudRow, error: cloudError } = await supabase
        .from('user_state')
        .select('payload,revision,updated_at')
        .eq('user_id', current.id)
        .maybeSingle();

      const hasCloudSnapshot = !cloudError && cloudRow && isCloudSnapshot({ payload: cloudRow.payload, updated_at: cloudRow.updated_at });
      if (hasCloudSnapshot && cloudRow.revision !== revisionRef.current) {
        const payload = cloudRow.payload;
        // The cloud copy never carries provider keys (they are device config), so
        // keep whatever this device already holds instead of blanking them.
        const deviceKeys = useNexus.getState().settings;
        // A cloud payload can predate the Feel levers, and this `setState`
        // bypasses the store's load-time defaults, so fill them here too.
        useNexus.setState({
          ...payload,
          settings: withFeelDefaults({
            ...payload.settings,
            geminiKey: deviceKeys?.geminiKey ?? '',
            openaiKey: deviceKeys?.openaiKey ?? '',
          }),
          easterEggs: withEggDefaults(payload.easterEggs),
          wardrobe: withWardrobeDefaults(payload.wardrobe),
          campusCelebrated: Array.isArray(payload.campusCelebrated) ? payload.campusCelebrated : [],
        });
        // Sessions restored from the cloud mint their Focus Coins exactly once
        // (the claim ledger travels inside the snapshot, so nothing re-mints).
        useNexus.getState().reconcileWardrobe();
        revisionRef.current = String(cloudRow.revision);
        dirtyRef.current = false;
      } else if (cloudError && cloudError.code !== 'PGRST116' && cloudError.code !== '42P01') {
        setSyncState('error');
        setNotice('We could not load your saved workspace. Your on-device copy is safe — retry in a moment.');
        setGate('auth');
        return;
      } else if (!hasCloudSnapshot) {
        // Local storage is shared by this browser origin, not by account. Never
        // use its demo or previous-account contents to initialize a new account.
        useNexus.setState(createEmptySnapshot());
        dirtyRef.current = true;
        if (profileStatus?.completed) {
          profileStatus = { ...profileStatus, completed: false };
          lastProfileRef.current = profileStatus;
        }
      }

      if (!cloudRow) dirtyRef.current = true;
      if (profileStatus?.completed) {
        setSyncState('synced');
        setNotice('');
        setGate('ready');
      } else {
        setSyncState('synced');
        setGate('onboarding');
      }
      hydratedUserRef.current = current.id;
      return;
    }

    // Supabase is optional while developing and remains an offline, local-first
    // Study Hall when the project keys have not been configured.
    // Without Supabase, never fall back to a shared browser-local workspace for
    // public users. Authentication and per-account persistence are required.
    setSyncState('error');
    setNotice('Account services are not configured. Please try again later.');
    setGate('auth');
    hydratedUserRef.current = current.id;
  }, []);

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    let active = true;
    const setUserAndCheck = (nextUser: User | null) => {
      if (!active) return;
      if (!nextUser) {
        setUser(null);
        setGate('auth');
        setSyncState('offline');
        dirtyRef.current = false;
        hydratedUserRef.current = null;
        return;
      }
      if (hydratedUserRef.current === nextUser.id) return;
      void checkAccount(nextUser);
    };

    void supabase.auth.getSession().then(({ data, error }) => {
      if (error) {
        setSyncState('error');
        setGate('auth');
        setNotice(friendlyAccountError(error));
      } else {
        setUserAndCheck(data.session?.user ?? null);
      }
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      // Defer Supabase queries outside its synchronous auth event callback.
      window.setTimeout(() => setUserAndCheck(session?.user ?? null), 0);
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [checkAccount, nexusHydrated]);

  useEffect(() => {
    if (gate !== 'ready' || !user || !nexusHydrated) return;
    let timer: number | undefined;
    const unsubscribe = useNexus.subscribe((state, previous) => {
      if (state._hydrated === previous._hydrated) dirtyRef.current = true;
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const supabase = getSupabaseClient();
        if (!supabase || !dirtyRef.current) return;
        setSyncState('syncing');
        const snapshot = useNexus.getState();
        const payload = snapshotForCloud(Object.fromEntries(Object.entries(snapshot).filter(([key]) => !key.startsWith('_') && typeof snapshot[key as keyof typeof snapshot] !== 'function')) as unknown as NexusData);
        void supabase.from('user_state').upsert({ user_id: user.id, payload }, { onConflict: 'user_id' }).then(({ error }) => {
          if (error) {
            setSyncState('error');
            setNotice('Your changes are saved on this device and will sync when the connection recovers.');
          } else {
            dirtyRef.current = false;
            setSyncState('synced');
            setNotice('');
          }
        });
      }, 900);
    });

    const onOnline = () => {
      if (!dirtyRef.current) {
        setSyncState('synced');
        return;
      }
      const snapshot = useNexus.getState();
      const payload = snapshotForCloud(Object.fromEntries(Object.entries(snapshot).filter(([key]) => !key.startsWith('_') && typeof snapshot[key as keyof typeof snapshot] !== 'function')) as unknown as NexusData);
      setSyncState('syncing');
      const supabase = getSupabaseClient();
      if (!supabase) return;
      void supabase.from('user_state').upsert({ user_id: user.id, payload }, { onConflict: 'user_id' }).then(({ error }) => {
        setSyncState(error ? 'error' : 'synced');
        if (!error) dirtyRef.current = false;
      });
    };
    const onOffline = () => setSyncState('offline');
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      unsubscribe();
      if (timer) window.clearTimeout(timer);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [gate, nexusHydrated, user]);

  const startDemo = useCallback(() => {
    // Seed a realistic workspace and stay off Supabase entirely: every server
    // read and write below is gated on a signed-in user and gate === 'ready'.
    useNexus.setState({ ...buildSeed(), _hydrated: true });
    // The demo bypasses storage rehydration, so mint its Focus Coins here —
    // reconcile is idempotent, so the next real boot mints nothing twice.
    useNexus.getState().reconcileWardrobe();
    setDemoModeActive(true);
    setDemo(true);
    setSyncState('offline');
  }, []);

  const exitDemo = useCallback(() => {
    setDemoModeActive(false);
    setDemo(false);
    setSyncState('offline');
  }, []);

  const finishOnboarding = useCallback(() => {
    const profile = useNexus.getState().profile;
    if (user) {
      void saveWorkspaceProfile({
        fullName: profile.name,
        university: profile.university,
        degree: profile.degree,
        semester: profile.semester,
        dailyTargetHours: profile.dailyTargetHours,
        weeklyCodingTargetHours: profile.weeklyCodingTargetHours,
        themePreference: useNexus.getState().settings.theme,
        dsaActive: useNexus.getState().dsaActive,
      }).then((result) => {
        if (!result.ok) {
          setSyncState('error');
          setNotice(result.message);
          toast.error('Profile sync needs attention');
        }
      });
    }
    lastProfileRef.current = { exists: true, completed: true, plan: null };
    setGate('ready');
  }, [user]);

  useEffect(() => {
    const handle = (event: StorageEvent) => {
      if (event.key === 'supabase.auth.token' || event.key?.startsWith('sb-')) {
        hydratedUserRef.current = null;
        void getSupabaseClient()?.auth.getUser().then(({ data }) => {
          if (data.user) void checkAccount(data.user);
        });
      }
    };
    window.addEventListener('storage', handle);
    return () => window.removeEventListener('storage', handle);
  }, [checkAccount]);

  const signOut = async () => {
    await getSupabaseClient()?.auth.signOut();
    setUser(null);
    hydratedUserRef.current = null;
    setGate('auth');
    toast.success('Signed out of Study Hall');
  };

  const acceptPolicy = useCallback(() => {
    // Re-run the check so the acceptance the server has just recorded, not the
    // copy held in state, decides whether the workspace opens.
    void getSupabaseClient()?.auth.getUser().then(({ data }) => {
      if (data.user) void checkAccount(data.user);
    });
  }, [checkAccount]);

  if (gate === 'policy' && user) {
    return <PolicyConsentGate email={user.email ?? ''} onAccepted={acceptPolicy} onSignOut={signOut} />;
  }

  if (gate === 'checking') {
    return <div className="grid min-h-screen place-items-center bg-background text-foreground"><div className="flex items-center gap-3 text-sm text-muted-foreground"><LoaderCircle className="h-4 w-4 animate-spin" />Checking your secure workspace…</div></div>;
  }

  if (demo) {
    return (
      <CloudSyncContext.Provider value="offline">
        {children}
        {/* Phone: a 28px chip in the gap above the tab bar, which `main` already
            reserves with pb-28 — anything taller collided with the last card. */}
        <div className="fixed bottom-20 left-1/2 z-[45] flex h-7 -translate-x-1/2 items-center gap-1.5 rounded-full border border-amber-500/40 bg-background/85 px-3 py-0 text-[10px] font-medium text-amber-300 shadow-lg backdrop-blur-md lg:h-auto lg:bottom-12 lg:py-1">
          <Sparkles className="h-3 w-3" aria-hidden="true" />
          <span>Demo · nothing saved</span>
          <Button type="button" variant="ghost" size="sm" onClick={exitDemo} className="-my-1 ml-1 h-6 rounded-full px-2 text-[10px] text-foreground/80">
            Exit demo
          </Button>
        </div>
      </CloudSyncContext.Provider>
    );
  }

  if (gate === 'auth') {
    return <AuthScreen configured={accountServiceReady} initialNotice={displayNotice} initialMode={initialMode} recovering={recovering || recoveryFlow} onPasswordUpdated={() => { setRecovering(false); router.replace('/'); }} demoAvailable={DEMO_ENABLED} onStartDemo={startDemo} />;
  }

  if (gate === 'onboarding') {
    return <OnboardingWizard onComplete={finishOnboarding} />;
  }

  return (
    <CloudSyncContext.Provider value={syncState}>
      {/* The account used to float over the top bar here, covering the AI Coach
          button. It now renders in Settings → Account through AccountContext. */}
      <AccountContext.Provider value={user ? { email: user.email ?? '', signOut } : null}>
        {children}
      </AccountContext.Provider>
      {syncState === 'error' && displayNotice && <div role="status" className="fixed inset-x-3 bottom-3 z-[80] mx-auto flex max-w-2xl items-center gap-3 rounded-2xl border border-amber-500/30 bg-background/95 px-4 py-3 text-xs text-muted-foreground shadow-2xl backdrop-blur-xl">          <RefreshCw className="h-4 w-4 shrink-0 text-amber-400" /><span className="flex-1">{displayNotice}</span><Button type="button" size="sm" variant="outline" onClick={() => { setSyncState(navigator.onLine ? 'connecting' : 'offline'); if (user) void checkAccount(user); }} className="h-7 rounded-lg">Retry</Button></div>}
    </CloudSyncContext.Provider>
  );
}
