import type { Metadata } from "next";
import { and, asc, count, isNull } from "drizzle-orm";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Modal } from "@/components/modal";
import { PhotoField } from "@/components/photo-field";
import { ProjectPhoto } from "@/components/project-photo";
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
        photo: projects.photo,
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
          <Modal
            triggerLabel="Add project"
            title="Add project"
            description="The geofence center is the site gate. Radius is in meters."
          >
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
              <PhotoField inputId="project-photo" label="Project photo" />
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
          </Modal>
        ) : null}
      </header>

      <div>
        <section aria-labelledby="project-list-heading">
          <h2 id="project-list-heading" className="sr-only">
            Project list
          </h2>
          {visibleRows.length === 0 ? (
            <div className="rounded-[4px] border border-line bg-surface p-6">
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
            <ul className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
              {visibleRows.map((project) => (
                <li
                  key={project.id}
                  className="flex flex-col overflow-hidden rounded-[4px] border border-line bg-surface transition-colors duration-150 hover:border-line-strong"
                >
                  <Link
                    href={`/app/projects/${project.id}`}
                    className="flex flex-1 flex-col focus-visible:outline-offset-[-2px]"
                  >
                    <ProjectPhoto photo={project.photo} code={project.code} />
                    <div className="flex flex-1 flex-col p-4">
                      <div className="flex items-start justify-between gap-2">
                        <p className="min-w-0 truncate font-semibold leading-tight text-ink">{project.name}</p>
                        {project.status === "archived" ? (
                          <span className="status-chip" data-tone="muted">
                            Archived
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 font-mono text-[11px] text-ink-soft">{project.code}</p>
                      <p className="mt-2 text-sm text-ink-soft">{project.locationText || "Location not set"}</p>
                      <p className="mt-0.5 font-mono text-[11px] text-ink-soft">
                        {project.client ? `${project.client} · ` : ""}fence {project.geofenceRadiusM} m
                      </p>
                    </div>
                  </Link>
                  <div className="flex items-center justify-between gap-3 border-t border-line bg-paper/50 px-4 py-2">
                    <p className="text-xs text-ink-soft">
                      <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em]">Crew</span>
                      <span className="ml-2 font-medium text-ink">{counts.get(project.id) ?? 0} assigned</span>
                    </p>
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
      </div>
    </div>
  );
}
