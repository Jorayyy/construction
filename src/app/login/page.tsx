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
    <main className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <section className="flex flex-col justify-between gap-10 bg-ink px-6 py-8 text-white sm:px-10 lg:px-12 lg:py-12">
        <div>
          <p className="font-mono text-xs tracking-[0.08em] text-[#aebbc2]">
            CEBU MEGASTRESS POST-TENSIONING, INC. / ACCESS SHEET
          </p>
          <h1 className="mt-4 max-w-md font-display text-4xl font-semibold leading-tight sm:text-5xl">
            Payroll and site records for the construction crew.
          </h1>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-[#c9d3d8]">
            One office for attendance, wages, materials, equipment, and progress. Every change is written to a
            tamper-evident ledger.
          </p>
        </div>
        <dl className="max-w-md border-t border-[#3a4b57] pt-5 text-sm">
          <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
            <dt className="font-mono text-xs text-[#aebbc2]">STAFF</dt>
            <dd className="text-[#e4eaed]">Email and password. Owner, engineer, timekeeper.</dd>
            <dt className="font-mono text-xs text-[#aebbc2]">WORKERS</dt>
            <dd className="text-[#e4eaed]">
              Name and 6-digit PIN on the payslip page. Mobile number and PIN at the site kiosk.
            </dd>
          </div>
        </dl>
      </section>

      <section className="flex items-start justify-center px-6 py-10 sm:px-10 lg:items-center lg:py-12">
        <div className="w-full max-w-md">
          <div className="panel p-5 sm:p-6">
            <h2 className="font-display text-2xl font-semibold">Staff sign in</h2>
            <p className="mt-1 mb-5 text-sm text-ink-soft">
              For owners, engineers, supervisors, and timekeepers.
            </p>
            <StaffLoginForm />
          </div>
          <p className="mt-4 text-sm text-ink-soft">
            Worker?{" "}
            <Link href="/payslips" className="font-semibold text-accent-dark underline">
              View your payslips with your name and PIN
            </Link>
            .
          </p>
        </div>
      </section>
    </main>
  );
}
