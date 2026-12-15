import { create } from 'zustand';

/**
 * One streak bubble for the whole app.
 *
 * The top bar owns the bubble, and the greeting-header pill opens the same one.
 * Two independent bubbles would both listen for outside presses, so they would
 * close each other at random; one shared flag keeps a single bubble in charge.
 *
 * The chip that opened it is remembered too: the bubble is anchored to that
 * chip's box, so a tap in the greeting header does not open it far away under
 * the top bar.
 */
interface StreakUI {
  open: boolean;
  trigger: HTMLElement | null;
  /** First tap opens at that chip, a second tap on any chip closes. */
  toggleFrom: (trigger: HTMLElement) => void;
  close: () => void;
}

export const useStreakUI = create<StreakUI>((set) => ({
  open: false,
  trigger: null,
  toggleFrom: (trigger) => set((state) => (state.open ? { open: false } : { open: true, trigger })),
  close: () => set({ open: false }),
}));
