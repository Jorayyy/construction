import type { Metadata } from "next";
import { and, asc, eq, gte, isNull, lte, or } from "drizzle-orm";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { CrewPhoto } from "@/components/crew-photo";
import { GroupModal } from "@/components/group-modal";
import { Modal } from "@/components/modal";
import { PhotoField } from "@/components/photo-field";
import { WorkerProjectsField } from "@/components/worker-projects-field";
import { createGroup, deleteGroup, setWorkerGroup } from "@/lib/actions/groups";
import { createWorker, deleteWorker } from "@/lib/actions/workers";
import { requirePageUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { groupMembers, groups, projectAssignments, projects, users, workers } from "@/lib/db/schema";
import { can } from "@/lib/rbac";
import { todayManila } from "@/lib/format";

export const metadata: Metadata = { title: "Crew" };
export const instant = false;

export default async function WorkersPage({
  searchParams,
}: {
  searchParams: Promise<{ show?: string | string[]; groups?: string | string[] }>;
}) {
  const user = await requirePageUser("workers.read");
  const canWrite = can(user.role, "workers.write");
  const canAssign = can(user.role, "assignments.write");
  const sp = await searchParams;
  const showAll = (Array.isArray(sp.show) ? sp.show[0] : sp.show) === "all";
  const openGroups = (Array.isArray(sp.groups) ? sp.groups[0] : sp.groups) === "1";
  const today = todayManila();

  const [rows, openAssignments, groupRows, groupMemberships, activeProjects] = await Promise.all([
    db
      .select({
        id: users.id,
        workerCode: workers.workerCode,
        fullName: users.fullName,
        phone: users.phone,
        trade: workers.trade,
        photo: workers.photo,
        status: workers.status,
      })
      .from(workers)
      .innerJoin(users, eq(users.id, workers.userId))
      .where(isNull(workers.deletedAt))
      .orderBy(asc(workers.workerCode)),
    db
      .select({ workerId: projectAssignments.workerId, projectId: projects.id, projectName: projects.name })
      .from(projectAssignments)
      .innerJoin(projects, eq(projects.id, projectAssignments.projectId))
      .where(and(isNull(projectAssignments.endDate), isNull(projectAssignments.deletedAt), isNull(projects.deletedAt)))
      .orderBy(asc(projects.name)),
    db.select({ id: groups.id, name: groups.name }).from(groups).orderBy(asc(groups.name)),
    db
      .select({
        groupId: groupMembers.groupId,
        groupName: groups.name,
        workerId: groupMembers.workerId,
        workerName: users.fullName,
        workerCode: workers.workerCode,
      })
      .from(groupMembers)
      .innerJoin(groups, eq(groups.id, groupMembers.groupId))
      .innerJoin(users, eq(users.id, groupMembers.workerId))
      .innerJoin(workers, eq(workers.userId, groupMembers.workerId))
      .where(
        and(
          lte(groupMembers.startDate, today),
          or(isNull(groupMembers.endDate), gte(groupMembers.endDate, today)),
          isNull(workers.deletedAt),
        ),
      )
      .orderBy(asc(groups.name), asc(workers.workerCode)),
    db
      .select({ id: projects.id, code: projects.code, name: projects.name })
      .from(projects)
      .where(and(eq(projects.status, "active"), isNull(projects.deletedAt)))
      .orderBy(asc(projects.name)),
  ]);

  const openSites = new Map<string, { id: string; name: string }[]>();
  for (const row of openAssignments) {
    const sites = openSites.get(row.workerId) ?? [];
    sites.push({ id: row.projectId, name: row.projectName });
    openSites.set(row.workerId, sites);
  }
  const workerGroup = new Map<string, string>();
  const membersByGroup = new Map<string, { workerId: string; workerName: string; workerCode: string }[]>();
  for (const row of groupMemberships) {
    workerGroup.set(row.workerId, row.groupName);
    const list = membersByGroup.get(row.groupId) ?? [];
    list.push({ workerId: row.workerId, workerName: row.workerName, workerCode: row.workerCode });
    membersByGroup.set(row.groupId, list);
  }
  const activeCount = rows.filter((r) => r.status === "active").length;
  const inactiveCount = rows.length - activeCount;
  const visibleRows = showAll ? rows : rows.filter((r) => r.status === "active");

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight">Crew</h1>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <p className="text-sm text-ink-soft">
              {activeCount} active of {rows.length} crew member{rows.length === 1 ? "" : "s"}
            </p>
            {inactiveCount > 0 ? (
              <Link
                href={showAll ? "/app/workers" : "/app/workers?show=all"}
                className="text-sm font-semibold text-accent-dark underline decoration-1 underline-offset-2 hover:no-underline"
              >
                {showAll ? "Hide inactive" : `Show ${inactiveCount} inactive`}
              </Link>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <GroupModal
            triggerLabel="Manage crews"
            title="Crews"
            description="Crews that the Schedule calendar sends to projects. Swapping a crew member to another crew takes effect from the chosen date; earlier days keep the previous crew."
            autoOpen={openGroups}
            closeHref={openGroups ? "/app/workers" : undefined}
          >
            <div className="flex flex-col gap-4">
              {canAssign ? (
                <div className="flex justify-end">
                  <Link href="/app/schedule" className="btn">
                    Open schedule calendar
                  </Link>
                </div>
              ) : null}
              <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <div>
                  <h3 className="text-sm font-semibold">Crews</h3>
                  {groupRows.length === 0 ? (
                    <p className="mt-2 text-sm text-ink-soft">No crews yet.</p>
                  ) : (
                    <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
                      {groupRows.map((group) => {
                        const members = membersByGroup.get(group.id) ?? [];
                        return (
                          <li key={group.id} className="px-3 py-3">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div>
                                <p className="font-semibold">
                                  {group.name}{" "}
                                  <span className="font-normal text-ink-soft">
                                    · {members.length} member{members.length === 1 ? "" : "s"}
                                  </span>
                                </p>
                                <p className="mt-0.5 text-sm text-ink-soft">
                                  {members.length > 0
                                    ? members.map((member) => `${member.workerCode} ${member.workerName}`).join(", ")
                                    : "No members as of today"}
                                </p>
                              </div>
                              {canAssign ? (
                                <ActionForm
                                  action={deleteGroup}
                                  submitLabel="Delete"
                                  pendingLabel="Deleting..."
                                  submitClassName="btn btn-danger px-3"
                                  confirmText={`Delete crew ${group.name}? Its members return to their project assignments and all its schedule entries are removed.`}
                                >
                                  <input type="hidden" name="groupId" value={group.id} />
                                </ActionForm>
                              ) : null}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {canAssign ? (
                  <div className="flex flex-col gap-5">
                    <ActionForm
                      action={createGroup}
                      submitLabel="Create crew"
                      pendingLabel="Creating..."
                      className="flex flex-col gap-3 rounded-lg border border-line p-4"
                    >
                      <div>
                        <label htmlFor="group-name" className="field-label">
                          New crew name
                        </label>
                        <input
                          id="group-name"
                          name="name"
                          required
                          minLength={2}
                          maxLength={120}
                          className="field-input"
                          placeholder="Crew 1"
                          autoComplete="off"
                        />
                      </div>
                    </ActionForm>

                    <ActionForm
                      action={setWorkerGroup}
                      submitLabel="Save crew"
                      pendingLabel="Saving..."
                      className="flex flex-col gap-3 rounded-lg border border-line p-4"
                    >
                      <div>
                        <label htmlFor="group-worker" className="field-label">
                          Crew member
                        </label>
                        <select id="group-worker" name="workerId" required className="field-input" defaultValue="">
                          <option value="" disabled>
                            Pick a crew member
                          </option>
                          {rows.map((worker) => (
                            <option key={worker.id} value={worker.id}>
                              {worker.workerCode} · {worker.fullName}
                              {workerGroup.get(worker.id) ? ` (${workerGroup.get(worker.id)})` : ""}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="group-target" className="field-label">
                          Crew
                        </label>
                        <select id="group-target" name="groupId" className="field-input" defaultValue="">
                          <option value="">No crew</option>
                          {groupRows.map((group) => (
                            <option key={group.id} value={group.id}>
                              {group.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="group-effective" className="field-label">
                          Effective date
                        </label>
                        <input
                          id="group-effective"
                          name="effectiveDate"
                          type="date"
                          required
                          defaultValue={today}
                          className="field-input"
                        />
                        <span className="field-help">
                          The crew member joins the new crew from this date. Earlier dates keep the old crew.
                        </span>
                      </div>
                    </ActionForm>
                  </div>
                ) : null}
              </div>
            </div>
          </GroupModal>
          {canWrite ? (
            <Modal
              triggerLabel="Add crew member"
              title="Add crew member"
              description="The crew member uses their mobile number and PIN at the site kiosk, and their name and PIN on the attendance and payslips page."
            >
              <ActionForm action={createWorker} submitLabel="Add crew member" pendingLabel="Adding..." className="flex flex-col gap-4">
                <div>
                  <label htmlFor="worker-fullName" className="field-label">
                    Full name
                  </label>
                  <input id="worker-fullName" name="fullName" required className="field-input" autoComplete="off" />
                </div>
                <PhotoField inputId="worker-photo" label="Crew photo" />
                <div>
                  <label htmlFor="worker-phone" className="field-label">
                    Mobile number
                  </label>
                  <input
                    id="worker-phone"
                    name="phone"
                    type="tel"
                    inputMode="tel"
                    required
                    className="field-input"
                    placeholder="09171234567"
                    autoComplete="off"
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="worker-code" className="field-label">
                      Crew member code
                    </label>
                    <input
                      id="worker-code"
                      name="workerCode"
                      required
                      className="field-input"
                      placeholder="W-001"
                      autoComplete="off"
                    />
                  </div>
                  <div>
                    <label htmlFor="worker-pin" className="field-label">
                      6-digit PIN
                    </label>
                    <input
                      id="worker-pin"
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
                    <span className="field-help">
                      The PIN works at the kiosk and on the attendance and payslips page. Details can be changed later on the crew member page.
                    </span>
                  </div>
                </div>
                <div>
                  <label htmlFor="worker-trade" className="field-label">
                    Trade or role <span className="font-normal">(optional)</span>
                  </label>
                  <input
                    id="worker-trade"
                    name="trade"
                    className="field-input"
                    placeholder="Mason, carpenter, helper"
                    autoComplete="off"
                  />
                </div>
                <div>
                  <label htmlFor="worker-dateHired" className="field-label">
                    Date hired <span className="font-normal">(optional)</span>
                  </label>
                  <input
                    id="worker-dateHired"
                    name="dateHired"
                    type="date"
                    defaultValue={todayManila()}
                    className="field-input"
                  />
                </div>
                <div>
                  <label htmlFor="worker-baseRate" className="field-label">
                    Base daily rate
                  </label>
                  <input
                    id="worker-baseRate"
                    name="baseRate"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    required
                    className="field-input font-mono"
                    placeholder="650"
                  />
                  <span className="field-help">
                    Used on the weekly sheet, plus each project&apos;s onsite premium. Project assignments have their own daily rate.
                  </span>
                </div>
                <WorkerProjectsField
                  projects={activeProjects}
                  help="Optional. Selected projects start as open assignments today at the base daily rate."
                />
              </ActionForm>
            </Modal>
          ) : null}
        </div>
      </header>

      <div>
        <section aria-labelledby="roster-heading">
          <h2 id="roster-heading" className="sr-only">
            Crew roster
          </h2>
          {visibleRows.length === 0 ? (
            <div className="rounded-[4px] border border-line bg-surface p-6">
              {rows.length === 0 ? (
                <>
                  <p className="font-semibold">No crew members on the roster yet.</p>
                  <p className="mt-1 text-[15px] text-ink-soft">
                    {canWrite
                      ? "Use the Add crew member form to register the first crew member and set their 6-digit PIN."
                      : "An owner or engineer adds crew members. Their records will appear here."}
                  </p>
                </>
              ) : (
                <>
                  <p className="font-semibold">No active crew members.</p>
                  <p className="mt-1 text-[15px] text-ink-soft">
                    Use &ldquo;Show inactive&rdquo; above to see deactivated crew members.
                  </p>
                </>
              )}
            </div>
          ) : (
            <ul className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
              {visibleRows.map((worker) => {
                const activeSites = openSites.get(worker.id) ?? [];
                const crew = workerGroup.get(worker.id);
                return (
                  <li
                    key={worker.id}
                    className="flex flex-col overflow-hidden rounded-[4px] border border-line bg-surface transition-colors duration-150 hover:border-line-strong"
                  >
                    <Link
                      href={`/app/workers/${worker.id}`}
                      className="flex flex-1 flex-col focus-visible:outline-offset-[-2px]"
                    >
                      <div className="flex flex-1 gap-3 p-4">
                        <CrewPhoto name={worker.fullName} photo={worker.photo} className="size-14" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className="min-w-0 truncate font-semibold leading-tight text-ink">{worker.fullName}</p>
                            {worker.status === "inactive" ? (
                              <span className="status-chip" data-tone="muted">
                                Inactive
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-0.5 font-mono text-[11px] text-ink-soft">{worker.workerCode}</p>
                          <p className="mt-2 text-sm text-ink-soft">{worker.trade || "Trade not set"}</p>
                          <p className="font-mono text-xs text-ink-soft">{worker.phone}</p>
                        </div>
                      </div>
                      <div className="border-t border-line px-4 py-3">
                        <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-soft">
                          Projects
                        </p>
                        {activeSites.length > 0 ? (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {activeSites.map((site) => (
                              <span
                                key={site.id}
                                className="rounded-[3px] border border-line bg-paper px-2 py-0.5 text-xs text-ink"
                              >
                                {site.name}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <p className="mt-1 text-sm text-ink-soft">No active project</p>
                        )}
                      </div>
                    </Link>
                    <div className="flex items-center justify-between gap-3 border-t border-line bg-paper/50 px-4 py-2">
                      <p className="min-w-0 truncate text-xs text-ink-soft">
                        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em]">Crew</span>
                        <span className="ml-2 font-medium text-ink">{crew ?? "No crew"}</span>
                      </p>
                      {canWrite && worker.status === "inactive" ? (
                        <ActionForm
                          action={deleteWorker}
                          submitLabel="Delete"
                          pendingLabel="Deleting..."
                          submitClassName="btn btn-danger px-3"
                          confirmText={`Delete inactive crew member ${worker.workerCode} ${worker.fullName}? They are removed from the roster while attendance and payroll history stay intact.`}
                        >
                          <input type="hidden" name="workerId" value={worker.id} />
                        </ActionForm>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
