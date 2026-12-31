"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type NavItem = { href: string; label: string; short?: string; group?: string };

export function NavLinks({
  items,
  bottomItems = items,
  variant = "sidebar",
}: {
  items: NavItem[];
  bottomItems?: NavItem[];
  variant?: "sidebar" | "bottom";
}) {
  const pathname = usePathname();

  if (variant === "bottom") {
    return (
      <ul className="flex h-full overflow-x-auto">
        {bottomItems.map((item) => {
          const active = item.href === "/app" ? pathname === "/app" : pathname.startsWith(item.href);
          return (
            <li key={item.href} className="min-w-11 flex-1">
              <Link
                href={item.href}
                aria-label={item.label}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-14 items-center justify-center border-t-2 px-1 text-center text-xs font-semibold leading-tight transition-colors duration-150 ${
                  active
                    ? "border-accent-dark bg-paper text-ink"
                    : "border-transparent text-ink-soft hover:bg-paper/60 hover:text-ink"
                }`}
              >
                {item.short ?? item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    );
  }

  const groups = [...new Set(items.map((item) => item.group ?? "Menu"))];

  return (
    <div className="flex flex-col gap-6">
      {groups.map((group) => (
        <div key={group}>
          <p className="px-3 pb-2 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-soft">
            {group}
          </p>
          <ul className="flex flex-col gap-0.5">
            {items
              .filter((item) => (item.group ?? "Menu") === group)
              .map((item) => {
                const active = item.href === "/app" ? pathname === "/app" : pathname.startsWith(item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={`flex min-h-11 items-center rounded-[4px] px-3 text-sm transition-colors duration-150 ${
                        active ? "bg-ink font-semibold text-accent" : "text-ink-soft hover:bg-paper hover:text-ink"
                      }`}
                    >
                      {item.label}
                    </Link>
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
    </div>
  );
}
