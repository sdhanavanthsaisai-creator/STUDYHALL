'use client';

import { CalendarClock, LayoutDashboard, ListChecks, Sparkles } from 'lucide-react';
import type { PlanOutput } from '@/lib/nexus/onboarding/schema';
import type { SuggestedBlock } from '@/lib/nexus/onboarding/types';
import type { WorkspaceProposal } from '@/lib/nexus/onboarding/services/workspace-generator';
import { moduleLabel, widgetLabel } from '@/lib/nexus/onboarding/services/workspace-generator';
import { DASHBOARD_WIDGETS_DEFAULT } from '@/lib/nexus/constants';
import { summarizePlan } from '@/lib/nexus/onboarding/services/profile-mapper';
import { ToggleCard } from './ui-chips';
import { useNexus } from '@/lib/nexus/store';

/**
 * The last step before anything is written.
 *
 * Everything shown here is a proposal. Toggling a module or the timetable only
 * changes the plan; nothing is created until the user confirms, and the flow's
 * confirmation handler is the only code that touches the store or the server.
 */
export function WorkspacePreview({
  plan,
  proposal,
  suggestions,
  onToggleWidget,
  onToggleTimetable,
  onToggleTasks,
  onEdit,
}: {
  plan: PlanOutput;
  proposal: WorkspaceProposal;
  suggestions: SuggestedBlock[];
  onToggleWidget: (widgetId: string) => void;
  onToggleTimetable: (value: boolean) => void;
  onToggleTasks: (value: boolean) => void;
  onEdit: (step: number) => void;
}) {
  const summary = summarizePlan(plan);
  const acceptedWidgets = plan.workspace.modules.length ? plan.workspace.modules : proposal.widgets;
  // Blocks carry the timetable's day id (`mon`); show the column header users see.
  const days = useNexus((state) => state.timetable.days);
  const dayLabel = (dayId: string) => days.find((day) => day.id === dayId)?.short ?? dayId;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-border/60 bg-background/35 p-4">
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Your Nexus</p>
        <h3 className="mt-1 text-lg font-semibold tracking-tight">{summary.personaTitle}</h3>
        <p className="text-xs text-muted-foreground">{summary.stage}</p>
        <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl border border-border/50 bg-background/40 px-2 py-2">
            <dt className="text-[10px] text-muted-foreground">Subjects</dt>
            <dd className="font-mono text-base">{summary.subjects}</dd>
          </div>
          <div className="rounded-xl border border-border/50 bg-background/40 px-2 py-2">
            <dt className="text-[10px] text-muted-foreground">Goals</dt>
            <dd className="font-mono text-base">{summary.goals}</dd>
          </div>
          <div className="rounded-xl border border-border/50 bg-background/40 px-2 py-2">
            <dt className="text-[10px] text-muted-foreground">Time</dt>
            <dd className="font-mono text-sm">{summary.availableHours}</dd>
          </div>
        </dl>
        <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
          {plan.learning.subjects.slice(0, 8).map((subject) => (
            <span key={subject.id} className="rounded-full border border-border/60 px-2 py-0.5">
              {subject.name}
            </span>
          ))}
          {plan.learning.subjects.length === 0 && <span>No subjects picked yet.</span>}
        </div>
        {plan.learning.goals.length > 0 && (
          <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
            <span className="font-medium text-foreground">Goals: </span>
            {plan.learning.goals.map((goal) => goal.title).join(' · ')}
          </p>
        )}
        <button
          type="button"
          onClick={() => onEdit(2)}
          className="mt-3 text-[11px] font-medium text-primary underline-offset-4 hover:underline"
        >
          Edit details
        </button>
      </div>

      <section aria-labelledby="modules-heading" className="space-y-2">
        <h4 id="modules-heading" className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          <LayoutDashboard className="h-3.5 w-3.5" aria-hidden="true" /> Suggested modules
        </h4>
        <p className="text-[11px] text-muted-foreground">
          Why these: they are the parts of Nexus that fit what you just told us. Every module stays available in the
          sidebar, whatever you choose here.
        </p>
        <ul className="space-y-1">
          {proposal.modules.map((module) => (
            <li key={module.moduleId} className="rounded-xl border border-border/50 bg-background/30 px-3 py-2">
              <span className="text-xs font-medium">{moduleLabel(module.moduleId)}</span>
              <span className="mt-0.5 block text-[10px] leading-relaxed text-muted-foreground">{module.reason}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="home-heading" className="space-y-2">
        <h4 id="home-heading" className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          <LayoutDashboard className="h-3.5 w-3.5" aria-hidden="true" /> Home layout
        </h4>
        <p className="text-[11px] text-muted-foreground">
          Which cards appear on your Home screen, in this order. Turn off anything you will not use.
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {proposal.widgets
            .filter((widget) => DASHBOARD_WIDGETS_DEFAULT.includes(widget))
            .map((widget) => (
              <ToggleCard
                key={widget}
                checked={acceptedWidgets.includes(widget)}
                onToggle={() => onToggleWidget(widget)}
                title={widgetLabel(widget)}
              />
            ))}
        </div>
      </section>

      <section aria-labelledby="timetable-heading" className="space-y-2">
        <h4 id="timetable-heading" className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" /> Suggested timetable
        </h4>
        {suggestions.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border/60 px-4 py-5 text-sm text-muted-foreground">
            We could not find a free block from your routine. You can add classes yourself in Timetable — nothing was
            created.
          </p>
        ) : (
          <>
            <ToggleCard
              checked={plan.workspace.timetable}
              onToggle={() => onToggleTimetable(!plan.workspace.timetable)}
              title={`Add ${suggestions.length} suggested block${suggestions.length === 1 ? '' : 's'}`}
              detail="Existing timetable events are never changed. Blocks are only added to empty slots."
            />
            <ul className="space-y-1">
              {suggestions.slice(0, 8).map((block) => (
                <li
                  key={block.id}
                  className="flex flex-wrap items-baseline gap-x-2 rounded-xl border border-border/50 bg-background/30 px-3 py-2 text-xs"
                >
                  <span className="font-mono text-[10px] text-muted-foreground">{dayLabel(block.dayId)}</span>
                  <span className="font-mono text-[10px] text-primary">{block.start}–{block.end}</span>
                  <span className="min-w-0 flex-1 truncate">{block.title}</span>
                  <span className="w-full text-[10px] leading-relaxed text-muted-foreground">{block.reason}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section aria-labelledby="tasks-heading" className="space-y-2">
        <h4 id="tasks-heading" className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          <ListChecks className="h-3.5 w-3.5" aria-hidden="true" /> Starter tasks
        </h4>
        <ToggleCard
          checked={plan.workspace.starterTasks}
          onToggle={() => onToggleTasks(!plan.workspace.starterTasks)}
          title="Add two starter tasks"
          detail="Small, concrete first steps for your plan. Optional, and easy to delete."
        />
      </section>

      <p className="flex items-start gap-2 rounded-2xl border border-border/50 bg-background/30 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
        <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
        Nothing has been saved yet. Confirm below to write this to your account.
      </p>
    </div>
  );
}
