CREATE TABLE "payroll_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"week_start" date NOT NULL,
	"payload" jsonb NOT NULL,
	"saved_by" uuid NOT NULL,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payroll_snapshots_week_start_unique" UNIQUE("week_start")
);
--> statement-breakpoint
ALTER TABLE "project_assignments" ADD COLUMN "override_shift_start" text;--> statement-breakpoint
ALTER TABLE "project_assignments" ADD COLUMN "override_shift_end" text;--> statement-breakpoint
ALTER TABLE "project_assignments" ADD COLUMN "override_break_start" text;--> statement-breakpoint
ALTER TABLE "project_assignments" ADD COLUMN "override_break_end" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "shift_start" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "shift_end" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "break_start" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "break_end" text;--> statement-breakpoint
ALTER TABLE "payroll_snapshots" ADD CONSTRAINT "payroll_snapshots_saved_by_users_id_fk" FOREIGN KEY ("saved_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payroll_snapshots_week_idx" ON "payroll_snapshots" USING btree ("week_start");