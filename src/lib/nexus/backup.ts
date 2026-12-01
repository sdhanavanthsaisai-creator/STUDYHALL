import type { NexusData, Settings } from './types';

/**
 * Device-only secrets must never leave the device in a file.
 *
 * Keys are blanked (not omitted) so an exported backup still imports cleanly
 * into a workspace that expects the full settings shape.
 */
export function sanitizeSettingsForExport(settings: Settings): Settings {
  return { ...settings, geminiKey: '', openaiKey: '' };
}

export function buildSanitizedBackupPayload(state: NexusData): NexusData {
  return { ...state, settings: sanitizeSettingsForExport(state.settings) };
}
