'use client';

/**
 * MoodCard — the voice of the app. Mood presets shape every automatic note
 * (entry prompt, random nudge copy), intensity and quiet hours shape when it
 * speaks, and the UPI field feeds the optional Friends contribution card.
 */

import { useState } from 'react';
import { BellRing, Cookie, MoonStar, Sparkles, Volume2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Segmented } from '../ui-bits';
import { useNexus } from '@/lib/nexus/store';
import { usePopups } from '@/lib/nexus/popup-store';
import { MOOD_META, INTENSITY_META, POPUP_COOLDOWNS, GPAY_FALLBACK } from '@/lib/nexus/constants';
import { pickMoodMessage } from '@/lib/nexus/popups';
import type { ClockStyle, PopupIntensity, PopupMood } from '@/lib/nexus/types';
import { cn } from '@/lib/utils';

export default function MoodCard() {
  const settings = useNexus((s) => s.settings);
  const setSetting = useNexus((s) => s.setSetting);
  const history = usePopups((s) => s.history);
  const [upiDraft, setUpiDraft] = useState(settings.gpayNumber);

  const preview = (mood: PopupMood) => {
    usePopups.getState().push({ ...pickMoodMessage(mood, []), id: `preview-${Date.now()}` });
  };

  const saveUpi = () => {
    setSetting({ gpayNumber: upiDraft.trim() });
    toast.success(upiDraft.trim() ? 'UPI id saved' : 'UPI id cleared');
  };

  return (
    <section className="glass space-y-4 rounded-2xl p-5" aria-labelledby="mood-card-title">
      <header className="flex items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
        <div>
          <h2 id="mood-card-title" className="text-sm font-semibold tracking-tight">Mood &amp; pop-ups</h2>
          <p className="text-[11px] text-muted-foreground">The voice of the app, and how often it speaks</p>
        </div>
      </header>

      {/* Mood */}
      <div className="space-y-2">
        <p className="text-xs font-medium">Voice</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {MOOD_META.map((mood) => (
            <button
              key={mood.id}
              type="button"
              onClick={() => {
                setSetting({ popupMood: mood.id });
                preview(mood.id);
              }}
              aria-pressed={settings.popupMood === mood.id}
              className={cn(
                'rounded-xl border p-2.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
                settings.popupMood === mood.id
                  ? 'border-foreground/40 bg-foreground/[0.06]'
                  : 'border-border/60 hover:border-foreground/25',
              )}
            >
              <span className="block text-[11px] font-semibold">{mood.label}</span>
              <span className="mt-0.5 block text-[10px] leading-snug text-muted-foreground">{mood.hint}</span>
            </button>
          ))}
        </div>
      </div>

      {/* On/off + intensity */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3 rounded-xl border border-border/50 bg-muted/20 px-3 py-2.5">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-xs font-medium"><BellRing className="h-3 w-3" aria-hidden="true" /> Pop-ups</p>
            <p className="text-[11px] text-muted-foreground">Notes while you work — never modal, always dismissible.</p>
          </div>
          <Switch
            checked={settings.popupsEnabled}
            onCheckedChange={(v) => setSetting({ popupsEnabled: v })}
            aria-label="Toggle pop-ups"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/50 bg-muted/20 px-3 py-2.5">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-xs font-medium"><Volume2 className="h-3 w-3" aria-hidden="true" /> Intensity</p>
            <p className="text-[11px] text-muted-foreground">
              {INTENSITY_META.find((i) => i.id === settings.popupIntensity)?.hint}
            </p>
          </div>
          <Segmented<PopupIntensity>
            size="sm"
            value={settings.popupIntensity}
            onChange={(v) => setSetting({ popupIntensity: v })}
            options={INTENSITY_META.map((i) => ({ value: i.id, label: i.label }))}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/50 bg-muted/20 px-3 py-2.5">
          <div className="min-w-0">
            <p className="text-xs font-medium">Minimum gap between notes</p>
            <p className="text-[11px] text-muted-foreground">Intensity scales this up or down.</p>
          </div>
          <Select
            value={String(settings.popupCooldownMin)}
            onValueChange={(v) => setSetting({ popupCooldownMin: Number.parseInt(v, 10) || 10 })}
          >
            <SelectTrigger className="h-8 w-24 text-xs" aria-label="Pop-up cooldown"><SelectValue /></SelectTrigger>
            <SelectContent>
              {POPUP_COOLDOWNS.map((m) => (
                <SelectItem key={m} value={String(m)} className="text-xs">{m} min</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Quiet hours */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/50 bg-muted/20 px-3 py-2.5">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-medium"><MoonStar className="h-3 w-3" aria-hidden="true" /> Quiet hours</p>
          <p className="text-[11px] text-muted-foreground">No automatic notes overnight. The entry prompt still works.</p>
        </div>
        <div className="flex items-center gap-2">
          <Input
            type="time"
            value={settings.quietStart}
            onChange={(e) => setSetting({ quietStart: e.target.value })}
            aria-label="Quiet hours start"
            className="h-8 w-[6.5rem] font-mono text-[11px]"
          />
          <span className="text-[11px] text-muted-foreground">to</span>
          <Input
            type="time"
            value={settings.quietEnd}
            onChange={(e) => setSetting({ quietEnd: e.target.value })}
            aria-label="Quiet hours end"
            className="h-8 w-[6.5rem] font-mono text-[11px]"
          />
          <Switch
            checked={settings.quietHoursEnabled}
            onCheckedChange={(v) => setSetting({ quietHoursEnabled: v })}
            aria-label="Toggle quiet hours"
          />
        </div>
      </div>

      {/* Focus clock style */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/50 bg-muted/20 px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-xs font-medium">Focus clock</p>
          <p className="text-[11px] text-muted-foreground">Reduce 3D motion always uses the minimal dial.</p>
        </div>
        <Segmented<ClockStyle>
          size="sm"
          value={settings.clockStyle}
          onChange={(v) => setSetting({ clockStyle: v })}
          options={[
            { value: 'bezel', label: 'Bezel' },
            { value: 'minimal', label: 'Minimal' },
          ]}
        />
      </div>

      {/* UPI for the optional contribution card */}
      <div className="space-y-2 rounded-xl border border-border/50 bg-muted/20 px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-xs font-medium"><Cookie className="h-3 w-3" aria-hidden="true" /> UPI id for the cookie card</p>
          {GPAY_FALLBACK && !settings.gpayNumber && (
            <Badge variant="outline" className="text-[9px] text-muted-foreground">Using env default</Badge>
          )}
        </div>
        <div className="flex gap-2">
          <Label htmlFor="gpay-number" className="sr-only">UPI id</Label>
          <Input
            id="gpay-number"
            value={upiDraft}
            onChange={(e) => setUpiDraft(e.target.value)}
            onBlur={saveUpi}
            onKeyDown={(e) => {
              if (e.key === 'Enter') saveUpi();
            }}
            placeholder="name@okhdfcbank"
            autoComplete="off"
            spellCheck={false}
            className="h-9 flex-1 font-mono text-xs"
          />
          <Button variant="outline" size="sm" className="h-9" onClick={saveUpi}>Save</Button>
        </div>
        <p className="text-[10.5px] leading-snug text-muted-foreground">
          Shown on the optional contribution card in Friends. Leave it empty to hide the address — nothing is charged, ever.
        </p>
      </div>

      {/* Test + history */}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          className="h-8 gap-1.5 text-xs"
          onClick={() => window.dispatchEvent(new CustomEvent('nexus:test-popup'))}
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Test mood pop-up
        </Button>
      </div>

      {history.length > 0 && (
        <details className="rounded-xl border border-border/50 bg-muted/10 px-3 py-2">
          <summary className="cursor-pointer text-[11px] text-muted-foreground">Recent notes ({history.length})</summary>
          <ul className="mt-2 space-y-1.5">
            {history.map((h) => (
              <li key={`${h.id}-${h.at}`} className="line-clamp-2 text-[11px] text-muted-foreground">
                {h.text}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
