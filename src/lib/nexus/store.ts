'use client';

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { useEffect, useState } from 'react';
import type {
  ChatMessage, DailyLog, EasterEggProgress, EggFlair, ExamEvent, Friend, GradeCourse, Habit, HabitRecords, ID,
  ModuleId, NexusData, Note, Project, Recurrence, Settings, Skill, StudySession, Subject,
  SubjectCategory, Subtask, Task, TaskArea, TaskPriority, TaskStatus, TimetableCategory,
  TimetableDay, TimetableEvent, TimetableSettings, UserProfile, WardrobeState,
} from './types';
import { EGG_GRAND_XP, EGG_IDS, EGG_TOTAL, EGG_XP, emptyEasterEggs, withEggDefaults } from './easter-eggs';
import { buildSeed, buildTimetableSeed } from './seed';
import { INK_VARS, DASHBOARD_WIDGETS_DEFAULT, POPUP_DEFAULTS } from './constants';
import { parseTimetableImport } from './timetable';
import { clampCredits, isGradeLetter, sanitizeGradeCourses } from './grades';
import { GEMINI_DEFAULT_MODEL as DEFAULT_GEMINI_MODEL, RETIRED_GEMINI_MODELS } from './ai-providers';
import { FEEL_DEFAULTS, withFeelDefaults } from './motion';
import { WEATHER_DEFAULTS, withWeatherDefaults } from './weather-system';
import { addDays, addDaysKey, computeStreak, dateKey, todayKey, uid } from './utils';
import { personaFor, type BuildingId } from './campus-evolution';
import { withBuildingLevels } from './building-upgrades';
import {
  emptyWardrobe, sanitizeAvatarConfig, sessionClaimKey, starterOutfitFor, streakClaimKey,
  STREAK_BONUS_AT, wardrobePrice, withWardrobeDefaults, bundledSkinPrice, defaultSkinId, type AvatarConfig,
} from './wardrobe-catalog';

const STORAGE_KEY = 'nexusos-data-v1';
const SUBTASK: (t: string) => Subtask = (title) => ({ id: uid(), title, done: false });

// ─── Persisted data store ─────────────────────────────────────────────────────
export interface NexusStore extends NexusData {
  _hydrated: boolean;
  setHydrated: (v: boolean) => void;
  setProfile: (patch: Partial<UserProfile>) => void;
  setSetting: (patch: Partial<Settings>) => void;
  toggleDsa: () => void;
  addSubject: (name: string, category: SubjectCategory, color: string) => void;
  updateSubject: (id: ID, patch: Partial<Subject>) => void;
  deleteSubject: (id: ID) => void;
  upsertDailyLog: (date: string, patch: Partial<DailyLog>) => void;
  setDayMinutes: (date: string, subjectId: ID, minutes: number) => void;
  addSession: (input: Partial<StudySession> & { subjectId: ID; durationMin: number; date: string; startTime: string }) => StudySession;
  updateSession: (id: ID, patch: Partial<StudySession>) => void;
  deleteSession: (id: ID) => void;
  addTask: (input: Partial<Task> & { title: string }) => Task;
  updateTask: (id: ID, patch: Partial<Task>) => void;
  deleteTask: (id: ID) => void;
  bulkUpdateTasks: (ids: ID[], patch: Partial<Task>) => void;
  bulkDeleteTasks: (ids: ID[]) => void;
  completeTask: (id: ID) => void;
  reopenTask: (id: ID) => void;
  addSubtask: (taskId: ID, title: string) => void;
  toggleSubtask: (taskId: ID, subId: ID) => void;
  deleteSubtask: (taskId: ID, subId: ID) => void;
  addHabit: (input: { name: string; icon: string; color: string; targetPerWeek: number }) => void;
  updateHabit: (id: ID, patch: Partial<Habit>) => void;
  deleteHabit: (id: ID) => void;
  toggleHabitDate: (habitId: ID, date: string) => void;
  addSkill: (input: Partial<Skill> & { name: string }) => void;
  updateSkill: (id: ID, patch: Partial<NexusData['skills'][number]>) => void;
  addProject: (input: Partial<Project> & { name: string }) => void;
  updateProject: (id: ID, patch: Partial<Project>) => void;
  deleteProject: (id: ID) => void;
  addNote: (input?: Partial<Note>) => Note;
  updateNote: (id: ID, patch: Partial<Note>) => void;
  deleteNote: (id: ID) => void;
  addResource: (input: { title: string; url: string; category: string; notes?: string }) => void;
  deleteResource: (id: ID) => void;
  addExam: (input: { title: string; date: string; type: ExamEvent['type']; notes?: string }) => void;
  updateExam: (id: ID, patch: Partial<ExamEvent>) => void;
  deleteExam: (id: ID) => void;
  addGradeCourse: (input: { name: string; credits: number; grade: GradeCourse['grade'] }) => void;
  updateGradeCourse: (id: ID, patch: Partial<GradeCourse>) => void;
  deleteGradeCourse: (id: ID) => void;
  updateDsaTopic: (id: ID, patch: Partial<NexusData['dsaTopics'][number]>) => void;
  bumpDsaProblem: (id: ID, delta: number) => void;
  addTimetableEvent: (input: Partial<TimetableEvent> & { title: string; dayId: ID; start: string; end: string; categoryId: ID }) => TimetableEvent;
  updateTimetableEvent: (id: ID, patch: Partial<TimetableEvent>) => void;
  deleteTimetableEvent: (id: ID) => void;
  updateTimetableSettings: (patch: Partial<TimetableSettings>) => void;
  addTimetableDay: (label: string, short: string) => void;
  updateTimetableDay: (id: ID, patch: Partial<TimetableDay>) => void;
  deleteTimetableDay: (id: ID) => void;
  addTimetableCategory: (name: string, color: string) => void;
  updateTimetableCategory: (id: ID, patch: Partial<TimetableCategory>) => void;
  deleteTimetableCategory: (id: ID) => void;
  importTimetable: (json: unknown) => { ok: boolean; error?: string };
  resetTimetable: () => void;
  addFriend: (input: Partial<Friend> & { name: string }) => void;
  updateFriend: (id: ID, patch: Partial<Friend>) => void;
  deleteFriend: (id: ID) => void;
  addChat: (msg: Omit<ChatMessage, 'id' | 'ts'> & { ts?: number }) => void;
  clearChat: () => void;
  celebrate: (milestone: number) => void;
  /** Claim the daily streak tick for a local date key (idempotent). */
  markStreakTick: (date: string) => void;
  /** Raise one building's level (1–5); never lowers or exceeds the cap. */
  setBuildingLevel: (id: BuildingId, level: number) => void;
  /** Record a hidden feature discovery once; later calls are no-ops. */
  discoverEgg: (id: string) => void;
  setEquippedFlair: (flair: EggFlair) => void;
  /** Idempotently mint Focus Coins behind a deterministic claim key. */
  grantFocusCoins: (input: { key: string; amount: number }) => void;
  /** Spend Focus Coins on a sanctuary upgrade; false when the wallet is short. */
  spendFocusCoins: (amount: number) => boolean;
  /** Unlock a boutique item with Focus Coins (price + ownership validated). */
  purchaseWardrobe: (itemId: string) => { ok: boolean; error?: string };
  /** Equip an owned (or free) boutique item into one of the five slots. */
  equipWardrobe: (patch: Partial<AvatarConfig>) => void;
  /** Unlock a bundled .mcpack skin with Focus Coins (idempotent). */
  purchaseSkin: (skinId: string) => { ok: boolean; error?: string };
  /** Equip a Bedrock skin (bundled or `custom:` import). Null selects the default bundled skin. */
  equipSkin: (skinId: string | null) => void;
  /** Mint everything the current data legitimately earns (runs after hydration, imports, cloud restores). */
  reconcileWardrobe: () => void;
  /** Mark campus evolution milestones as celebrated so they fire once. */
  claimCampusMilestones: (keys: string[]) => void;
  importData: (json: unknown) => { ok: boolean; error?: string };
  resetToSeed: () => void;
  clearAllData: () => void;
}

