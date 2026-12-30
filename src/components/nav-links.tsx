"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type NavItem = { href: string; label: string; short?: string };

export function NavLinks({ items, variant = "sidebar" }: { items: NavItem[]; variant?: "sidebar" | "bottom" }) {
  const pathname = usePathname();

  if (variant === "bottom") {
    return (
      <ul className="grid h-full" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        {items.map((item) => {
          const active = item.href === "/app" ? pathname === "/app" : pathname.startsWith(item.href);
          return (
            <li key={item.href} className="min-w-0">
              <Link
                href={item.href}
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

  return (
    <ul className="flex flex-col gap-0.5">
      {items.map((item) => {
        const active = item.href === "/app" ? pathname === "/app" : pathname.startsWith(item.href);
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-11 items-center gap-2 rounded-md px-3 text-sm transition-colors duration-150 ${
                active ? "bg-paper font-semibold text-ink" : "text-ink-soft hover:bg-paper/60 hover:text-ink"
              }`}
            >
              {item.label}
              {active ? <span aria-hidden="true" className="ml-auto size-1.5 rounded-full bg-accent-dark" /> : null}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
