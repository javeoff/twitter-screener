CREATE TABLE "seen_posts" (
	"source_id" integer NOT NULL,
	"post_id" text NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "seen_posts_source_id_post_id_pk" PRIMARY KEY("source_id","post_id")
);
--> statement-breakpoint
ALTER TABLE "seen_posts" ADD CONSTRAINT "seen_posts_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seen_posts" ADD CONSTRAINT "seen_posts_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;