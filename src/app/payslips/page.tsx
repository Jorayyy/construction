import type { Metadata } from "next";
import Link from "next/link";
import { PayslipLookup } from "@/components/payslip-lookup";
import { PwaRegister } from "@/components/pwa-register";

export const metadata: Metadata = {
  title: "My attendance and payslips",
  robots: { index: false, follow: false },
};
export const instant = false;

export default function PayslipsPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="bg-ink text-white">
        <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-4 px-4 py-3">
          <p className="font-display text-sm font-bold uppercase leading-tight tracking-wide sm:text-base">
            Cebu Megastress Post-Tensioning, Inc.
          </p>
          <Link href="/login" className="text-sm text-[#c9d3d8] underline">
            Staff sign in
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-6">
        <header>
          <h1 className="font-display text-3xl font-semibold">My attendance and payslips</h1>
          <p className="mt-1 text-sm text-ink-soft">
            Enter your full name and 6-digit PIN to view your daily attendance and payslips.
          </p>
        </header>
        <PayslipLookup />
      </main>
      <PwaRegister />
    </div>
  );
}
