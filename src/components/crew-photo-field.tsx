"use client";

import NextImage from "next/image";
import { useId, useRef, useState, type ChangeEvent } from "react";
import { WORKER_PHOTO_MAX_LENGTH, WORKER_PHOTO_PREFIX } from "@/lib/worker-photo";

async function resizePhoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Could not read that photo. Try a JPG or PNG."));
      image.src = url;
    });
    const max = 320;
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Photo processing is not supported on this device.");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    let dataUrl = canvas.toDataURL("image/jpeg", 0.7);
    if (dataUrl.length > WORKER_PHOTO_MAX_LENGTH) dataUrl = canvas.toDataURL("image/jpeg", 0.45);
    if (dataUrl.length > WORKER_PHOTO_MAX_LENGTH) throw new Error("Photo is too large. Try a smaller image.");
    if (!dataUrl.startsWith(WORKER_PHOTO_PREFIX)) throw new Error("Could not prepare that photo.");
    return dataUrl;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function CrewPhotoField({
  inputId,
  initialPhoto = null,
}: {
  inputId: string;
  initialPhoto?: string | null;
}) {
  const [photo, setPhoto] = useState<string | null>(initialPhoto);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const helpId = useId();

  async function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      setPhoto(await resizePhoto(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read that photo.");
      event.target.value = "";
    } finally {
      setBusy(false);
    }
  }

  function clearPhoto() {
    setPhoto(null);
    setError(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  return (
    <div>
      <label htmlFor={inputId} className="field-label">
        Crew photo <span className="font-normal">(optional)</span>
      </label>
      <input type="hidden" name="photo" value={photo ?? ""} />
      <div className="flex items-center gap-3">
        {photo ? (
          <NextImage
            src={photo}
            alt="Crew photo preview"
            width={64}
            height={64}
            unoptimized
            className="size-16 shrink-0 rounded-[4px] border border-line object-cover"
          />
        ) : (
          <span
            aria-hidden="true"
            className="flex size-16 shrink-0 items-center justify-center rounded-[4px] border border-dashed border-line-strong bg-paper font-mono text-[11px] text-ink-soft"
          >
            No photo
          </span>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <input
            ref={fileRef}
            id={inputId}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={busy}
            onChange={onFileChange}
            aria-describedby={helpId}
            className="block w-full text-sm text-ink-soft file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-[4px] file:border file:border-line-strong file:bg-surface file:px-3 file:py-2 file:text-sm file:font-semibold file:text-ink hover:file:bg-paper disabled:cursor-not-allowed"
          />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span id={helpId} className="text-xs text-ink-soft">
              {busy ? "Resizing photo..." : "JPG, PNG, or WebP. Resized automatically."}
            </span>
            {photo ? (
              <button type="button" onClick={clearPhoto} className="text-xs font-semibold text-danger underline underline-offset-2">
                Remove photo
              </button>
            ) : null}
          </div>
        </div>
      </div>
      {error ? (
        <p role="alert" className="mt-1.5 text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
