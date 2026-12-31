"use client";

import { useState } from "react";

export function NewPinField() {
  const [shown, setShown] = useState(false);

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="new-pin" className="field-label">
        New 6-digit PIN
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id="new-pin"
          name="pin"
          type={shown ? "text" : "password"}
          inputMode="numeric"
          pattern="\d{6}"
          maxLength={6}
          required
          className="field-input min-w-0 flex-1 font-mono"
          placeholder="••••••"
          autoComplete="off"
        />
        <button
          type="button"
          className="btn px-3"
          aria-pressed={shown}
          onClick={() => setShown((value) => !value)}
        >
          {shown ? "Hide PIN" : "Show PIN"}
        </button>
      </div>
    </div>
  );
}
