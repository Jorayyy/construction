CREATE TYPE "public"."payroll_status" AS ENUM('draft', 'locked', 'paid');--> statement-breakpoint
CREATE TYPE "public"."punch_kind" AS ENUM('clock_in', 'clock_out');--> statement-breakpoint
CREATE TYPE "public"."punch_source" AS ENUM('kiosk', 'phone', 'manual');--> statement-breakpoint
CREATE TYPE "public"."review_status" AS ENUM('approved', 'flagged');--> statement-breakpoint
CREATE TABLE "attendance_punches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"worker_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"device_id" uuid,
	"kind" "punch_kind" NOT NULL,
	"source" "punch_source" NOT NULL,
	"punched_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"latitude" double precision,
	"longitude" double precision,
	"accuracy_m" double precision,
	"distance_m" double precision,
	"within_geofence" boolean,
	"selfie" text,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attendance_punches_client_id_unique" UNIQUE("client_id"),
	CONSTRAINT "punches_source_shape" CHECK (("attendance_punches"."source" = 'manual' AND "attendance_punches"."within_geofence" IS NULL AND "attendance_punches"."note" IS NOT NULL AND "attendance_punches"."latitude" IS NULL AND "attendance_punches"."longitude" IS NULL)
        OR ("attendance_punches"."source" <> 'manual' AND "attendance_punches"."within_geofence" IS NOT NULL AND "attendance_punches"."latitude" IS NOT NULL AND "attendance_punches"."longitude" IS NOT NULL AND "attendance_punches"."selfie" IS NOT NULL)),
	CONSTRAINT "punches_geo_range" CHECK ("attendance_punches"."latitude" IS NULL OR ("attendance_punches"."latitude" BETWEEN -90 AND 90 AND "attendance_punches"."longitude" BETWEEN -180 AND 180)),
	CONSTRAINT "punches_selfie_size" CHECK ("attendance_punches"."selfie" IS NULL OR length("attendance_punches"."selfie") <= 400000)
);
--> statement-breakpoint
CREATE TABLE "attendance_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"worker_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"work_date" date NOT NULL,
	"status" "review_status" NOT NULL,
	"note" text,
	"reviewed_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"label" text NOT NULL,
	"token_hash" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid NOT NULL,
	"last_seen_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "devices_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "payroll_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"worker_id" uuid NOT NULL,
	"worker_name" text NOT NULL,
	"worker_code" text NOT NULL,
	"daily_rate" numeric(12, 2) NOT NULL,
	"days_worked" numeric(6, 2) NOT NULL,
	"hours_worked" numeric(7, 2) NOT NULL,
	"basic_pay" numeric(12, 2) NOT NULL,
	"lines" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"gross_pay" numeric(12, 2) NOT NULL,
	"total_deductions" numeric(12, 2) NOT NULL,
	"net_pay" numeric(12, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payroll_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"status" "payroll_status" DEFAULT 'draft' NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_at" timestamp with time zone,
	"locked_by" uuid,
	"paid_at" timestamp with time zone,
	"paid_by" uuid,
	CONSTRAINT "payroll_runs_period_order" CHECK ("payroll_runs"."period_end" >= "payroll_runs"."period_start")
);
--> statement-breakpoint
ALTER TABLE "attendance_punches" ADD CONSTRAINT "attendance_punches_worker_id_users_id_fk" FOREIGN KEY ("worker_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_punches" ADD CONSTRAINT "attendance_punches_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_punches" ADD CONSTRAINT "attendance_punches_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_punches" ADD CONSTRAINT "attendance_punches_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_reviews" ADD CONSTRAINT "attendance_reviews_worker_id_users_id_fk" FOREIGN KEY ("worker_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_reviews" ADD CONSTRAINT "attendance_reviews_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_reviews" ADD CONSTRAINT "attendance_reviews_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_items" ADD CONSTRAINT "payroll_items_run_id_payroll_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."payroll_runs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_items" ADD CONSTRAINT "payroll_items_worker_id_users_id_fk" FOREIGN KEY ("worker_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_locked_by_users_id_fk" FOREIGN KEY ("locked_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_paid_by_users_id_fk" FOREIGN KEY ("paid_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "punches_worker_day_idx" ON "attendance_punches" USING btree ("worker_id","punched_at");--> statement-breakpoint
CREATE INDEX "punches_project_day_idx" ON "attendance_punches" USING btree ("project_id","punched_at");--> statement-breakpoint
CREATE INDEX "reviews_day_idx" ON "attendance_reviews" USING btree ("work_date");--> statement-breakpoint
CREATE INDEX "reviews_worker_day_idx" ON "attendance_reviews" USING btree ("worker_id","work_date");--> statement-breakpoint
CREATE INDEX "devices_project_idx" ON "devices" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payroll_items_run_worker_unique" ON "payroll_items" USING btree ("run_id","worker_id");--> statement-breakpoint
CREATE INDEX "payroll_items_worker_idx" ON "payroll_items" USING btree ("worker_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payroll_runs_project_period_unique" ON "payroll_runs" USING btree ("project_id","period_start","period_end");--> statement-breakpoint
CREATE INDEX "payroll_runs_project_idx" ON "payroll_runs" USING btree ("project_id");--> statement-breakpoint
CREATE TRIGGER attendance_punches_no_update_delete BEFORE UPDATE OR DELETE ON attendance_punches
  FOR EACH ROW EXECUTE FUNCTION block_append_only_mutation();--> statement-breakpoint
CREATE TRIGGER attendance_punches_no_truncate BEFORE TRUNCATE ON attendance_punches
  FOR EACH STATEMENT EXECUTE FUNCTION block_append_only_mutation();--> statement-breakpoint
CREATE TRIGGER attendance_reviews_no_update_delete BEFORE UPDATE OR DELETE ON attendance_reviews
  FOR EACH ROW EXECUTE FUNCTION block_append_only_mutation();--> statement-breakpoint
CREATE TRIGGER attendance_reviews_no_truncate BEFORE TRUNCATE ON attendance_reviews
  FOR EACH STATEMENT EXECUTE FUNCTION block_append_only_mutation();--> statement-breakpoint
CREATE TRIGGER devices_no_delete BEFORE DELETE ON devices
  FOR EACH ROW EXECUTE FUNCTION block_delete();--> statement-breakpoint
CREATE TRIGGER payroll_runs_no_delete BEFORE DELETE ON payroll_runs
  FOR EACH ROW EXECUTE FUNCTION block_delete();--> statement-breakpoint
CREATE OR REPLACE FUNCTION guard_payroll_run() RETURNS trigger AS $$
BEGIN
  IF OLD.status = 'paid' THEN
    RAISE EXCEPTION 'paid payroll runs cannot be changed';
  END IF;
  IF OLD.status = 'locked' AND (
    NEW.status <> 'paid'
    OR NEW.project_id <> OLD.project_id
    OR NEW.period_start <> OLD.period_start
    OR NEW.period_end <> OLD.period_end
  ) THEN
    RAISE EXCEPTION 'locked payroll runs can only be marked paid';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER payroll_runs_guard BEFORE UPDATE ON payroll_runs
  FOR EACH ROW EXECUTE FUNCTION guard_payroll_run();--> statement-breakpoint
CREATE OR REPLACE FUNCTION guard_payroll_item() RETURNS trigger AS $$
DECLARE
  target_run uuid;
  run_status "payroll_status";
BEGIN
  IF TG_OP = 'DELETE' THEN
    target_run := OLD.run_id;
  ELSE
    target_run := NEW.run_id;
  END IF;
  SELECT status INTO run_status FROM payroll_runs WHERE id = target_run;
  IF run_status IS NULL OR run_status <> 'draft' THEN
    RAISE EXCEPTION 'payroll items can only change while the run is a draft';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER payroll_items_guard BEFORE INSERT OR UPDATE OR DELETE ON payroll_items
  FOR EACH ROW EXECUTE FUNCTION guard_payroll_item();