"use client";

import Image from "next/image";
import { startTransition, useEffect, useRef, useState, type FormEvent } from "react";
import { punchKindLabel } from "@/lib/attendance";
import { PwaRegister } from "@/components/pwa-register";
import { captureSelfie, getPosition, newClientId, sendPunch } from "@/lib/punch-client";

const TOKEN_KEY = "site_kiosk_token";

function normalizePhoneInput(raw: string): string {
  let digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("63")) digits = `0${digits.slice(2)}`;
  else if (digits.length === 10 && digits.startsWith("9")) digits = `0${digits}`;
  return digits;
}

function extractToken(raw: string): string {
  const trimmed = raw.trim();
  try {
    const url = new URL(trimmed);
    const d = url.searchParams.get("d");
    if (d) return d.trim();
  } catch {
    // not a URL; treat as raw token
  }
  return trimmed;
}

type PunchResult = {
  kind: "clock_in" | "clock_out";
  at: string;
  workerName: string;
  projectName: string;
};

export function KioskClient() {
  const [token, setToken] = useState<string | null>(null);
  const [tokenInput, setTokenInput] = useState("");
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [selfie, setSelfie] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PunchResult | null>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Kiosk | CEBU MEGASTRESS POST-TENSIONING, INC.";
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get("d");
    const stored = window.localStorage.getItem(TOKEN_KEY);
    if (fromUrl && fromUrl.trim().length >= 20) {
      window.localStorage.setItem(TOKEN_KEY, fromUrl.trim());
      window.history.replaceState({}, "", "/kiosk");
      startTransition(() => setToken(fromUrl.trim()));
    } else if (stored && stored.length >= 20) {
      startTransition(() => setToken(stored));
    }
  }, []);

  function saveToken(event: FormEvent) {
    event.preventDefault();
    const next = extractToken(tokenInput);
    if (next.length < 20) {
      setError("Paste the full kiosk link from the Kiosks page, or its token.");
      return;
    }
    window.localStorage.setItem(TOKEN_KEY, next);
    setToken(next);
    setError(null);
    setTokenInput("");
  }

  function unpair() {
    window.localStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setResult(null);
    setError(null);
  }

  async function handleSelfie(file: File | null) {
    setFileError(null);
    setSelfie(null);
    if (!file) return;
    try {
      setSelfie(await captureSelfie(file));
    } catch (err) {
      setFileError(err instanceof Error ? err.message : "Could not process that photo.");
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setResult(null);
    if (!token) return;

    const normalized = normalizePhoneInput(phone);
    if (!/^09\d{9}$/.test(normalized)) {
      setError("Enter your 11-digit mobile number like 09171234567.");
      return;
    }
    if (!/^\d{6}$/.test(pin)) {
      setError("PIN must be exactly 6 digits.");
      return;
    }
    if (!selfie) {
      setError("Take a selfie first. It is matched with your punch record.");
      return;
    }

    setBusy(true);
    try {
      const position = await getPosition();
      const response = await sendPunch({
        clientId: newClientId(),
        token,
        phone: normalized,
        pin,
        selfie,
        latitude: position.latitude,
        longitude: position.longitude,
        accuracyM: position.accuracyM,
        punchedAt: new Date().toISOString(),
      });
      if (response.network) {
        setError("No connection. The kiosk needs internet to record a punch — ask the timekeeper to log a manual punch for now.");
        return;
      }
      if (!response.data.ok) {
        setError(response.data.error);
        return;
      }
      setResult({
        kind: response.data.punch?.kind ?? "clock_in",
        at: response.data.punch?.punchedAt ?? new Date().toISOString(),
        workerName: response.data.workerName ?? "",
        projectName: response.data.projectName ?? "",
      });
      setPhone("");
      setPin("");
      setSelfie(null);
      if (fileRef.current) fileRef.current.value = "";
      phoneRef.current?.focus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not punch. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <PwaRegister />
      <header className="bg-ink text-white">
        <div className="mx-auto flex w-full max-w-md items-center justify-between gap-3 px-4 py-2">
          <p className="font-display text-base font-bold uppercase leading-tight tracking-wide">
            <span className="block">Cebu Megastress</span>
            <span className="block">Post-Tensioning, Inc.</span>
          </p>
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#aebbc2]">Site kiosk</p>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-4 py-5">
        {!token ? (
          <form onSubmit={saveToken} className="panel flex flex-col gap-3 p-5">
            <h1 className="font-display text-2xl font-semibold">Register this kiosk</h1>
            <p className="text-sm text-ink-soft">
              An owner or engineer creates a kiosk link on the Kiosks page, then assigns it to a project each day. Paste
              that link here once; this tablet remembers it.
            </p>
            <label htmlFor="kiosk-token" className="field-label">
              Kiosk link or token
            </label>
            <input
              id="kiosk-token"
              name="token"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              className="field-input font-mono"
              placeholder="https://…/kiosk?d=…"
              autoComplete="off"
              required
            />
            {error ? (
              <p role="alert" className="form-error">
                {error}
              </p>
            ) : null}
            <button type="submit" className="btn btn-primary">
              Register kiosk
            </button>
          </form>
        ) : (
          <>
            <form onSubmit={handleSubmit} className="panel flex flex-col gap-4 p-5">
              <div>
                <h1 className="font-display text-2xl font-semibold">Punch in or out</h1>
                <p className="mt-1 text-sm text-ink-soft">
                  Your photo, mobile number, and on-site GPS location are recorded with the punch.
                </p>
              </div>

              <div>
                <label htmlFor="kiosk-phone" className="field-label">
                  Mobile number
                </label>
                <input
                  ref={phoneRef}
                  id="kiosk-phone"
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="off"
                  placeholder="09171234567"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="field-input font-mono text-lg"
                  required
                />
              </div>

              <div>
                <label htmlFor="kiosk-pin" className="field-label">
                  6-digit PIN
                </label>
                <input
                  id="kiosk-pin"
                  name="pin"
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={6}
                  pattern="\d{6}"
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  className="field-input font-mono text-lg tracking-[0.4em]"
                  required
                />
              </div>

              <div>
                <label htmlFor="kiosk-selfie" className="field-label">
                  Selfie
                </label>
                <input
                  ref={fileRef}
                  id="kiosk-selfie"
                  name="selfie"
                  type="file"
                  accept="image/*"
                  capture="user"
                  onChange={(e) => void handleSelfie(e.target.files?.[0] ?? null)}
                  className="field-input"
                  required
                />
                <span className="field-help">Opens the front camera on supported phones and tablets.</span>
                {fileError ? (
                  <p role="alert" className="form-error mt-2">
                    {fileError}
                  </p>
                ) : null}
                {selfie ? (
                  <Image
                    src={selfie}
                    alt="Selfie preview"
                    width={120}
                    height={120}
                    unoptimized
                    className="mt-2 h-28 w-28 border border-line object-cover"
                  />
                ) : null}
              </div>

              {error ? (
                <p role="alert" className="form-error">
                  {error}
                </p>
              ) : null}

              <button type="submit" className="btn btn-primary min-h-14 text-lg" disabled={busy}>
                {busy ? "Recording punch..." : "Take selfie & punch"}
              </button>
            </form>

            {result ? (
              <section className="panel border-ok p-5" aria-live="polite">
                <p className="font-mono text-xs uppercase tracking-[0.12em] text-ok">
                  {punchKindLabel(result.kind)}
                </p>
                <p className="mt-1 font-display text-3xl font-semibold">{result.workerName || "Crew member"}</p>
                <p className="mt-1 font-mono text-sm text-ink-soft">{result.projectName}</p>
                <p className="mt-2 font-mono text-sm">
                  {new Intl.DateTimeFormat("en-PH", {
                    dateStyle: "medium",
                    timeStyle: "short",
                    timeZone: "Asia/Manila",
                  }).format(new Date(result.at))}
                </p>
              </section>
            ) : null}

            <button type="button" onClick={unpair} className="btn self-start text-sm">
              Forget this kiosk link
            </button>
          </>
        )}
      </main>
    </div>
  );
}