const emptyState: NexusData = {
  profile: { name: 'Student', university: '', degree: '', semester: 1, dailyTargetHours: 4, weeklyCodingTargetHours: 15 },
  settings: {
    theme: 'dark', confettiEnabled: true, reduce3d: false,
    workspaceMode: 'app',
    ...FEEL_DEFAULTS,
    ...WEATHER_DEFAULTS,
    aiProvider: 'nexus', geminiKey: '', geminiModel: DEFAULT_GEMINI_MODEL,
    openaiKey: '', openaiModel: '', openaiBaseUrl: '',
    dashboardWidgets: [...DASHBOARD_WIDGETS_DEFAULT],
    guideDismissed: false,
    ...POPUP_DEFAULTS,
  },
  subjects: [], skills: [], dailyLogs: {}, sessions: [], tasks: [],
  habits: [], habitRecords: {}, projects: [], notes: [], resources: [],
  exams: [],
  grades: [],
  timetable: { ...buildTimetableSeed(), events: [] },
  dsaActive: false, dsaTopics: [], chat: [], celebrated: [], friends: [],
  streakTickedOn: null,
  easterEggs: emptyEasterEggs(),
  wardrobe: emptyWardrobe(),
  campusCelebrated: [],
  buildingLevels: withBuildingLevels(null),
};

/** Give a wardrobe with no equipped skin the default bundled skin. */
function withDefaultSkin(w: WardrobeState): WardrobeState {
  if (w.skinId) return w;
  const fallback = defaultSkinId();
  return fallback ? { ...w, skinId: fallback } : w;
}

