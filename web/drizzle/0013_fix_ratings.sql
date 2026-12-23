CREATE TABLE "fix_ratings" (
	"take_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"fix_index" integer NOT NULL,
	"rating" text NOT NULL,
	"rubric_version" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fix_ratings_take_id_fix_index_pk" PRIMARY KEY("take_id","fix_index")
);
--> statement-breakpoint
ALTER TABLE "fix_ratings" ADD CONSTRAINT "fix_ratings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fix_ratings" ADD CONSTRAINT "fix_ratings_take_id_user_id_takes_id_user_id_fk" FOREIGN KEY ("take_id","user_id") REFERENCES "public"."takes"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fix_ratings_user_id_idx" ON "fix_ratings" USING btree ("user_id");