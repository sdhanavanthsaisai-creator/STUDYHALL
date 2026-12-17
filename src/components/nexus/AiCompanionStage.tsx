'use client';

// ─── AI Coach companion stage ─────────────────────────────────────────────────
// Brings the equipped character into the AI Coach drawer. The character acts
// out the conversation lifecycle (idle / thinking / reading-talking /
// celebrating) using the shared CharacterAvatar rigs. Under reduced motion it
// renders a static 2D portrait instead of WebGL.

import dynamic from 'next/dynamic';
import { useNexus } from '@/lib/nexus/store';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';
import { sanitizeAvatarConfig } from '@/lib/nexus/wardrobe-catalog';
import { useEquippedSkin } from '@/lib/nexus/skin-catalog';
import type { CompanionMood } from '@/components/nexus/world/CharacterRig';
import { CharacterPortrait2D, equippedCharacterLabel } from './ProfileCharacterStage';

const CharacterStageCanvas = dynamic(() => import('@/components/nexus/world/CharacterStageCanvas'), {
  ssr: false,
  loading: () => <div className="grid-bg h-full w-full" aria-hidden="true" />,
});

const MOOD_COPY: Record<CompanionMood, string> = {
  idle: 'Ready for your next question',
  thinking: 'Thinking with a glowing study scroll…',
  talking: 'Reading and explaining the answer…',
  celebrating: 'Celebrating your progress!',
};

export default function AiCompanionStage({
  mood,
  className = '',
}: {
  mood: CompanionMood;
  className?: string;
}) {
  const equippedConfig = useNexus((s) => s.wardrobe.equipped);
  const equippedSkin = useEquippedSkin();
  const reduce3d = useNexus((s) => s.settings.reduce3d);
  const motion = useEffectiveMotion();
  const animate = motion === 'full' && !reduce3d;
  const config = sanitizeAvatarConfig(equippedConfig);
  const label = equippedCharacterLabel(config, useNexus((s) => s.wardrobe.skinId));

  return (
    <section
      data-testid="ai-companion-stage"
      data-mood={mood}
      aria-label="AI companion"
      className={`relative overflow-hidden border-b border-border/60 bg-gradient-to-b from-foreground/[0.06] to-transparent ${className}`}
    >
      <div className="relative h-full min-h-[150px] w-full">
        {animate ? (
          <CharacterStageCanvas
            config={config}
            skin={equippedSkin}
            companionMood={mood}
            cameraZ={4.8}
            lookY={0.25}
          />
        ) : (
          <CharacterPortrait2D config={config} skin={equippedSkin} />
        )}
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-background/85 to-transparent px-3 pb-2 pt-6">
        <span className="truncate text-[10px] font-semibold text-foreground/90">{label}</span>
        <span
          className="shrink-0 rounded-full border border-foreground/12 bg-background/70 px-2 py-0.5 text-[9px] font-medium text-muted-foreground backdrop-blur"
          data-testid="ai-companion-status"
        >
          {MOOD_COPY[mood]}
        </span>
      </div>
    </section>
  );
}