export const useNexus = create<NexusStore>()(
  persist(
    (set, get) => ({
      ...buildSeed(),
      _hydrated: false,
      setHydrated: (v) => set({ _hydrated: v }),

      // ── profile & settings ──
      setProfile: (patch) => set((s) => ({ profile: { ...s.profile, ...patch } })),
      setSetting: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
      toggleDsa: () => set((s) => ({ dsaActive: !s.dsaActive })),

      // ── subjects ──
      addSubject: (name, category, color) =>
        set((s) => ({ subjects: [...s.subjects, { id: `sub-${uid()}`, name, category, color }] })),
      updateSubject: (id, patch) =>
        set((s) => ({ subjects: s.subjects.map((x) => (x.id === id ? { ...x, ...patch } : x)) })),
      deleteSubject: (id) =>
        set((s) => {
          const dailyLogs: typeof s.dailyLogs = {};
          for (const [k, log] of Object.entries(s.dailyLogs)) {
            const { [id]: _drop, ...rest } = log.minutes;
            dailyLogs[k] = { ...log, minutes: rest };
          }
          return {
            subjects: s.subjects.filter((x) => x.id !== id),
            dailyLogs,
            sessions: s.sessions.filter((x) => x.subjectId !== id),
          };
        }),

      // ── daily logs (one per date — duplicates impossible by key) ──
      upsertDailyLog: (date, patch) =>
        set((s) => {
          const prev: DailyLog = s.dailyLogs[date] ?? {
            date, dayType: 'college', sleepHours: 7.5, energy: 3, notes: '', minutes: {},
            updatedAt: new Date().toISOString(),
          };
          const day = new Date(date + 'T00:00:00');
          const dow = day.getDay();
          const merged: DailyLog = { ...prev, ...patch, date, updatedAt: new Date().toISOString() };
          if (!patch.dayType && !s.dailyLogs[date]) {
            merged.dayType = dow === 0 || dow === 6 ? 'weekend' : 'college';
          }
          return { dailyLogs: { ...s.dailyLogs, [date]: merged } };
        }),
      setDayMinutes: (date, subjectId, minutes) =>
        set((s) => {
          const prev: DailyLog = s.dailyLogs[date] ?? {
            date, dayType: 'college', sleepHours: 7.5, energy: 3, notes: '', minutes: {},
            updatedAt: new Date().toISOString(),
          };
          const m = Math.max(0, Math.round(minutes));
          const nextMinutes = { ...prev.minutes };
          if (m === 0) delete nextMinutes[subjectId];
          else nextMinutes[subjectId] = m;
          return {
            dailyLogs: {
              ...s.dailyLogs,
              [date]: { ...prev, minutes: nextMinutes, updatedAt: new Date().toISOString() },
            },
          };
        }),

      // ── sessions ──
      addSession: (input) => {
        const session: StudySession = {
          id: uid(),
          date: input.date,
          startTime: input.startTime,
          endTime: input.endTime ?? '',
          subjectId: input.subjectId,
          category: input.category ?? get().subjects.find((x) => x.id === input.subjectId)?.category ?? 'college',
          durationMin: Math.max(1, Math.round(input.durationMin)),
          concentration: input.concentration ?? 3,
          energy: input.energy ?? 3,
          tags: input.tags ?? [],
          notes: input.notes ?? '',
          createdAt: new Date().toISOString(),
        };
        set((s) => ({ sessions: [session, ...s.sessions] }));
        get().discoverEgg('focus');
        // Mint this session's Focus Coins (idempotent by session id).
        get().grantFocusCoins({ key: sessionClaimKey(session.id), amount: session.durationMin });
        // also merge minutes into the daily log so tracker & analytics stay in sync
        get().setDayMinutes(session.date, session.subjectId, (get().dailyLogs[session.date]?.minutes?.[session.subjectId] ?? 0) + session.durationMin);
        return session;
      },
      updateSession: (id, patch) =>
        set((s) => ({ sessions: s.sessions.map((x) => (x.id === id ? { ...x, ...patch } : x)) })),
      deleteSession: (id) => set((s) => ({ sessions: s.sessions.filter((x) => x.id !== id) })),

      // ── tasks ──
      addTask: (input) => {
        const task: Task = {
          id: uid(),
          title: input.title,
          description: input.description ?? '',
          status: input.status ?? 'inbox',
          priority: input.priority ?? 'normal',
          area: input.area ?? 'college',
          dueDate: input.dueDate ?? null,
          startDate: input.startDate ?? null,
          estimatedHours: input.estimatedHours ?? null,
          actualHours: input.actualHours ?? null,
          subtasks: (input.subtasks ?? []).map((st) => (typeof st === 'string' ? SUBTASK(st) : st)),
          recurrence: input.recurrence ?? 'none',
          tags: input.tags ?? [],
          createdAt: new Date().toISOString(),
          completedAt: null,
        };
        set((s) => ({ tasks: [task, ...s.tasks] }));
        return task;
      },
      updateTask: (id, patch) =>
        set((s) => ({ tasks: s.tasks.map((x) => (x.id === id ? { ...x, ...patch } : x)) })),
      deleteTask: (id) => set((s) => ({ tasks: s.tasks.filter((x) => x.id !== id) })),
      bulkUpdateTasks: (ids, patch) =>
        set((s) => ({ tasks: s.tasks.map((x) => (ids.includes(x.id) ? { ...x, ...patch } : x)) })),
      bulkDeleteTasks: (ids) => set((s) => ({ tasks: s.tasks.filter((x) => !ids.includes(x.id)) })),
      completeTask: (id) => {
        const task = get().tasks.find((x) => x.id === id);
        if (!task) return;
        set((s) => ({
          tasks: s.tasks.map((x) =>
            x.id === id ? { ...x, status: 'done' as TaskStatus, completedAt: new Date().toISOString() } : x,
          ),
        }));
        // spawn next occurrence for recurring tasks
        if (task.recurrence && task.recurrence !== 'none') {
          const step = task.recurrence === 'daily' ? 1 : task.recurrence === 'weekly' ? 7 : 30;
          const base = task.dueDate ?? todayKey();
          set((s) => ({
            tasks: [
              {
                ...task,
                id: uid(),
                status: 'next',
                completedAt: null,
                actualHours: null,
                dueDate: addDaysKey(base, step),
                startDate: task.startDate ? addDaysKey(task.startDate, step) : null,
                subtasks: task.subtasks.map((st) => ({ ...st, done: false })),
                createdAt: new Date().toISOString(),
              },
              ...s.tasks,
            ],
          }));
        }
        get().discoverEgg('tasks');
      },
      reopenTask: (id) =>
        set((s) => ({
          tasks: s.tasks.map((x) => (x.id === id ? { ...x, status: 'next' as TaskStatus, completedAt: null } : x)),
        })),
      addSubtask: (taskId, title) =>
        set((s) => ({
          tasks: s.tasks.map((x) => (x.id === taskId ? { ...x, subtasks: [...x.subtasks, SUBTASK(title)] } : x)),
        })),
      toggleSubtask: (taskId, subId) =>
        set((s) => ({
          tasks: s.tasks.map((x) =>
            x.id === taskId
              ? { ...x, subtasks: x.subtasks.map((st) => (st.id === subId ? { ...st, done: !st.done } : st)) }
              : x,
          ),
        })),
      deleteSubtask: (taskId, subId) =>
        set((s) => ({
          tasks: s.tasks.map((x) =>
            x.id === taskId ? { ...x, subtasks: x.subtasks.filter((st) => st.id !== subId) } : x,
          ),
        })),

      // ── habits ──
      addHabit: (input) => {
        const id = uid();
        set((s) => ({
          habits: [
            ...s.habits,
            { id, name: input.name, icon: input.icon, color: input.color, targetPerWeek: input.targetPerWeek, archived: false, createdAt: new Date().toISOString() },
          ],
          habitRecords: { ...s.habitRecords, [id]: {} },
        }));
      },
      updateHabit: (id, patch) =>
        set((s) => ({ habits: s.habits.map((x) => (x.id === id ? { ...x, ...patch } : x)) })),
      deleteHabit: (id) =>
        set((s) => {
          const { [id]: _drop, ...restRecords } = s.habitRecords;
          return { habits: s.habits.filter((x) => x.id !== id), habitRecords: restRecords };
        }),
      toggleHabitDate: (habitId, date) => {
        set((s) => {
          const rec = { ...(s.habitRecords[habitId] ?? {}) };
          if (rec[date]) delete rec[date];
          else rec[date] = true;
          return { habitRecords: { ...s.habitRecords, [habitId]: rec } };
        });
        if (get().habitRecords[habitId]?.[date]) get().discoverEgg('habits');
      },

      // ── skills & projects ──
      addSkill: (input) =>
        set((s) => ({
          skills: [
            ...s.skills,
            {
              id: uid(), name: input.name, color: input.color ?? 'var(--primary)',
              status: input.status ?? 'active', currentLevel: input.currentLevel ?? 0,
              targetLevel: input.targetLevel ?? 100, weeklyHoursGoal: input.weeklyHoursGoal ?? 5,
              nextMilestone: input.nextMilestone ?? '', resources: input.resources ?? '',
              notes: input.notes ?? '', targetDate: input.targetDate ?? null,
            },
          ],
        })),
      updateSkill: (id, patch) =>
        set((s) => ({ skills: s.skills.map((x) => (x.id === id ? { ...x, ...patch } : x)) })),
      addProject: (input) =>
        set((s) => ({
          projects: [
            {
              id: uid(), name: input.name, description: input.description ?? '',
              repoUrl: input.repoUrl ?? '', liveUrl: input.liveUrl ?? '',
              techStack: input.techStack ?? [], status: input.status ?? 'idea',
              hoursLogged: input.hoursLogged ?? 0, dueDate: input.dueDate ?? null,
              createdAt: new Date().toISOString(),
            },
            ...s.projects,
          ],
        })),
      updateProject: (id, patch) =>
        set((s) => ({ projects: s.projects.map((x) => (x.id === id ? { ...x, ...patch } : x)) })),
      deleteProject: (id) => set((s) => ({ projects: s.projects.filter((x) => x.id !== id) })),

      // ── notes & resources ──
      addNote: (input) => {
        const note: Note = {
          id: uid(),
          title: input?.title ?? 'Untitled note',
          content: input?.content ?? '',
          tags: input?.tags ?? [],
          pinned: input?.pinned ?? false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        set((s) => ({ notes: [note, ...s.notes] }));
        get().discoverEgg('notes');
        return note;
      },
      updateNote: (id, patch) =>
        set((s) => ({
          notes: s.notes.map((x) => (x.id === id ? { ...x, ...patch, updatedAt: new Date().toISOString() } : x)),
        })),
      deleteNote: (id) => set((s) => ({ notes: s.notes.filter((x) => x.id !== id) })),
      addResource: (input) =>
        set((s) => ({
          resources: [
            { id: uid(), title: input.title, url: input.url, category: input.category, notes: input.notes ?? '', createdAt: new Date().toISOString() },
            ...s.resources,
          ],
        })),
      deleteResource: (id) => set((s) => ({ resources: s.resources.filter((x) => x.id !== id) })),

      // ── exams ──
      addExam: (input) =>
        set((s) => ({
          exams: [...s.exams, { id: uid(), title: input.title, date: input.date, type: input.type, notes: input.notes ?? '' }],
        })),
      updateExam: (id, patch) =>
        set((s) => ({ exams: s.exams.map((x) => (x.id === id ? { ...x, ...patch } : x)) })),
      deleteExam: (id) => set((s) => ({ exams: s.exams.filter((x) => x.id !== id) })),

      // ── grades & CGPA ──
      addGradeCourse: (input) => {
        const name = input.name.trim().slice(0, 80);
        if (!name) return;
        const course: GradeCourse = {
          id: `grade-${uid()}`,
          name,
          credits: clampCredits(input.credits),
          grade: isGradeLetter(input.grade) ? input.grade : 'pending',
        };
        set((s) => ({ grades: [...(s.grades ?? []), course] }));
      },
      updateGradeCourse: (id, patch) =>
        set((s) => ({
          grades: (s.grades ?? []).map((x) => {
            if (x.id !== id) return x;
            const next = { ...x, ...patch };
            if (patch.name !== undefined) {
              const name = patch.name.trim().slice(0, 80);
              if (!name) return x; // never save a blank course name
              next.name = name;
            }
            if (patch.credits !== undefined) next.credits = clampCredits(patch.credits);
            if (patch.grade !== undefined && !isGradeLetter(patch.grade)) next.grade = x.grade;
            return next;
          }),
        })),
      deleteGradeCourse: (id) =>
        set((s) => ({ grades: (s.grades ?? []).filter((x) => x.id !== id) })),

      // ── DSA ──
      updateDsaTopic: (id, patch) =>
        set((s) => ({
          dsaTopics: s.dsaTopics.map((x) => {
            if (x.id !== id) return x;
            const next = { ...x, ...patch };
            next.mastery = next.problemsTotal > 0
              ? Math.round((next.problemsSolved / next.problemsTotal) * 100)
              : next.mastery;
            return next;
          }),
        })),
      bumpDsaProblem: (id, delta) =>
        set((s) => ({
          dsaTopics: s.dsaTopics.map((x) => {
            if (x.id !== id) return x;
            const solved = Math.min(x.problemsTotal, Math.max(0, x.problemsSolved + delta));
            return { ...x, problemsSolved: solved, mastery: x.problemsTotal > 0 ? Math.round((solved / x.problemsTotal) * 100) : 0 };
          }),
        })),

      // ── timetable ──
      addTimetableEvent: (input) => {
        const event: TimetableEvent = {
          id: input.id ?? uid(),
          title: input.title.trim(),
          dayId: input.dayId,
          start: input.start,
          end: input.end,
          categoryId: input.categoryId,
          location: input.location ?? '',
          description: input.description ?? '',
          status: input.status ?? 'scheduled',
          createdAt: new Date().toISOString(),
        };
        set((s) => ({ timetable: { ...s.timetable, events: [...s.timetable.events, event] } }));
        get().discoverEgg('timetable');
        return event;
      },
      updateTimetableEvent: (id, patch) =>
        set((s) => ({
          timetable: {
            ...s.timetable,
            events: s.timetable.events.map((x) => (x.id === id ? { ...x, ...patch } : x)),
          },
        })),
      deleteTimetableEvent: (id) =>
        set((s) => ({
          timetable: { ...s.timetable, events: s.timetable.events.filter((x) => x.id !== id) },
        })),
      updateTimetableSettings: (patch) =>
        set((s) => ({
          timetable: { ...s.timetable, settings: { ...s.timetable.settings, ...patch } },
        })),
      addTimetableDay: (label, short) =>
        set((s) => ({
          timetable: {
            ...s.timetable,
            days: [
              ...s.timetable.days,
              { id: `day-${uid()}`, label: label.trim(), short: (short.trim() || label.trim().slice(0, 3)).slice(0, 8) },
            ],
          },
        })),
      updateTimetableDay: (id, patch) =>
        set((s) => ({
          timetable: {
            ...s.timetable,
            days: s.timetable.days.map((x) => (x.id === id ? { ...x, ...patch } : x)),
          },
        })),
      deleteTimetableDay: (id) =>
        set((s) => {
          if (s.timetable.days.length <= 1) return {}; // never leave the grid with no columns
          return {
            timetable: {
              ...s.timetable,
              days: s.timetable.days.filter((x) => x.id !== id),
              events: s.timetable.events.filter((x) => x.dayId !== id),
            },
          };
        }),
      addTimetableCategory: (name, color) =>
        set((s) => ({
          timetable: {
            ...s.timetable,
            categories: [...s.timetable.categories, { id: `cat-${uid()}`, name: name.trim(), color }],
          },
        })),
      updateTimetableCategory: (id, patch) =>
        set((s) => ({
          timetable: {
            ...s.timetable,
            categories: s.timetable.categories.map((x) => (x.id === id ? { ...x, ...patch } : x)),
          },
        })),
      deleteTimetableCategory: (id) =>
        set((s) => {
          const remaining = s.timetable.categories.filter((x) => x.id !== id);
          if (remaining.length === 0) return {}; // keep at least one category for the form
          const fallback = remaining[0].id;
          return {
            timetable: {
              ...s.timetable,
              categories: remaining,
              // never leave events pointing at a deleted category
              events: s.timetable.events.map((x) => (x.categoryId === id ? { ...x, categoryId: fallback } : x)),
            },
          };
        }),
      importTimetable: (json) => {
        const parsed = parseTimetableImport(json);
        if (!parsed.ok) return { ok: false, error: parsed.error };
        set({ timetable: parsed.data });
        return { ok: true };
      },
      resetTimetable: () => set({ timetable: buildTimetableSeed() }),

      // ── friends (local-first study buddies) ──
      addFriend: (input) =>
        set((s) => ({
          friends: [
            ...s.friends,
            {
              id: input.id ?? `friend-${uid()}`,
              name: input.name.trim(),
              handle: input.handle ?? '',
              status: input.status ?? 'offline',
              minutesToday: Math.max(0, Math.round(input.minutesToday ?? 0)),
              streakDays: Math.max(0, Math.round(input.streakDays ?? 0)),
              weekMinutes: input.weekMinutes ?? [0, 0, 0, 0, 0, 0, 0],
              note: input.note ?? '',
              addedAt: input.addedAt ?? new Date().toISOString(),
            },
          ],
        })),
      updateFriend: (id, patch) =>
        set((s) => ({ friends: s.friends.map((f) => (f.id === id ? { ...f, ...patch } : f)) })),
      deleteFriend: (id) => set((s) => ({ friends: s.friends.filter((f) => f.id !== id) })),

      // ── chat ──
      addChat: (msg) => {
        set((s) => ({
          chat: [...s.chat, { id: uid(), ts: msg.ts ?? Date.now(), role: msg.role, content: msg.content, provider: msg.provider }],
        }));
        if (msg.role === 'user') get().discoverEgg('ai-coach');
      },
      clearChat: () => set({ chat: [] }),
      celebrate: (milestone) =>
        set((s) => ({ celebrated: s.celebrated.includes(milestone) ? s.celebrated : [...s.celebrated, milestone] })),
      markStreakTick: (date) =>
        set((s) => (s.streakTickedOn === date ? s : { streakTickedOn: date })),
      discoverEgg: (id) => {
        if (!EGG_IDS.includes(id)) return;
        const current: EasterEggProgress = withEggDefaults(get().easterEggs);
        if (current.discoveredIds.includes(id)) return;
        const discoveredIds = [...current.discoveredIds, id];
        const grand = discoveredIds.length >= EGG_TOTAL && !current.grandRewardUnlocked;
        set({
          easterEggs: {
            discoveredIds,
            xp: current.xp + EGG_XP + (grand ? EGG_GRAND_XP : 0),
            grandRewardUnlocked: current.grandRewardUnlocked || grand,
            equippedFlair: grand ? 'gold' : current.equippedFlair,
            lastDiscoveredAt: new Date().toISOString(),
          },
        });
        useUI.getState().revealEgg(id, grand);
      },
      setEquippedFlair: (flair) => {
        const eggs = get().easterEggs;
        if (flair !== 'none' && !eggs.grandRewardUnlocked) return;
        set({ easterEggs: { ...eggs, equippedFlair: flair } });
      },

      // ── wardrobe & Focus Coins ──
      grantFocusCoins: ({ key, amount }) => {
        if (!key || !Number.isFinite(amount) || amount <= 0) return;
        const w = get().wardrobe;
        if (w.claimed.includes(key)) return; // already honored — never mint twice
        const coins = w.coins + Math.floor(amount);
        set({
          wardrobe: {
            ...w,
            coins,
            lifetimeEarned: w.lifetimeEarned + Math.floor(amount),
            claimed: [...w.claimed, key],
          },
        });
      },
      spendFocusCoins: (amount) => {
        if (!Number.isFinite(amount) || amount <= 0) return false;
        const w = get().wardrobe;
        if (w.coins < amount) return false;
        set({ wardrobe: { ...w, coins: w.coins - Math.floor(amount) } });
        return true;
      },
      purchaseWardrobe: (itemId) => {
        const price = wardrobePrice(itemId);
        if (price == null) return { ok: false, error: 'Unknown item.' };
        const w = get().wardrobe;
        if (price === 0 || w.owned.includes(itemId)) return { ok: true };
        if (w.coins < price) return { ok: false, error: `Need ${price - w.coins} more Focus Coins.` };
        set({ wardrobe: { ...w, coins: w.coins - price, owned: [...w.owned, itemId] } });
        return { ok: true };
      },
      equipWardrobe: (patch) => {
        const w = get().wardrobe;
        const next = sanitizeAvatarConfig({ ...w.equipped, ...patch });
        // Every equipped id must be free or owned.
        const needs: string[] = [next.character, next.outfit, next.hair, next.hairColor, next.accessory];
        const locked = needs.some((id) => (wardrobePrice(id) ?? 0) > 0 && !w.owned.includes(id));
        if (locked) return;
        set({ wardrobe: { ...w, equipped: next } });
      },
      purchaseSkin: (skinId) => {
        const price = bundledSkinPrice(skinId);
        if (price == null) return { ok: false, error: 'Unknown skin.' };
        const w = get().wardrobe;
        if (price === 0 || w.ownedSkins.includes(skinId)) return { ok: true }; // idempotent
        if (w.coins < price) return { ok: false, error: `Need ${price - w.coins} more Focus Coins.` };
        set({ wardrobe: { ...w, coins: w.coins - price, ownedSkins: [...w.ownedSkins, skinId] } });
        return { ok: true };
      },
      equipSkin: (skinId) => {
        const w = get().wardrobe;
        if (skinId == null || skinId === '') {
          // Never leave the avatar empty: use the default bundled skin.
          set({ wardrobe: { ...w, skinId: defaultSkinId() } });
          return;
        }
        if (skinId.startsWith('custom:')) {
          // Device-local import — the renderer falls back gracefully if the
          // texture is gone (cleared storage, another device).
          set({ wardrobe: { ...w, skinId } });
          return;
        }
        const price = bundledSkinPrice(skinId);
        if (price == null) return; // unknown catalog id — refuse silently
        if (price > 0 && !w.ownedSkins.includes(skinId)) return;
        set({ wardrobe: { ...w, skinId } });
      },
      reconcileWardrobe: () => {
        const s = get();
        let { coins, lifetimeEarned, owned } = s.wardrobe;
        const claimed = new Set(s.wardrobe.claimed);
        const newKeys: string[] = [];

        // 1. Sessions: 1 focused minute = 1 coin (covers restored/imported data).
        for (const sess of s.sessions) {
          const key = sessionClaimKey(sess.id);
          if (claimed.has(key)) continue;
          claimed.add(key);
          newKeys.push(key);
          coins += Math.max(0, Math.floor(sess.durationMin));
          lifetimeEarned += Math.max(0, Math.floor(sess.durationMin));
        }

        // 2. Streak milestones: +50 each, once ever.
        const streak = computeStreak(s.dailyLogs);
        for (const m of STREAK_BONUS_AT) {
          const key = streakClaimKey(m);
          if (streak.current >= m && !claimed.has(key)) {
            claimed.add(key);
            newKeys.push(key);
            coins += 50;
            lifetimeEarned += 50;
          }
        }

        // 3. Persona-adaptive starter outfit — applied (and gifted) exactly once.
        let equipped = s.wardrobe.equipped;
        let personaStyled = s.wardrobe.personaStyled;
        if (!personaStyled) {
          personaStyled = true;
          const starter = starterOutfitFor(personaFor(s));
          equipped = sanitizeAvatarConfig({ ...equipped, outfit: starter });
          if (!owned.includes(starter)) owned = [...owned, starter]; // welcome gift
        }

        if (newKeys.length === 0 && personaStyled === s.wardrobe.personaStyled) return;
        set({
          wardrobe: {
            ...s.wardrobe,
            coins,
            lifetimeEarned,
            owned,
            equipped,
            personaStyled,
            claimed: newKeys.length > 0 ? [...s.wardrobe.claimed, ...newKeys] : s.wardrobe.claimed,
          },
        });
      },
      claimCampusMilestones: (keys) =>
        set((s) => ({
          campusCelebrated: keys.length > 0 ? [...s.campusCelebrated, ...keys] : s.campusCelebrated,
        })),
      setBuildingLevel: (id, level) =>
        set((s) => {
          const current = s.buildingLevels?.[id] ?? 1;
          const next = Math.min(5, Math.max(1, Math.round(Number.isFinite(level) ? level : 1)));
          if (next <= current) return s;
          return { buildingLevels: withBuildingLevels({ ...s.buildingLevels, [id]: next }) };
        }),

      // ── data management ──
      importData: (json) => {
        try {
          if (!json || typeof json !== 'object') return { ok: false, error: 'Not an object' };
          const data = json as Partial<NexusData>;
          if (!data.profile || !Array.isArray(data.subjects)) return { ok: false, error: 'Missing required fields (profile, subjects)' };
          const cur = get();
          const parsedTimetable = data.timetable ? parseTimetableImport(data.timetable) : null;
          if (parsedTimetable && !parsedTimetable.ok) return { ok: false, error: `Timetable: ${parsedTimetable.error}` };
          set({
            profile: { ...cur.profile, ...data.profile },
            settings: withWeatherDefaults({ ...cur.settings, ...data.settings }),
            subjects: data.subjects ?? cur.subjects,
            skills: data.skills ?? cur.skills,
            dailyLogs: data.dailyLogs ?? cur.dailyLogs,
            sessions: data.sessions ?? cur.sessions,
            tasks: data.tasks ?? cur.tasks,
            habits: data.habits ?? cur.habits,
            habitRecords: data.habitRecords ?? cur.habitRecords,
            projects: data.projects ?? cur.projects,
            notes: data.notes ?? cur.notes,
            resources: data.resources ?? cur.resources,
            exams: data.exams ?? cur.exams,
            grades: data.grades !== undefined ? sanitizeGradeCourses(data.grades) : cur.grades,
            dsaActive: data.dsaActive ?? cur.dsaActive,
            dsaTopics: data.dsaTopics ?? cur.dsaTopics,
            timetable: parsedTimetable?.ok ? parsedTimetable.data : cur.timetable,
            chat: data.chat ?? cur.chat,
            celebrated: data.celebrated ?? cur.celebrated,
            streakTickedOn: typeof data.streakTickedOn === 'string' ? data.streakTickedOn : cur.streakTickedOn ?? null,
            friends: Array.isArray(data.friends) ? data.friends : cur.friends,
            easterEggs: withEggDefaults(data.easterEggs ?? cur.easterEggs),
            wardrobe: withDefaultSkin(withWardrobeDefaults(data.wardrobe ?? cur.wardrobe)),
            campusCelebrated: Array.isArray(data.campusCelebrated) ? data.campusCelebrated : cur.campusCelebrated,
            buildingLevels: withBuildingLevels(data.buildingLevels ?? cur.buildingLevels),
          });
          // Imported sessions/streaks may not have been minted on this device.
          get().reconcileWardrobe();
          return { ok: true };
        } catch (e) {
          return { ok: false, error: e instanceof Error ? e.message : 'Import failed' };
        }
      },
      resetToSeed: () => set({ ...buildSeed() }),
      clearAllData: () => set({ ...emptyState }),
    }),
    {
      name: STORAGE_KEY,
      storage: createJSONStorage(() => localStorage),
      version: 16,
      migrate: (persisted, version) => {
        const s = persisted as NexusStore;
        if (version < 2) {
          // Roboto® RB/25 re-skin: remap entity colors onto the monochrome ink ramp.
          try {
            s.subjects = (s.subjects ?? []).map((x, i) => ({ ...x, color: INK_VARS[i % INK_VARS.length] }));
            s.habits = (s.habits ?? []).map((x, i) => ({ ...x, color: INK_VARS[i % INK_VARS.length] }));
            s.skills = (s.skills ?? []).map((x, i) => ({ ...x, color: INK_VARS[i % INK_VARS.length] }));
          } catch { /* best-effort migration */ }
        }
        if (!s.timetable) {
          s.timetable = buildTimetableSeed();
        }
        if (version < 4) {
          // v4 — the "Start here" guide has never been seen by an existing user.
          s.settings = { ...s.settings, guideDismissed: s.settings?.guideDismissed ?? false };
          const widgets = s.settings.dashboardWidgets;
          if (!Array.isArray(widgets) || widgets.length === 0) {
            s.settings.dashboardWidgets = [...DASHBOARD_WIDGETS_DEFAULT];
          } else if (!widgets.includes('starthere')) {
            const next = [...widgets];
            const heroAt = next.indexOf('hero');
            next.splice(heroAt >= 0 ? heroAt + 1 : 0, 0, 'starthere');
            s.settings.dashboardWidgets = next;
          }
        }
        if (version < 5) {
          // v5 — pop-ups, mood and study buddies. Merge defaults so an existing
          // workspace gains the new preferences without losing any old ones.
          s.settings = { ...POPUP_DEFAULTS, ...s.settings };
          s.friends = Array.isArray(s.friends) ? s.friends : [];
          const widgets = Array.isArray(s.settings.dashboardWidgets) ? s.settings.dashboardWidgets : [];
          if (!widgets.includes('shortcuts')) {
            const next = [...widgets];
            const kpiAt = next.indexOf('kpis');
            next.splice(kpiAt >= 0 ? kpiAt + 1 : 0, 0, 'shortcuts');
            s.settings.dashboardWidgets = next;
          }
        }
        if (version < 6) {
          // v6 — bring-your-own-key AI: add the OpenAI-compatible fields and
          // heal model ids that the provider has since retired (e.g. the old
          // gemini-2.0-flash default, which now 404s).
          const previous = (s.settings ?? {}) as Partial<Settings>;
          s.settings = {
            geminiKey: '',
            geminiModel: DEFAULT_GEMINI_MODEL,
            openaiKey: '',
            openaiModel: '',
            openaiBaseUrl: '',
            ...previous,
          } as Settings;
          if (!s.settings.geminiKey) s.settings.geminiKey = '';
          if (!s.settings.openaiKey) s.settings.openaiKey = '';
          if (!s.settings.openaiModel) s.settings.openaiModel = '';
          if (!s.settings.openaiBaseUrl) s.settings.openaiBaseUrl = '';
          if (!s.settings.geminiModel || RETIRED_GEMINI_MODELS.has(s.settings.geminiModel)) {
            s.settings.geminiModel = DEFAULT_GEMINI_MODEL;
          }
          if (s.settings.aiProvider !== 'gemini' && s.settings.aiProvider !== 'openai') {
            s.settings.aiProvider = 'nexus';
          }
        }
        if (version < 7) {
          // v7 — a stored key is intent to use it. The built-in coach has no
          // model behind it on a normal deploy, so a pasted key that never
          // activated left the coach answering offline. Activate it here.
          const active = s.settings.aiProvider;
          if (active !== 'gemini' && active !== 'openai') {
            if (s.settings.geminiKey?.trim()) s.settings.aiProvider = 'gemini';
            else if (s.settings.openaiKey?.trim()) s.settings.aiProvider = 'openai';
          }
        }
        if (version < 8) {
          // v8 — session-only BYOK. Keys live in memory for the life of the tab
          // and are never written to storage, so scrub whatever an older build
          // left in localStorage: closing the tab is then enough to end it.
          s.settings.geminiKey = '';
          s.settings.openaiKey = '';
        }
        if (version < 9) {
          // v9 — hidden feature discoveries. Existing users start with none.
          s.easterEggs = withEggDefaults(s.easterEggs);
        }
        if (version < 10) {
          // v10 — the voxel campus. Existing users keep booting into the app
          // shell; the mode is opt-in from the launcher card, the switcher pill
          // or the ⌘K palette.
          const settings = { ...s.settings } as Partial<Settings>;
          if (settings.workspaceMode !== 'game') settings.workspaceMode = 'app';
          s.settings = settings as Settings;
        }
        if (version < 11) {
          // v11 — the Study Boutique economy. Existing users start with a fresh
          // wallet; the first reconcile mints coins for every focused minute
          // they have already logged (streak bonuses included).
          s.wardrobe = withWardrobeDefaults(s.wardrobe);
          s.campusCelebrated = Array.isArray(s.campusCelebrated) ? s.campusCelebrated : [];
        }
        if (version < 12) {
          // v12 — Bedrock .mcpack skins: equipped skin id + unlocked bundled
          // skins. withWardrobeDefaults heals both fields (null / [] for
          // existing users); custom imports are device-local and never sync.
          s.wardrobe = withWardrobeDefaults(s.wardrobe);
        }
        if (version < 13) {
          // v13 — Auto / Custom sanctuary weather. Older saves start on Auto
          // with Sakura Breeze as the fallback custom preset.
          s.settings = withWeatherDefaults(s.settings ?? {});
        }
        if (version < 14) {
          // v14 — universal Lv.1–5 building upgrades synced with the snapshot.
          s.buildingLevels = withBuildingLevels(s.buildingLevels);
        }
        if (version < 15) {
          // v15 — the Grades & CGPA planner. Older saves start with no courses.
          s.grades = sanitizeGradeCourses(s.grades);
        }
        if (version < 16) {
          // v16 — the procedural Original Avatar is removed. A save without a
          // skin migrates to the first free bundled skin.
          s.wardrobe = withDefaultSkin(withWardrobeDefaults(s.wardrobe));
        }
        return s;
      },
      // The one place feel settings are filled in: every load of saved data
      // passes through here, so a snapshot written before density/radius/glass/
      // motion existed never leaves `<html>` with `data-motion="undefined"`.
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<NexusStore>;
        return {
          ...current,
          ...saved,
          settings: withWeatherDefaults(withFeelDefaults({ ...current.settings, ...(saved.settings ?? {}) })),
          easterEggs: withEggDefaults(saved.easterEggs),
          wardrobe: withDefaultSkin(withWardrobeDefaults(saved.wardrobe)),
          campusCelebrated: Array.isArray(saved.campusCelebrated) ? saved.campusCelebrated : [],
          buildingLevels: withBuildingLevels(saved.buildingLevels),
          grades: sanitizeGradeCourses(saved.grades),
        } as NexusStore;
      },
      partialize: (s) => {
        const { _hydrated: _h, setHydrated: _sh, ...rest } = s;
        void _h; void _sh;
        // BYOK keys are deliberately absent from everything this writes: the
        // snapshot persisted here (and handed to sync) carries no usable secret.
        return {
          ...rest,
          settings: { ...rest.settings, geminiKey: '', openaiKey: '' },
        } as NexusStore;
      },
      onRehydrateStorage: () => (state) => {
        state?.setHydrated(true);
        // Hydration is the main reconcile trigger: sessions restored from
        // storage (or written by another tab) mint their coins exactly once.
        if (state) state.reconcileWardrobe();
      },
    },
  ),
);

