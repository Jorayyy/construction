import type { Metadata } from "next";
import { asc, ne } from "drizzle-orm";
import { ActionForm } from "@/components/action-form";
import { createStaff, resetStaffPassword, setStaffActive } from "@/lib/actions/staff";
import { requirePageUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { ROLE_LABELS } from "@/lib/validation";

export const metadata: Metadata = { title: "Access" };
export const instant = false;

export default async function AccessPage() {
  const actor = await requirePageUser("users.manage");

  const staff = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
      role: users.role,
      isActive: users.isActive,
    })
    .from(users)
    .where(ne(users.role, "worker"))
    .orderBy(asc(users.role), asc(users.fullName));

  const sorted = [...staff].sort((a, b) => Number(b.isActive) - Number(a.isActive));

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="font-display text-3xl font-semibold">Access</h1>
        <p className="mt-1 max-w-2xl text-[15px] text-ink-soft">
          Staff accounts for this site office. Only an owner can open this page. Crew members are managed on the Crew
          page.
        </p>
      </header>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <section aria-labelledby="staff-heading">
          <h2 id="staff-heading" className="mb-2 font-display text-xl font-semibold">
            Staff accounts
          </h2>
          <ul className="panel divide-y divide-line">
            {sorted.map((member) => {
              const isSelf = member.id === actor.id;
              return (
                <li key={member.id} className="flex flex-col gap-3 px-4 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-lg font-semibold leading-tight">{member.fullName}</span>
                        {isSelf ? <span className="font-mono text-xs text-ink-soft">(you)</span> : null}
                        <span className="status-chip" data-tone={member.isActive ? "ok" : "muted"}>
                          {member.isActive ? "active" : "inactive"}
                        </span>
                      </p>
                      <p className="break-all text-sm text-ink-soft">
                        {member.email} · {ROLE_LABELS[member.role]}
                      </p>
                    </div>
                    {!isSelf ? (
                      <ActionForm
                        action={setStaffActive}
                        submitLabel={member.isActive ? "Deactivate" : "Reactivate"}
                        pendingLabel="Updating..."
                        confirmText={
                          member.isActive
                            ? `Deactivate ${member.fullName}? They will be signed out immediately.`
                            : undefined
                        }
                        submitClassName={member.isActive ? "btn btn-danger" : "btn btn-ink"}
                      >
                        <input type="hidden" name="userId" value={member.id} />
                        <input type="hidden" name="isActive" value={member.isActive ? "false" : "true"} />
                      </ActionForm>
                    ) : null}
                  </div>

                  <details>
                    <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-accent-dark underline">
                      Reset password
                    </summary>
                    <ActionForm
                      action={resetStaffPassword}
                      submitLabel="Save new password"
                      pendingLabel="Saving..."
                      confirmText={`Reset the password for ${member.fullName}? All of their sessions will be signed out.`}
                      submitClassName="btn btn-ink"
                      className="mt-2 flex max-w-sm flex-col gap-3"
                    >
                      <input type="hidden" name="userId" value={member.id} />
                      <div>
                        <label htmlFor={`pw-${member.id}`} className="field-label">
                          New password (at least 10 characters)
                        </label>
                        <input
                          id={`pw-${member.id}`}
                          name="password"
                          type="password"
                          minLength={10}
                          required
                          autoComplete="new-password"
                          className="field-input"
                        />
                      </div>
                    </ActionForm>
                  </details>
                </li>
              );
            })}
          </ul>
        </section>

        <section id="add-staff" aria-labelledby="add-staff-heading" className="panel p-5">
          <h2 id="add-staff-heading" className="font-display text-xl font-semibold">
            Add staff account
          </h2>
          <p className="mt-1 mb-4 text-sm text-ink-soft">
            Engineers approve site records. Timekeepers prepare attendance and payroll. Owners release pay and manage
            access.
          </p>
          <ActionForm action={createStaff} submitLabel="Add staff" pendingLabel="Adding..." className="flex flex-col gap-4">
            <div>
              <label htmlFor="staff-fullName" className="field-label">
                Full name
              </label>
              <input id="staff-fullName" name="fullName" required className="field-input" autoComplete="off" />
            </div>
            <div>
              <label htmlFor="staff-email" className="field-label">
                Work email
              </label>
              <input id="staff-email" name="email" type="email" required className="field-input" autoComplete="off" />
            </div>
            <div>
              <label htmlFor="staff-role" className="field-label">
                Role
              </label>
              <select id="staff-role" name="role" required className="field-input" defaultValue="engineer">
                <option value="engineer">Engineer / Supervisor</option>
                <option value="timekeeper">Timekeeper</option>
                <option value="owner">Owner</option>
              </select>
            </div>
            <div>
              <label htmlFor="staff-password" className="field-label">
                Initial password
              </label>
              <input
                id="staff-password"
                name="password"
                type="password"
                minLength={10}
                required
                autoComplete="new-password"
                className="field-input"
              />
              <span className="field-help">At least 10 characters. Share it with them in person, then ask them to reset it.</span>
            </div>
          </ActionForm>
        </section>
      </div>
    </div>
  );
}
