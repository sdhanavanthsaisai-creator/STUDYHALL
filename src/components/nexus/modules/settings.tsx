'use client';

import { useMemo, useState } from 'react';
import {
  ArrowRight, Braces, CircleHelp, FileText, GraduationCap, LogOut, Palette, Pencil, Plus, RotateCcw, Settings2,
  SlidersHorizontal, Trash2, TriangleAlert, Trophy, User,
} from 'lucide-react';
import { toast } from 'sonner';
import type { Settings, Subject, SubjectCategory } from '@/lib/nexus/types';
import { THEMES, revealThemeSwitch } from '@/lib/nexus/themes';
import type { CursorStyle, Density, GlassLevel, MotionLevel, PressStyle, RadiusScale } from '@/lib/nexus/motion';
import { CURSOR_STYLES, PRESS_PRESETS } from '@/lib/nexus/motion';
import { useNexus, useUI } from '@/lib/nexus/store';
import { CATEGORY_META, INK_VARS, moduleMeta } from '@/lib/nexus/constants';
import { clamp } from '@/lib/nexus/utils';
import { ModuleHeader } from '../ui-bits';
import { EGG_DEFS, EGG_FLAIRS, EGG_TOTAL, withEggDefaults } from '@/lib/nexus/easter-eggs';
import MoodCard from './settings-mood';
import PersonalizationCard from './settings-personalization';
import { useAccountSession } from '../account-context';
import AiCard from './settings-ai-card';
import ProfileCharacterStage from '@/components/nexus/ProfileCharacterStage';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { hapticPulse } from '@/lib/nexus/feedback';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const DENSITY_OPTIONS: { id: Density; label: string }[] = [
  { id: 'compact', label: 'Compact' },
  { id: 'comfy', label: 'Comfy' },
  { id: 'spacious', label: 'Spacious' },
];
const RADIUS_OPTIONS: { id: RadiusScale; label: string }[] = [
  { id: 'sharp', label: 'Sharp' },
  { id: 'soft', label: 'Soft' },
  { id: 'round', label: 'Round' },
];
const GLASS_OPTIONS: { id: GlassLevel; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'low', label: 'Low' },
  { id: 'full', label: 'Full' },
];
const MOTION_OPTIONS: { id: MotionLevel; label: string }[] = [
  { id: 'full', label: 'Full' },
  { id: 'calm', label: 'Calm' },
  { id: 'off', label: 'Off' },
];
const CURSOR_LABELS: Record<CursorStyle, string> = {
  system: 'System',
  large: 'Large',
  crosshair: 'Crosshair',
  cell: 'Cell',
  dot: 'Dot',
  ring: 'Ring',
};
/* Built from the catalogue, so a new style cannot be left out of the row. */
const CURSOR_OPTIONS = CURSOR_STYLES.map((id) => ({ id, label: CURSOR_LABELS[id] }));

function CardShell({ icon: Icon, title, hint, children, className }: {
  icon: typeof User;
  title: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('glass space-y-4 rounded-2xl p-5', className)}>
      <header className="flex items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-sm font-semibold tracking-tight">{title}</h2>
          {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
        </div>
      </header>
      {children}
    </section>
  );
}

