import type { Metadata } from "next";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { AssignmentRateFields } from "@/components/assignment-rate-fields";
import { KioskCreatedLink } from "@/components/kiosk-created-link";
import { PhotoField } from "@/components/photo-field";
import { ProjectPhoto } from "@/components/project-photo";
import { ScheduleFields } from "@/components/schedule-fields";
import {
  createAssignment,
  createPayComponent,
  deleteAssignment,
  deleteProject,
  endAssignment,
  setPayComponentActive,
  setProjectStatus,
  updateProject,
} from "@/lib/actions/projects";
import { createDevice, revokeDevice } from "@/lib/actions/attendance";
import { requirePageUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { devices, payComponents, projectAssignments, projects, users, workers } from "@/lib/db/schema";
import { formatDate, peso, todayManila } from "@/lib/format";
import { can } from "@/lib/rbac";
import { CALC_METHOD_LABELS } from "@/lib/validation";

export const instant = false;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  if (!UUID_RE.test(id)) return { title: "Project" };
  const [row] = await db
    .select({ name: projects.name })
    .from(projects)
    .where(and(eq(projects.id, id), isNull(projects.deletedAt)))
    .limit(1);
  return { title: row?.name ?? "Project" };
}

function formatComponentAmount(amount: string, calcMethod: string): string {
  const n = Number(amount);
  if (calcMethod === "percent_of_basic") {
    return `${Number.isInteger(n) ? n : n.toFixed(2)}% of basic pay`;
  }
  const money = peso(n);
  switch (calcMethod) {
    case "per_day":
      return `${money} / day`;
    case "per_hour":
      return `${money} / hour`;
    case "fixed_per_cutoff":
      return `${money} / cut-off`;
    default:
      return `${money} (manual)`;
  }
}

function scheduleText(schedule: {
  shiftStart: string | null;
  shiftEnd: string | null;
  breakStart: string | null;
  breakEnd: string | null;
}): string {
  if (!schedule.shiftStart || !schedule.shiftEnd) return "Not set";
  const breakPart =
    schedule.breakStart && schedule.breakEnd
      ? ` · break ${schedule.breakStart}–${schedule.breakEnd}`
      : "";
  return `${schedule.shiftStart}–${schedule.shiftEnd}${breakPart}`;
}

