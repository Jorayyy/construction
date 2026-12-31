import type { Metadata } from "next";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { CrewPhoto } from "@/components/crew-photo";
import { PhotoField } from "@/components/photo-field";
import { WorkerProjectsField } from "@/components/worker-projects-field";
import { deleteAssignment } from "@/lib/actions/projects";
import { deleteWorker, resetWorkerPin, setWorkerStatus, updateWorker } from "@/lib/actions/workers";
import { requirePageUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { projectAssignments, projects, users, workers } from "@/lib/db/schema";
import { formatDate, peso } from "@/lib/format";
import { can } from "@/lib/rbac";

export const instant = false;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  if (!UUID_RE.test(id)) return { title: "Crew member" };
  const [row] = await db
    .select({ fullName: users.fullName })
    .from(workers)
    .innerJoin(users, eq(users.id, workers.userId))
    .where(and(eq(workers.userId, id), isNull(workers.deletedAt)))
    .limit(1);
  return { title: row?.fullName ?? "Crew member" };
}

export default async function WorkerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser("workers.read");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const canWrite = can(user.role, "workers.write");
  const canAssign = can(user.role, "assignments.write");

  const [worker] = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      phone: users.phone,
      role: users.role,
      isActive: users.isActive,
      workerCode: workers.workerCode,
      baseRate: workers.baseRate,
      trade: workers.trade,
      photo: workers.photo,
      dateHired: workers.dateHired,
      address: workers.address,
      emergencyContactName: workers.emergencyContactName,
      emergencyContactPhone: workers.emergencyContactPhone,
      status: workers.status,
    })
    .from(workers)
    .innerJoin(users, eq(users.id, workers.userId))
    .where(and(eq(workers.userId, id), isNull(workers.deletedAt)))
    .limit(1);

  if (!worker || worker.role !== "worker") notFound();

  const [assignments, activeProjects] = await Promise.all([
    db
      .select({
        id: projectAssignments.id,
        projectId: projects.id,
        projectCode: projects.code,
        projectName: projects.name,
        dailyRate: projectAssignments.dailyRate,
        startDate: projectAssignments.startDate,
        endDate: projectAssignments.endDate,
      })
      .from(projectAssignments)
      .innerJoin(projects, eq(projects.id, projectAssignments.projectId))
      .where(and(eq(projectAssignments.workerId, id), isNull(projectAssignments.deletedAt)))
      .orderBy(desc(projectAssignments.startDate), asc(projectAssignments.id)),
    db
      .select({ id: projects.id, code: projects.code, name: projects.name })
      .from(projects)
      .where(and(eq(projects.status, "active"), isNull(projects.deletedAt)))
      .orderBy(asc(projects.name)),
  ]);

  const openAssignments = assignments.filter((a) => !a.endDate);
  const closedAssignments = assignments.filter((a) => a.endDate);
  const openProjectIds = openAssignments.map((a) => a.projectId);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/app/workers" className="inline-flex min-h-11 items-center text-sm font-semibold text-accent-dark underline">
          Back to crew
        </Link>
        <div className="mt-1 flex items-start gap-4">
          <CrewPhoto name={worker.fullName} photo={worker.photo} className="size-20" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-display text-3xl font-semibold">{worker.fullName}</h1>
              <span className="status-chip" data-tone={worker.status === "active" ? "ok" : "muted"}>
                {worker.status}
              </span>
            </div>
            <p className="mt-1 font-mono text-sm text-ink-soft">
              {worker.workerCode} · {worker.phone}
            </p>
          </div>
        </div>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-6">
          {canWrite ? (
            <section aria-labelledby="profile-heading" className="panel p-5">
              <h2 id="profile-heading" className="font-display text-xl font-semibold">
                Crew member record
              </h2>
              <p className="mt-1 mb-4 text-sm text-ink-soft">
                Edits are kept in the ledger with the old and new values.
              </p>
              <ActionForm action={updateWorker} submitLabel="Save changes" pendingLabel="Saving..." className="flex flex-col gap-4">
                <input type="hidden" name="workerId" value={worker.id} />
                <PhotoField inputId="edit-photo" label="Crew photo" initialPhoto={worker.photo} />
                <div>
                  <label htmlFor="edit-fullName" className="field-label">
                    Full name
                  </label>
                  <input id="edit-fullName" name="fullName" defaultValue={worker.fullName} required className="field-input" />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="edit-phone" className="field-label">
                      Mobile number
                    </label>
                    <input id="edit-phone" name="phone" type="tel" inputMode="tel" defaultValue={worker.phone ?? ""} required className="field-input" />
                  </div>
                  <div>
                    <label htmlFor="edit-code" className="field-label">
                      Crew member code
                    </label>
                    <input id="edit-code" name="workerCode" defaultValue={worker.workerCode} required className="field-input" />
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="edit-trade" className="field-label">
                      Trade or role
                    </label>
                    <input id="edit-trade" name="trade" defaultValue={worker.trade} className="field-input" />
                  </div>
                  <div>
                    <label htmlFor="edit-dateHired" className="field-label">
                      Date hired
                    </label>
                    <input id="edit-dateHired" name="dateHired" type="date" defaultValue={worker.dateHired ?? ""} className="field-input" />
                  </div>
                </div>
                <div>
                  <label htmlFor="edit-baseRate" className="field-label">
                    Base daily rate
                  </label>
                  <input
                    id="edit-baseRate"
                    name="baseRate"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    required
                    defaultValue={Number(worker.baseRate)}
                    className="field-input font-mono"
                  />
                  <span className="field-help">
                    Used on the weekly sheet, plus each project&apos;s onsite premium. Project assignments have their own daily rate.
                  </span>
                </div>
                <div>
                  <label htmlFor="edit-address" className="field-label">
                    Address <span className="font-normal">(optional)</span>
                  </label>
                  <input id="edit-address" name="address" defaultValue={worker.address ?? ""} className="field-input" />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="edit-emergencyName" className="field-label">
                      Emergency contact <span className="font-normal">(optional)</span>
                    </label>
                    <input
                      id="edit-emergencyName"
                      name="emergencyContactName"
                      defaultValue={worker.emergencyContactName ?? ""}
                      className="field-input"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-emergencyPhone" className="field-label">
                      Emergency number <span className="font-normal">(optional)</span>
                    </label>
                    <input
                      id="edit-emergencyPhone"
                      name="emergencyContactPhone"
                      type="tel"
                      defaultValue={worker.emergencyContactPhone ?? ""}
                      className="field-input"
                    />
                  </div>
                </div>
                <WorkerProjectsField
                  projects={activeProjects}
                  selectedIds={openProjectIds}
                  help="Optional. Checking a project starts an assignment today at the base daily rate; unchecking ends its current assignment today."
                />
              </ActionForm>
            </section>
          ) : (
            <section aria-labelledby="profile-heading" className="panel p-5">
              <h2 id="profile-heading" className="font-display text-xl font-semibold">
                Crew member record
              </h2>
              <dl className="mt-4 grid gap-x-6 gap-y-3 text-[15px] sm:grid-cols-2">
                <div>
                  <dt className="font-mono text-xs text-ink-soft">TRADE</dt>
                  <dd>{worker.trade || "Not set"}</dd>
                </div>
                <div>
                  <dt className="font-mono text-xs text-ink-soft">BASE DAILY RATE</dt>
                  <dd className="font-mono">{peso(worker.baseRate)}</dd>
                </div>
                <div>
                  <dt className="font-mono text-xs text-ink-soft">DATE HIRED</dt>
                  <dd>{worker.dateHired ? formatDate(worker.dateHired) : "Not set"}</dd>
                </div>
                <div>
                  <dt className="font-mono text-xs text-ink-soft">ADDRESS</dt>
                  <dd>{worker.address || "Not set"}</dd>
                </div>
                <div>
                  <dt className="font-mono text-xs text-ink-soft">EMERGENCY CONTACT</dt>
                  <dd>
                    {worker.emergencyContactName || "Not set"}
                    {worker.emergencyContactPhone ? ` · ${worker.emergencyContactPhone}` : ""}
                  </dd>
                </div>
              </dl>
              <p className="mt-4 text-sm text-ink-soft">Only an owner or engineer can edit crew member records.</p>
            </section>
          )}

          {canWrite ? (
            <section aria-labelledby="pin-heading" className="panel p-5">
              <h2 id="pin-heading" className="font-display text-xl font-semibold">
                PIN and access
              </h2>
              <p className="mt-1 mb-4 text-sm text-ink-soft">
                Resetting the PIN changes it for kiosk punches and attendance and payslip lookup.
              </p>
              <ActionForm action={resetWorkerPin} submitLabel="Reset PIN" pendingLabel="Resetting..." className="flex flex-col gap-4">
                <input type="hidden" name="workerId" value={worker.id} />
                <div>
                  <label htmlFor="new-pin" className="field-label">
                    New 6-digit PIN
                  </label>
                  <input
                    id="new-pin"
                    name="pin"
                    type="text"
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    required
                    className="field-input font-mono"
                    placeholder="••••••"
                    autoComplete="off"
                  />
                </div>
              </ActionForm>

              <div className="mt-6 border-t border-line pt-4">
                <ActionForm
                  action={setWorkerStatus}
                  submitLabel={worker.status === "active" ? "Deactivate crew member" : "Reactivate crew member"}
                  pendingLabel="Updating..."
                  confirmText={
                    worker.status === "active"
                      ? "Deactivate this crew member? They cannot punch, view payslips, or be assigned to projects."
                      : undefined
                  }
                  submitClassName={worker.status === "active" ? "btn btn-danger" : "btn btn-ink"}
                >
                  <input type="hidden" name="workerId" value={worker.id} />
                  <input type="hidden" name="status" value={worker.status === "active" ? "inactive" : "active"} />
                </ActionForm>
                <div className="mt-4 border-t border-line pt-4">
                  <ActionForm
                    action={deleteWorker}
                    submitLabel="Delete crew member"
                    pendingLabel="Deleting..."
                    submitClassName="btn btn-danger"
                    confirmText="Delete this inactive crew member? They are removed from the roster while attendance and payroll history stay intact."
                  >
                    <input type="hidden" name="workerId" value={worker.id} />
                  </ActionForm>
                  <p className="mt-2 text-sm text-ink-soft">
                    Deactivate a crew member first, then delete. Deleting removes them from the roster while keeping records.
                  </p>
                </div>
              </div>
            </section>
          ) : null}
        </div>

        <section aria-labelledby="assignments-heading" className="flex flex-col gap-6">
          <div className="panel">
            <div className="border-b border-line px-4 py-3">
              <h2 id="assignments-heading" className="font-display text-xl font-semibold">
                Project assignments
              </h2>
              <p className="mt-1 text-sm text-ink-soft">Open assignments are the crew member&apos;s current projects until ended.</p>
            </div>
            {openAssignments.length === 0 ? (
              <p className="px-4 py-5 text-[15px] text-ink-soft">
                No open assignment. Add one from the{" "}
                <Link href="/app/projects" className="font-semibold text-accent-dark underline">
                  project page
                </Link>
                .
              </p>
            ) : (
              <ul className="divide-y divide-line">
                {openAssignments.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                    <div>
                      <p className="flex flex-wrap items-center gap-2">
                        <Link href={`/app/projects/${a.projectId}`} className="font-semibold text-accent-dark underline">
                          {a.projectName}
                        </Link>
                        <span className="status-chip" data-tone="ok">
                          Active now
                        </span>
                      </p>
                      <p className="font-mono text-xs text-ink-soft">
                        {a.projectCode} · since {formatDate(a.startDate)}
                      </p>
                    </div>
                    <p className="font-mono text-sm font-medium">{peso(a.dailyRate)} / day</p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {closedAssignments.length > 0 ? (
            <div className="panel">
              <div className="border-b border-line px-4 py-3">
                <h3 className="font-display text-lg font-semibold">Ended assignments</h3>
              </div>
              <ul className="divide-y divide-line">
                {closedAssignments.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                    <div>
                      <Link href={`/app/projects/${a.projectId}`} className="font-semibold text-accent-dark underline">
                        {a.projectName}
                      </Link>
                      <p className="font-mono text-xs text-ink-soft">
                        {formatDate(a.startDate)} to {a.endDate ? formatDate(a.endDate) : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-mono text-sm text-ink-soft">{peso(a.dailyRate)} / day</p>
                      {canAssign ? (
                        <ActionForm
                          action={deleteAssignment}
                          submitLabel="Delete"
                          pendingLabel="Deleting..."
                          submitClassName="btn btn-danger px-3"
                          confirmText={`Delete this ended assignment for ${a.projectName}?`}
                        >
                          <input type="hidden" name="assignmentId" value={a.id} />
                        </ActionForm>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
