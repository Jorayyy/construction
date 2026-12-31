import Link from "next/link";
import { INVENTORY_HUB_HREF } from "@/lib/inventory";

export function InventoryMaintenanceMark({ className = "size-9" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
    >
      <rect x="5" y="12" width="22" height="14" />
      <path d="M11 12V8h10v4M5 18h22M14 18v3h4v-3" />
    </svg>
  );
}

// TODO: replace this placeholder when the inventory data model is defined.
export function InventoryPlaceholder({ title }: { title: string }) {
  return (
    <div className="flex flex-col gap-6">
      <header>
        <Link
          href={INVENTORY_HUB_HREF}
          className="inline-flex min-h-11 items-center text-sm font-semibold text-accent-dark underline underline-offset-2"
        >
          Inventory
        </Link>
        <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight">{title}</h1>
      </header>

      <section
        aria-label={`${title} status`}
        className="flex min-h-80 flex-col items-center justify-center rounded-[4px] border border-line bg-surface px-4 py-12 text-center"
      >
        <span className="flex size-16 items-center justify-center rounded-[4px] border border-line bg-paper text-ink">
          <InventoryMaintenanceMark />
        </span>
        <p className="mt-5 font-display text-2xl font-semibold">In progress</p>
      </section>
    </div>
  );
}
