"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { useRouter } from "next/navigation";

export function GroupModal({
  triggerLabel,
  title,
  description,
  autoOpen = false,
  closeHref,
  children,
}: {
  triggerLabel: string;
  title: string;
  description: string;
  autoOpen?: boolean;
  closeHref?: string;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const titleId = useId();

  useEffect(() => {
    if (autoOpen && !dialogRef.current?.open) dialogRef.current?.showModal();
  }, [autoOpen]);

  return (
    <>
      <button type="button" className="btn" onClick={() => dialogRef.current?.showModal()}>
        {triggerLabel}
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        className="m-auto w-[min(64rem,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-ink/50"
        onClose={() => {
          if (closeHref) router.replace(closeHref, { scroll: false });
        }}
        onClick={(event) => {
          if (event.target === dialogRef.current) dialogRef.current?.close();
        }}
      >
        <div className="border-b border-line px-5 py-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id={titleId} className="font-display text-xl font-semibold tracking-tight">
                {title}
              </h2>
              <p className="mt-1 max-w-2xl text-sm text-ink-soft">{description}</p>
            </div>
            <button type="button" className="btn px-3" onClick={() => dialogRef.current?.close()}>
              Close
            </button>
          </div>
        </div>
        <div className="px-5 py-4">{children}</div>
      </dialog>
    </>
  );
}
