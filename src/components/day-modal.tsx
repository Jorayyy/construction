"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useRouter } from "next/navigation";

export function DayModal({
  title,
  subtitle,
  closeHref,
  children,
}: {
  title: string;
  subtitle: string;
  closeHref: string;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const router = useRouter();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="day-modal-heading"
      className="m-auto w-[min(56rem,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-ink/50"
      onClose={() => router.replace(closeHref, { scroll: false })}
      onClick={(event) => {
        if (event.target === dialogRef.current) dialogRef.current?.close();
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div>
          <h2 id="day-modal-heading" className="font-display text-xl font-semibold">
            {title}
          </h2>
          <p className="mt-1 text-sm text-ink-soft">{subtitle}</p>
        </div>
        <button type="button" className="btn px-3" onClick={() => dialogRef.current?.close()}>
          Close
        </button>
      </div>
      <div className="px-5 py-4">{children}</div>
    </dialog>
  );
}
