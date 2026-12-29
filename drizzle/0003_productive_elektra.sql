CREATE TABLE "weekly_sheet_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"week_start" date NOT NULL,
	"worker_id" uuid NOT NULL,
	"overtime_hours" numeric(6, 2) NOT NULL,
	"allowance" numeric(12, 2) NOT NULL,
	"deduction" numeric(12, 2) NOT NULL,
	"ca_liquidation" numeric(12, 2) NOT NULL,
	"updated_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "weekly_sheet_entries_non_negative" CHECK ("weekly_sheet_entries"."overtime_hours" >= 0 AND "weekly_sheet_entries"."allowance" >= 0 AND "weekly_sheet_entries"."deduction" >= 0 AND "weekly_sheet_entries"."ca_liquidation" >= 0)
);
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "onsite_premium" numeric(12, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "workers" ADD COLUMN "base_rate" numeric(12, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
UPDATE "workers" SET "base_rate" = COALESCE((SELECT MIN("daily_rate") FROM "project_assignments" WHERE "project_assignments"."worker_id" = "workers"."user_id"), 0);--> statement-breakpoint
ALTER TABLE "weekly_sheet_entries" ADD CONSTRAINT "weekly_sheet_entries_worker_id_users_id_fk" FOREIGN KEY ("worker_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weekly_sheet_entries" ADD CONSTRAINT "weekly_sheet_entries_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "weekly_sheet_entries_week_worker_unique" ON "weekly_sheet_entries" USING btree ("week_start","worker_id");--> statement-breakpoint
CREATE INDEX "weekly_sheet_entries_week_idx" ON "weekly_sheet_entries" USING btree ("week_start");--> statement-breakpoint
CREATE INDEX "weekly_sheet_entries_worker_idx" ON "weekly_sheet_entries" USING btree ("worker_id");--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_onsite_premium_non_negative" CHECK ("projects"."onsite_premium" >= 0);--> statement-breakpoint
ALTER TABLE "workers" ADD CONSTRAINT "workers_base_rate_non_negative" CHECK ("workers"."base_rate" >= 0);