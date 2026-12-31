"use client";

import { useId, useRef, type ReactNode } from "react";

export function Modal({
  triggerLabel,
  title,
  description,
  triggerClassName = "btn btn-primary",
  children,
}: {
  triggerLabel: string;
  title: string;
  description?: string;
  triggerClassName?: string;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  return (
    <>
      <button type="button" className={triggerClassName} onClick={() => dialogRef.current?.showModal()}>
        {triggerLabel}
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        className="m-auto w-[min(32rem,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-ink/50"
        onClick={(event) => {
          if (event.target === dialogRef.current) dialogRef.current?.close();
        }}
      >
        <div className="border-b border-line px-5 py-4">
          <div className="flex items-start justify-between gap-4">
            <h2 id={titleId} className="font-display text-xl font-semibold">
              {title}
            </h2>
            <button
              type="button"
              className="btn px-3"
              aria-label="Close"
              onClick={() => dialogRef.current?.close()}
            >
              Close
            </button>
          </div>
          {description ? <p className="mt-1 text-sm text-ink-soft">{description}</p> : null}
        </div>
        <div className="px-5 py-4">{children}</div>
      </dialog>
    </>
  );
}
