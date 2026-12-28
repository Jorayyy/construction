import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { logoutAction } from "@/lib/actions/auth";
import { homeFor, requirePageUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { projectAssignments, projects, users, workers } from "@/lib/db/schema";
import { formatDate, peso } from "@/lib/format";

export const metadata: Metadata = { title: "My site record" };
export const instant = false;

export default async function MyPage() {
  const user = await requirePageUser();
  if (user.role !== "worker") redirect(homeFor(user.role));

  const [worker] = await db
    .select({
      workerCode: workers.workerCode,
      trade: workers.trade,
      dateHired: workers.dateHired,
      status: workers.status,
      fullName: users.fullName,
      phone: users.phone,
    })
    .from(workers)
    .innerJoin(users, eq(users.id, workers.userId))
    .where(eq(workers.userId, user.id))
    .limit(1);

  const assignments = await db
    .select({
      id: projectAssignments.id,
      projectName: projects.name,
      projectCode: projects.code,
      locationText: projects.locationText,
      dailyRate: projectAssignments.dailyRate,
      startDate: projectAssignments.startDate,
      endDate: projectAssignments.endDate,
    })
    .from(projectAssignments)
    .innerJoin(projects, eq(projects.id, projectAssignments.projectId))
    .where(eq(projectAssignments.workerId, user.id))
    .orderBy(asc(projects.name));

  const open = assignments.filter((a) => !a.endDate);

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="bg-ink text-white">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-4 px-4 py-3">
          <p className="font-display text-xl font-bold tracking-wide">SITE OFFICE</p>
          <form action={logoutAction}>
            <button
              type="submit"
              className="btn border-[#3a4b57] bg-transparent px-3 text-white hover:bg-[#1f3444]"
            >
              Sign out
            </button>
          </form>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-6">
        <header>
          <h1 className="font-display text-3xl font-semibold">{worker?.fullName ?? user.fullName}</h1>
          <p className="mt-1 font-mono text-sm text-ink-soft">
            {worker?.workerCode ?? "No worker code"} · {worker?.phone ?? ""}
          </p>
        </header>

        <section aria-labelledby="my-record-heading" className="panel p-5">
          <h2 id="my-record-heading" className="font-display text-xl font-semibold">
            My record
          </h2>
          <dl className="mt-3 grid gap-x-6 gap-y-3 text-[15px] sm:grid-cols-2">
            <div>
              <dt className="font-mono text-xs text-ink-soft">TRADE</dt>
              <dd>{worker?.trade || "Not set"}</dd>
            </div>
            <div>
              <dt className="font-mono text-xs text-ink-soft">DATE HIRED</dt>
              <dd>{worker?.dateHired ? formatDate(worker.dateHired) : "Not set"}</dd>
            </div>
            <div>
              <dt className="font-mono text-xs text-ink-soft">STATUS</dt>
              <dd>{worker?.status ?? "Unknown"}</dd>
            </div>
          </dl>
          <p className="mt-4 text-sm text-ink-soft">
            See the site engineer if any detail here is wrong. Only they can change it.
          </p>
        </section>

        <section aria-labelledby="my-projects-heading" className="panel">
          <div className="border-b border-line px-4 py-3">
            <h2 id="my-projects-heading" className="font-display text-xl font-semibold">
              My projects
            </h2>
          </div>
          {open.length === 0 ? (
            <p className="px-4 py-5 text-[15px] text-ink-soft">
              You are not assigned to a project yet. The engineer assigns workers to a site.
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {open.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                  <div>
                    <p className="font-semibold">{a.projectName}</p>
                    <p className="font-mono text-xs text-ink-soft">
                      {a.projectCode} · since {formatDate(a.startDate)}
                    </p>
                  </div>
                  <p className="font-mono text-sm">{peso(a.dailyRate)} / day</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel p-5">
          <h2 className="font-display text-xl font-semibold">Attendance and payslips</h2>
          <p className="mt-1 text-[15px] text-ink-soft">
            Kiosk punch-in and your payslips arrive in the next phase. Nothing is recorded for you yet.
          </p>
        </section>
      </main>
    </div>
  );
}
