import { describe, expect, test } from 'bun:test';
import { createEmptySnapshot, snapshotForCloud } from '@/lib/supabase';
import { buildSeed } from '@/lib/nexus/seed';
import { FEEL_DEFAULTS, withFeelDefaults } from '@/lib/nexus/motion';

const FEEL = {
  density: 'comfy',
  radius: 'soft',
  glass: 'full',
  motion: 'full',
  press: 'auto',
  pressSounds: false,
  haptics: true,
};

/**
 * A fresh sign-in with an empty cloud state must still get every Feel lever.
 * Without these the root element gets `data-motion="undefined"` and the
 * calm/off rules never match.
 */
describe('feel defaults', () => {
  test('the shared defaults are the documented values', () => {
    expect(FEEL_DEFAULTS).toEqual(FEEL);
  });

  test('an empty account snapshot carries the defaults', () => {
    const snapshot = createEmptySnapshot();
    expect(snapshot.subjects).toEqual([]);
    expect(snapshot.tasks).toEqual([]);
    expect({
      density: snapshot.settings.density,
      radius: snapshot.settings.radius,
      glass: snapshot.settings.glass,
      motion: snapshot.settings.motion,
      press: snapshot.settings.press,
      pressSounds: snapshot.settings.pressSounds,
      haptics: snapshot.settings.haptics,
    }).toEqual(FEEL);
  });

  test('first-run seed carries the defaults', () => {
    const seed = buildSeed();
    expect(seed.settings.density).toBe('comfy');
    expect(seed.settings.motion).toBe('full');
  });

  test('a cloud snapshot from before the levers existed gains them', () => {
    // Shape of a saved workspace written by the build before density/radius/
    // glass/motion shipped: settings exist, the six new keys do not.
    const oldCloudSettings = {
      theme: 'light',
      confettiEnabled: false,
      reduce3d: true,
      aiProvider: 'nexus',
      geminiKey: '',
      geminiModel: 'gemini-2.5-flash',
      openaiKey: '',
      openaiModel: '',
      openaiBaseUrl: '',
      dashboardWidgets: ['hero'],
      guideDismissed: true,
      popupMood: 'calm',
      popupsEnabled: true,
      popupCooldownMin: 45,
      popupIntensity: 'chill',
      quietHoursEnabled: true,
      quietStart: '22:00',
      quietEnd: '07:00',
      clockStyle: 'minimal',
      gpayNumber: '',
      featureTourSeen: 'v3',
    };

    const merged = withFeelDefaults(oldCloudSettings);
    expect(merged.theme).toBe('light');
    expect(merged.popupMood).toBe('calm');
    expect({
      density: merged.density,
      radius: merged.radius,
      glass: merged.glass,
      motion: merged.motion,
      press: merged.press,
      pressSounds: merged.pressSounds,
      haptics: merged.haptics,
    }).toEqual(FEEL);
  });

  test('a stored value that is not a known level falls back', () => {
    const merged = withFeelDefaults({ density: 'comfy', motion: 'undefined', press: 'wobble' } as never);
    expect(merged.motion).toBe('full');
    expect(merged.press).toBe('auto');
    expect(merged.density).toBe('comfy');
  });

  test('cloud snapshots never carry provider keys', () => {
    const snapshot = snapshotForCloud({
      ...buildSeed(),
      settings: { ...buildSeed().settings, geminiKey: 'secret', openaiKey: 'secret' },
    });
    expect(snapshot.settings.geminiKey).toBe('');
    expect(snapshot.settings.openaiKey).toBe('');
  });
});
