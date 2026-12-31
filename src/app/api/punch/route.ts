import { and, desc, eq, gte, isNull, lt } from "drizzle-orm";
import { z } from "zod";
import { resolveWorkerProject } from "@/lib/assignment-lookup";
import { appendAudit } from "@/lib/audit";
import { manilaDateKey, manilaDayRange, nextPunchKind, round2 } from "@/lib/attendance";
import { sha256Hex, verifySecret } from "@/lib/auth/crypto";
import { clearThrottle, getLockedUntil, recordFailure } from "@/lib/auth/throttle";
import { db } from "@/lib/db";
import { attendancePunches, devices, kioskAssignments, projects, users } from "@/lib/db/schema";
import { haversineMeters } from "@/lib/geo";
import { normalizePhone } from "@/lib/validation";

const bodySchema = z.object({
  clientId: z.uuid("Invalid punch id."),
  token: z.string().trim().min(10).max(200).optional(),
  phone: z.string().trim().max(30).optional(),
  pin: z.string().trim().max(20).optional(),
  selfie: z
    .string()
    .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/, "A selfie photo is required.")
    .max(400000, "Selfie photo is too large."),
  latitude: z.number().finite().min(-90, "Turn on location to punch.").max(90, "Turn on location to punch."),
  longitude: z.number().finite().min(-180, "Turn on location to punch.").max(180, "Turn on location to punch."),
  accuracyM: z.number().finite().min(0).max(10000).optional(),
  punchedAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Invalid punch time."),
});

type SiteInfo = {
  id: string;
  name: string;
  status: "active" | "archived";
  latitude: number;
  longitude: number;
  geofenceRadiusM: number;
};

function fail(status: number, error: string): Response {
  return Response.json({ ok: false, error }, { status });
}

