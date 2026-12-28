"use client";

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-[60vh] w-full max-w-md flex-col items-start gap-4 px-6 py-16">
      <h1 className="font-display text-3xl font-semibold">This screen failed to load</h1>
      <p className="text-ink-soft">
        Nothing was changed. Try again, or sign in again if the problem repeats.
      </p>
      <button type="button" onClick={reset} className="btn btn-primary">
        Try again
      </button>
    </main>
  );
}