// ─── Profile ──────────────────────────────────────────────────────────────────
function ProfileCard() {
  const profile = useNexus((s) => s.profile);
  const setProfile = useNexus((s) => s.setProfile);

  return (
    <CardShell icon={User} title="Profile" hint="Auto-saves as you type">
      <ProfileCharacterStage useEquipped />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="pf-name" className="text-xs">Name</Label>
          <Input id="pf-name" value={profile.name} onChange={(e) => setProfile({ name: e.target.value })} className="h-9 text-sm" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pf-sem" className="text-xs">Semester (1–8)</Label>
          <Input
            id="pf-sem" type="number" min={1} max={8} value={profile.semester}
            onChange={(e) => setProfile({ semester: clamp(Math.round(Number(e.target.value) || 1), 1, 8) })}
            className="h-9 font-mono text-sm"
          />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="pf-uni" className="text-xs">University</Label>
          <Input id="pf-uni" value={profile.university} onChange={(e) => setProfile({ university: e.target.value })} className="h-9 text-sm" />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="pf-degree" className="text-xs">Degree</Label>
          <Input id="pf-degree" value={profile.degree} onChange={(e) => setProfile({ degree: e.target.value })} className="h-9 text-sm" />
        </div>
      </div>

      <div className="space-y-4 pt-1">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium">Daily study target</span>
            <span className="font-mono text-xs text-primary">{profile.dailyTargetHours}h / day</span>
          </div>
          <Slider
            min={1} max={10} step={0.5}
            value={[profile.dailyTargetHours]}
            onValueChange={(v) => setProfile({ dailyTargetHours: v[0] ?? profile.dailyTargetHours })}
            aria-label="Daily study target hours"
          />
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium">Weekly coding target</span>
            <span className="font-mono text-xs text-primary">{profile.weeklyCodingTargetHours}h / week</span>
          </div>
          <Slider
            min={5} max={40} step={1}
            value={[profile.weeklyCodingTargetHours]}
            onValueChange={(v) => setProfile({ weeklyCodingTargetHours: v[0] ?? profile.weeklyCodingTargetHours })}
            aria-label="Weekly coding target hours"
          />
        </div>
      </div>
    </CardShell>
  );
}

// ─── Appearance ───────────────────────────────────────────────────────────────
function AppearanceCard() {
  const theme = useNexus((s) => s.settings.theme);
  const setSetting = useNexus((s) => s.setSetting);

  return (
    <CardShell icon={Palette} title="Appearance" hint={`${THEMES.length} hand-tuned moods`}>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {THEMES.map((t) => (
          <button
            key={t.id}
            onClick={(event) =>
              revealThemeSwitch(t.id, () => setSetting({ theme: t.id }), { x: event.clientX, y: event.clientY })
            }
            aria-pressed={theme === t.id}
            className={cn(
              'rounded-xl border p-2.5 text-left transition-all',
              theme === t.id
                ? 'border-primary/60 ring-2 ring-primary'
                : 'border-border/60 hover:border-primary/30',
            )}
          >
            {/* A live miniature of the mood, drawn from the three colours it
                declares: a title rail, a card with two lines of text, and a
                primary button. Same stock each student gets once they pick. */}
            <span
              className="flex h-16 flex-col gap-1 overflow-hidden rounded-lg border p-1.5"
              style={{ backgroundColor: t.swatches[0], borderColor: t.swatches[2] }}
              aria-hidden="true"
            >
              <span className="flex items-center gap-1">
                <span className="block h-1 w-1 rounded-full" style={{ backgroundColor: t.swatches[1] }} />
                <span className="block h-1 flex-1 rounded-full" style={{ backgroundColor: t.swatches[1], opacity: 0.35 }} />
              </span>
              <span
                className="flex flex-1 flex-col justify-center gap-1 rounded-md border px-1.5"
                style={{
                  backgroundColor: `color-mix(in oklab, ${t.swatches[0]} 88%, ${t.swatches[1]})`,
                  borderColor: t.swatches[2],
                }}
              >
                <span className="block h-1 w-10 rounded-full" style={{ backgroundColor: t.swatches[1] }} />
                <span className="block h-1 w-7 rounded-full" style={{ backgroundColor: t.swatches[2], opacity: 0.8 }} />
              </span>
              <span className="flex items-center justify-between">
                <span className="block h-2 w-9 rounded-full" style={{ backgroundColor: t.swatches[1] }} />
                <span className="block h-2 w-2 rounded-full" style={{ backgroundColor: t.swatches[2] }} />
              </span>
            </span>
            <p className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-medium leading-tight">
              {t.label}
              {t.isNew && (
                <Badge variant="secondary" className="px-1.5 py-0 text-[9px] uppercase tracking-wide">New</Badge>
              )}
            </p>
            <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground">{t.blurb}</p>
          </button>
        ))}
      </div>
    </CardShell>
  );
}

