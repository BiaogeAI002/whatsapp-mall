import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261203104622 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "whatsapp_order_intent" drop constraint if exists "whatsapp_order_intent_stripe_payment_intent_id_unique";`);
    this.addSql(`alter table if exists "whatsapp_inbox_event" drop constraint if exists "whatsapp_inbox_event_processing_status_check";`);

    this.addSql(`alter table if exists "whatsapp_stripe_event" drop constraint if exists "whatsapp_stripe_event_status_check";`);

    this.addSql(`drop index if exists "IDX_whatsapp_inbox_event_processing_status";`);

    this.addSql(`alter table if exists "whatsapp_inbox_event" add column if not exists "lease_until" timestamptz null;`);
    this.addSql(`alter table if exists "whatsapp_inbox_event" add constraint "whatsapp_inbox_event_processing_status_check" check("processing_status" in ('pending', 'processing', 'processed', 'failed', 'ignored'));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_whatsapp_inbox_event_processing_status_lease_until" ON "whatsapp_inbox_event" ("processing_status", "lease_until") WHERE deleted_at IS NULL;`);

    this.addSql(`alter table if exists "whatsapp_order_intent" add column if not exists "checkout_nonce_hash" text null, add column if not exists "checkout_nonce_consumed_at" timestamptz null, add column if not exists "payment_session_id" text null, add column if not exists "stripe_payment_intent_id" text null, add column if not exists "completed_order_id" text null;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_whatsapp_order_intent_stripe_payment_intent_id_unique" ON "whatsapp_order_intent" ("stripe_payment_intent_id") WHERE stripe_payment_intent_id IS NOT NULL AND deleted_at IS NULL;`);

    this.addSql(`alter table if exists "whatsapp_stripe_event" add column if not exists "attempts" integer not null default 0, add column if not exists "available_at" timestamptz null, add column if not exists "lease_until" timestamptz null, add column if not exists "processed_at" timestamptz null;`);
    this.addSql(`update "whatsapp_stripe_event" set "available_at" = coalesce("created_at", now()) where "available_at" is null;`);
    this.addSql(`alter table if exists "whatsapp_stripe_event" alter column "available_at" set not null;`);
    this.addSql(`alter table if exists "whatsapp_stripe_event" add constraint "whatsapp_stripe_event_status_check" check("status" in ('received', 'processing', 'processed', 'ignored', 'failed', 'dead'));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_whatsapp_stripe_event_status_available_at" ON "whatsapp_stripe_event" ("status", "available_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "whatsapp_inbox_event" drop constraint if exists "whatsapp_inbox_event_processing_status_check";`);

    this.addSql(`alter table if exists "whatsapp_stripe_event" drop constraint if exists "whatsapp_stripe_event_status_check";`);

    this.addSql(`drop index if exists "IDX_whatsapp_inbox_event_processing_status_lease_until";`);
    this.addSql(`alter table if exists "whatsapp_inbox_event" drop column if exists "lease_until";`);

    this.addSql(`alter table if exists "whatsapp_inbox_event" add constraint "whatsapp_inbox_event_processing_status_check" check("processing_status" in ('pending', 'processed', 'failed', 'ignored'));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_whatsapp_inbox_event_processing_status" ON "whatsapp_inbox_event" ("processing_status") WHERE deleted_at IS NULL;`);

    this.addSql(`drop index if exists "IDX_whatsapp_order_intent_stripe_payment_intent_id_unique";`);
    this.addSql(`alter table if exists "whatsapp_order_intent" drop column if exists "checkout_nonce_hash", drop column if exists "checkout_nonce_consumed_at", drop column if exists "payment_session_id", drop column if exists "stripe_payment_intent_id", drop column if exists "completed_order_id";`);

    this.addSql(`drop index if exists "IDX_whatsapp_stripe_event_status_available_at";`);
    this.addSql(`alter table if exists "whatsapp_stripe_event" drop column if exists "attempts", drop column if exists "available_at", drop column if exists "lease_until", drop column if exists "processed_at";`);

    this.addSql(`alter table if exists "whatsapp_stripe_event" add constraint "whatsapp_stripe_event_status_check" check("status" in ('received', 'processed', 'ignored', 'failed'));`);
  }

}
