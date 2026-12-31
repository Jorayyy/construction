import type { Metadata } from "next";
import Link from "next/link";
import { InventoryMaintenanceMark } from "@/components/inventory-placeholder";
import { requirePageUser } from "@/lib/auth/session";
import { INVENTORY_SECTIONS } from "@/lib/inventory";

export const metadata: Metadata = { title: "Inventory" };
export const instant = false;

export default async function InventoryPage() {
  await requirePageUser("dashboard.read");

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="font-display text-3xl font-semibold tracking-tight">Inventory</h1>
      </header>

      <ul className="grid gap-3 sm:grid-cols-3">
        {INVENTORY_SECTIONS.map((section) => (
          <li key={section.href}>
            <Link
              href={section.href}
              className="flex min-h-36 flex-col justify-between rounded-[4px] border border-line bg-surface p-4 transition-colors duration-150 hover:border-line-strong focus-visible:outline-offset-[-2px]"
            >
              <span className="font-display text-xl font-semibold tracking-tight">{section.label}</span>
              <span className="mt-6 flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-soft">
                <InventoryMaintenanceMark className="size-4" />
                In progress
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
