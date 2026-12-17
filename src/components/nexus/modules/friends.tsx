'use client';

/**
 * FriendsModule — local-first study buddies: who is around, how their week
 * compares with yours, a head-to-head leaderboard, and one tap to start the
 * same kind of block. No network, no accounts, nothing leaves this workspace.
 */

import { useMemo, useState } from 'react';
import {
  AlertTriangle, Check, Copy, Cookie, Pencil, Play, Plus, Trash2, Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { EmptyState, ModuleHeader, Segmented } from '../ui-bits';
import ProfileCharacterStage from '@/components/nexus/ProfileCharacterStage';
import FriendDialog from './friends/friend-dialog';
import UnderDevDonateBanner from '@/components/nexus/under-dev-donate-banner';
import { useNexus, useUI } from '@/lib/nexus/store';
import { usePopups } from '@/lib/nexus/popup-store';
import { friendsContributionPopup, resolveGpayNumber } from '@/lib/nexus/popups';
import type { Friend, FriendStatus } from '@/lib/nexus/types';
import { dayTotalMinutes, eachDayKeys, minutesToHM, startOfWeek, sum, todayKey } from '@/lib/nexus/utils';
import { moduleMeta } from '@/lib/nexus/constants';
import { cn } from '@/lib/utils';

const STATUS_META: Record<FriendStatus, { label: string; dot: string }> = {
  focusing: { label: 'Focusing', dot: 'bg-foreground' },
  'on-break': { label: 'On a break', dot: 'bg-foreground/50' },
  offline: { label: 'Offline', dot: 'bg-foreground/20' },
};

type RangeKey = 'week' | 'today';

const weekTotal = (friend: Friend) => sum(friend.weekMinutes ?? []);
const friendMinutes = (friend: Friend, range: RangeKey) => (range === 'today' ? friend.minutesToday : weekTotal(friend));

export default function FriendsModule() {
  const friends = useNexus((s) => s.friends);
  const dailyLogs = useNexus((s) => s.dailyLogs);
  const subjects = useNexus((s) => s.subjects);
  const settings = useNexus((s) => s.settings);
  const deleteFriend = useNexus((s) => s.deleteFriend);
  const startTimer = useUI((s) => s.startTimer);
  const setActiveModule = useUI((s) => s.setActiveModule);

  const [range, setRange] = useState<RangeKey>('week');
  const [dialog, setDialog] = useState<{ mode: 'add' } | { mode: 'edit'; friend: Friend } | null>(null);
  const [deleting, setDeleting] = useState<Friend | null>(null);

  const today = todayKey();
  const myToday = dayTotalMinutes(dailyLogs[today]);
  const weekKeys = useMemo(() => eachDayKeys(startOfWeek(new Date()), new Date()), []);
  const myWeek = useMemo(() => sum(weekKeys.map((k) => dayTotalMinutes(dailyLogs[k]))), [weekKeys, dailyLogs]);

  const mine = range === 'today' ? myToday : myWeek;

  const leaderboard = useMemo(() => {
    const rows = [
      { id: 'you', name: 'You', minutes: mine, isYou: true },
      ...friends.map((f) => ({
        id: f.id, name: f.name, minutes: friendMinutes(f, range), isYou: false,
      })),
    ];
    return rows.sort((a, b) => b.minutes - a.minutes);
  }, [friends, mine, range]);

  const friendTotal = useMemo(() => sum(friends.map((f) => friendMinutes(f, range))), [friends, range]);
  const best = leaderboard[0];
  const leader = best && !best.isYou ? best : null;

  const openCookieCard = () => {
    usePopups.getState().push(friendsContributionPopup(resolveGpayNumber(settings)));
  };

  const startTogether = () => {
    const subject = subjects[0];
    if (!subject) {
      toast.error('Add a subject first', { description: 'Settings → Subjects' });
      setActiveModule('settings');
      return;
    }
    startTimer(subject.id);
    setActiveModule('sessions');
    toast.success(`Focus block started · ${subject.name}`, { description: 'Their status is your note — the timer is yours.' });
  };

  const nudge = async (friend: Friend) => {
    const message = `Hey ${friend.name} — one more block? I'm starting a ${subjects[0]?.name ?? 'focus'} session now.`;
    try {
      await navigator.clipboard.writeText(message);
      toast.success('Nudge copied', { description: 'Paste it to them — nothing is sent from here.' });
    } catch {
      toast.info(message);
    }
  };

  return (
    <div className="space-y-5">
      <ModuleHeader
        icon={Users}
        title={moduleMeta('friends').label}
        subtitle={moduleMeta('friends').blurb}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              onClick={openCookieCard}
              aria-label="Support the app — optional UPI contribution"
            >
              <Cookie className="h-3.5 w-3.5" aria-hidden="true" /> Buy a cookie
            </Button>
            <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setDialog({ mode: 'add' })}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add friend
            </Button>
          </>
        }
      />

      {/* Build state + optional support, above the working stub UI */}
      <UnderDevDonateBanner feature="friends" />

      {/* Your day vs theirs */}
      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-3">
        <div className="glass rounded-2xl p-4">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">You · {range === 'today' ? 'today' : 'this week'}</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums">{minutesToHM(mine)}</p>
          <p className="mt-1 text-xs text-muted-foreground">{range === 'today' ? 'focused today' : `${minutesToHM(myToday)} today`}</p>
        </div>
        <div className="glass rounded-2xl p-4">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Friends combined</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums">{minutesToHM(friendTotal)}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {friends.length} {friends.length === 1 ? 'study buddy' : 'study buddies'}
          </p>
        </div>
        <div className="glass rounded-2xl p-4">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Leading</p>
          <p className="mt-2 truncate text-lg font-semibold tracking-tight">{best?.isYou ? 'You' : best?.name ?? '—'}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {leader ? `${minutesToHM(leader.minutes)} ahead of you` : 'Nobody ahead. Keep it that way.'}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented<RangeKey>
          size="sm"
          value={range}
          onChange={setRange}
          options={[
            { value: 'week', label: 'This week' },
            { value: 'today', label: 'Today' },
          ]}
        />
        <p className="text-[11px] text-muted-foreground">Manual log — you update what you know about each person.</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.55fr_1fr]">
        {/* Buddy cards */}
        <section className="space-y-3" aria-label="Study buddies">
          {friends.length === 0 ? (
            <div className="glass rounded-2xl p-4">
              <EmptyState
                icon={Users}
                title="No study buddies yet"
                hint="Add the people you actually study with. Their week sits next to yours, and everything stays on this device."
              >
                <Button size="sm" variant="outline" className="gap-1.5 text-xs" onClick={() => setDialog({ mode: 'add' })}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add your first buddy
                </Button>
              </EmptyState>
            </div>
          ) : (
            friends.map((friend) => {
              const status = STATUS_META[friend.status];
              const week = friend.weekMinutes ?? [];
              const peak = Math.max(1, ...week);
              const ahead = weekTotal(friend) > myWeek;
              return (
                <article key={friend.id} className="glass rounded-2xl p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <ProfileCharacterStage compact config={friend.avatarConfig} skinId={friend.skinId} />
                      <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={cn('h-2 w-2 shrink-0 rounded-full', status.dot, friend.status === 'focusing' && !settings.reduce3d && 'animate-pulse-glow')} aria-hidden="true" />
                        <h2 className="truncate text-sm font-semibold tracking-tight">{friend.name}</h2>
                        <Badge variant="outline" className="shrink-0 text-[10px] text-muted-foreground">{status.label}</Badge>
                      </div>
                      {friend.handle && <p className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">{friend.handle}</p>}
                      {friend.note && <p className="mt-1.5 line-clamp-2 text-xs text-muted-foreground">{friend.note}</p>}
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="font-mono text-lg font-semibold tabular-nums">{minutesToHM(friend.minutesToday)}</p>
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">today</p>
                    </div>
                  </div>

                  {/* Presence rail: 7 bars, oldest → newest */}
                  <div className="mt-3 flex items-end gap-1" aria-hidden="true">
                    {week.map((m, i) => (
                      <div key={i} className="flex-1">
                        <div
                          className={cn('w-full rounded-sm', i === week.length - 1 ? 'bg-foreground/75' : 'bg-foreground/25')}
                          style={{ height: `${Math.max(3, Math.round((m / peak) * 28))}px` }}
                        />
                      </div>
                    ))}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] text-muted-foreground">
                      {minutesToHM(weekTotal(friend))} this week · {friend.streakDays}d streak ·{' '}
                      <span className={ahead ? 'text-foreground' : ''}>{ahead ? 'ahead of you' : 'behind you'}</span>
                    </p>
                    <div className="flex items-center gap-1">
                      <Button variant="outline" size="sm" className="h-7 gap-1 text-[11px]" onClick={startTogether}>
                        <Play className="h-3 w-3" aria-hidden="true" /> Focus
                      </Button>
                      <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => void nudge(friend)} aria-label={`Copy a nudge for ${friend.name}`}>
                        <Copy className="h-3 w-3" aria-hidden="true" />
                      </Button>
                      <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setDialog({ mode: 'edit', friend })} aria-label={`Edit ${friend.name}`}>
                        <Pencil className="h-3 w-3" aria-hidden="true" />
                      </Button>
                      <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" onClick={() => setDeleting(friend)} aria-label={`Remove ${friend.name}`}>
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </section>

        {/* Leaderboard */}
        <section className="glass h-fit rounded-2xl p-4" aria-label="Leaderboard">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold tracking-tight">Leaderboard</h2>
            <Badge variant="outline" className="text-[10px] text-muted-foreground">
              {range === 'today' ? 'Today' : 'This week'}
            </Badge>
          </div>
          <ol className="space-y-1.5">
            {leaderboard.map((row, i) => (
              <li
                key={row.id}
                className={cn(
                  'flex items-center gap-2.5 rounded-xl border px-2.5 py-2',
                  row.isYou ? 'border-foreground/30 bg-foreground/[0.06]' : 'border-border/60 bg-background/40',
                )}
              >
                <span className="w-4 shrink-0 font-mono text-[10px] text-muted-foreground">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate text-xs font-medium">{row.name}</span>
                {row.isYou && <Check className="h-3 w-3 shrink-0 text-foreground" aria-label="You" />}
                <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">{minutesToHM(row.minutes)}</span>
              </li>
            ))}
          </ol>
          <p className="mt-3 flex gap-1.5 text-[10.5px] leading-snug text-muted-foreground">
            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
            Friends are your own notes, not live accounts. Nothing here is uploaded or shared.
          </p>
        </section>
      </div>

      {dialog && (
        <FriendDialog
          key={dialog.mode === 'edit' ? dialog.friend.id : 'new'}
          friend={dialog.mode === 'edit' ? dialog.friend : null}
          onClose={() => setDialog(null)}
        />
      )}

      {deleting && (
        <AlertDialog open onOpenChange={(o) => !o && setDeleting(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Remove {deleting.name}?</AlertDialogTitle>
              <AlertDialogDescription>
                This only removes your notes about them. Nothing is sent anywhere, and they are not notified.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-foreground text-background hover:bg-foreground/90"
                onClick={() => {
                  deleteFriend(deleting.id);
                  toast.success(`${deleting.name} removed`);
                  setDeleting(null);
                }}
              >
                Remove
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}