/** Fallback hydration flag for browsers where nothing was stored. */
if (typeof window !== 'undefined') {
  setTimeout(() => {
    if (!useNexus.getState()._hydrated) useNexus.getState().setHydrated(true);
  }, 400);
}

// ─── Ephemeral UI store (not persisted) ───────────────────────────────────────
export type TimerState = {
  running: boolean;
  subjectId: ID | null;
  startedAt: number | null; // epoch ms of current run segment
  accumulatedMs: number;    // ms accumulated across paused segments
  startedWallClock: string | null; // HH:mm when the whole timer began
};

interface UIStore {
  activeModule: ModuleId;
  sidebarCollapsed: boolean;
  mobileNavOpen: boolean;
  paletteOpen: boolean;
  aiOpen: boolean;
  /** The discovery card to show, if any. */
  eggReveal: { id: string; grand: boolean } | null;
  revealEgg: (id: string, grand: boolean) => void;
  dismissEggReveal: () => void;
  helpOpen: boolean;
  timer: TimerState;
  setActiveModule: (m: UIStore['activeModule']) => void;
  toggleSidebar: () => void;
  setMobileNavOpen: (v: boolean) => void;
  setPaletteOpen: (v: boolean) => void;
  setAiOpen: (v: boolean) => void;
  setHelpOpen: (v: boolean) => void;
  startTimer: (subjectId: ID) => void;
  pauseTimer: () => void;
  resumeTimer: () => void;
  stopTimer: (notes?: string) => number; // returns total minutes logged
  resetTimer: () => void;
}