function lockMessage(until: Date): string {
  const minutes = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 60000));
  return `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}

export async function POST(request: Request): Promise<Response> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return fail(400, "Invalid request.");
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return fail(400, parsed.error.issues[0]?.message ?? "Check the punch details and try again.");
  }
  const body = parsed.data;

  const token = body.token;
  if (!token) return fail(401, "This kiosk is not registered or was revoked. Ask the engineer for a new kiosk link.");
  if (!body.phone || !body.pin) return fail(400, "Enter your mobile number and PIN.");
  const source = "kiosk" as const;

  const [device] = await db
    .select({ id: devices.id })
    .from(devices)
    .where(and(eq(devices.tokenHash, sha256Hex(token)), eq(devices.isActive, true)))
    .limit(1);
  if (!device) {
    return fail(401, "This kiosk is not registered or was revoked. Ask the engineer for a new kiosk link.");
  }

  const phone = normalizePhone(body.phone);
  if (!/^09\d{9}$/.test(phone)) return fail(400, "Enter a PH mobile number like 09171234567.");
  if (!/^\d{6}$/.test(body.pin)) return fail(400, "PIN must be exactly 6 digits.");

  const key = `worker:${phone}`;
  const lockedUntil = await getLockedUntil(key);
  if (lockedUntil) return fail(429, lockMessage(lockedUntil));

  const [worker] = await db
    .select({ id: users.id, fullName: users.fullName, pinHash: users.pinHash, isActive: users.isActive })
    .from(users)
    .where(and(eq(users.phone, phone), eq(users.role, "worker")))
    .limit(1);
  const valid = worker ? await verifySecret(body.pin, worker.pinHash) : false;
  if (!worker || !valid || !worker.isActive) {
    await recordFailure(key);
    return fail(401, "Mobile number or PIN is incorrect.");
  }
  await clearThrottle(key);

  const workerId = worker.id;
  const workerName = worker.fullName;
  const deviceId = device.id;

  const at = new Date(body.punchedAt);
  const now = Date.now();
  if (at.getTime() > now + 5 * 60 * 1000) {
    return fail(400, "The device clock is ahead. Fix the time and try again.");
  }
  if (at.getTime() < now - 48 * 60 * 60 * 1000) {
    return fail(400, "This punch is older than 48 hours and can no longer be synced.");
  }

  const day = manilaDateKey(at);
  const [assignment] = await db
    .select({
      projectId: kioskAssignments.projectId,
      name: projects.name,
      status: projects.status,
      latitude: projects.latitude,
      longitude: projects.longitude,
      geofenceRadiusM: projects.geofenceRadiusM,
    })
    .from(kioskAssignments)
    .innerJoin(projects, eq(projects.id, kioskAssignments.projectId))
    .where(
      and(
        eq(kioskAssignments.deviceId, deviceId),
        eq(kioskAssignments.workDate, day),
        isNull(kioskAssignments.unassignedAt),
      ),
    )
    .orderBy(desc(kioskAssignments.assignedAt))
    .limit(1);
  if (!assignment) {
    return fail(
      403,
      "This kiosk is not assigned to a project for this day. Ask the engineer to assign it on the Kiosks page.",
    );
  }

  const site: SiteInfo = {
    id: assignment.projectId,
    name: assignment.name,
    status: assignment.status,
    latitude: assignment.latitude,
    longitude: assignment.longitude,
    geofenceRadiusM: assignment.geofenceRadiusM,
  };
  if (site.status !== "active") return fail(403, "This project is archived and no longer accepts punches.");
  const assignedProjectId = await resolveWorkerProject(db, workerId, day);
  if (assignedProjectId !== site.id) return fail(403, `You are not assigned to ${site.name} on that date.`);

  const distanceM = round2(haversineMeters(body.latitude, body.longitude, site.latitude, site.longitude));
  if (distanceM > site.geofenceRadiusM) {
    return fail(
      422,
      `You are about ${Math.round(distanceM)} m from ${site.name}. Punches are accepted only within ${site.geofenceRadiusM} m.`,
    );
  }

  const { start, end } = manilaDayRange(day);
  const [last] = await db
    .select({ kind: attendancePunches.kind })
    .from(attendancePunches)
    .where(
      and(
        eq(attendancePunches.projectId, site.id),
        eq(attendancePunches.workerId, workerId),
        gte(attendancePunches.punchedAt, start),
        lt(attendancePunches.punchedAt, end),
      ),
    )
    .orderBy(desc(attendancePunches.punchedAt))
    .limit(1);
  const kind = nextPunchKind(last?.kind ?? null);

  const insertedId = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(attendancePunches)
      .values({
        clientId: body.clientId,
        workerId,
        projectId: site.id,
        deviceId,
        kind,
        source,
        punchedAt: at,
        latitude: body.latitude,
        longitude: body.longitude,
        accuracyM: body.accuracyM ?? null,
        distanceM,
        withinGeofence: true,
        selfie: body.selfie,
      })
      .onConflictDoNothing({ target: attendancePunches.clientId })
      .returning({ id: attendancePunches.id });
    if (!inserted) return null;

    await appendAudit(tx, {
      actorUserId: workerId,
      actorRole: "worker",
      action: "attendance.punch_kiosk",
      entityType: "attendance_punch",
      entityId: inserted.id,
      detail: {
        workerId,
        projectId: site.id,
        kind,
        source,
        punchedAt: at.toISOString(),
        distanceM,
        deviceId,
      },
    });
    await tx.update(devices).set({ lastSeenAt: new Date() }).where(eq(devices.id, deviceId));
    return inserted.id;
  });

  if (!insertedId) {
    const [existing] = await db
      .select({ id: attendancePunches.id, kind: attendancePunches.kind, punchedAt: attendancePunches.punchedAt })
      .from(attendancePunches)
      .where(eq(attendancePunches.clientId, body.clientId))
      .limit(1);
    return Response.json({
      ok: true,
      duplicate: true,
      punch: existing
        ? { id: existing.id, kind: existing.kind, punchedAt: existing.punchedAt.toISOString() }
        : null,
      workerName,
      projectName: site.name,
    });
  }

  return Response.json({
    ok: true,
    punch: { id: insertedId, kind, punchedAt: at.toISOString() },
    workerName,
    projectName: site.name,
    distanceM,
  });
}
