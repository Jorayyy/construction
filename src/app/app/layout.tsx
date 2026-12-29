import type { Metadata } from "next";
import { NavLinks, type NavItem } from "@/components/nav-links";
import { logoutAction } from "@/lib/actions/auth";
import { requirePageUser } from "@/lib/auth/session";
import { can } from "@/lib/rbac";
import { ROLE_LABELS } from "@/lib/validation";

export const instant = false;
export const metadata: Metadata = {
  title: { default: "Overview", template: "%s | CEBU MEGASTRESS POST-TENSIONING, INC." },
};

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageUser("dashboard.read");
  const items: NavItem[] = [
    { href: "/app", label: "Overview", short: "Home" },
    ...(can(user.role, "workers.read") ? [{ href: "/app/workers", label: "Workers", short: "Roster" }] : []),
    ...(can(user.role, "projects.read") ? [{ href: "/app/projects", label: "Projects", short: "Sites" }] : []),
    ...(can(user.role, "attendance.read") ? [{ href: "/app/attendance", label: "Attendance", short: "Time" }] : []),
    ...(can(user.role, "payroll.read") ? [{ href: "/app/payroll", label: "Payroll", short: "Pay" }] : []),
    ...(can(user.role, "audit.read") ? [{ href: "/app/ledger", label: "Ledger" }] : []),
    ...(can(user.role, "users.manage") ? [{ href: "/app/access", label: "Access" }] : []),
  ];

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="bg-ink text-white print:hidden">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 px-4">
          <p className="py-2 font-display text-base font-bold uppercase leading-tight tracking-wide sm:text-lg">
            <span className="block">Cebu Megastress</span>
            <span className="block">Post-Tensioning, Inc.</span>
          </p>
          <div className="hidden md:block">
            <NavLinks items={items} variant="top" />
          </div>
          <div className="ml-auto flex items-center gap-3 py-2">
            <div className="text-right leading-tight">
              <p className="text-sm font-semibold">{user.fullName}</p>
              <p className="font-mono text-[11px] text-[#aebbc2]">{ROLE_LABELS[user.role]}</p>
            </div>
            <form action={logoutAction}>
              <button
                type="submit"
                className="btn border-[#3a4b57] bg-transparent px-3 text-white hover:bg-[#1f3444]"
              >
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-28 md:pb-10 print:max-w-none print:p-0">{children}</main>

      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden print:hidden"
      >
        <NavLinks items={items} variant="bottom" />
      </nav>
    </div>
  );
}
