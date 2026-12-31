import type { Metadata } from "next";
import Image from "next/image";
import { NavLinks, type NavItem } from "@/components/nav-links";
import { logoutAction } from "@/lib/actions/auth";
import { requirePageUser } from "@/lib/auth/session";
import { INVENTORY_HUB_HREF, INVENTORY_SECTIONS } from "@/lib/inventory";
import { can } from "@/lib/rbac";
import { ROLE_LABELS } from "@/lib/validation";

export const instant = false;
export const metadata: Metadata = {
  title: { default: "Overview", template: "%s | CEBU MEGASTRESS POST-TENSIONING, INC." },
};

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageUser("dashboard.read");
  const dailyItems: NavItem[] = [
    { href: "/app", label: "Overview", short: "Home", group: "Daily" },
    ...(can(user.role, "workers.read") ? [{ href: "/app/workers", label: "Crew", short: "Crew", group: "Daily" }] : []),
    ...(can(user.role, "projects.read") ? [{ href: "/app/projects", label: "Projects", short: "Sites", group: "Daily" }] : []),
    ...(can(user.role, "attendance.read") ? [{ href: "/app/schedule", label: "Schedule", short: "Sched", group: "Daily" }] : []),
    ...(can(user.role, "attendance.read") ? [{ href: "/app/attendance", label: "Attendance", short: "Time", group: "Daily" }] : []),
    ...(can(user.role, "devices.manage") ? [{ href: "/app/kiosks", label: "Kiosks", short: "Kiosk", group: "Daily" }] : []),
  ];
  const inventoryItems: NavItem[] = INVENTORY_SECTIONS.map((section) => ({
    href: section.href,
    label: section.label,
    group: "Inventory",
  }));
  const moneyAndRecordsItems: NavItem[] = [
    ...(can(user.role, "payroll.read") ? [{ href: "/app/payroll", label: "Payroll", short: "Pay", group: "Money" }] : []),
    ...(can(user.role, "audit.read") ? [{ href: "/app/ledger", label: "Ledger", group: "Records" }] : []),
    ...(can(user.role, "users.manage") ? [{ href: "/app/access", label: "Access", group: "Records" }] : []),
  ];
  const items: NavItem[] = [...dailyItems, ...inventoryItems, ...moneyAndRecordsItems];
  const bottomItems: NavItem[] = [
    ...dailyItems,
    { href: INVENTORY_HUB_HREF, label: "Inventory", short: "Inv", group: "Inventory" },
    ...moneyAndRecordsItems,
  ];

  return (
    <div className="min-h-dvh md:flex print:block">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-line bg-surface md:flex print:hidden">
        <div className="flex items-center gap-3 border-b border-line px-4 py-4">
          <Image
            src="/873e47cd-f21f-4a6d-b63d-39d658bd140a.jpg"
            alt=""
            width={44}
            height={44}
            priority
            unoptimized
            className="shrink-0 rounded-lg"
          />
          <p className="font-display text-[14px] font-semibold leading-tight text-ink">
            <span className="block">Cebu Megastress</span>
            <span className="block text-ink-soft">Post-Tensioning, Inc.</span>
          </p>
        </div>

        <nav aria-label="Primary" className="flex-1 overflow-y-auto px-3 py-5">
          <NavLinks items={items} variant="sidebar" />
        </nav>

        <div className="border-t border-line p-4">
          <div className="rounded-[4px] border border-line bg-paper/70 p-3">
            <div className="mb-3 min-w-0">
              <p className="truncate text-sm font-semibold">{user.fullName}</p>
              <p className="font-mono text-[11px] text-ink-soft">{ROLE_LABELS[user.role]}</p>
            </div>
            <form action={logoutAction}>
              <button type="submit" className="btn w-full">
                Sign out
              </button>
            </form>
          </div>
        </div>
      </aside>

      <div className="flex min-h-dvh flex-1 flex-col md:pl-60 print:pl-0">
        <header className="bg-ink text-white md:hidden print:hidden">
          <div className="flex items-center gap-3 px-4 py-3">
            <p className="min-w-0 flex-1 font-display text-[13px] font-semibold leading-tight sm:text-base">
              <span className="block">Cebu Megastress</span>
              <span className="block text-white/70">Post-Tensioning, Inc.</span>
            </p>
            <div className="hidden text-right leading-tight sm:block">
              <p className="max-w-40 truncate text-sm font-semibold">{user.fullName}</p>
              <p className="font-mono text-[11px] text-[#aebbc2]">{ROLE_LABELS[user.role]}</p>
            </div>
            <form action={logoutAction}>
              <button
                type="submit"
                className="btn border-[#3a4b57] bg-transparent px-3 text-white hover:border-[#3a4b57] hover:bg-[#1f3444]"
              >
                Sign out
              </button>
            </form>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-28 md:px-8 md:py-8 md:pb-10 print:max-w-none print:p-0">
          {children}
        </main>
      </div>

      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden print:hidden"
      >
        <NavLinks items={items} bottomItems={bottomItems} variant="bottom" />
      </nav>
    </div>
  );
}