// ─── Feel: density, corners, glass, motion, click feedback ────────────────────
function LeverRow<T extends string>({
  label,
  hint,
  value,
  options,
  onChange,
}: {
  label: string;
  hint: string;
  value: T;
  options: { id: T; label: string }[];
  onChange: (id: T) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-xs font-medium">{label}</p>
        <p className="text-[10px] text-muted-foreground">{hint}</p>
      </div>
      <div className="grid grid-cols-3 gap-1 rounded-xl border border-border/50 bg-muted/20 p-1">
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            onClick={() => onChange(option.id)}
            aria-pressed={value === option.id}
            className={cn(
              'rounded-lg px-2 py-1.5 text-[11px] transition-colors',
              value === option.id
                ? 'bg-foreground text-background'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function FeelCard() {
  const settings = useNexus((s) => s.settings);
  const setSetting = useNexus((s) => s.setSetting);
  const { density, radius, glass, motion, cursor } = settings;
  const pressDef = PRESS_PRESETS.find((p) => p.id === settings.press) ?? null;

  return (
    <CardShell icon={SlidersHorizontal} title="Feel" hint="Density, corners, glass, motion and click feedback">
      <LeverRow label="Density" hint="spacing only" value={density} options={DENSITY_OPTIONS} onChange={(id) => setSetting({ density: id })} />
      <LeverRow label="Corners" hint="radius scale" value={radius} options={RADIUS_OPTIONS} onChange={(id) => setSetting({ radius: id })} />
      <LeverRow label="Glass" hint="blur depth" value={glass} options={GLASS_OPTIONS} onChange={(id) => setSetting({ glass: id })} />
      <LeverRow label="Motion" hint="full · calm · off" value={motion} options={MOTION_OPTIONS} onChange={(id) => setSetting({ motion: id })} />
      <LeverRow label="Cursor" hint="pointer shape" value={cursor} options={CURSOR_OPTIONS} onChange={(id) => setSetting({ cursor: id })} />

      <div className="space-y-1.5 rounded-xl border border-border/50 bg-muted/20 px-3 py-2.5">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-xs font-medium">Press effect</p>
          <p className="text-[10px] text-muted-foreground">used by every button</p>
        </div>
        <div
          role="group"
          aria-label="Press effect"
          className="slim-scroll grid max-h-44 grid-cols-3 content-start gap-1 overflow-y-auto rounded-lg border border-border/40 p-1 [grid-auto-rows:1.75rem] [scrollbar-gutter:stable]"
        >
          <button
            type="button"
            onClick={() => setSetting({ press: 'auto' })}
            aria-pressed={settings.press === 'auto'}
            className={cn(
              'col-span-3 rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors',
              settings.press === 'auto' ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            Mixed (each label its own)
          </button>
          {PRESS_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => setSetting({ press: preset.id })}
              aria-pressed={settings.press === preset.id}
              title={preset.note}
              className={cn(
                'flex items-center justify-center rounded-md px-1.5 text-center text-[11px] leading-tight transition-colors',
                settings.press === preset.id
                  ? 'bg-foreground text-background'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {preset.label}
            </button>
          ))}
        </div>
        {/* Two lines are reserved: the note changes length with the effect, and
            without this the Click sounds and Haptics cards below jumped. */}
        <p className="min-h-8 text-[11px] text-muted-foreground">
          {pressDef ? `${pressDef.note} Tap any button below to feel it.` : 'Each label picks its own effect. Tap one to use it everywhere.'}
        </p>
      </div>

      <div className="flex items-center justify-between gap-3 rounded-xl border border-border/50 bg-muted/20 px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-xs font-medium">Click sounds</p>
          <p className="text-[11px] text-muted-foreground">A short synthesized tick on each press. Starts on the press itself.</p>
        </div>
        <Switch
          checked={settings.pressSounds}
          onCheckedChange={(v) => setSetting({ pressSounds: v })}
          aria-label="Toggle click sounds"
        />
      </div>
      <div className="flex items-center justify-between gap-3 rounded-xl border border-border/50 bg-muted/20 px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-xs font-medium">Haptics</p>
          <p className="text-[11px] text-muted-foreground">
            A short beat per press: light for taps, two beats for a save, three for a delete, and a
            longer pattern when the daily streak lands. Phones with a vibration motor only.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 rounded-lg px-2 text-[11px]"
            onClick={() => {
              hapticPulse('success');
              toast.info('Haptics test', { description: 'A phone with a vibration motor buzzes twice.' });
            }}
          >
            Test
          </Button>
          <Switch
            checked={settings.haptics}
            onCheckedChange={(v) => setSetting({ haptics: v })}
            aria-label="Toggle haptics"
          />
        </div>
      </div>

      <Button asChild variant="outline" size="sm" className="w-full rounded-xl text-xs">
        <a href="/motion-gallery">Open the press gallery</a>
      </Button>
    </CardShell>
  );
}

// ─── Preferences ──────────────────────────────────────────────────────────────
function PreferencesCard() {
  const settings = useNexus((s) => s.settings);
  const setSetting = useNexus((s) => s.setSetting);

  return (
    <CardShell icon={SlidersHorizontal} title="Preferences" hint="Small delights & battery savings">
      <div className="flex items-center justify-between gap-3 rounded-xl border border-border/50 bg-muted/20 px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-xs font-medium">Celebrate milestones with confetti</p>
          <p className="text-[11px] text-muted-foreground">Canvas confetti on streak milestones & perfect days.</p>
        </div>
        <Switch
          checked={settings.confettiEnabled}
          onCheckedChange={(v) => setSetting({ confettiEnabled: v })}
          aria-label="Toggle confetti"
        />
      </div>
      <div className="flex items-center justify-between gap-3 rounded-xl border border-border/50 bg-muted/20 px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-xs font-medium">Reduce 3D motion (saves battery)</p>
          <p className="text-[11px] text-muted-foreground">Tones down the dashboard&apos;s 3D hero animations.</p>
        </div>
        <Switch
          checked={settings.reduce3d}
          onCheckedChange={(v) => setSetting({ reduce3d: v })}
          aria-label="Toggle reduced 3D motion"
        />
      </div>
    </CardShell>
  );
}

// ─── Explorer (hidden discoveries) ─────────────────———————————————
function ExplorerCard() {
  const raw = useNexus((s) => s.easterEggs);
  const setEquippedFlair = useNexus((s) => s.setEquippedFlair);
  const eggs = withEggDefaults(raw);
  const found = eggs.discoveredIds.length;

  return (
    <CardShell icon={Trophy} title="Explorer" hint="Hidden secrets & rewards">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium">{found} / {EGG_TOTAL} hidden secrets found</p>
        <span className="font-mono text-xs text-muted-foreground">{eggs.xp} XP</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={found} aria-valuemin={0} aria-valuemax={EGG_TOTAL}>
        <div className="h-full rounded-full bg-foreground/70 transition-all duration-700" style={{ width: `${Math.round((found / EGG_TOTAL) * 100)}%` }} />
      </div>

      <ul className="space-y-1">
        {EGG_DEFS.map((egg) => {
          const unlocked = eggs.discoveredIds.includes(egg.id);
          return (
            <li key={egg.id} className="flex items-start gap-2 text-[11px]">
              <span aria-hidden="true" className={cn('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', unlocked ? 'bg-foreground' : 'bg-muted-foreground/30')} />
              <span className="min-w-0">
                <span className={cn('font-medium', !unlocked && 'text-muted-foreground')}>{unlocked ? egg.title : 'Hidden secret'}</span>
                <span className="text-muted-foreground"> · {egg.feature}</span>
                {unlocked && <span className="block text-muted-foreground">{egg.secret}</span>}
              </span>
            </li>
          );
        })}
      </ul>

      <div>
        <p className="mb-1.5 text-xs font-medium">Frame for your streak pill</p>
        <div className="flex flex-wrap gap-1.5">
          {EGG_FLAIRS.map((f) => {
            const locked = f.id !== 'none' && !eggs.grandRewardUnlocked;
            return (
              <button
                key={f.id}
                type="button"
                disabled={locked}
                data-flair={f.id === 'none' ? undefined : f.id}
                onClick={() => setEquippedFlair(f.id)}
                aria-pressed={eggs.equippedFlair === f.id}
                className={cn(
                  'rounded-lg border border-border/60 px-2.5 py-1.5 text-[11px] font-medium transition-colors',
                  locked ? 'cursor-not-allowed opacity-40' : 'hover:bg-muted/50',
                  eggs.equippedFlair === f.id && 'bg-muted',
                )}
              >
                {f.label}
              </button>
            );
          })}
        </div>
        <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
          {eggs.grandRewardUnlocked
            ? 'Pick any frame. It is saved with your workspace and synced like every other setting.'
            : 'Find all eight secrets to unlock the Founder’s Gold, Holo and Neon frames.'}
        </p>
      </div>
    </CardShell>
  );
}

// ─── Subject add / edit dialog ────────────────────────────────────────────────
function SubjectDialog({ initial, onClose }: { initial: Subject | null; onClose: () => void }) {
  const addSubject = useNexus((s) => s.addSubject);
  const updateSubject = useNexus((s) => s.updateSubject);
  const [name, setName] = useState(initial?.name ?? '');
  const [category, setCategory] = useState<SubjectCategory>(initial?.category ?? 'college');
  const [color, setColor] = useState(initial?.color ?? INK_VARS[0]);

  const save = () => {
    if (!name.trim()) {
      toast.error('Subject name is required');
      return;
    }
    if (initial) {
      updateSubject(initial.id, { name: name.trim(), category, color });
      toast.success(`Subject "${name.trim()}" updated`);
    } else {
      addSubject(name.trim(), category, color);
      toast.success(`Subject "${name.trim()}" added`);
    }
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{initial ? 'Edit subject' : 'Add subject'}</DialogTitle>
          <DialogDescription>Subjects power the daily tracker, analytics and sessions.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="sub-name" className="text-xs">Name</Label>
            <Input id="sub-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Operating Systems" className="h-9 text-sm" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sub-category" className="text-xs">Category</Label>
            <Select value={category} onValueChange={(v) => setCategory(v as SubjectCategory)}>
              <SelectTrigger id="sub-category" className="h-9 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(Object.entries(CATEGORY_META) as [SubjectCategory, { label: string; color: string }][]).map(([cat, meta]) => (
                  <SelectItem key={cat} value={cat} className="text-xs">{meta.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <span className="text-xs font-medium">Color</span>
            <div className="flex flex-wrap gap-1.5">
              {INK_VARS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  aria-label={`Use color ${c}`}
                  aria-pressed={color === c}
                  className={cn('h-7 w-7 rounded-full transition-transform hover:scale-110', color === c && 'ring-2 ring-primary ring-offset-2 ring-offset-background')}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>{initial ? 'Save changes' : 'Add subject'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Subjects manager ─────────────────────────────────────────────────────────
function SubjectsCard() {
  const subjects = useNexus((s) => s.subjects);
  const deleteSubject = useNexus((s) => s.deleteSubject);
  const [dialog, setDialog] = useState<{ mode: 'add' } | { mode: 'edit'; subject: Subject } | null>(null);
  const [deleting, setDeleting] = useState<Subject | null>(null);

  return (
    <CardShell icon={GraduationCap} title="Subjects manager" hint={`${subjects.length} subjects across college, coding & life`}>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {subjects.map((s) => {
          const meta = CATEGORY_META[s.category];
          return (
            <div key={s.id} className="flex min-w-0 items-center gap-2 rounded-xl border border-border/50 bg-muted/20 px-3 py-2">
              <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: s.color }} aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-xs font-medium">{s.name}</span>
              <Badge variant="outline" className="shrink-0 text-[9px]" style={{ color: meta.color, borderColor: `color-mix(in srgb, ${meta.color} 33%, transparent)` }}>
                {meta.label}
              </Badge>
              <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0" onClick={() => setDialog({ mode: 'edit', subject: s })} aria-label={`Edit ${s.name}`}>
                <Pencil className="h-3 w-3" />
              </Button>
              <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0 text-foreground font-medium hover:bg-foreground/[0.08]" onClick={() => setDeleting(s)} aria-label={`Delete ${s.name}`}>
                <Trash2 className="h-3 w-3" />
              </Button>
            </div>
          );
        })}
      </div>
      <div>
        <Button size="sm" onClick={() => setDialog({ mode: 'add' })}>
          <Plus className="h-3.5 w-3.5" /> Add Subject
        </Button>
      </div>

      {dialog && (
        <SubjectDialog
          key={dialog.mode === 'edit' ? dialog.subject.id : 'new'}
          initial={dialog.mode === 'edit' ? dialog.subject : null}
          onClose={() => setDialog(null)}
        />
      )}
      {deleting && (
        <AlertDialog open onOpenChange={(o) => !o && setDeleting(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete “{deleting.name}”?</AlertDialogTitle>
              <AlertDialogDescription>
                Daily logs using this subject will be cleaned, and its sessions will be removed. This action cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-foreground text-background hover:bg-foreground/90"
                onClick={() => {
                  deleteSubject(deleting.id);
                  toast.success(`Subject "${deleting.name}" removed`);
                  setDeleting(null);
                }}
              >
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </CardShell>
  );
}

// ─── DSA ──────────────────────────────────────────────────────────────────────
function DsaCard() {
  const dsaActive = useNexus((s) => s.dsaActive);
  const toggleDsa = useNexus((s) => s.toggleDsa);

  return (
    <CardShell icon={Braces} title="DSA tracking" hint="Problem grind module">
      <div className="flex items-center justify-between gap-3 rounded-xl border border-border/50 bg-muted/20 px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-xs font-medium">Unlock DSA tracking mode</p>
          <p className="text-[11px] text-muted-foreground">
            Adds the 13-topic curriculum with problem counters, difficulty split and mastery bars. Recommended after Semester 1.
          </p>
        </div>
        <Switch checked={dsaActive} onCheckedChange={toggleDsa} aria-label="Toggle DSA mode" />
      </div>
      <p className="text-[11px] text-muted-foreground">
        {dsaActive
          ? 'DSA module is live — manage topics from the DSA Plan module.'
          : 'The DSA Plan module stays locked while this is off.'}
      </p>
    </CardShell>
  );
}

// ─── Legal ────────────────────────────────────────────────────────────────────
const LEGAL_LINKS = [
  { href: '/terms', label: 'Terms of Service', hint: 'Account, free service and acceptable use' },
  { href: '/privacy', label: 'Privacy Policy', hint: 'What we store, why, and your rights' },
  { href: '/refund-policy', label: 'Refunds', hint: 'Optional contributions and refunds' },
  { href: '/contact', label: 'Contact & Grievance', hint: 'Support and formal complaints' },
  { href: '/support', label: 'Support Study Hall', hint: 'Optional contribution — unlocks nothing' },
];

function LegalCard() {
  return (
    <CardShell icon={FileText} title="Legal & support" hint="Open in a new tab">
      <div className="space-y-2">
        {LEGAL_LINKS.map((link) => (
          <a
            key={link.href}
            href={link.href}
            target="_blank"
            rel="noreferrer noopener"
            className="flex items-center justify-between gap-3 rounded-xl border border-border/50 bg-muted/20 px-3 py-2.5 transition-colors hover:border-foreground/30 hover:bg-muted/30"
          >
            <span className="min-w-0">
              <span className="block text-xs font-medium">{link.label}</span>
              <span className="block truncate text-[11px] text-muted-foreground">{link.hint}</span>
            </span>
            <span className="shrink-0 font-mono text-[10px] text-muted-foreground">↗</span>
          </a>
        ))}
      </div>
    </CardShell>
  );
}

// ─── Danger zone ──────────────────────────────────────────────────────────────
function DangerCard() {
  const state = useNexus();
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmWipe, setConfirmWipe] = useState(false);

  const kb = useMemo(() => {
    const { _hydrated: _h, setHydrated: _sh, ...rest } = state;
    void _h;
    void _sh;
    return (JSON.stringify(rest).length / 1024).toFixed(1);
  }, [state]);

  return (
    <section className="space-y-4 rounded-2xl border border-foreground/25 bg-foreground/[0.04] p-5">
      <header className="flex items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-foreground/[0.08] text-foreground">
          <TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-sm font-semibold tracking-tight">Danger zone</h2>
          <p className="text-[11px] text-muted-foreground">Irreversible data operations — handle with care.</p>
        </div>
      </header>

      <p className="text-[11px] text-muted-foreground">
        ~{kb} KB stored locally (browser localStorage on this device — nothing ever leaves it).
      </p>

      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => setConfirmReset(true)}>
          <RotateCcw className="h-3.5 w-3.5" /> Reset to sample data
        </Button>
        <Button variant="destructive" size="sm" onClick={() => setConfirmWipe(true)}>
          <Trash2 className="h-3.5 w-3.5" /> Wipe all data
        </Button>
      </div>

      {confirmReset && (
        <AlertDialog open onOpenChange={(o) => !o && setConfirmReset(false)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Reset to sample data?</AlertDialogTitle>
              <AlertDialogDescription>
                This replaces your current workspace with the built-in demo dataset — 56 days of logs, tasks, habits, skills and more. Your current data will be lost.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  state.resetToSeed();
                  toast.success('Sample data restored');
                  setConfirmReset(false);
                }}
              >
                Reset
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}

      {confirmWipe && (
        <AlertDialog open onOpenChange={(o) => !o && setConfirmWipe(false)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Wipe all data?</AlertDialogTitle>
              <AlertDialogDescription>
                Every log, session, task, habit, note and project will be erased and replaced with an empty workspace. Consider downloading a JSON backup first (Reports → JSON backup).
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-foreground text-background hover:bg-foreground/90"
                onClick={() => {
                  state.clearAllData();
                  toast.success('All data wiped — fresh start');
                  setConfirmWipe(false);
                }}
              >
                Wipe everything
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </section>
  );
}

// ─── Help ─────────────────────────────────────────────────────────────────────
function HelpCard() {
  const setHelpOpen = useUI((s) => s.setHelpOpen);

  return (
    <CardShell icon={CircleHelp} title="Help" hint="Plain-language guide">
      <Button variant="outline" size="sm" className="w-full justify-between" onClick={() => setHelpOpen(true)}>
        How Study Hall works
        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="w-full justify-between"
        onClick={() => useNexus.getState().setSetting({ featureTourSeen: '' })}
      >
        Show the feature tour again
        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
      </Button>
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        What each module is for, where to record different kinds of work, and what the jargon means.
      </p>
    </CardShell>
  );
}

// ─── Module ───────────────────────────────────────────────────────────────────
function AccountCard() {
  const account = useAccountSession();
  // No cloud session (demo mode, or no account service): nothing to show here.
  if (!account) return null;
  return (
    <CardShell icon={User} title="Account" hint="Cloud session">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-xs font-medium">{account.email}</p>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Your workspace syncs to this account across devices.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="h-8 gap-1.5 rounded-lg"
          onClick={() => void account.signOut()}
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          Sign out
        </Button>
      </div>
    </CardShell>
  );
}

export default function SettingsModule() {
  return (
    <div className="space-y-6">
      <ModuleHeader
        icon={Settings2}
        title={moduleMeta('settings').label}
        subtitle={moduleMeta('settings').blurb}
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <PersonalizationCard />
        <ProfileCard />
        <AccountCard />
        <AppearanceCard />
        <FeelCard />
        <PreferencesCard />
        <ExplorerCard />
        <MoodCard />
        <AiCard />
        <DsaCard />
        <HelpCard />
        <LegalCard />
      </div>
      <SubjectsCard />
      <DangerCard />
    </div>
  );
}