export default async function ProjectDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser("projects.read");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const canWrite = can(user.role, "projects.write");
  const canAssign = can(user.role, "assignments.write");
  const canManagePay = can(user.role, "pay_components.write");
  const canManageDevices = can(user.role, "devices.manage");

  const [project] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, id), isNull(projects.deletedAt)))
    .limit(1);
  if (!project) notFound();

  const [assignments, components, allActiveWorkers, projectDevices] = await Promise.all([
    db
      .select({
        id: projectAssignments.id,
        workerId: projectAssignments.workerId,
        workerName: users.fullName,
        workerCode: workers.workerCode,
        dailyRate: projectAssignments.dailyRate,
        startDate: projectAssignments.startDate,
        endDate: projectAssignments.endDate,
        overrideShiftStart: projectAssignments.overrideShiftStart,
        overrideShiftEnd: projectAssignments.overrideShiftEnd,
        overrideBreakStart: projectAssignments.overrideBreakStart,
        overrideBreakEnd: projectAssignments.overrideBreakEnd,
      })
      .from(projectAssignments)
      .innerJoin(users, eq(users.id, projectAssignments.workerId))
      .innerJoin(workers, eq(workers.userId, projectAssignments.workerId))
      .where(and(eq(projectAssignments.projectId, id), isNull(projectAssignments.deletedAt)))
      .orderBy(asc(workers.workerCode), desc(projectAssignments.startDate)),
    db
      .select()
      .from(payComponents)
      .where(eq(payComponents.projectId, id))
      .orderBy(desc(payComponents.isActive), asc(payComponents.name)),
    db
      .select({
        id: users.id,
        fullName: users.fullName,
        workerCode: workers.workerCode,
        baseRate: workers.baseRate,
      })
      .from(workers)
      .innerJoin(users, eq(users.id, workers.userId))
      .where(and(eq(workers.status, "active"), isNull(workers.deletedAt)))
      .orderBy(asc(workers.workerCode)),
    db
      .select()
      .from(devices)
      .where(eq(devices.projectId, id))
      .orderBy(desc(devices.createdAt)),
  ]);

  const today = todayManila();
  const activeDevice = projectDevices.find((d) => d.isActive);
  const openAssignments = assignments.filter((a) => !a.endDate);
  const endedAssignments = assignments.filter((a) => a.endDate);
  const openWorkerIds = new Set(openAssignments.map((a) => a.workerId));
  const eligibleWorkers = allActiveWorkers.filter((w) => !openWorkerIds.has(w.id));
  const projectActive = project.status === "active";

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/app/projects" className="inline-flex min-h-11 items-center text-sm font-semibold text-accent-dark underline">
          Back to projects
        </Link>
        <div className="mt-1 flex items-start gap-4">
          <ProjectPhoto photo={project.photo} code={project.code} className="h-20 w-28 rounded-[4px] border" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-display text-3xl font-semibold">{project.name}</h1>
              <span className="status-chip" data-tone={projectActive ? "ok" : "warn"}>
                {project.status}
              </span>
            </div>
            <p className="mt-1 font-mono text-xs text-ink-soft">
              {project.code} · {peso(project.onsitePremium)} onsite/day · {scheduleText(project)}
            </p>
          </div>
        </div>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section aria-labelledby="project-info-heading" className="panel">
          <div className="border-b border-line px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="project-info-heading" className="font-display text-lg font-semibold">
                Site details
              </h2>
              <span className="font-mono text-xs text-ink-soft">
                {project.latitude.toFixed(5)}, {project.longitude.toFixed(5)} · {project.geofenceRadiusM} m fence
              </span>
            </div>
            <p className="mt-1 text-sm text-ink-soft">
              {project.client || "No client"} · {project.locationText || "No site address"}
            </p>
            <p className="mt-1 font-mono text-xs text-ink-soft">
              {peso(project.onsitePremium)} onsite/day · {scheduleText(project)}
            </p>
          </div>

          {canWrite ? (
            <>
              <details className="group">
                <summary className="flex min-h-11 cursor-pointer items-center justify-between px-4 py-2 text-sm font-semibold">
                  Edit site details
                  <span className="font-mono text-xs font-normal text-ink-soft group-open:hidden">Open</span>
                  <span className="hidden font-mono text-xs font-normal text-ink-soft group-open:inline">Close</span>
                </summary>
                <div className="border-t border-line px-4 py-4">
                  <ActionForm action={updateProject} submitLabel="Save project" pendingLabel="Saving..." className="flex flex-col gap-4">
                    <input type="hidden" name="projectId" value={project.id} />
                    <PhotoField inputId="p-photo" label="Project photo" initialPhoto={project.photo} />
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor="p-code" className="field-label">
                          Project code
                        </label>
                        <input id="p-code" name="code" defaultValue={project.code} required className="field-input" />
                      </div>
                      <div>
                        <label htmlFor="p-name" className="field-label">
                          Project name
                        </label>
                        <input id="p-name" name="name" defaultValue={project.name} required className="field-input" />
                      </div>
                      <div>
                        <label htmlFor="p-client" className="field-label">
                          Client <span className="font-normal">(optional)</span>
                        </label>
                        <input id="p-client" name="client" defaultValue={project.client ?? ""} className="field-input" />
                      </div>
                      <div>
                        <label htmlFor="p-location" className="field-label">
                          Site address <span className="font-normal">(optional)</span>
                        </label>
                        <input id="p-location" name="locationText" defaultValue={project.locationText ?? ""} className="field-input" />
                      </div>
                      <div>
                        <label htmlFor="p-lat" className="field-label">
                          Latitude
                        </label>
                        <input
                          id="p-lat"
                          name="latitude"
                          inputMode="decimal"
                          defaultValue={String(project.latitude)}
                          required
                          className="field-input font-mono"
                        />
                      </div>
                      <div>
                        <label htmlFor="p-lng" className="field-label">
                          Longitude
                        </label>
                        <input
                          id="p-lng"
                          name="longitude"
                          inputMode="decimal"
                          defaultValue={String(project.longitude)}
                          required
                          className="field-input font-mono"
                        />
                      </div>
                      <div>
                        <label htmlFor="p-radius" className="field-label">
                          Geofence radius (m)
                        </label>
                        <input
                          id="p-radius"
                          name="geofenceRadiusM"
                          inputMode="numeric"
                          defaultValue={String(project.geofenceRadiusM)}
                          required
                          className="field-input font-mono"
                        />
                      </div>
                      <div>
                        <label htmlFor="p-onPrem" className="field-label">
                          Onsite premium (₱ / day)
                        </label>
                        <input
                          id="p-onPrem"
                          name="onsitePremium"
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.01"
                          defaultValue={Number(project.onsitePremium)}
                          required
                          className="field-input font-mono"
                        />
                      </div>
                    </div>
                    <ScheduleFields
                      idPrefix="project-edit"
                      defaults={{
                        shiftStart: project.shiftStart,
                        shiftEnd: project.shiftEnd,
                        breakStart: project.breakStart,
                        breakEnd: project.breakEnd,
                      }}
                      legend="Work schedule"
                      hint="Payroll deducts late and undertime per minute, with no grace. Break is unpaid."
                    />
                  </ActionForm>
                </div>
              </details>

              <details className="group border-t border-line">
                <summary className="flex min-h-11 cursor-pointer items-center justify-between px-4 py-2 text-sm font-semibold">
                  Archive / delete
                  <span className="font-mono text-xs font-normal text-ink-soft">{project.status}</span>
                </summary>
                <div className="flex flex-col gap-3 border-t border-line px-4 py-4">
                  <ActionForm
                    action={setProjectStatus}
                    submitLabel={projectActive ? "Archive project" : "Reactivate project"}
                    pendingLabel="Updating..."
                    confirmText={
                      projectActive
                        ? "Archive this project? Existing records stay intact, but no new assignments can be added."
                        : undefined
                    }
                    submitClassName={projectActive ? "btn btn-danger" : "btn btn-ink"}
                  >
                    <input type="hidden" name="projectId" value={project.id} />
                    <input type="hidden" name="status" value={projectActive ? "archived" : "active"} />
                  </ActionForm>
                  {projectActive ? (
                    <p className="text-xs text-ink-soft">Archive first to delete. Past attendance and payroll records stay intact.</p>
                  ) : (
                    <>
                      <ActionForm
                        action={deleteProject}
                        submitLabel="Delete project"
                        pendingLabel="Deleting..."
                        submitClassName="btn btn-danger"
                        confirmText="Delete this project? Archived projects are removed from lists while past attendance and payroll records stay intact."
                      >
                        <input type="hidden" name="projectId" value={project.id} />
                      </ActionForm>
                      <p className="text-xs text-ink-soft">Deleting hides this project from lists. Past records stay intact.</p>
                    </>
                  )}
                </div>
              </details>
            </>
          ) : (
            <p className="px-4 py-3 text-xs text-ink-soft">Only an owner or engineer can edit project details.</p>
          )}
        </section>

        <div className="flex flex-col gap-6">
          <section aria-labelledby="assignments-heading" className="panel">
            <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
              <h2 id="assignments-heading" className="font-display text-lg font-semibold">
                Crew
              </h2>
              <span className="font-mono text-xs text-ink-soft">
                {openAssignments.length} open / {assignments.length} total
              </span>
            </div>

            {openAssignments.length === 0 ? (
              <p className="px-4 py-4 text-sm text-ink-soft">No crew member assigned yet.</p>
            ) : (
              <ul className="divide-y divide-line">
                {openAssignments.map((a) => (
                  <li key={a.id} className="flex flex-col gap-1.5 px-4 py-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div>
                        <Link href={`/app/workers/${a.workerId}`} className="text-sm font-semibold text-accent-dark underline">
                          {a.workerName}
                        </Link>
                        <span className="ml-2 font-mono text-[11px] text-ink-soft">{a.workerCode}</span>
                      </div>
                      <p className="font-mono text-sm">{peso(a.dailyRate)}/day</p>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-mono text-[11px] text-ink-soft">
                        Since {formatDate(a.startDate)}
                        {a.overrideShiftStart && a.overrideShiftEnd
                          ? ` · override ${scheduleText({
                              shiftStart: a.overrideShiftStart,
                              shiftEnd: a.overrideShiftEnd,
                              breakStart: a.overrideBreakStart,
                              breakEnd: a.overrideBreakEnd,
                            })}`
                          : ""}
                      </p>
                      {canWrite ? (
                        <details className="text-xs">
                          <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-accent-dark underline">
                            End assignment
                          </summary>
                          <div className="mt-1">
                            <ActionForm
                              action={endAssignment}
                              submitLabel="End assignment"
                              pendingLabel="Ending..."
                              confirmText="End this assignment? The crew member stays in the records with the end date you set."
                              submitClassName="btn px-3"
                              className="flex flex-wrap items-end gap-2"
                            >
                              <input type="hidden" name="assignmentId" value={a.id} />
                              <div>
                                <label htmlFor={`end-${a.id}`} className="field-label">
                                  Last day
                                </label>
                                <input
                                  id={`end-${a.id}`}
                                  name="endDate"
                                  type="date"
                                  defaultValue={today}
                                  min={a.startDate}
                                  required
                                  className="field-input w-auto"
                                />
                              </div>
                            </ActionForm>
                          </div>
                        </details>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {canWrite ? (
              <details className="group border-t border-line">
                <summary className="flex min-h-11 cursor-pointer items-center justify-between px-4 py-2 text-sm font-semibold">
                  Assign crew member
                  <span className="font-mono text-xs font-normal text-ink-soft group-open:hidden">Open</span>
                  <span className="hidden font-mono text-xs font-normal text-ink-soft group-open:inline">Close</span>
                </summary>
                <div className="border-t border-line px-4 py-4">
                  {!projectActive ? (
                    <p className="text-sm text-ink-soft">Reactivate the project before adding assignments.</p>
                  ) : eligibleWorkers.length === 0 ? (
                    <p className="text-sm text-ink-soft">
                      No active crew member is available.{" "}
                      <Link href="/app/workers" className="font-semibold text-accent-dark underline">
                        Add or reactivate a crew member
                      </Link>
                      .
                    </p>
                  ) : (
                    <ActionForm action={createAssignment} submitLabel="Assign crew member" pendingLabel="Assigning..." className="flex flex-col gap-3">
                      <input type="hidden" name="projectId" value={project.id} />
                      <AssignmentRateFields
                        defaultStartDate={today}
                        workers={eligibleWorkers.map((w) => ({
                          id: w.id,
                          label: `${w.workerCode} · ${w.fullName}`,
                          baseRate: w.baseRate,
                        }))}
                      />
                    </ActionForm>
                  )}
                </div>
              </details>
            ) : null}

            {endedAssignments.length > 0 ? (
              <details className="group border-t border-line">
                <summary className="flex min-h-11 cursor-pointer items-center justify-between px-4 py-2 text-sm font-semibold">
                  Ended assignments
                  <span className="font-mono text-xs font-normal text-ink-soft">{endedAssignments.length}</span>
                </summary>
                <ul className="divide-y divide-line border-t border-line text-sm">
                  {endedAssignments.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                      <span>
                        <Link href={`/app/workers/${a.workerId}`} className="font-semibold text-accent-dark underline">
                          {a.workerName}
                        </Link>{" "}
                        <span className="font-mono text-[11px] text-ink-soft">{a.workerCode}</span>
                      </span>
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] text-ink-soft">
                          {formatDate(a.startDate)} to {a.endDate ? formatDate(a.endDate) : ""}
                        </span>
                        {canAssign ? (
                          <ActionForm
                            action={deleteAssignment}
                            submitLabel="Delete"
                            pendingLabel="Deleting..."
                            submitClassName="btn btn-danger px-3"
                            confirmText={`Delete this ended assignment for ${a.workerName}?`}
                          >
                            <input type="hidden" name="assignmentId" value={a.id} />
                          </ActionForm>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </section>

          <section aria-labelledby="components-heading" className="panel">
            <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
              <h2 id="components-heading" className="font-display text-lg font-semibold">
                Payroll line items
              </h2>
              <span className="font-mono text-xs text-ink-soft">{components.length}</span>
            </div>

            {components.length === 0 ? (
              <p className="px-4 py-4 text-sm text-ink-soft">No line items yet.</p>
            ) : (
              <ul className="divide-y divide-line">
                {components.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                        {c.name}
                        <span className="status-chip" data-tone={c.isActive ? "ok" : "muted"}>
                          {c.isActive ? "active" : "inactive"}
                        </span>
                      </p>
                      <p className="font-mono text-xs text-ink-soft">
                        {c.kind} · {CALC_METHOD_LABELS[c.calcMethod]} · {formatComponentAmount(c.amount, c.calcMethod)}
                      </p>
                    </div>
                    {canManagePay ? (
                      <ActionForm
                        action={setPayComponentActive}
                        submitLabel={c.isActive ? "Deactivate" : "Reactivate"}
                        pendingLabel="Updating..."
                        submitClassName="btn px-3"
                      >
                        <input type="hidden" name="componentId" value={c.id} />
                        <input type="hidden" name="isActive" value={c.isActive ? "false" : "true"} />
                      </ActionForm>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}

            {canManagePay ? (
              <details className="group border-t border-line">
                <summary className="flex min-h-11 cursor-pointer items-center justify-between px-4 py-2 text-sm font-semibold">
                  Add line item
                  <span className="font-mono text-xs font-normal text-ink-soft group-open:hidden">Open</span>
                  <span className="hidden font-mono text-xs font-normal text-ink-soft group-open:inline">Close</span>
                </summary>
                <div className="border-t border-line px-4 py-4">
                  <ActionForm action={createPayComponent} submitLabel="Add line item" pendingLabel="Adding..." className="flex flex-col gap-3">
                    <input type="hidden" name="projectId" value={project.id} />
                    <div>
                      <label htmlFor="pc-name" className="field-label">
                        Name
                      </label>
                      <input
                        id="pc-name"
                        name="name"
                        required
                        className="field-input"
                        placeholder="Meal allowance, overtime, uniform"
                        autoComplete="off"
                      />
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor="pc-kind" className="field-label">
                          Type
                        </label>
                        <select id="pc-kind" name="kind" required className="field-input" defaultValue="earning">
                          <option value="earning">Earning (adds to pay)</option>
                          <option value="deduction">Deduction (takes from pay)</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="pc-calc" className="field-label">
                          How it is computed
                        </label>
                        <select id="pc-calc" name="calcMethod" required className="field-input" defaultValue="fixed_per_cutoff">
                          {Object.entries(CALC_METHOD_LABELS).map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div>
                      <label htmlFor="pc-amount" className="field-label">
                        Amount (PHP, or percent for percent-of-basic)
                      </label>
                      <input
                        id="pc-amount"
                        name="amount"
                        inputMode="decimal"
                        required
                        className="field-input font-mono"
                        placeholder="150.00"
                        autoComplete="off"
                      />
                      <span className="field-help">
                        Fixed per cut-off adds once; per day and per hour multiply by time; percent multiplies basic pay;
                        manual is entered during payroll.
                      </span>
                    </div>
                  </ActionForm>
                </div>
              </details>
            ) : null}
          </section>

          <section aria-labelledby="devices-heading" className="panel">
            <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
              <h2 id="devices-heading" className="font-display text-lg font-semibold">
                Kiosk
              </h2>
              <span className="flex items-center gap-3">
                {canManageDevices ? (
                  <Link href="/kiosk" target="_blank" rel="noreferrer" className="text-xs font-semibold text-accent-dark underline">
                    Open kiosk page
                  </Link>
                ) : null}
                <span className="font-mono text-xs text-ink-soft">
                  {projectDevices.filter((d) => d.isActive).length} active / {projectDevices.length} total
                </span>
              </span>
            </div>
            {projectDevices.length === 0 ? (
              <p className="px-4 py-4 text-sm text-ink-soft">
                No kiosk paired yet.{canManageDevices ? "" : " An owner or engineer pairs kiosks."}
              </p>
            ) : (
              <ul className="divide-y divide-line">
                {projectDevices.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                        {d.label}
                        <span className="status-chip" data-tone={d.isActive ? "ok" : "muted"}>
                          {d.isActive ? "active" : "revoked"}
                        </span>
                      </p>
                      <p className="font-mono text-[11px] text-ink-soft">
                        Created {formatDate(d.createdAt)}
                        {d.lastSeenAt ? ` · last punch ${formatDate(d.lastSeenAt)}` : " · never used"}
                      </p>
                    </div>
                    {d.isActive && canManageDevices ? (
                      <ActionForm
                        action={revokeDevice}
                        submitLabel="Revoke"
                        pendingLabel="Revoking..."
                        submitClassName="btn btn-danger px-3"
                        confirmText={`Revoke kiosk "${d.label}"? The tablet will stop accepting punches immediately. After revoking, pair a new kiosk to get a fresh link.`}
                      >
                        <input type="hidden" name="deviceId" value={d.id} />
                      </ActionForm>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {activeDevice ? <KioskCreatedLink projectId={project.id} /> : null}
            {canManageDevices ? (
              activeDevice ? (
                <p className="border-t border-line px-4 py-3 text-xs text-ink-soft">
                  One active kiosk per project. The link is shown only when created — revoke the current kiosk to
                  pair a new one and get a fresh link.
                </p>
              ) : (
                <details className="group border-t border-line">
                  <summary className="flex min-h-11 cursor-pointer items-center justify-between px-4 py-2 text-sm font-semibold">
                    Pair a kiosk
                    <span className="font-mono text-xs font-normal text-ink-soft group-open:hidden">Open</span>
                    <span className="hidden font-mono text-xs font-normal text-ink-soft group-open:inline">Close</span>
                  </summary>
                  <div className="border-t border-line px-4 py-4">
                    <ActionForm
                      action={createDevice}
                      submitLabel="Create kiosk link"
                      pendingLabel="Creating..."
                      className="flex flex-col gap-3"
                      persistLinkKey={`kiosk-link:${project.id}`}
                    >
                      <input type="hidden" name="projectId" value={project.id} />
                      <div>
                        <label htmlFor="dev-label" className="field-label">
                          Device label
                        </label>
                        <input
                          id="dev-label"
                          name="label"
                          required
                          minLength={2}
                          maxLength={60}
                          className="field-input"
                          placeholder="Gate tablet, timekeeper iPad"
                          autoComplete="off"
                        />
                      </div>
                    </ActionForm>
                    <p className="mt-2 text-xs text-ink-soft">One kiosk per project. The link is shown once.</p>
                  </div>
                </details>
              )
            ) : null}
          </section>
        </div>
      </div>
    </div>
  );
}