const initialTimer: TimerState = { running: false, subjectId: null, startedAt: null, accumulatedMs: 0, startedWallClock: null };

export const timerElapsedMs = (timer: TimerState) =>
  timer.accumulatedMs + (timer.running && timer.startedAt ? Date.now() - timer.startedAt : 0);

export const useUI = create<UIStore>((set, get) => ({
  activeModule: 'dashboard',
  sidebarCollapsed: false,
  mobileNavOpen: false,
  paletteOpen: false,
  aiOpen: false,
  eggReveal: null,
  revealEgg: (id, grand) => set({ eggReveal: { id, grand } }),
  dismissEggReveal: () => set({ eggReveal: null }),
  helpOpen: false,
  timer: initialTimer,
  setActiveModule: (m) => {
    set({ activeModule: m, mobileNavOpen: false });
    if (m === 'analytics' || m === 'reports') useNexus.getState().discoverEgg('reports');
  },
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setMobileNavOpen: (v) => set({ mobileNavOpen: v }),
  setPaletteOpen: (v) => {
    set({ paletteOpen: v });
    if (v) useNexus.getState().discoverEgg('command');
  },
  setAiOpen: (v) => set({ aiOpen: v }),
  setHelpOpen: (v) => set({ helpOpen: v }),
  startTimer: (subjectId) =>
    set({ timer: { running: true, subjectId, startedAt: Date.now(), accumulatedMs: 0, startedWallClock: new Date().toTimeString().slice(0, 5) } }),
  pauseTimer: () =>
    set((s) => ({
      timer: {
        ...s.timer,
        running: false,
        accumulatedMs: s.timer.accumulatedMs + (s.timer.startedAt ? Date.now() - s.timer.startedAt : 0),
        startedAt: null,
      },
    })),
  resumeTimer: () =>
    set((s) => ({ timer: { ...s.timer, running: true, startedAt: Date.now() } })),
  stopTimer: (notes) => {
    const { timer } = get();
    const totalMs = timerElapsedMs(timer);
    const minutes = Math.max(1, Math.round(totalMs / 60000));
    if (timer.subjectId) {
      const now = new Date();
      const startLabel = timer.startedWallClock ?? new Date(now.getTime() - totalMs).toTimeString().slice(0, 5);
      useNexus.getState().addSession({
        subjectId: timer.subjectId,
        date: dateKey(now),
        startTime: startLabel,
        endTime: now.toTimeString().slice(0, 5),
        durationMin: minutes,
        concentration: 3,
        energy: 3,
        tags: ['focus-timer'],
        notes: notes?.trim() ?? '',
      });
    }
    set({ timer: initialTimer });
    return minutes;
  },
  resetTimer: () => set({ timer: initialTimer }),
}));

/** Live ticking hook — re-renders every second while the timer runs. */
export function useTimerTick(enabled: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [enabled]);
  return now;
}

// Convenience selectors
export const useProfile = () => useNexus((s) => s.profile);
export const useSettings = () => useNexus((s) => s.settings);
export const useSubjectById = (id: ID | null | undefined) =>
  useNexus((s) => (id ? s.subjects.find((x) => x.id === id) : undefined));
export type { Task, TaskStatus, TaskPriority, TaskArea, Recurrence, Subject, SubjectCategory };
