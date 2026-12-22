CREATE TABLE "predicted_questions" (
	"talk_id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"questions" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "predicted_questions" ADD CONSTRAINT "predicted_questions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "predicted_questions" ADD CONSTRAINT "predicted_questions_talk_id_user_id_talks_id_user_id_fk" FOREIGN KEY ("talk_id","user_id") REFERENCES "public"."talks"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "predicted_questions_user_id_idx" ON "predicted_questions" USING btree ("user_id");