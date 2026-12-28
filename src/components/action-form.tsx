"use client";

import { useActionState, useEffect, useRef } from "react";
import type { ReactNode } from "react";
import type { ActionResult } from "@/lib/action";

type Props = {
  action: (prev: ActionResult | null, formData: FormData) => Promise<ActionResult>;
  children: ReactNode;
  submitLabel: string;
  pendingLabel?: string;
  className?: string;
  confirmText?: string;
  submitClassName?: string;
  footer?: ReactNode;
};

export function ActionForm({
  action,
  children,
  submitLabel,
  pendingLabel = "Saving...",
  className,
  confirmText,
  submitClassName = "btn btn-primary",
  footer,
}: Props) {
  const [state, formAction, pending] = useActionState(action, null);
  const formRef = useRef<HTMLFormElement>(null);
  const lastValues = useRef<Record<string, string> | null>(null);

  useEffect(() => {
    if (!state || state.ok || !lastValues.current || !formRef.current) return;
    const form = formRef.current;
    for (const [name, value] of Object.entries(lastValues.current)) {
      const element = form.elements.namedItem(name);
      if (
        element instanceof HTMLInputElement &&
        element.type !== "password" &&
        element.type !== "hidden" &&
        element.type !== "file"
      ) {
        element.value = value;
      } else if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) {
        element.value = value;
      }
    }
  }, [state]);

  return (
    <form
      ref={formRef}
      action={formAction}
      className={className}
      onSubmit={(event) => {
        if (confirmText && !window.confirm(confirmText)) {
          event.preventDefault();
          return;
        }
        const data = new FormData(event.currentTarget);
        const values: Record<string, string> = {};
        for (const [key, value] of data.entries()) {
          if (typeof value === "string") values[key] = value;
        }
        lastValues.current = values;
      }}
    >
      {children}
      {state && !state.ok ? (
        <p role="alert" className="form-error">
          {state.error}
        </p>
      ) : null}
      {state && state.ok && state.message ? (
        <p role="status" className="form-success">
          {state.message}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={submitClassName} disabled={pending}>
          {pending ? pendingLabel : submitLabel}
        </button>
        {footer}
      </div>
    </form>
  );
}
