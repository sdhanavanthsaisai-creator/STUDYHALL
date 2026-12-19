'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2, Clock3, GraduationCap, Plus, Trash2, TrendingUp,
} from 'lucide-react';
import { toast } from 'sonner';
import type { GradeCourse, GradeLetter } from '@/lib/nexus/types';
import { useNexus } from '@/lib/nexus/store';
import { moduleMeta } from '@/lib/nexus/constants';
import {
  GRADE_SCALE, clampCredits, computeCgpa, gradePoints,
} from '@/lib/nexus/grades';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { ModuleHeader } from '../ui-bits';

function GradeSelect({
  value, onChange, label,
}: {
  value: GradeLetter;
  onChange: (g: GradeLetter) => void;
  label: string;
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as GradeLetter)}>
      <SelectTrigger className="h-9 w-full text-xs sm:w-[11.5rem]" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {GRADE_SCALE.map((g) => (
          <SelectItem key={g.id} value={g.id} className="text-xs">
            {g.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function SummaryCard({
  icon: Icon, label, value, sub,
}: {
  icon: typeof GraduationCap;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="glass rounded-2xl p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-foreground/[0.08] text-foreground/85">
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </div>
      <p className="mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{sub}</p>
    </div>
  );
}

function CourseRow({
  course, onUpdate, onDelete,
}: {
  course: GradeCourse;
  onUpdate: (patch: Partial<GradeCourse>) => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(course.name);
  const [credits, setCredits] = useState(String(course.credits));

  useEffect(() => setName(course.name), [course.name]);

  const commitName = () => {
    const next = name.trim();
    if (!next) {
      setName(course.name);
      return;
    }
    if (next !== course.name) onUpdate({ name: next });
  };

  const commitCredits = () => {
    const parsed = Number(credits);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setCredits(String(course.credits));
      return;
    }
    const next = clampCredits(parsed);
    setCredits(String(next));
    if (next !== course.credits) onUpdate({ credits: next });
  };

  const points = gradePoints(course.grade);

  return (
    <li className="glass flex flex-col gap-2.5 rounded-2xl p-3.5 sm:flex-row sm:items-center sm:gap-3">
      <Input
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={commitName}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        aria-label="Course name"
        className="h-9 min-w-0 flex-1 text-sm"
      />
      <div className="flex items-center gap-2">
        <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          Credits
          <Input
            type="number"
            inputMode="numeric"
            min={1}
            max={30}
            value={credits}
            onChange={(e) => setCredits(e.target.value)}
            onBlur={commitCredits}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
            aria-label={`Credits for ${course.name}`}
            className="h-9 w-16 text-center text-xs tabular-nums"
          />
        </label>
        <GradeSelect
          value={course.grade}
          onChange={(grade) => onUpdate({ grade })}
          label={`Grade for ${course.name}`}
        />
        <span
          className={cn(
            'w-14 shrink-0 text-right font-mono text-xs tabular-nums',
            points == null ? 'text-muted-foreground' : 'text-foreground',
          )}
          aria-label={points == null ? 'Not graded' : `${points} grade points`}
        >
          {points == null ? '—' : `${points} pt`}
        </span>
        <button
          type="button"
          onClick={onDelete}
          aria-label={`Delete ${course.name}`}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}

export default function GradesModule() {
  const courses = useNexus((s) => s.grades);
  const addGradeCourse = useNexus((s) => s.addGradeCourse);
  const updateGradeCourse = useNexus((s) => s.updateGradeCourse);
  const deleteGradeCourse = useNexus((s) => s.deleteGradeCourse);

  const [name, setName] = useState('');
  const [credits, setCredits] = useState('4');
  const [grade, setGrade] = useState<GradeLetter>('pending');

  const list = useMemo(() => courses ?? [], [courses]);
  const summary = useMemo(() => computeCgpa(list), [list]);

  const submit = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error('Enter a course name first');
      return;
    }
    const parsed = Number(credits);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      toast.error('Credits must be a number from 1 to 30');
      return;
    }
    addGradeCourse({ name: trimmed, credits: clampCredits(parsed), grade });
    toast.success(`${trimmed} added`);
    setName('');
    setCredits('4');
    setGrade('pending');
  };

  const meta = moduleMeta('grades');

  return (
    <div className="space-y-6">
      <ModuleHeader icon={GraduationCap} title={meta.label} subtitle={meta.blurb} />

      {/* Summary */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryCard
          icon={TrendingUp}
          label="CGPA"
          value={summary.cgpa == null ? '—' : summary.cgpa.toFixed(2)}
          sub={summary.cgpa == null ? 'Add a grade to see it' : `out of 10 · ${summary.gradedCount} graded course${summary.gradedCount === 1 ? '' : 's'}`}
        />
        <SummaryCard
          icon={CheckCircle2}
          label="Credits earned"
          value={String(summary.earnedCredits)}
          sub={`of ${summary.totalCredits} across all courses`}
        />
        <SummaryCard
          icon={GraduationCap}
          label="Courses"
          value={String(list.length)}
          sub={`${summary.gradedCount} graded · ${summary.pendingCount} pending`}
        />
        <SummaryCard
          icon={Clock3}
          label="Graded credits"
          value={String(summary.gradedCredits)}
          sub="Credits that count toward the CGPA"
        />
      </div>

      {/* Add a course */}
      <section className="glass space-y-3 rounded-2xl p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <Plus className="h-4 w-4 text-primary" aria-hidden="true" />
          <h2 className="text-sm font-semibold tracking-tight">Add a course</h2>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit();
            }}
            placeholder="Course name, e.g. Maths — Calculus"
            aria-label="New course name"
            maxLength={80}
            className="h-9 min-w-0 flex-1 text-sm"
          />
          <div className="flex items-center gap-2">
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              max={30}
              value={credits}
              onChange={(e) => setCredits(e.target.value)}
              aria-label="New course credits"
              className="h-9 w-16 text-center text-xs tabular-nums"
            />
            <GradeSelect value={grade} onChange={setGrade} label="New course grade" />
            <Button type="button" size="sm" className="h-9 shrink-0" onClick={submit}>
              <Plus className="h-3.5 w-3.5" /> Add
            </Button>
          </div>
        </div>
        <p className="text-[11px] text-muted-foreground">
          Grades use the 10-point scale: O = 10, A+ = 9, A = 8, B+ = 7, B = 6, C = 5, P = 4, F = 0.
          Pick &ldquo;Not graded yet&rdquo; for a course still in progress — it stays out of the CGPA.
        </p>
      </section>

      {/* Courses */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2 px-1">
          <h2 className="text-sm font-semibold tracking-tight">Courses</h2>
          {list.length > 0 && (
            <span className="text-[11px] text-muted-foreground">
              Edit a name or credits and press Enter or tap away to save
            </span>
          )}
        </div>
        {list.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border/70 p-10 text-center">
            <GraduationCap className="h-8 w-8 text-muted-foreground/60" aria-hidden="true" />
            <p className="text-sm font-medium">No courses yet</p>
            <p className="max-w-sm text-xs text-muted-foreground">
              Add your semester courses above. Your CGPA is the credit-weighted average of the graded ones.
            </p>
          </div>
        ) : (
          <ul className="space-y-2">
            {list.map((course) => (
              <CourseRow
                key={course.id}
                course={course}
                onUpdate={(patch) => updateGradeCourse(course.id, patch)}
                onDelete={() => {
                  deleteGradeCourse(course.id);
                  toast.success(`${course.name} removed`);
                }}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
