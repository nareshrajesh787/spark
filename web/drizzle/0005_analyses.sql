CREATE TABLE "analyses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"take_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"run" integer DEFAULT 1 NOT NULL,
	"talk" jsonb NOT NULL,
	"acoustics" jsonb,
	"transcript" jsonb,
	"measures" jsonb,
	"alignment" jsonb,
	"judgment" jsonb,
	"coaching" jsonb,
	"rubric_version" text,
	"speech_model" text,
	"language_model" text,
	"provider_job_id" text,
	"submit_claimed_at" timestamp with time zone,
	"cost_usd" double precision DEFAULT 0 NOT NULL,
	"error_code" text,
	"retry_after" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "analyses_take_id_unique" UNIQUE("take_id")
);
--> statement-breakpoint
CREATE TABLE "analysis_charges" (
	"id" text PRIMARY KEY NOT NULL,
	"analysis_id" uuid NOT NULL,
	"take_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"reserved_usd" double precision NOT NULL,
	"spent_usd" double precision DEFAULT 0 NOT NULL,
	"open_calls" integer DEFAULT 0 NOT NULL,
	"unknown" boolean DEFAULT false NOT NULL,
	"settled" boolean DEFAULT false NOT NULL,
	"provider_job_id" text,
	"billed_ms" double precision,
	"job_removal_tried_at" timestamp with time zone,
	"job_removed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Before the foreign key that points at it.
ALTER TABLE "takes" ADD CONSTRAINT "takes_id_user_id_unique" UNIQUE("id","user_id");--> statement-breakpoint
ALTER TABLE "analyses" ADD CONSTRAINT "analyses_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "analyses" ADD CONSTRAINT "analyses_take_id_user_id_takes_id_user_id_fk" FOREIGN KEY ("take_id","user_id") REFERENCES "public"."takes"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "analyses_user_id_idx" ON "analyses" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "analysis_charges_user_id_idx" ON "analysis_charges" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "analysis_charges_created_at_idx" ON "analysis_charges" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "analysis_charges_analysis_id_idx" ON "analysis_charges" USING btree ("analysis_id");