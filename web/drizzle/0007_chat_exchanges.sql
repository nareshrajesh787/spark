CREATE TABLE "chat_exchanges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seq" integer GENERATED ALWAYS AS IDENTITY (sequence name "chat_exchanges_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"take_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"question" text NOT NULL,
	"reply" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chat_exchanges" ADD CONSTRAINT "chat_exchanges_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_exchanges" ADD CONSTRAINT "chat_exchanges_take_id_user_id_takes_id_user_id_fk" FOREIGN KEY ("take_id","user_id") REFERENCES "public"."takes"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_exchanges_take_id_idx" ON "chat_exchanges" USING btree ("take_id","seq");--> statement-breakpoint
CREATE INDEX "chat_exchanges_user_id_idx" ON "chat_exchanges" USING btree ("user_id");