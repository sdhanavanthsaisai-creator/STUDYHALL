'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft, ArrowRight, Check, LoaderCircle, RefreshCw, Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { useNexus, useUI } from '@/lib/nexus/store';
import type { NexusData, Task } from '@/lib/nexus/types';
import { saveOnboardingPlan } from '@/lib/account/onboarding';
import { parsePlan, slugify, type PlanOutput } from '@/lib/nexus/onboarding/schema';
import { STEPS, useOnboarding } from '@/lib/nexus/onboarding/store';
import {
  loadDetailsCatalogue, loadHobbyGroups, loadPersonaTaxonomy,
  type DetailsCatalogue, type PersonaTaxonomy,
} from '@/lib/nexus/onboarding/taxonomy';
import type { OptionGroup } from '@/lib/nexus/onboarding/taxonomy/types';
import { proposeWorkspace, widgetLabel } from '@/lib/nexus/onboarding/services/workspace-generator';
import { DASHBOARD_WIDGETS_DEFAULT } from '@/lib/nexus/constants';
import { planToProfileFields, stageLabel } from '@/lib/nexus/onboarding/services/profile-mapper';
import { suggestTimetable } from '@/lib/nexus/onboarding/defaults/timetable';
import { OnboardingProgress } from './progress';
import { PersonaSelector } from './persona-selector';
import { DetailsStep } from './details-step';
import { SubjectSelector } from './subject-selector';
import { GoalsSelector } from './goals-selector';
import { RoutineBuilder } from './routine-builder';
import { InterestsSelector } from './interests-selector';
import { WorkspacePreview } from './workspace-preview';
import { FieldError } from './ui-chips';

type Mode = 'onboarding' | 'edit';

export interface OnboardingFlowProps {
  mode?: Mode;
  initialPlan?: PlanOutput | null;
  initialName?: string;
  onComplete?: (plan: PlanOutput) => void;
  onCancel?: () => void;
}

const COPY: Record<string, { title: string; subtitle: string }> = {
  welcome: {
    title: 'Let’s build your personal Nexus',
    subtitle: 'Tell us a little about your world. We’ll shape your workspace around the way you learn, work and grow.',
  },
  persona: { title: 'Where are you right now?', subtitle: 'Pick the one that fits best. You can change it later.' },
  details: { title: 'A few specifics', subtitle: 'Only the fields that apply to you are shown.' },
  subjects: { title: 'What are you working on?', subtitle: 'Pick from the list or add your own. Nothing here is fixed.' },
  goals: { title: 'What are you aiming at?', subtitle: 'Optional — a direction is enough.' },
  routine: { title: 'What does a normal day look like?', subtitle: 'We use this to suggest blocks you can actually keep.' },
  interests: { title: 'What do you do for you?', subtitle: 'Optional. These become habit suggestions you can remove.' },
  preview: { title: 'Here’s what we’ll build', subtitle: 'Review it, change anything, then confirm.' },
};

/**
 * The adaptive onboarding flow.
 *
 * One component drives both first-run setup and later edits (`mode="edit"`), so
 * there is a single implementation of the questions, the validation and the
 * save path. Nothing is written until the preview is confirmed.
 */
