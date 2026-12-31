import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser, homeFor } from "@/lib/auth/session";
import { StaffLoginForm } from "./login-forms";

export const metadata: Metadata = { title: "Sign in" };
export const instant = false;

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect(homeFor(user.role));

  return (
    <main className="flex min-h-dvh items-center justify-center bg-paper px-4 py-10">
      <div className="w-full max-w-[27rem]">
        <header className="flex items-center gap-3 border-b border-line pb-4">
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
        </header>

        <section
          aria-labelledby="sign-in-heading"
          className="mt-5 overflow-hidden rounded-[4px] border border-line bg-surface"
        >
          <div className="border-b border-line px-5 py-5">
            <h1 id="sign-in-heading" className="font-display text-2xl font-semibold tracking-tight">
              Staff sign in
            </h1>
            <p className="mt-1 text-sm text-ink-soft">Use your work email and password.</p>
          </div>
          <div className="p-5">
            <StaffLoginForm />
          </div>
          <p className="border-t border-line bg-paper/70 px-5 py-3 text-xs text-ink-soft">
            Every staff sign-in is recorded in the ledger.
          </p>
        </section>

        <div className="mt-4 rounded-[4px] border border-line bg-surface p-4">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-soft">
            Crew attendance and payslips
          </p>
          <Link
            href="/payslips"
            className="mt-1 inline-flex text-sm font-semibold text-ink underline decoration-accent-dark decoration-2 underline-offset-4 hover:decoration-ink"
          >
            Open your attendance and payslips with your name and PIN
          </Link>
        </div>
      </div>
    </main>
  );
}
