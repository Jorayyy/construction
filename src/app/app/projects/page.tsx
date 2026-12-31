import type { Metadata } from "next";
import { and, asc, count, isNull } from "drizzle-orm";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { ScheduleFields } from "@/components/schedule-fields";
import { createProject, deleteProject } from "@/lib/actions/projects";
import { requirePageUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { projectAssignments, projects } from "@/lib/db/schema";
import { can } from "@/lib/rbac";

export const metadata: Metadata = { title: "Projects" };
export const instant = false;

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ show?: string | string[] }>;
}) {
  const user = await requirePageUser("projects.read");
  const canWrite = can(user.role, "projects.write");
  const sp = await searchParams;
  const showAll = (Array.isArray(sp.show) ? sp.show[0] : sp.show) === "all";

  const [rows, assignmentCounts] = await Promise.all([
    db
      .select({
        id: projects.id,
        code: projects.code,
        name: projects.name,
        client: projects.client,
        locationText: projects.locationText,
        latitude: projects.latitude,
        longitude: projects.longitude,
        geofenceRadiusM: projects.geofenceRadiusM,
        status: projects.status,
      })
      .from(projects)
      .where(isNull(projects.deletedAt))
      .orderBy(asc(projects.status), asc(projects.code)),
    db
      .select({ projectId: projectAssignments.projectId, value: count() })
      .from(projectAssignments)
      .where(and(isNull(projectAssignments.endDate), isNull(projectAssignments.deletedAt)))
      .groupBy(projectAssignments.projectId),
  ]);

  const counts = new Map(assignmentCounts.map((r) => [r.projectId, Number(r.value)]));
  const activeCount = rows.filter((r) => r.status === "active").length;
  const archivedCount = rows.length - activeCount;
  const visibleRows = showAll ? rows : rows.filter((r) => r.status === "active");

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight">Projects</h1>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <p className="text-sm text-ink-soft">
              {activeCount} active of {rows.length} project{rows.length === 1 ? "" : "s"}
            </p>
            {archivedCount > 0 ? (
              <Link
                href={showAll ? "/app/projects" : "/app/projects?show=all"}
                className="text-sm font-semibold text-accent-dark underline decoration-1 underline-offset-2 hover:no-underline"
              >
                {showAll ? "Hide archived" : `Show ${archivedCount} archived`}
              </Link>
            ) : null}
          </div>
        </div>
        {canWrite ? (
          <a href="#add-project" className="btn btn-primary">
            Add project
          </a>
        ) : null}
      </header>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <section aria-labelledby="project-list-heading">
          <h2 id="project-list-heading" className="sr-only">
            Project list
          </h2>
          {visibleRows.length === 0 ? (
            <div className="panel p-5">
              {rows.length === 0 ? (
                <>
                  <p className="font-semibold">No projects yet.</p>
                  <p className="mt-1 text-[15px] text-ink-soft">
                    {canWrite
                      ? "Add the first site with its map pin and geofence radius. Attendance punches are checked against that fence."
                      : "An owner or engineer adds projects. They will appear here."}
                  </p>
                </>
              ) : (
                <>
                  <p className="font-semibold">No active projects.</p>
                  <p className="mt-1 text-[15px] text-ink-soft">
                    Use &ldquo;Show archived&rdquo; above to see archived projects.
                  </p>
                </>
              )}
            </div>
          ) : (
            <ul className="panel divide-y divide-line">
              {visibleRows.map((project) => (
                <li
                  key={project.id}
                  className="flex flex-col gap-2 px-4 py-3 transition-colors duration-150 hover:bg-paper sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                >
                  <Link
                    href={`/app/projects/${project.id}`}
                    className="flex min-h-11 min-w-0 flex-1 flex-col justify-center gap-0.5"
                  >
                    <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="font-semibold leading-tight">{project.name}</span>
                      <span className="font-mono text-xs text-ink-soft">{project.code}</span>
                      {project.status === "archived" ? (
                        <span className="text-xs font-medium text-ink-soft">Archived</span>
                      ) : null}
                    </span>
                    <span className="text-sm text-ink-soft">
                      {project.locationText || "Location not set"} · fence {project.geofenceRadiusM} m
                    </span>
                  </Link>
                  <div className="flex shrink-0 flex-wrap items-center gap-3">
                    <span className="text-sm text-ink-soft">
                      {counts.get(project.id) ?? 0} assigned
                    </span>
                    {canWrite && project.status === "archived" ? (
                      <ActionForm
                        action={deleteProject}
                        submitLabel="Delete"
                        pendingLabel="Deleting..."
                        submitClassName="btn btn-danger px-3"
                        confirmText={`Delete archived project ${project.code} ${project.name}? It is removed from project lists. Past attendance and payroll records stay intact.`}
                      >
                        <input type="hidden" name="projectId" value={project.id} />
                      </ActionForm>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {canWrite ? (
          <section id="add-project" aria-labelledby="add-project-heading" className="panel scroll-mt-4 p-5">
            <h2 id="add-project-heading" className="font-display text-xl font-semibold tracking-tight">
              Add project
            </h2>
            <p className="mt-1 mb-4 text-sm text-ink-soft">
              The geofence center is the site gate. Radius is in meters.
            </p>
            <ActionForm action={createProject} submitLabel="Add project" pendingLabel="Adding..." className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="project-code" className="field-label">
                    Project code
                  </label>
                  <input id="project-code" name="code" required className="field-input" placeholder="PRJ-001" autoComplete="off" />
                </div>
                <div>
                  <label htmlFor="project-name" className="field-label">
                    Project name
                  </label>
                  <input id="project-name" name="name" required className="field-input" autoComplete="off" />
                </div>
              </div>
              <div>
                <label htmlFor="project-client" className="field-label">
                  Client <span className="font-normal">(optional)</span>
                </label>
                <input id="project-client" name="client" className="field-input" autoComplete="off" />
              </div>
              <div>
                <label htmlFor="project-location" className="field-label">
                  Site address or landmark <span className="font-normal">(optional)</span>
                </label>
                <input id="project-location" name="locationText" className="field-input" autoComplete="off" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="project-lat" className="field-label">
                    Latitude
                  </label>
                  <input
                    id="project-lat"
                    name="latitude"
                    inputMode="decimal"
                    required
                    className="field-input font-mono"
                    placeholder="11.2440"
                    autoComplete="off"
                  />
                </div>
                <div>
                  <label htmlFor="project-lng" className="field-label">
                    Longitude
                  </label>
                  <input
                    id="project-lng"
                    name="longitude"
                    inputMode="decimal"
                    required
                    className="field-input font-mono"
                    placeholder="125.0030"
                    autoComplete="off"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="project-radius" className="field-label">
                  Geofence radius (meters)
                </label>
                <input
                  id="project-radius"
                  name="geofenceRadiusM"
                  inputMode="numeric"
                  required
                  defaultValue={150}
                  className="field-input font-mono"
                  autoComplete="off"
                />
                <span className="field-help">
                  Right-click the site gate in Google Maps to copy coordinates. Radius accepts 25 to 5000 m.
                </span>
              </div>
              <div>
                <label htmlFor="project-onPrem" className="field-label">
                  Onsite premium (₱ / day)
                </label>
                <input
                  id="project-onPrem"
                  name="onsitePremium"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  required
                  defaultValue={0}
                  className="field-input font-mono"
                  autoComplete="off"
                />
                <span className="field-help">Added to the crew member&apos;s base rate on the weekly payroll sheet. Use 0 for offsite, 100 for onsite.</span>
              </div>
              <ScheduleFields
                idPrefix="project"
                legend="Work schedule"
                hint="Set shift times so payroll can compute late and undertime. Break is unpaid and optional. Each project sets its own schedule."
              />
            </ActionForm>
          </section>
        ) : null}
      </div>
    </div>
  );
}
