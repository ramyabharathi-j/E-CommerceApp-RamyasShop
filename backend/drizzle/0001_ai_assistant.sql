-- Trigram matching for the substring leg of the product search (src/ai/rag/retriever.ts).
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE TABLE "ai_conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_active_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_messages" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ai_messages_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"conversation_id" uuid NOT NULL,
	"role" varchar(10) NOT NULL,
	"agent" varchar(50),
	"content" text NOT NULL,
	"product_ids" integer[] DEFAULT '{}'::integer[] NOT NULL,
	"input_tokens" integer,
	"output_tokens" integer,
	"latency_ms" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rag_chunks" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "rag_chunks_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"source_type" varchar(20) NOT NULL,
	"source_id" integer NOT NULL,
	"product_id" integer,
	"lang" varchar(5) NOT NULL,
	"chunk_no" integer DEFAULT 0 NOT NULL,
	"title" text NOT NULL,
	"keywords" text NOT NULL,
	"body" text NOT NULL,
	"content_hash" varchar(64) NOT NULL,
	"tsv" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector(case when lang = 'de' then 'german'::regconfig else 'english'::regconfig end, title), 'A') || setweight(to_tsvector(case when lang = 'de' then 'german'::regconfig else 'english'::regconfig end, keywords), 'B') || setweight(to_tsvector(case when lang = 'de' then 'german'::regconfig else 'english'::regconfig end, body), 'C')) STORED NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_conversations" ADD CONSTRAINT "ai_conversations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_messages" ADD CONSTRAINT "ai_messages_conversation_id_ai_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."ai_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rag_chunks" ADD CONSTRAINT "rag_chunks_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_conversations_user_idx" ON "ai_conversations" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "ai_messages_conversation_idx" ON "ai_messages" USING btree ("conversation_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "rag_chunks_source_key" ON "rag_chunks" USING btree ("source_type","source_id","lang","chunk_no");--> statement-breakpoint
CREATE INDEX "rag_chunks_product_idx" ON "rag_chunks" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "rag_chunks_tsv_idx" ON "rag_chunks" USING gin ("tsv");--> statement-breakpoint
CREATE INDEX "rag_chunks_title_trgm_idx" ON "rag_chunks" USING gin ("title" gin_trgm_ops);