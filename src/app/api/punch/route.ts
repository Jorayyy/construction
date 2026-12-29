import { and, desc, eq, gte, isNull, lt, lte, or } from "drizzle-orm";
import { z } from "zod";
import { appendAudit } from "@/lib/audit";
import { manilaDateKey, manilaDayRange, nextPunchKind, round2 } from "@/lib/attendance";
import { sha256Hex, verifySecret } from "@/lib/auth/crypto";
import { getCurrentUser } from "@/lib/auth/session";
import { clearThrottle, getLockedUntil, recordFailure } from "@/lib/auth/throttle";
import { db } from "@/lib/db";
import { attendancePunches, devices, projectAssignments, projects, users } from "@/lib/db/schema";
import { haversineMeters } from "@/lib/geo";
import { normalizePhone } from "@/lib/validation";

const bodySchema = z.object({
  clientId: z.uuid("Invalid punch id."),
  token: z.string().trim().min(10).max(200).optional(),
  phone: z.string().trim().max(30).optional(),
  pin: z.string().trim().max(20).optional(),
  projectId: z.uuid("Pick a project.").optional(),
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

  let workerId: string;
  let workerName: string;
  let source: "kiosk" | "phone";
  let deviceId: string | null = null;
  let site: SiteInfo;

  if (body.token) {
    source = "kiosk";
    if (!body.phone || !body.pin) return fail(400, "Enter your mobile number and PIN.");
    const [device] = await db
      .select({
        id: devices.id,
        projectId: devices.projectId,
        name: projects.name,
        status: projects.status,
        latitude: projects.latitude,
        longitude: projects.longitude,
        geofenceRadiusM: projects.geofenceRadiusM,
      })
      .from(devices)
      .innerJoin(projects, eq(projects.id, devices.projectId))
      .where(and(eq(devices.tokenHash, sha256Hex(body.token)), eq(devices.isActive, true)))
      .limit(1);
    if (!device) {
      return fail(401, "This kiosk is not paired or was revoked. Ask the engineer for a new kiosk link.");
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

    workerId = worker.id;
    workerName = worker.fullName;
    deviceId = device.id;
    site = {
      id: device.projectId,
      name: device.name,
      status: device.status,
      latitude: device.latitude,
      longitude: device.longitude,
      geofenceRadiusM: device.geofenceRadiusM,
    };
  } else {
    source = "phone";
    const session = await getCurrentUser();
    if (!session || session.role !== "worker") return fail(401, "Sign in to punch.");
    if (!body.projectId) return fail(400, "Pick a project.");
    const [project] = await db
      .select({
        id: projects.id,
        name: projects.name,
        status: projects.status,
        latitude: projects.latitude,
        longitude: projects.longitude,
        geofenceRadiusM: projects.geofenceRadiusM,
      })
      .from(projects)
      .where(eq(projects.id, body.projectId))
      .limit(1);
    if (!project) return fail(404, "Project not found.");
    workerId = session.id;
    workerName = session.fullName;
    site = project;
  }

  if (site.status !== "active") return fail(403, "This project is archived and no longer accepts punches.");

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
    .select({ id: projectAssignments.id })
    .from(projectAssignments)
    .where(
      and(
        eq(projectAssignments.projectId, site.id),
        eq(projectAssignments.workerId, workerId),
        lte(projectAssignments.startDate, day),
        or(isNull(projectAssignments.endDate), gte(projectAssignments.endDate, day)),
      ),
    )
    .limit(1);
  if (!assignment) return fail(403, `You are not assigned to ${site.name} on that date.`);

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
      action: source === "kiosk" ? "attendance.punch_kiosk" : "attendance.punch_phone",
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
    if (deviceId) {
      await tx.update(devices).set({ lastSeenAt: new Date() }).where(eq(devices.id, deviceId));
    }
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
