import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261203093245 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "whatsapp_stripe_event" drop constraint if exists "whatsapp_stripe_event_stripe_event_id_unique";`);
    this.addSql(`alter table if exists "whatsapp_product_retailer_mapping" drop constraint if exists "whatsapp_product_retailer_mapping_mapping_key_unique";`);
    this.addSql(`alter table if exists "whatsapp_outbox_event" drop constraint if exists "whatsapp_outbox_event_event_key_unique";`);
    this.addSql(`alter table if exists "whatsapp_order_intent" drop constraint if exists "whatsapp_order_intent_intent_key_unique";`);
    this.addSql(`alter table if exists "whatsapp_inbox_event" drop constraint if exists "whatsapp_inbox_event_instance_id_waba_id_message_id_unique";`);
    this.addSql(`alter table if exists "whatsapp_conversation_cart" drop constraint if exists "whatsapp_conversation_cart_cart_key_unique";`);
    this.addSql(`create table if not exists "whatsapp_conversation_cart" ("id" text not null, "cart_key" text not null, "instance_id" text not null, "waba_id" text not null, "customer_key" text not null, "items" jsonb not null, "state" text check ("state" in ('browsing', 'cart', 'checkout_pending', 'ordered', 'expired', 'waiting_human')) not null default 'browsing', "expires_at" timestamptz not null, "last_order_intent_id" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "whatsapp_conversation_cart_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_whatsapp_conversation_cart_cart_key_unique" ON "whatsapp_conversation_cart" ("cart_key") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_whatsapp_conversation_cart_deleted_at" ON "whatsapp_conversation_cart" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_whatsapp_conversation_cart_state_expires_at" ON "whatsapp_conversation_cart" ("state", "expires_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "whatsapp_inbox_event" ("id" text not null, "instance_id" text not null, "waba_id" text not null, "message_id" text not null, "event_type" text check ("event_type" in ('order', 'message', 'status', 'unknown')) not null, "payload" jsonb not null, "processing_status" text check ("processing_status" in ('pending', 'processing', 'processed', 'failed', 'ignored')) not null default 'pending', "attempts" integer not null default 0, "last_error" text null, "processed_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "whatsapp_inbox_event_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_whatsapp_inbox_event_deleted_at" ON "whatsapp_inbox_event" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_whatsapp_inbox_event_instance_id_waba_id_message_id_unique" ON "whatsapp_inbox_event" ("instance_id", "waba_id", "message_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_whatsapp_inbox_event_processing_status" ON "whatsapp_inbox_event" ("processing_status") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "whatsapp_order_intent" ("id" text not null, "intent_key" text not null, "inbox_event_id" text not null, "instance_id" text not null, "waba_id" text not null, "message_id" text not null, "customer_key" text not null, "catalog_id" text null, "items" jsonb not null, "meta_total" integer not null, "currency_code" text not null, "recalculated_total" integer null, "cart_id" text null, "reservation_ids" jsonb not null, "checkout_url" text null, "expires_at" timestamptz not null, "status" text check ("status" in ('pending', 'ready', 'failed', 'expired', 'completed')) not null default 'pending', "failure_code" text null, "failure_message" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "whatsapp_order_intent_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_whatsapp_order_intent_intent_key_unique" ON "whatsapp_order_intent" ("intent_key") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_whatsapp_order_intent_deleted_at" ON "whatsapp_order_intent" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_whatsapp_order_intent_status_expires_at" ON "whatsapp_order_intent" ("status", "expires_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_whatsapp_order_intent_cart_id" ON "whatsapp_order_intent" ("cart_id") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "whatsapp_outbox_event" ("id" text not null, "event_key" text not null, "topic" text not null, "payload" jsonb not null, "status" text check ("status" in ('pending', 'processing', 'sent', 'failed', 'dead')) not null default 'pending', "attempts" integer not null default 0, "available_at" timestamptz not null, "lease_until" timestamptz null, "last_error" text null, "sent_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "whatsapp_outbox_event_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_whatsapp_outbox_event_event_key_unique" ON "whatsapp_outbox_event" ("event_key") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_whatsapp_outbox_event_deleted_at" ON "whatsapp_outbox_event" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_whatsapp_outbox_event_status_available_at" ON "whatsapp_outbox_event" ("status", "available_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "whatsapp_product_retailer_mapping" ("id" text not null, "mapping_key" text not null, "instance_id" text not null, "catalog_id" text null, "product_retailer_id" text not null, "variant_id" text not null, "sku" text not null, "active" boolean not null default true, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "whatsapp_product_retailer_mapping_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_whatsapp_product_retailer_mapping_mapping_key_unique" ON "whatsapp_product_retailer_mapping" ("mapping_key") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_whatsapp_product_retailer_mapping_deleted_at" ON "whatsapp_product_retailer_mapping" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_whatsapp_product_retailer_mapping_instance_id_catalog_id_product_retailer_id" ON "whatsapp_product_retailer_mapping" ("instance_id", "catalog_id", "product_retailer_id") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "whatsapp_stripe_event" ("id" text not null, "stripe_event_id" text not null, "event_type" text not null, "intent_id" text null, "payload" jsonb not null, "status" text check ("status" in ('received', 'processed', 'ignored', 'failed')) not null default 'received', "last_error" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "whatsapp_stripe_event_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_whatsapp_stripe_event_stripe_event_id_unique" ON "whatsapp_stripe_event" ("stripe_event_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_whatsapp_stripe_event_deleted_at" ON "whatsapp_stripe_event" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "whatsapp_conversation_cart" cascade;`);

    this.addSql(`drop table if exists "whatsapp_inbox_event" cascade;`);

    this.addSql(`drop table if exists "whatsapp_order_intent" cascade;`);

    this.addSql(`drop table if exists "whatsapp_outbox_event" cascade;`);

    this.addSql(`drop table if exists "whatsapp_product_retailer_mapping" cascade;`);

    this.addSql(`drop table if exists "whatsapp_stripe_event" cascade;`);
  }

}
