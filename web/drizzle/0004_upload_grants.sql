CREATE TABLE "upload_grants" (
	"pathname" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"bytes" bigint NOT NULL,
	"state" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "upload_grants_user_id_idx" ON "upload_grants" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "upload_grants_created_at_idx" ON "upload_grants" USING btree ("created_at");