ALTER TABLE "analysis_charges" ALTER COLUMN "analysis_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "analysis_charges" ALTER COLUMN "take_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "analysis_charges" ADD COLUMN "kind" text DEFAULT 'analysis' NOT NULL;