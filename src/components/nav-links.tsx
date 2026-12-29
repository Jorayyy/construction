"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type NavItem = { href: string; label: string; short?: string };

export function NavLinks({ items, variant = "top" }: { items: NavItem[]; variant?: "top" | "bottom" }) {
  const pathname = usePathname();
  return (
    <ul
      className={variant === "top" ? "flex items-center gap-1" : "grid h-full"}
      style={variant === "bottom" ? { gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` } : undefined}
    >
      {items.map((item) => {
        const active = item.href === "/app" ? pathname === "/app" : pathname.startsWith(item.href);
        if (variant === "top") {
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`inline-flex min-h-11 items-center border-b-2 px-3 text-[15px] font-semibold ${
                  active
                    ? "border-accent text-white"
                    : "border-transparent text-[#c9d3d8] hover:border-line-strong hover:text-white"
                }`}
              >
                {item.label}
              </Link>
            </li>
          );
        }
        return (
          <li key={item.href} className="min-w-0">
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-14 items-center justify-center border-t-2 px-1 text-center text-xs font-semibold leading-tight ${
                active
                  ? "border-accent-dark bg-paper text-ink"
                  : "border-transparent text-ink-soft hover:text-ink"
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
