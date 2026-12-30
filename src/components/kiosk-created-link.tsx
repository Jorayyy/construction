"use client";

import { startTransition, useEffect, useState } from "react";
import { CopyButton } from "@/components/copy-button";

export function KioskCreatedLink({ projectId }: { projectId: string }) {
  const key = `kiosk-link:${projectId}`;
  const [link, setLink] = useState<string | null>(null);

  useEffect(() => {
    const stored = window.sessionStorage.getItem(key);
    if (stored) startTransition(() => setLink(stored));
  }, [key]);

  if (!link) return null;

  return (
    <div className="border-t border-line bg-paper px-4 py-3">
      <p className="text-xs font-semibold">New kiosk link — shown only once, not saved on the server</p>
      <p className="mt-1 break-all font-mono text-xs">{link}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <CopyButton value={link} />
        <button
          type="button"
          className="btn px-3"
          onClick={() => {
            window.sessionStorage.removeItem(key);
            setLink(null);
          }}
        >
          Dismiss
        </button>
      </div>
    </div>
  );
}
