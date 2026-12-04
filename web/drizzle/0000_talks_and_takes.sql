CREATE TABLE "takes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"talk_id" uuid,
	"kind" text NOT NULL,
	"blob_pathname" text NOT NULL,
	"mime_type" text NOT NULL,
	"duration_ms" integer NOT NULL,
	"status" text DEFAULT 'uploaded' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "takes_blob_pathname_unique" UNIQUE("blob_pathname")
);
--> statement-breakpoint
CREATE TABLE "talks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"type" text DEFAULT 'presentation' NOT NULL,
	"audience" text DEFAULT '' NOT NULL,
	"script" text DEFAULT '' NOT NULL,
	"goals" text[] DEFAULT '{}' NOT NULL,
	"time_limit_min_sec" integer,
	"time_limit_max_sec" integer,
	"talk_date" date,
	"has_qa" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "talks_id_user_id_unique" UNIQUE("id","user_id")
);
--> statement-breakpoint
ALTER TABLE "takes" ADD CONSTRAINT "takes_talk_id_user_id_talks_id_user_id_fk" FOREIGN KEY ("talk_id","user_id") REFERENCES "public"."talks"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "takes_user_id_idx" ON "takes" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "takes_talk_id_idx" ON "takes" USING btree ("talk_id");--> statement-breakpoint
CREATE INDEX "talks_user_id_idx" ON "talks" USING btree ("user_id");