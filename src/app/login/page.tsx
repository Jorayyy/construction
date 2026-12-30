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
    <main className="flex min-h-dvh items-center justify-center bg-paper px-5 py-10">
      <div className="w-full max-w-[26rem]">
        <header className="mb-6 flex items-center justify-center gap-3">
          <Image
            src="/873e47cd-f21f-4a6d-b63d-39d658bd140a.jpg"
            alt=""
            width={44}
            height={44}
            priority
            unoptimized
            className="rounded-lg"
          />
          <p className="font-display text-base font-semibold leading-tight text-danger">
            Cebu Megastress
            <span className="block text-xs font-normal">Post-Tensioning, Inc.</span>
          </p>
        </header>

        <section aria-labelledby="sign-in-heading" className="panel p-6 sm:p-7">
          <h1 id="sign-in-heading" className="font-display text-2xl font-semibold tracking-tight">
            Staff sign in
          </h1>
          <p className="mt-1 mb-5 text-sm text-ink-soft">Use your work email and password.</p>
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

        <p className="mt-5 text-center text-xs text-ink-soft">Every staff sign-in is recorded in the ledger.</p>
      </div>
    </main>
  );
}
