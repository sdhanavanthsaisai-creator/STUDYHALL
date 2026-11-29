'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useNexus } from '@/lib/nexus/store';
import type { Friend, FriendStatus } from '@/lib/nexus/types';

const STATUS_LABEL: Record<FriendStatus, string> = {
  focusing: 'Focusing now',
  'on-break': 'On a break',
  offline: 'Offline',
};

/** Add or edit a study buddy. Local-first: these are the user's own notes. */
export default function FriendDialog({ friend, onClose }: { friend: Friend | null; onClose: () => void }) {
  const addFriend = useNexus((s) => s.addFriend);
  const updateFriend = useNexus((s) => s.updateFriend);

  const [name, setName] = useState(friend?.name ?? '');
  const [handle, setHandle] = useState(friend?.handle ?? '');
  const [status, setStatus] = useState<FriendStatus>(friend?.status ?? 'offline');
  const [minutes, setMinutes] = useState(String(friend?.minutesToday ?? 0));
  const [streak, setStreak] = useState(String(friend?.streakDays ?? 0));
  const [note, setNote] = useState(friend?.note ?? '');

  const save = () => {
    const clean = name.trim();
    if (!clean) {
      toast.error('A name is required');
      return;
    }
    const patch = {
      name: clean,
      handle: handle.trim(),
      status,
      minutesToday: Math.max(0, Number.parseInt(minutes, 10) || 0),
      streakDays: Math.max(0, Number.parseInt(streak, 10) || 0),
      note: note.trim(),
    };
    if (friend) {
      updateFriend(friend.id, patch);
      toast.success(`${clean} updated`);
    } else {
      addFriend(patch);
      toast.success(`${clean} added`);
    }
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{friend ? 'Edit study buddy' : 'Add a study buddy'}</DialogTitle>
          <DialogDescription>
            Kept on this device (and in your account snapshot). Nothing is sent to them — you fill in what you know.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Label htmlFor="friend-name" className="text-xs">Name</Label>
              <Input id="friend-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ishaan" className="h-9 text-sm" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="friend-handle" className="text-xs">Handle</Label>
              <Input id="friend-handle" value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="@ishaan" className="h-9 font-mono text-xs" />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="friend-status" className="text-xs">Right now</Label>
            <Select value={status} onValueChange={(v) => setStatus(v as FriendStatus)}>
              <SelectTrigger id="friend-status" className="h-9 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(Object.keys(STATUS_LABEL) as FriendStatus[]).map((s) => (
                  <SelectItem key={s} value={s} className="text-xs">{STATUS_LABEL[s]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Label htmlFor="friend-minutes" className="text-xs">Minutes today</Label>
              <Input id="friend-minutes" type="number" min={0} step={5} value={minutes} onChange={(e) => setMinutes(e.target.value)} className="h-9 font-mono text-xs tabular-nums" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="friend-streak" className="text-xs">Streak (days)</Label>
              <Input id="friend-streak" type="number" min={0} value={streak} onChange={(e) => setStreak(e.target.value)} className="h-9 font-mono text-xs tabular-nums" />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="friend-note" className="text-xs">What they are working on</Label>
            <Textarea id="friend-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Graphs this week, then React." className="resize-none text-xs" />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>{friend ? 'Save changes' : 'Add buddy'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
