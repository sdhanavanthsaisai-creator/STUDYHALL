'use client';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Plus, Trash2 } from 'lucide-react';
import type { PlanOutput } from '@/lib/nexus/onboarding/schema';
import type { DetailsCatalogue } from '@/lib/nexus/onboarding/taxonomy';
import { Chip } from './ui-chips';
import { CustomOptionInput } from './custom-option-input';

/**
 * Persona-specific details.
 *
 * Only the fields that apply to the chosen persona are rendered — a school
 * student never sees "semester", an independent learner sees almost nothing.
 * Every optional selection can be replaced with a custom value, and every field
 * here can be left blank except the name, which is collected on the welcome step.
 */
export function DetailsStep({
  plan,
  catalogue,
  onEducation,
  onProfessional,
  onResearch,
  onAddTrack,
  onPatchTrack,
  onRemoveTrack,
}: {
  plan: PlanOutput;
  catalogue: DetailsCatalogue;
  onEducation: (patch: Partial<PlanOutput['education']>) => void;
  onProfessional: (patch: Partial<PlanOutput['professional']>) => void;
  onResearch: (patch: Partial<PlanOutput['research']>) => void;
  onAddTrack: () => void;
  onPatchTrack: (index: number, patch: Partial<PlanOutput['competitive'][number]>) => void;
  onRemoveTrack: (index: number) => void;
}) {
  const { education, professional, persona } = plan;
  const needsExam = persona === 'competitive' || persona === 'school' || persona === 'college';

  return (
    <div className="space-y-5">
      {persona === 'school' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Class">
            <select
              value={education.classLevel ?? ''}
              onChange={(event) =>
                onEducation({ classLevel: event.target.value ? Number(event.target.value) : null })
              }
              className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
            >
              <option value="">Select a class</option>
              {(catalogue.classes ?? []).map((option) => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </select>
          </Field>

          <Field label="Board">
            <select
              value={education.board}
              onChange={(event) => onEducation({ board: event.target.value })}
              className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
            >
              <option value="">Select a board</option>
              {(catalogue.boards ?? []).map((option) => (
                <option key={option.id} value={option.label}>{option.label}</option>
              ))}
            </select>
            <CustomOptionInput
              label="Custom board"
              placeholder="e.g. State Open School"
              existing={(catalogue.boards ?? []).map((option) => option.label)}
              onAdd={(value) => onEducation({ board: value })}
            />
          </Field>

          {(education.classLevel ?? 0) >= 11 && (
            <Field label="Stream" hint="Suggestions only — adjust the subjects in the next step.">
              <select
                value={education.stream}
                onChange={(event) => onEducation({ stream: event.target.value })}
                className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
              >
                <option value="">Select a stream</option>
                {(catalogue.streams ?? []).map((option) => (
                  <option key={option.id} value={option.label}>{option.label}</option>
                ))}
              </select>
              <CustomOptionInput
                label="Custom stream"
                existing={(catalogue.streams ?? []).map((option) => option.label)}
                onAdd={(value) => onEducation({ stream: value })}
              />
            </Field>
          )}

          {(education.classLevel ?? 0) >= 9 && (education.classLevel ?? 0) <= 10 && (
            <Field label="Mathematics level" hint="Only where your board offers the split.">
              <div className="flex flex-wrap gap-1.5">
                {(catalogue.mathsLevels ?? []).map((option) => (
                  <Chip
                    key={option.id}
                    active={education.mathsLevel === option.label}
                    onClick={() =>
                      onEducation({ mathsLevel: education.mathsLevel === option.label ? '' : option.label })
                    }
                  >
                    {option.label}
                  </Chip>
                ))}
              </div>
            </Field>
          )}

          <Field label="School name" hint="Optional. Never shown to anyone else." className="sm:col-span-2">
            <Input
              value={education.institution}
              onChange={(event) => onEducation({ institution: event.target.value })}
              placeholder="Optional"
              maxLength={120}
              className="h-10 rounded-xl"
            />
          </Field>
        </div>
      )}

      {persona === 'college' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Degree">
            <select
              value={education.degree}
              onChange={(event) => onEducation({ degree: event.target.value })}
              className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
            >
              <option value="">Select a degree</option>
              {(catalogue.degrees ?? []).map((option) => (
                <option key={option.id} value={option.label}>{option.label}</option>
              ))}
            </select>
            <CustomOptionInput
              label="Custom degree"
              existing={(catalogue.degrees ?? []).map((option) => option.label)}
              onAdd={(value) => onEducation({ degree: value })}
            />
          </Field>

          <Field label="Branch / major">
            <select
              value={education.branch}
              onChange={(event) => onEducation({ branch: event.target.value })}
              className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
            >
              <option value="">Select a branch</option>
              {(catalogue.branches ?? []).map((option) => (
                <option key={option.id} value={option.label}>{option.label}</option>
              ))}
            </select>
            <CustomOptionInput
              label="Custom branch"
              existing={(catalogue.branches ?? []).map((option) => option.label)}
              onAdd={(value) => onEducation({ branch: value })}
            />
          </Field>

          <Field label="University / college">
            <Input
              value={education.institution}
              onChange={(event) => onEducation({ institution: event.target.value })}
              placeholder="Optional"
              maxLength={120}
              className="h-10 rounded-xl"
            />
          </Field>

          <Field label="Department">
            <Input
              value={education.department}
              onChange={(event) => onEducation({ department: event.target.value })}
              placeholder="Optional"
              maxLength={80}
              className="h-10 rounded-xl"
            />
          </Field>

          <Field label="Academic year">
            <select
              value={education.academicYear ?? ''}
              onChange={(event) =>
                onEducation({ academicYear: event.target.value ? Number(event.target.value) : null })
              }
              className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
            >
              <option value="">Not set</option>
              {(catalogue.academicYears ?? []).map((option) => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </select>
          </Field>

          <Field label="Semester" hint="Programmes with more than eight semesters can describe it below.">
            <select
              value={education.semester ?? ''}
              onChange={(event) =>
                onEducation({ semester: event.target.value ? Number(event.target.value) : null })
              }
              className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
            >
              <option value="">Not set</option>
              {(catalogue.semesters ?? []).map((option) => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </select>
          </Field>

          <Field label="Structure" hint="Year-based, trimester or custom." className="sm:col-span-2">
            <Input
              value={education.structure}
              onChange={(event) => onEducation({ structure: event.target.value })}
              placeholder="e.g. Trimester 3 of 9"
              maxLength={60}
              className="h-10 rounded-xl"
            />
          </Field>
        </div>
      )}

      {persona === 'postgraduate' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Programme">
            <select
              value={education.programme}
              onChange={(event) => onEducation({ programme: event.target.value })}
              className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
            >
              <option value="">Select a programme</option>
              {(catalogue.programmes ?? []).map((option) => (
                <option key={option.id} value={option.label}>{option.label}</option>
              ))}
            </select>
            <CustomOptionInput
              label="Custom programme"
              existing={(catalogue.programmes ?? []).map((option) => option.label)}
              onAdd={(value) => onEducation({ programme: value })}
            />
          </Field>

          <Field label="Specialization">
            <select
              value={education.specialization}
              onChange={(event) => onEducation({ specialization: event.target.value })}
              className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
            >
              <option value="">Not set</option>
              {(catalogue.specializations ?? []).map((option) => (
                <option key={option.id} value={option.label}>{option.label}</option>
              ))}
            </select>
          </Field>

          <Field label="Institution">
            <Input
              value={education.institution}
              onChange={(event) => onEducation({ institution: event.target.value })}
              placeholder="Optional"
              maxLength={120}
              className="h-10 rounded-xl"
            />
          </Field>

          <Field label="Semester">
            <select
              value={education.semester ?? ''}
              onChange={(event) =>
                onEducation({ semester: event.target.value ? Number(event.target.value) : null })
              }
              className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
            >
              <option value="">Not set</option>
              {(catalogue.semesters ?? []).map((option) => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </select>
          </Field>

          <Field label="Research area" className="sm:col-span-2">
            <Input
              value={education.researchArea}
              onChange={(event) => onEducation({ researchArea: event.target.value })}
              placeholder="e.g. Efficient attention for long documents"
              maxLength={120}
              className="h-10 rounded-xl"
            />
          </Field>

          <Field label="Thesis stage">
            <select
              value={education.thesisStage}
              onChange={(event) => onEducation({ thesisStage: event.target.value })}
              className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
            >
              <option value="">Not set</option>
              {(catalogue.thesisStages ?? []).map((option) => (
                <option key={option.id} value={option.label}>{option.label}</option>
              ))}
            </select>
          </Field>

          <Field label="Research responsibilities" className="sm:col-span-2">
            <div className="flex flex-wrap gap-1.5">
              {[
                'Literature Review', 'Paper Reading', 'Research Writing', 'Experiment Planning',
                'Data Analysis', 'Thesis Milestones', 'Lab Work', 'Teaching Assistantship',
                'Conference Preparation',
              ].map((activity) => (
                <Chip
                  key={activity}
                  active={plan.research.responsibilities.includes(activity)}
                  onClick={() =>
                    onResearch({
                      responsibilities: plan.research.responsibilities.includes(activity)
                        ? plan.research.responsibilities.filter((entry) => entry !== activity)
                        : [...plan.research.responsibilities, activity],
                    })
                  }
                >
                  {activity}
                </Chip>
              ))}
            </div>
            <CustomOptionInput
              label="Custom responsibility"
              existing={plan.research.responsibilities}
              onAdd={(value) => onResearch({ responsibilities: [...plan.research.responsibilities, value] })}
            />
          </Field>
        </div>
      )}

      {persona === 'professional' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Job title">
            <select
              value={professional.jobTitle}
              onChange={(event) => onProfessional({ jobTitle: event.target.value })}
              className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
            >
              <option value="">Select a role</option>
              {(catalogue.roles ?? []).map((option) => (
                <option key={option.id} value={option.label}>{option.label}</option>
              ))}
            </select>
            <CustomOptionInput
              label="Custom role"
              existing={(catalogue.roles ?? []).map((option) => option.label)}
              onAdd={(value) => onProfessional({ jobTitle: value })}
            />
          </Field>

          <Field label="Domain">
            <select
              value={professional.domain}
              onChange={(event) => onProfessional({ domain: event.target.value })}
              className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
            >
              <option value="">Select a domain</option>
              {(catalogue.domains ?? []).map((option) => (
                <option key={option.id} value={option.label}>{option.label}</option>
              ))}
            </select>
          </Field>

          <Field label="Industry">
            <select
              value={professional.industry}
              onChange={(event) => onProfessional({ industry: event.target.value })}
              className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
            >
              <option value="">Not set</option>
              {(catalogue.industries ?? []).map((option) => (
                <option key={option.id} value={option.label}>{option.label}</option>
              ))}
            </select>
            <CustomOptionInput
              label="Custom industry"
              existing={(catalogue.industries ?? []).map((option) => option.label)}
              onAdd={(value) => onProfessional({ industry: value })}
            />
          </Field>

          <Field label="Work mode and shift">
            <div className="flex gap-2">
              <select
                value={professional.workMode}
                onChange={(event) => onProfessional({ workMode: event.target.value })}
                aria-label="Work mode"
                className="h-10 flex-1 rounded-xl border border-input bg-background px-3 text-sm"
              >
                <option value="">Mode</option>
                {(catalogue.workModes ?? []).map((option) => (
                  <option key={option.id} value={option.label}>{option.label}</option>
                ))}
              </select>
              <select
                value={professional.shift}
                onChange={(event) => onProfessional({ shift: event.target.value })}
                aria-label="Shift"
                className="h-10 flex-1 rounded-xl border border-input bg-background px-3 text-sm"
              >
                <option value="">Shift</option>
                {(catalogue.shifts ?? []).map((option) => (
                  <option key={option.id} value={option.label}>{option.label}</option>
                ))}
              </select>
            </div>
          </Field>

          <Field label="Workdays" className="sm:col-span-2">
            <div className="flex flex-wrap gap-1.5">
              {(catalogue.workdays ?? []).map((option) => {
                const day = Number(option.id);
                return (
                  <Chip
                    key={option.id}
                    active={professional.workdays.includes(day)}
                    onClick={() =>
                      onProfessional({
                        workdays: professional.workdays.includes(day)
                          ? professional.workdays.filter((entry) => entry !== day)
                          : [...professional.workdays, day].sort((a, b) => a - b),
                      })
                    }
                  >
                    {option.label}
                  </Chip>
                );
              })}
            </div>
          </Field>

          <Field label="Current projects" hint="Optional. One per line." className="sm:col-span-2">
            <textarea
              value={professional.projects.join('\n')}
              onChange={(event) =>
                onProfessional({
                  projects: event.target.value
                    .split('\n')
                    .map((line) => line.trim())
                    .filter(Boolean)
                    .slice(0, 10),
                })
              }
              rows={3}
              maxLength={400}
              placeholder={'e.g. Migrate billing service\nHire two engineers'}
              className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm"
            />
          </Field>
        </div>
      )}

      {persona === 'independent' && (
        <div className="rounded-2xl border border-border/60 bg-background/30 p-4">
          <p className="text-sm font-medium">Nothing to fill in here</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Independent learning has no institution or syllabus. Pick what you are learning on the next step, add a goal,
            and Nexus will build the rest around it.
          </p>
        </div>
      )}

      {needsExam && (
        <div className="space-y-3 rounded-2xl border border-border/60 bg-background/30 p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium">
                {persona === 'competitive' ? 'Your target examination' : 'Also preparing for an exam?'}
              </p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                {persona === 'competitive'
                  ? 'Pick the exam and when you plan to take it.'
                  : 'Optional. You can run school or college alongside exam preparation.'}
              </p>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={onAddTrack} className="h-8 shrink-0 rounded-lg text-xs">
              <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add exam
            </Button>
          </div>

          {plan.competitive.length === 0 && (
            <p className="text-[11px] text-muted-foreground">No exam track added.</p>
          )}

          {plan.competitive.map((track, index) => (
            <div key={track.id} className="space-y-2 rounded-xl border border-border/60 bg-background/40 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={track.examination}
                  onChange={(event) => {
                    const chosen = event.target.selectedOptions[0];
                    onPatchTrack(index, {
                      examination: event.target.value,
                      category: chosen?.getAttribute('data-category') ?? 'Other',
                      custom: chosen?.getAttribute('data-known') !== '1',
                    });
                  }}
                  aria-label={`Exam track ${index + 1}`}
                  className="h-9 min-w-0 flex-1 rounded-lg border border-input bg-background px-2 text-sm"
                >
                  <option value="">Pick an exam</option>
                  {(catalogue.examGroups ?? []).map((group) => (
                    <optgroup key={group.id} label={group.label}>
                      {group.options.map((option) => (
                        <option
                          key={option.id}
                          value={option.label}
                          data-category={group.label}
                          data-known="1"
                        >
                          {option.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>

                <select
                  value={track.targetYear ?? ''}
                  onChange={(event) =>
                    onPatchTrack(index, { targetYear: event.target.value ? Number(event.target.value) : null })
                  }
                  aria-label="Target year"
                  className="h-9 rounded-lg border border-input bg-background px-2 text-xs"
                >
                  <option value="">Year</option>
                  {(catalogue.targetYears ?? []).map((option) => (
                    <option key={option.id} value={option.id}>{option.label}</option>
                  ))}
                </select>

                <select
                  value={track.status}
                  onChange={(event) =>
                    onPatchTrack(index, { status: event.target.value as PlanOutput['competitive'][number]['status'] })
                  }
                  aria-label="Preparation status"
                  className="h-9 rounded-lg border border-input bg-background px-2 text-xs"
                >
                  {(catalogue.statuses ?? []).map((option) => (
                    <option key={option.id} value={option.id}>{option.label}</option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => onRemoveTrack(index)}
                  aria-label={`Remove exam track ${index + 1}`}
                  className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground transition hover:bg-background/60 hover:text-foreground"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <CustomOptionInput
                  label="Custom exam"
                  existing={(catalogue.exams ?? []).map((option) => option.label)}
                  onAdd={(value) => onPatchTrack(index, { examination: value, category: 'Other', custom: true })}
                />
                <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span>daily</span>
                  <Input
                    type="number"
                    min={0}
                    max={720}
                    value={track.dailyMinutes ?? ''}
                    onChange={(event) =>
                      onPatchTrack(index, {
                        dailyMinutes: event.target.value ? Number(event.target.value) : null,
                      })
                    }
                    aria-label="Daily preparation minutes"
                    placeholder="0"
                    className="h-8 w-16 rounded-lg text-xs"
                  />
                  <span>min</span>
                </label>
                <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span>target date</span>
                  <input
                    type="date"
                    value={track.targetDate ?? ''}
                    onChange={(event) => onPatchTrack(index, { targetDate: event.target.value || null })}
                    aria-label="Target completion date"
                    className="h-8 rounded-lg border border-input bg-background px-2 text-xs"
                  />
                </label>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`space-y-1.5 ${className ?? ''}`}>
      <Label className="text-xs">{label}</Label>
      {children}
      {hint && <p className="text-[10px] leading-relaxed text-muted-foreground">{hint}</p>}
    </div>
  );
}
