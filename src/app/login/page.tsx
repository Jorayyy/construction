import type { Metadata } from "next";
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
    <main className="flex min-h-dvh flex-col bg-paper">
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-5 sm:px-8">
        <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line py-5">
          <p className="font-display text-[15px] font-semibold leading-tight text-ink">
            Cebu Megastress <span className="font-normal text-ink-soft">Post-Tensioning, Inc.</span>
          </p>
          <p className="text-sm text-ink-soft">Site office</p>
        </header>

        <div className="grid flex-1 items-center gap-8 py-10 sm:py-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:gap-16">
          <section>
            <p className="text-sm font-medium text-ink-soft">Staff access</p>
            <h1 className="mt-2 max-w-xl font-display text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl">
              Sign in to the site office
            </h1>
            <p className="mt-4 max-w-md text-[15px] leading-relaxed text-ink-soft">
              Attendance, wages, and site records for the Cebu Megastress crew. Every staff change is written to a
              tamper-evident ledger.
            </p>
          </section>

          <section
            aria-labelledby="sign-in-heading"
            className="panel w-full p-5 sm:p-7 lg:justify-self-end"
          >
            <h2 id="sign-in-heading" className="font-display text-2xl font-semibold tracking-tight">
              Staff sign in
            </h2>
            <p className="mt-1 mb-5 text-sm text-ink-soft">
              For owners, engineers, supervisors, and timekeepers.
            </p>
            <StaffLoginForm />
            <p className="mt-5 border-t border-line pt-4 text-sm text-ink-soft">
              Crew member?{" "}
              <Link
                href="/payslips"
                className="font-semibold text-accent-dark underline decoration-1 underline-offset-2 hover:no-underline"
              >
                Open your payslips with your name and PIN
              </Link>
            </p>
          </section>
        </div>

        <footer className="grid gap-4 border-t border-line py-5 text-sm sm:grid-cols-2 sm:gap-8">
          <div>
            <p className="font-semibold">Staff and office</p>
            <p className="mt-0.5 text-ink-soft">Email and password for owners, engineers, and timekeepers.</p>
          </div>
          <div>
            <p className="font-semibold">Crew and kiosk</p>
            <p className="mt-0.5 text-ink-soft">
              Name and 6-digit PIN for payslips; mobile number and PIN on the site kiosk tablet.
            </p>
          </div>
        </footer>
      </div>
    </main>
  );
}
