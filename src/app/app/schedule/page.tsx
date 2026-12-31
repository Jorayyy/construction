import type { Metadata } from "next";
import { and, asc, eq, gte, isNull, lte } from "drizzle-orm";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { DayModal } from "@/components/day-modal";
import { clearGroupSchedule, setGroupSchedule } from "@/lib/actions/groups";
import { addDays } from "@/lib/attendance";
import { requirePageUser } from "@/lib/auth/session";
import { WEEKDAYS, monthCells, monthLabel, shiftMonth } from "@/lib/calendar";
import { db } from "@/lib/db";
import { groupSchedules, groups, projects } from "@/lib/db/schema";
import { formatDate, todayManila } from "@/lib/format";
import { can } from "@/lib/rbac";

export const metadata: Metadata = { title: "Schedule" };
export const instant = false;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function validDate(value: string | undefined): string | undefined {
  return value && DATE_RE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) ? value : undefined;
}

export default async function SchedulePage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string | string[]; d?: string | string[] }>;
}) {
  const user = await requirePageUser("attendance.read");
  const canEdit = can(user.role, "assignments.write");
  const sp = await searchParams;
  const today = todayManila();
  const selectedDay = validDate(firstParam(sp.d));
  const rawMonth = firstParam(sp.m);
  const month = rawMonth && MONTH_RE.test(rawMonth) ? rawMonth : selectedDay ? selectedDay.slice(0, 7) : today.slice(0, 7);
  const monthFirst = `${month}-01`;
  const monthLast = addDays(`${shiftMonth(month, 1)}-01`, -1);

  const [groupRows, projectOptions, monthSchedules] = await Promise.all([
    db.select({ id: groups.id, name: groups.name }).from(groups).orderBy(asc(groups.name)),
    db
      .select({ id: projects.id, code: projects.code, name: projects.name, status: projects.status })
      .from(projects)
      .where(isNull(projects.deletedAt))
      .orderBy(asc(projects.name)),
    db
      .select({
        groupId: groups.id,
        groupName: groups.name,
        projectId: projects.id,
        projectCode: projects.code,
        projectName: projects.name,
        workDate: groupSchedules.workDate,
      })
      .from(groupSchedules)
      .innerJoin(groups, eq(groups.id, groupSchedules.groupId))
      .innerJoin(projects, eq(projects.id, groupSchedules.projectId))
      .where(and(gte(groupSchedules.workDate, monthFirst), lte(groupSchedules.workDate, monthLast)))
      .orderBy(asc(groupSchedules.workDate), asc(groups.name)),
  ]);

  const byDay = new Map<string, typeof monthSchedules>();
  for (const row of monthSchedules) {
    const list = byDay.get(row.workDate) ?? [];
    list.push(row);
    byDay.set(row.workDate, list);
  }
  const selectedSchedules = selectedDay ? (byDay.get(selectedDay) ?? []) : [];

  const href = (params: { m?: string; d?: string }): string => {
    const query = new URLSearchParams();
    if (params.m) query.set("m", params.m);
    if (params.d) query.set("d", params.d);
    const queryString = query.toString();
    return queryString ? `/app/schedule?${queryString}` : "/app/schedule";
  };

  const cells = monthCells(month);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight">Schedule</h1>
          <p className="mt-1 max-w-2xl text-[15px] text-ink-soft">
            Assign each crew to a project per day. Crew members in a crew follow their crew&apos;s scheduled project, and
            days with no entry mean no project for that crew. Crew members not in a crew use their project assignments.
          </p>
        </div>
        <Link href="/app/workers?groups=1" className="btn">
          Manage crews
        </Link>
      </header>

      <section aria-labelledby="schedule-calendar-heading" className="panel">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div>
            <h2 id="schedule-calendar-heading" className="font-display text-xl font-semibold tracking-tight">
              {monthLabel(monthFirst)}
            </h2>
            <p className="text-sm text-ink-soft">Open a day to schedule, change, or remove a crew&apos;s project.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href={href({ m: shiftMonth(month, -1) })} className="btn px-3" aria-label="Previous month">
              Previous
            </Link>
            <Link href={href({ m: shiftMonth(month, 1) })} className="btn px-3" aria-label="Next month">
              Next
            </Link>
            {month !== today.slice(0, 7) ? (
              <Link href={href({ m: today.slice(0, 7) })} className="btn px-3">
                This month
              </Link>
            ) : null}
          </div>
        </div>

        <div className="overflow-x-auto p-3">
          <div className="min-w-[44rem] overflow-hidden rounded-lg border border-line">
            <div className="grid grid-cols-7 gap-px bg-line">
              {WEEKDAYS.map((weekday) => (
                <div key={weekday} className="bg-paper px-2 py-1.5 text-center text-xs font-semibold text-ink-soft">
                  {weekday}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-px bg-line">
              {cells.map((dayKey, index) => {
                if (!dayKey) return <div key={`blank-${index}`} className="min-h-28 bg-paper" />;
                const daySchedules = byDay.get(dayKey) ?? [];
                const isToday = dayKey === today;
                const label = daySchedules.length
                  ? `${formatDate(dayKey)}: ${daySchedules.map((row) => `${row.groupName} on ${row.projectCode}`).join(", ")}`
                  : `${formatDate(dayKey)}: no crews scheduled`;
                return (
                  <Link
                    key={dayKey}
                    href={href({ m: month, d: dayKey })}
                    aria-label={label}
                    className={`flex min-h-28 flex-col gap-1 p-2 transition-colors duration-150 ${
                      isToday ? "bg-accent/25 hover:bg-accent/40" : "bg-surface hover:bg-paper"
                    }`}
                  >
                    <span className="font-mono text-xs font-semibold">{Number(dayKey.slice(8))}</span>
                    {daySchedules.length > 0 ? (
                      daySchedules.map((row) => (
                        <span key={row.groupId} className="min-w-0 text-[11px] leading-tight">
                          <span className="font-semibold">{row.groupName}</span>{" "}
                          <span className="text-ink-soft">→ {row.projectCode}</span>
                        </span>
                      ))
                    ) : (
                      <span className="text-[11px] text-ink-soft">No schedule</span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {selectedDay ? (
        <DayModal
          title={formatDate(selectedDay)}
          subtitle="Crew schedule for this day"
          closeHref={href({ m: month })}
        >
          {selectedSchedules.length === 0 ? (
            <p className="text-[15px] text-ink-soft">No crews scheduled on this day.</p>
          ) : (
            <ul className="divide-y divide-line rounded-lg border border-line">
              {selectedSchedules.map((row) => (
                <li key={row.groupId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <p className="font-semibold">{row.groupName}</p>
                    <p className="text-sm text-ink-soft">
                      {row.projectCode} · {row.projectName}
                    </p>
                  </div>
                  {canEdit ? (
                    <ActionForm
                      action={clearGroupSchedule}
                      submitLabel="Remove"
                      pendingLabel="Removing..."
                      submitClassName="btn btn-danger px-3"
                      confirmText={`Remove ${row.groupName} from ${row.projectCode} on ${formatDate(selectedDay)}?`}
                    >
                      <input type="hidden" name="groupId" value={row.groupId} />
                      <input type="hidden" name="workDate" value={selectedDay} />
                    </ActionForm>
                  ) : null}
                </li>
              ))}
            </ul>
          )}

          {canEdit ? (
            groupRows.length === 0 ? (
              <p className="mt-4 text-[15px] text-ink-soft">
                Create crews first on the{" "}
                <Link href="/app/workers?groups=1" className="font-semibold text-accent-dark underline">
                  Crew page
                </Link>
                .
              </p>
            ) : (
              <ActionForm
                action={setGroupSchedule}
                submitLabel="Schedule crew"
                pendingLabel="Scheduling..."
                className="mt-4 flex flex-col gap-3 border-t border-line pt-4"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="sched-group" className="field-label">
                      Crew
                    </label>
                    <select id="sched-group" name="groupId" required className="field-input" defaultValue="">
                      <option value="" disabled>
                        Pick a crew
                      </option>
                      {groupRows.map((group) => (
                        <option key={group.id} value={group.id}>
                          {group.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="sched-project" className="field-label">
                      Project
                    </label>
                    <select id="sched-project" name="projectId" required className="field-input" defaultValue="">
                      <option value="" disabled>
                        Pick a project
                      </option>
                      {projectOptions.map((project) => (
                        <option key={project.id} value={project.id}>
                          {project.code} · {project.name}
                          {project.status === "archived" ? " (archived)" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="sched-start" className="field-label">
                      Start date
                    </label>
                    <input
                      id="sched-start"
                      name="startDate"
                      type="date"
                      required
                      defaultValue={selectedDay}
                      className="field-input"
                    />
                  </div>
                  <div>
                    <label htmlFor="sched-end" className="field-label">
                      End date <span className="font-normal">(optional)</span>
                    </label>
                    <input id="sched-end" name="endDate" type="date" className="field-input" />
                    <span className="field-help">Leave blank to schedule one day. A range overwrites that crew&apos;s entries on those days.</span>
                  </div>
                </div>
              </ActionForm>
            )
          ) : (
            <p className="mt-4 text-sm text-ink-soft">Only owners and engineers can change the schedule.</p>
          )}
        </DayModal>
      ) : null}
    </div>
  );
}
