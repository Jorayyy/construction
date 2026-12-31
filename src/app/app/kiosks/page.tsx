import type { Metadata } from "next";
import { and, asc, eq, isNull } from "drizzle-orm";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { KioskCreatedLink } from "@/components/kiosk-created-link";
import { assignDevice, registerDevice, revokeDevice, unassignDevice } from "@/lib/actions/attendance";
import { requirePageUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { devices, kioskAssignments, projects, users } from "@/lib/db/schema";
import { formatDateTime, formatTime, todayManila } from "@/lib/format";

export const metadata: Metadata = { title: "Kiosks" };
export const instant = false;

function RevokeKioskForm({ deviceId, label, assigned }: { deviceId: string; label: string; assigned: boolean }) {
  return (
    <ActionForm
      action={revokeDevice}
      submitLabel="Revoke"
      pendingLabel="Revoking..."
      submitClassName="btn btn-danger px-3"
      confirmText={
        assigned
          ? `Revoke kiosk "${label}"? It will stop accepting punches and be unassigned today.`
          : `Revoke kiosk "${label}"? Its link will stop working permanently.`
      }
    >
      <input type="hidden" name="deviceId" value={deviceId} />
    </ActionForm>
  );
}

export default async function KiosksPage() {
  await requirePageUser("devices.manage");
  const today = todayManila();

  const [deviceRows, assignmentRows, projectRows] = await Promise.all([
    db
      .select({
        id: devices.id,
        label: devices.label,
        lastSeenAt: devices.lastSeenAt,
      })
      .from(devices)
      .where(eq(devices.isActive, true))
      .orderBy(asc(devices.label)),
    db
      .select({
        id: kioskAssignments.id,
        deviceId: kioskAssignments.deviceId,
        projectId: kioskAssignments.projectId,
        projectCode: projects.code,
        projectName: projects.name,
        assignedAt: kioskAssignments.assignedAt,
        assignedByName: users.fullName,
      })
      .from(kioskAssignments)
      .innerJoin(projects, eq(projects.id, kioskAssignments.projectId))
      .innerJoin(users, eq(users.id, kioskAssignments.assignedBy))
      .where(
        and(
          eq(kioskAssignments.workDate, today),
          isNull(kioskAssignments.unassignedAt),
        ),
      )
      .orderBy(asc(kioskAssignments.assignedAt)),
    db
      .select({ id: projects.id, code: projects.code, name: projects.name })
      .from(projects)
      .where(and(eq(projects.status, "active"), isNull(projects.deletedAt)))
      .orderBy(asc(projects.name)),
  ]);

  const assignmentByDevice = new Map(assignmentRows.map((row) => [row.deviceId, row]));

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight">Kiosks</h1>
          <p className="mt-1 max-w-2xl text-sm text-ink-soft">
            Register each tablet once, then assign it to a project for the day. Assignments expire at midnight.
          </p>
        </div>
        <Link href="/kiosk" target="_blank" rel="noreferrer" className="text-sm font-semibold text-accent-dark underline">
          Open kiosk page
        </Link>
      </header>

      <section aria-labelledby="kiosk-devices-heading" className="panel">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
          <h2 id="kiosk-devices-heading" className="font-display text-lg font-semibold">
            Registered kiosks
          </h2>
          <span className="font-mono text-xs text-ink-soft">
            {assignmentRows.length} assigned / {deviceRows.length} active
          </span>
        </div>

        {deviceRows.length === 0 ? (
          <p className="px-4 py-5 text-sm text-ink-soft">
            No kiosk devices registered yet. Register one below to get its permanent link.
          </p>
        ) : (
          <>
            <ul className="divide-y divide-line">
              {deviceRows.map((device) => {
                const assignment = assignmentByDevice.get(device.id);
                return (
                  <li key={device.id} className="flex flex-col gap-3 px-4 py-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                          {device.label}
                          <span className="status-chip" data-tone={assignment ? "ok" : "muted"}>
                            {assignment ? "assigned" : "unassigned"}
                          </span>
                        </p>
                        <p className="font-mono text-[11px] text-ink-soft">
                          {device.lastSeenAt ? `Last punch ${formatDateTime(device.lastSeenAt)}` : "No punches yet"}
                          {assignment ? ` · ${assignment.projectCode} ${assignment.projectName}` : ""}
                        </p>
                      </div>
                    </div>

                    {assignment ? (
                      <div className="flex flex-wrap items-center gap-3">
                        <ActionForm
                          action={unassignDevice}
                          submitLabel="Unassign today"
                          pendingLabel="Unassigning..."
                          submitClassName="btn px-3"
                        >
                          <input type="hidden" name="assignmentId" value={assignment.id} />
                        </ActionForm>
                        <RevokeKioskForm deviceId={device.id} label={device.label} assigned />
                        <p className="w-full font-mono text-[11px] text-ink-soft">
                          Assigned by {assignment.assignedByName} at {formatTime(assignment.assignedAt)}
                        </p>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                        {projectRows.length === 0 ? (
                          <p className="text-sm text-ink-soft">Create an active project before assigning this kiosk.</p>
                        ) : (
                          <ActionForm
                            action={assignDevice}
                            submitLabel="Assign for today"
                            pendingLabel="Assigning..."
                            className="flex flex-1 flex-col gap-2"
                          >
                            <input type="hidden" name="deviceId" value={device.id} />
                            <div>
                              <label htmlFor={`kiosk-project-${device.id}`} className="field-label">
                                Project for today
                              </label>
                              <select
                                id={`kiosk-project-${device.id}`}
                                name="projectId"
                                required
                                defaultValue=""
                                className="field-input"
                              >
                                <option value="" disabled>
                                  Choose a project
                                </option>
                                {projectRows.map((project) => (
                                  <option key={project.id} value={project.id}>
                                    {project.code} · {project.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </ActionForm>
                        )}
                        <RevokeKioskForm deviceId={device.id} label={device.label} assigned={false} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="border-t border-line px-4 py-3 text-xs text-ink-soft">
              Each kiosk serves one project per day. To move it, unassign it first, then assign it to the new project.
            </p>
          </>
        )}
      </section>

      <section aria-labelledby="kiosk-register-heading" className="panel">
        <div className="border-b border-line px-4 py-3">
          <h2 id="kiosk-register-heading" className="font-display text-lg font-semibold">
            Register a kiosk
          </h2>
          <p className="text-sm text-ink-soft">
            Get a permanent link for one tablet. Paste it into the kiosk browser once.
          </p>
        </div>
        <div className="p-4">
          <ActionForm
            action={registerDevice}
            submitLabel="Register kiosk"
            pendingLabel="Registering..."
            className="flex flex-col gap-3"
            persistLinkKey="kiosk-link:new"
          >
            <div>
              <label htmlFor="kiosk-label" className="field-label">
                Device label
              </label>
              <input
                id="kiosk-label"
                name="label"
                required
                minLength={2}
                maxLength={60}
                className="field-input"
                placeholder="Gate tablet, timekeeper iPad"
                autoComplete="off"
              />
              <span className="field-help">Name it by site or person so you can find it when assigning.</span>
            </div>
          </ActionForm>
          <KioskCreatedLink />
        </div>
      </section>
    </div>
  );
}