export function OnboardingFlow({
  mode = 'onboarding',
  initialPlan,
  initialName,
  onComplete,
  onCancel,
}: OnboardingFlowProps) {
  const plan = useOnboarding((state) => state.plan);
  const step = useOnboarding((state) => state.step);
  const saving = useOnboarding((state) => state.saving);
  const errors = useOnboarding((state) => state.errors);
  const {
    start, setStep, next, back, setPersona, setEducation, setProfessional, setResearch,
    setRoutine, setWorkspace, addSubject, removeSubject, addGoal, removeGoal,
    toggleInterest, addTrack, patchTrack, removeTrack, setError, clearError, patch,
    setSaving, markSaved,
  } = useOnboarding.getState();

  const [catalogue, setCatalogue] = useState<DetailsCatalogue>({});
  const [taxonomy, setTaxonomy] = useState<PersonaTaxonomy | null>(null);
  const [hobbies, setHobbies] = useState<OptionGroup[]>([]);
  const [done, setDone] = useState(false);
  const [savedSummary, setSavedSummary] = useState<{ modules: string[]; blocks: number } | null>(null);

  const stepId = STEPS[step] ?? 'welcome';

  // Start the draft once per mount — but do not overwrite a draft that
  // `sessionStorage` just restored, or resuming after a reload would lose the
  // answers it was meant to save.
  useEffect(() => {
    const snapshot = useOnboarding.getState();
    const untouched =
      !snapshot.plan.personaChosen &&
      !snapshot.plan.name &&
      snapshot.plan.learning.subjects.length === 0 &&
      snapshot.step === 0;
    if (initialPlan || untouched) start(initialPlan ?? null, initialName ?? '');
  }, []);

  // Capture the browser timezone once: it is product context, not a question.
  useEffect(() => {
    const timezone = plan.routine.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (timezone && timezone !== plan.routine.timezone) setRoutine({ timezone });
  }, []);

  // Persona-specific option lists, loaded only when that persona is in play.
  useEffect(() => {
    let alive = true;
    void loadDetailsCatalogue(plan.persona, plan.professional.domain).then((loaded) => {
      if (alive) setCatalogue(loaded);
    });
    return () => {
      alive = false;
    };
  }, [plan.persona, plan.professional.domain]);

  // Subject suggestions for this persona/class/stream/degree.
  useEffect(() => {
    if (stepId !== 'subjects') return;
    let alive = true;
    void loadPersonaTaxonomy({
      persona: plan.persona,
      classLevel: plan.education.classLevel,
      stream: plan.education.stream,
      degree: plan.education.degree,
      branch: plan.education.branch,
      programme: plan.competitive[0]?.examination ?? plan.education.programme,
      domain: plan.professional.domain,
    }).then((loaded) => {
      if (alive) setTaxonomy(loaded);
    });
    return () => {
      alive = false;
    };
  }, [
    stepId, plan.persona, plan.education.classLevel, plan.education.stream,
    plan.education.degree, plan.education.branch, plan.education.programme,
    plan.professional.domain, plan.competitive,
  ]);

  useEffect(() => {
    if (stepId !== 'interests' || hobbies.length) return;
    let alive = true;
    void loadHobbyGroups().then((groups) => {
      if (alive) setHobbies(groups);
    });
    return () => {
      alive = false;
    };
  }, [stepId, hobbies.length]);

  const existingSubjects = useNexus((state) => state.subjects);
  const existingHabits = useNexus((state) => state.habits);
  const existingSkills = useNexus((state) => state.skills);
  const timetable = useNexus((state) => state.timetable);

  const proposal = useMemo(
    () => proposeWorkspace(plan, { subjects: existingSubjects, habits: existingHabits, skills: existingSkills }),
    [plan, existingSubjects, existingHabits, existingSkills],
  );
  const suggestions = useMemo(
    () => (stepId === 'preview' ? suggestTimetable(plan, timetable) : []),
    [stepId, plan, timetable],
  );

  // Entering the preview seeds the accepted-module list from the proposal, so
  // "confirm" has something concrete to save.
  useEffect(() => {
    if (stepId !== 'preview') return;
    if (plan.workspace.modules.length === 0) {
      // `workspace.modules` holds dashboard widget ids, which is what the Home
      // layout actually reads. The module list is advice, not state.
      setWorkspace({ modules: proposal.widgets, timetable: true });
    }
  }, [stepId]);

  const validateStep = useCallback((): boolean => {
    if (stepId === 'welcome') {
      if (!plan.name.trim()) {
        setError('name', 'Enter the name you want to see on your dashboard.');
        return false;
      }
    }
    if (stepId === 'persona' && !plan.personaChosen) {
      setError('persona', 'Pick the option that fits you best.');
      return false;
    }
    if (stepId === 'subjects') {
      const names = plan.learning.subjects.map((subject) => subject.name.trim());
      if (names.some((name) => !name)) {
        setError('subjects', 'Give every subject a name or remove the empty one.');
        return false;
      }
      if (new Set(names.map((name) => name.toLowerCase())).size !== names.length) {
        setError('subjects', 'Two subjects share the same name.');
        return false;
      }
    }
    if (stepId === 'routine') {
      const time = /^([01]\d|2[0-3]):[0-5]\d$/;
      const fields: [string, string][] = [
        ['wake-up time', plan.routine.wakeTime],
        ['sleep time', plan.routine.sleepTime],
        ['commitment start', plan.routine.commitmentStart],
        ['commitment end', plan.routine.commitmentEnd],
      ];
      for (const [label, value] of fields) {
        if (value && !time.test(value)) {
          setError('routine', `Use a 24-hour time for your ${label}.`);
          return false;
        }
      }
    }
    return true;
  }, [plan, stepId, setError]);

  const goNext = () => {
    if (!validateStep()) return;
    next();
  };

  /**
   * Persist, then apply. Order matters: the server confirms first, so the
   * success screen is never shown for answers that were not saved.
   */
  const confirm = async () => {
    setSaving(true);
    const parsed = parsePlan(plan);
    if (!parsed.ok) {
      setSaving(false);
      setError('preview', parsed.message);
      return;
    }
    const finalPlan: PlanOutput = { ...parsed.plan, completed: mode === 'onboarding' || parsed.plan.completed };

    const result = await saveOnboardingPlan(finalPlan, {
      complete: mode === 'onboarding' ? true : undefined,
      syncProfile: true,
    });

    if (!result.ok) {
      setSaving(false);
      setError('preview', result.message);
      return;
    }

    const state = useNexus.getState();
    const fields = planToProfileFields(result.plan);
    const nextEvents = [...state.timetable.events];
    const createdBlocks: string[] = [];
    if (result.plan.workspace.timetable) {
      for (const block of suggestions) {
        if (nextEvents.some((event) => event.id === block.id)) continue;
        nextEvents.push({
          id: block.id,
          title: block.title,
          dayId: block.dayId,
          start: block.start,
          end: block.end,
          categoryId: state.timetable.categories.some((category) => category.id === block.categoryId)
            ? block.categoryId
            : state.timetable.categories[0]?.id ?? 'cat-study',
          location: '',
          description: 'Suggested during setup — edit or delete any time.',
          status: 'scheduled',
          createdAt: new Date().toISOString(),
        });
        createdBlocks.push(block.id);
      }
    }

    const newTasks: Task[] = [];
    for (const draft of proposal.starterTasks) {
      const id = `onb-task-${slugify(draft.title)}`;
      if (state.tasks.some((task) => task.id === id)) continue;
      newTasks.push({
        id,
        title: draft.title,
        description: 'Added during setup. Delete it if it is not useful.',
        status: 'next',
        priority: draft.priority,
        area: draft.area,
        dueDate: null,
        startDate: null,
        estimatedHours: null,
        actualHours: null,
        subtasks: [],
        recurrence: 'none',
        tags: ['onboarding'],
        createdAt: new Date().toISOString(),
        completedAt: null,
      });
    }

    // Only ids the dashboard knows are accepted, so a stale or hand-edited plan
    // can never blank the Home screen.
    const acceptedWidgets = result.plan.workspace.modules.filter((id) => DASHBOARD_WIDGETS_DEFAULT.includes(id));
    const modules = acceptedWidgets.length ? acceptedWidgets : state.settings.dashboardWidgets;

    const nextState: Partial<NexusData> = {
      profile: {
        ...state.profile,
        name: fields.fullName,
        university: fields.university,
        degree: fields.degree,
        semester: fields.semester,
        dailyTargetHours: fields.dailyTargetHours,
        weeklyCodingTargetHours: fields.weeklyCodingTargetHours,
      },
      subjects: [...state.subjects, ...proposal.subjects],
      habits: [...state.habits, ...proposal.habits],
      habitRecords: {
        ...state.habitRecords,
        ...Object.fromEntries(proposal.habits.map((habit) => [habit.id, {}])),
      },
      skills: [...state.skills, ...proposal.skills],
      timetable: { ...state.timetable, events: nextEvents },
      tasks: [...newTasks, ...state.tasks],
      settings: { ...state.settings, dashboardWidgets: modules },
      dsaActive: state.dsaActive || proposal.dsaActive,
      onboarding: result.plan,
    };

    useNexus.setState(nextState);
    setSaving(false);
    markSaved(result.plan);
    setSavedSummary({ modules: modules.map((id) => widgetLabel(id)), blocks: createdBlocks.length });
    setDone(true);
    toast.success(mode === 'onboarding' ? 'Your workspace is ready' : 'Personalization updated');
    // `onComplete` is deliberately not called here: in first-run setup it moves
    // the auth gate to the workspace, which would unmount this screen before the
    // user could read it. The final button calls it instead.
  };

  if (done && savedSummary) {
    return (
      <section className="glass-strong relative z-10 mx-auto w-full max-w-2xl rounded-[28px] border border-border/60 p-5 shadow-2xl sm:p-8">
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
          {mode === 'onboarding' ? 'Setup complete' : 'Saved'}
        </p>
        <h1 className="mt-1 text-xl font-semibold tracking-tight">Your Nexus workspace is ready</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {stageLabel(plan)} · {plan.learning.subjects.length} subject
          {plan.learning.subjects.length === 1 ? '' : 's'} · {plan.learning.goals.length} goal
          {plan.learning.goals.length === 1 ? '' : 's'}
        </p>

        <div className="mt-5 space-y-3">
          <div className="rounded-2xl border border-border/60 bg-background/35 p-4">
            <p className="text-sm font-medium">Your Home layout</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {savedSummary.modules.map((label) => (
                <span key={label} className="flex items-center gap-1 rounded-full border border-border/60 px-2 py-0.5 text-[11px]">
                  <Check className="h-3 w-3 text-primary" aria-hidden="true" /> {label}
                </span>
              ))}
            </div>
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {savedSummary.blocks > 0
              ? `${savedSummary.blocks} timetable block${savedSummary.blocks === 1 ? '' : 's'} added to empty slots. Nothing you already had was changed.`
              : 'No timetable blocks were added. Your existing events are untouched.'}
          </p>
        </div>

        <div className="mt-6 flex flex-wrap justify-end gap-2 border-t border-border/50 pt-5">
          {mode === 'onboarding' ? (
            <Button
              type="button"
              onClick={() => {
                useUI.getState().setActiveModule('dashboard');
                onComplete?.(plan);
              }}
              className="rounded-xl"
            >
              Enter StudyHall <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          ) : (
            <Button type="button" variant="outline" onClick={onCancel} className="rounded-xl">
              Close
            </Button>
          )}
        </div>
      </section>
    );
  }

  const copy = COPY[stepId];
  const canSkip = stepId === 'goals' || stepId === 'interests' || stepId === 'details';

  return (
    <section className="glass-strong relative z-10 mx-auto w-full max-w-2xl rounded-[28px] border border-border/60 p-5 shadow-2xl sm:p-8">
      <div className="space-y-4">
        <OnboardingProgress step={step} />
        <header>
          <h1 className="text-lg font-semibold tracking-tight sm:text-xl">{copy.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{copy.subtitle}</p>
        </header>

        {stepId === 'welcome' && (
          <div className="space-y-3">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium">Your name</span>
              <Input
                autoFocus
                autoComplete="name"
                value={plan.name}
                maxLength={120}
                onChange={(event) => {
                  patch((current) => ({ ...current, name: event.target.value }));
                  if (errors.name) clearError('name');
                }}
                placeholder="Name shown on your dashboard"
                className="h-11 rounded-xl bg-background/45"
              />
            </label>
            <FieldError message={errors.name} />
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Everything else is optional and editable later in Settings → Personalization. Nothing here is shared with
              anyone else.
            </p>
          </div>
        )}

        {stepId === 'persona' && (
          <div className="space-y-2">
            <PersonaSelector
              // The plan defaults to a persona so the rest of the flow has a
              // shape; nothing reads as chosen until the user picks one.
              value={plan.personaChosen ? plan.persona : null}
              onSelect={(persona) => setPersona(persona, plan.name)}
            />
            <FieldError message={errors.persona} />
          </div>
        )}

        {stepId === 'details' && (
          <DetailsStep
            plan={plan}
            catalogue={catalogue}
            onEducation={setEducation}
            onProfessional={setProfessional}
            onResearch={setResearch}
            onAddTrack={addTrack}
            onPatchTrack={patchTrack}
            onRemoveTrack={removeTrack}
          />
        )}

        {stepId === 'subjects' && (
          <div className="space-y-2">
            {taxonomy ? (
              <>
                <SubjectSelector
                  groups={taxonomy.subjectGroups}
                  selected={plan.learning.subjects}
                  error={errors.subjects}
                  hint={taxonomy.note}
                  onAdd={(option) =>
                    addSubject(
                      {
                        name: option.label,
                        category: option.category,
                        custom: false,
                      },
                      plan.learning.subjects,
                    )
                  }
                  onRemove={removeSubject}
                  onAddCustom={(name, category) =>
                    addSubject({ name, category, custom: true }, plan.learning.subjects)
                  }
                />
                {taxonomy.activities[0] && (
                  <div className="rounded-2xl border border-border/50 bg-background/25 p-3">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                      {taxonomy.activities[0].label}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {taxonomy.activities[0].options.map((option) => (
                        <button
                          key={option.id}
                          type="button"
                          aria-pressed={plan.interests.includes(option.label)}
                          onClick={() => toggleInterest(option.label)}
                          className={`rounded-full border px-2.5 py-1 text-[11px] transition ${
                            plan.interests.includes(option.label)
                              ? 'border-primary/50 bg-primary/[0.12] text-foreground'
                              : 'border-border/60 text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                    <p className="mt-2 text-[10px] text-muted-foreground">
                      These become habit suggestions. You can remove them in the preview.
                    </p>
                  </div>
                )}
              </>
            ) : (
              <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
                <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading subjects…
              </p>
            )}
          </div>
        )}

        {stepId === 'goals' && (
          <GoalsSelector goals={plan.learning.goals} error={errors.goals} onAdd={addGoal} onRemove={removeGoal} />
        )}

        {stepId === 'routine' && (
          <div className="space-y-2">
            <RoutineBuilder routine={plan.routine} onChange={setRoutine} />
            <FieldError message={errors.routine} />
          </div>
        )}

        {stepId === 'interests' && (
          <InterestsSelector
            groups={hobbies}
            selected={plan.interests}
            onToggle={toggleInterest}
            onAddCustom={toggleInterest}
          />
        )}

        {stepId === 'preview' && (
          <WorkspacePreview
            plan={plan}
            proposal={proposal}
            suggestions={suggestions}
            onToggleWidget={(widgetId) => {
              const accepted = plan.workspace.modules.length ? plan.workspace.modules : proposal.widgets;
              setWorkspace({
                modules: accepted.includes(widgetId)
                  ? accepted.filter((entry) => entry !== widgetId)
                  : [...accepted, widgetId],
              });
            }}
            onToggleTimetable={(value) => setWorkspace({ timetable: value })}
            onToggleTasks={(value) => setWorkspace({ starterTasks: value })}
            onEdit={setStep}
          />
        )}

        <FieldError message={errors.preview} />

        <footer
          data-sheet-footer={mode === 'edit' ? '' : undefined}
          className={
            mode === 'edit'
              // In Settings this sits at the end of a scrolling dialog, so on a
              // phone the Save button was ~1600px down. Pin it to the sheet
              // edge; below 768px globals.css hands the bar the sheet's bottom
              // reserve and dissolves the card, so the bar is the last thing on
              // the sheet and nothing may follow it.
              ? 'sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/50 bg-background/95 px-4 pt-3 backdrop-blur-xl sm:-mx-6 sm:-mb-6 sm:px-6 sm:pb-6'
              : 'flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-4'
          }
        >
          {/* Retry belongs inside the bar: rendered after it on a phone, it sat
              against the sheet edge under the home indicator. */}
          {errors.preview && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={confirm}
              disabled={saving}
              className="w-full rounded-lg text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Retry saving
            </Button>
          )}

          <div className="flex items-center gap-1.5">
            {step > 0 && (
              <Button type="button" variant="ghost" size="sm" onClick={back} className="rounded-lg text-xs">
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back
              </Button>
            )}
            {canSkip && (
              <Button type="button" variant="ghost" size="sm" onClick={next} className="rounded-lg text-xs text-muted-foreground">
                Skip for now
              </Button>
            )}
            {mode === 'edit' && onCancel && (
              <Button type="button" variant="ghost" size="sm" onClick={onCancel} className="rounded-lg text-xs text-muted-foreground">
                Cancel
              </Button>
            )}
          </div>

          {stepId === 'preview' ? (
            <Button type="button" onClick={confirm} disabled={saving} className="rounded-xl">
              {saving ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
              {saving ? 'Saving…' : mode === 'onboarding' ? 'Complete setup' : 'Save changes'}
            </Button>
          ) : (
            <Button type="button" onClick={goNext} className="rounded-xl">
              Continue <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
        </footer>
      </div>
    </section>
  );
}

