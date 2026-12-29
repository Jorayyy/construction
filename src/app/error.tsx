"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("Screen failed to load:", error);
  }, [error]);

  const text = `${error.name} ${error.message}`.toLowerCase();
  const staleDeploy =
    text.includes("chunk") || text.includes("dynamically imported module") || text.includes("importing a module script failed");
  const isDev = process.env.NODE_ENV !== "production";

  return (
    <main className="mx-auto flex min-h-[60vh] w-full max-w-md flex-col items-start gap-4 px-6 py-16">
      <h1 className="font-display text-3xl font-semibold">
        {staleDeploy ? "A new version of the app is available" : "This screen failed to load"}
      </h1>
      <p className="text-ink-soft">
        {staleDeploy
          ? "This page was opened before an update was deployed. Reload to load the latest version."
          : "Nothing was changed. Try again. If it keeps happening, send us the error reference below."}
      </p>
      {!staleDeploy && (isDev || error.digest) ? (
        <p className="w-full break-words border border-line bg-surface px-3 py-2 font-mono text-xs text-ink-soft">
          {isDev ? error.message : `Error reference: ${error.digest}`}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-3">
        {staleDeploy ? (
          <button type="button" onClick={() => window.location.reload()} className="btn btn-primary">
            Reload page
          </button>
        ) : (
          <button type="button" onClick={reset} className="btn btn-primary">
            Try again
          </button>
        )}
        {!staleDeploy ? (
          <button type="button" onClick={() => window.location.reload()} className="btn">
            Reload page
          </button>
        ) : null}
        <Link href="/" className="btn">
          Go to home
        </Link>
      </div>
      <p className="text-sm text-ink-soft">If it still fails after reloading, sign in again.</p>
    </main>
  );
}
