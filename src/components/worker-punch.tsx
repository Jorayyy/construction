"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { punchKindLabel } from "@/lib/attendance";
import { formatTime } from "@/lib/format";
import { captureSelfie, enqueuePunch, getPosition, newClientId, readQueue, removeQueuedPunch, sendPunch } from "@/lib/punch-client";

type ProjectOption = { id: string; code: string; name: string };

export function WorkerPunch({ projects }: { projects: ProjectOption[] }) {
  const router = useRouter();
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [selfie, setSelfie] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const flushing = useRef(false);

  const resetSelfie = () => {
    setSelfie(null);
    if (fileRef.current) fileRef.current.value = "";
  };

  async function handleSelfie(file: File | null) {
    setError(null);
    setSelfie(null);
    if (!file) return;
    try {
      setSelfie(await captureSelfie(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not process that photo.");
    }
  }

  const flush = useCallback(async () => {
    if (flushing.current) return;
    const items = readQueue();
    if (items.length === 0) {
      setPending(0);
      return;
    }
    flushing.current = true;
    setSyncing(true);
    let synced = 0;
    try {
      for (const item of items) {
        const res = await sendPunch({
          clientId: item.clientId,
          projectId: item.projectId,
          selfie: item.selfie,
          latitude: item.latitude,
          longitude: item.longitude,
          accuracyM: item.accuracyM,
          punchedAt: item.punchedAt,
        });
        if (res.network) break;
        if (res.data.ok) {
          removeQueuedPunch(item.clientId);
          synced += 1;
        } else if (res.status >= 400 && res.status < 500 && res.status !== 429) {
          removeQueuedPunch(item.clientId);
          setError(res.data.error);
        }
      }
    } finally {
      flushing.current = false;
      setSyncing(false);
      setPending(readQueue().length);
      if (synced > 0) {
        setMessage(`${synced} offline punch${synced === 1 ? "" : "es"} synced.`);
        router.refresh();
      }
    }
  }, [router]);

  useEffect(() => {
    const timer = window.setTimeout(() => void flush(), 0);
    const onOnline = () => void flush();
    window.addEventListener("online", onOnline);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", onOnline);
    };
  }, [flush]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!projectId) {
      setError("Pick a project first.");
      return;
    }
    if (!selfie) {
      setError("Take a selfie first.");
      return;
    }

    setBusy(true);
    try {
      const pos = await getPosition();
      const payload = {
        clientId: newClientId(),
        projectId,
        selfie,
        latitude: pos.latitude,
        longitude: pos.longitude,
        accuracyM: pos.accuracyM,
        punchedAt: new Date().toISOString(),
      };

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        if (enqueuePunch(payload)) {
          setPending(readQueue().length);
          setMessage("Saved offline. It will sync when you have signal again.");
          resetSelfie();
        } else {
          setError("No connection, and the punch could not be saved on this device.");
        }
        return;
      }

      const res = await sendPunch(payload);
      if (res.network) {
        if (enqueuePunch(payload)) {
          setPending(readQueue().length);
          setMessage("No connection — saved offline. It will sync automatically when you are back online.");
          resetSelfie();
        } else {
          setError("No connection, and the punch could not be saved on this device.");
        }
        return;
      }
      if (!res.data.ok) {
        if (res.status >= 500) {
          if (enqueuePunch(payload)) {
            setPending(readQueue().length);
            setMessage("Server is busy — saved offline to retry in a moment.");
            resetSelfie();
          } else {
            setError(res.data.error);
          }
        } else {
          setError(res.data.error);
        }
        return;
      }
      const punch = res.data.punch;
      setMessage(
        `${punchKindLabel(punch?.kind ?? "clock_in")}${punch ? ` at ${formatTime(punch.punchedAt)}` : ""} — ${res.data.projectName ?? ""}`,
      );
      resetSelfie();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not punch. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {projects.length === 0 ? (
        <p className="text-[15px] text-ink-soft">
          You have no active project assignment. Ask the engineer to assign you before punching.
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          {projects.length > 1 ? (
            <div>
              <label htmlFor="punch-project" className="field-label">
                Project
              </label>
              <select
                id="punch-project"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="field-input"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} · {p.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <p className="font-mono text-xs text-ink-soft">
              {projects[0].code} · {projects[0].name}
            </p>
          )}
          <div>
            <label htmlFor="punch-selfie" className="field-label">
              Selfie
            </label>
            <input
              ref={fileRef}
              id="punch-selfie"
              type="file"
              accept="image/*"
              capture="user"
              onChange={(e) => void handleSelfie(e.target.files?.[0] ?? null)}
              className="field-input"
              required
            />
            {selfie ? (
              <Image
                src={selfie}
                alt="Selfie preview"
                width={96}
                height={96}
                unoptimized
                className="mt-2 h-24 w-24 border border-line object-cover"
              />
            ) : null}
          </div>
          {error ? (
            <p role="alert" className="form-error">
              {error}
            </p>
          ) : null}
          {message ? (
            <p role="status" className="form-success">
              {message}
            </p>
          ) : null}
          <button type="submit" className="btn btn-primary min-h-12" disabled={busy}>
            {busy ? "Punching..." : "Take selfie & punch"}
          </button>
        </form>
      )}

      {pending > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border border-warn bg-[#fdf6e7] px-3 py-2 text-sm">
          <span className="font-semibold text-warn">
            {pending} punch{pending === 1 ? "" : "es"} waiting to sync
          </span>
          <button type="button" onClick={() => void flush()} disabled={syncing} className="btn min-h-11 px-3">
            {syncing ? "Syncing..." : "Sync now"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
