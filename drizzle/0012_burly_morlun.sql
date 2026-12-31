CREATE TABLE "kiosk_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"device_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"work_date" date NOT NULL,
	"assigned_by" uuid NOT NULL,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
	"unassigned_by" uuid,
	"unassigned_at" timestamp with time zone,
	CONSTRAINT "kiosk_assignments_unassign_after_assign" CHECK ("kiosk_assignments"."unassigned_at" IS NULL OR "kiosk_assignments"."unassigned_at" >= "kiosk_assignments"."assigned_at")
);
--> statement-breakpoint
ALTER TABLE "devices" DROP CONSTRAINT "devices_project_id_projects_id_fk";
--> statement-breakpoint
DROP INDEX "devices_project_idx";--> statement-breakpoint
DROP INDEX "devices_active_project_unique";--> statement-breakpoint
ALTER TABLE "kiosk_assignments" ADD CONSTRAINT "kiosk_assignments_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kiosk_assignments" ADD CONSTRAINT "kiosk_assignments_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kiosk_assignments" ADD CONSTRAINT "kiosk_assignments_assigned_by_users_id_fk" FOREIGN KEY ("assigned_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kiosk_assignments" ADD CONSTRAINT "kiosk_assignments_unassigned_by_users_id_fk" FOREIGN KEY ("unassigned_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "kiosk_assignments_active_device_day_unique" ON "kiosk_assignments" USING btree ("device_id","work_date") WHERE "kiosk_assignments"."unassigned_at" IS NULL;--> statement-breakpoint
CREATE INDEX "kiosk_assignments_project_day_idx" ON "kiosk_assignments" USING btree ("project_id","work_date");--> statement-breakpoint
CREATE INDEX "kiosk_assignments_device_day_idx" ON "kiosk_assignments" USING btree ("device_id","work_date");--> statement-breakpoint
INSERT INTO "kiosk_assignments" ("device_id", "project_id", "work_date", "assigned_by", "assigned_at")
SELECT "id", "project_id", (now() AT TIME ZONE 'Asia/Manila')::date, "created_by", now()
FROM "devices"
WHERE "is_active" = true;--> statement-breakpoint
ALTER TABLE "devices" DROP COLUMN "project_id";