export type PunchPayload = {
  clientId: string;
  token?: string;
  phone?: string;
  pin?: string;
  projectId?: string;
  selfie: string;
  latitude: number;
  longitude: number;
  accuracyM?: number;
  punchedAt: string;
};

export type Punch = {
  id: string;
  kind: "clock_in" | "clock_out";
  punchedAt: string;
};

export type PunchResponse =
  | {
      ok: true;
      duplicate?: boolean;
      punch?: Punch | null;
      workerName?: string;
      projectName?: string;
      distanceM?: number;
    }
  | { ok: false; error: string };

export type QueuedPunch = {
  clientId: string;
  projectId: string;
  selfie: string;
  latitude: number;
  longitude: number;
  accuracyM?: number;
  punchedAt: string;
};

const QUEUE_KEY = "site_punch_queue_v1";

export function newClientId(): string {
  return crypto.randomUUID();
}

export async function sendPunch(
  payload: PunchPayload,
): Promise<{ network: true } | { network: false; status: number; data: PunchResponse }> {
  try {
    const res = await fetch("/api/punch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      credentials: "same-origin",
    });
    let data: PunchResponse;
    try {
      data = (await res.json()) as PunchResponse;
    } catch {
      data = { ok: false, error: "Unexpected response from the server." };
    }
    return { network: false, status: res.status, data };
  } catch {
    return { network: true };
  }
}

export async function captureSelfie(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Could not read that photo. Try another one."));
      image.src = url;
    });
    const max = 480;
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Photo processing is not supported on this device.");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    let dataUrl = canvas.toDataURL("image/jpeg", 0.6);
    if (dataUrl.length > 390000) dataUrl = canvas.toDataURL("image/jpeg", 0.35);
    if (dataUrl.length > 390000) throw new Error("Photo is too large. Retake the selfie closer.");
    return dataUrl;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function getPosition(): Promise<{ latitude: number; longitude: number; accuracyM?: number }> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      reject(new Error("Location is not available on this device. Use a phone with GPS."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracyM: Number.isFinite(pos.coords.accuracy) ? Math.min(pos.coords.accuracy, 10000) : undefined,
        }),
      (err) =>
        reject(
          new Error(
            err.code === err.PERMISSION_DENIED
              ? "Allow location access to punch. It is only used to confirm you are on site."
              : "Could not get your location. Move to an open area and try again.",
          ),
        ),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  });
}

export function readQueue(): QueuedPunch[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(QUEUE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as QueuedPunch[]) : [];
  } catch {
    return [];
  }
}

function writeQueue(items: QueuedPunch[]): boolean {
  try {
    window.localStorage.setItem(QUEUE_KEY, JSON.stringify(items));
    return true;
  } catch {
    return false;
  }
}

export function enqueuePunch(item: QueuedPunch): boolean {
  const rest = readQueue().filter((i) => i.clientId !== item.clientId);
  return writeQueue([...rest, item]);
}

export function removeQueuedPunch(clientId: string): void {
  writeQueue(readQueue().filter((i) => i.clientId !== clientId));
}
