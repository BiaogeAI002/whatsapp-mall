import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261203112042 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "whatsapp_inbox_event" drop constraint if exists "whatsapp_inbox_event_processing_status_check";`);

    this.addSql(`alter table if exists "whatsapp_inbox_event" add column if not exists "claim_owner" text null;`);
    this.addSql(`alter table if exists "whatsapp_inbox_event" add constraint "whatsapp_inbox_event_processing_status_check" check("processing_status" in ('pending', 'processing', 'processed', 'failed', 'ignored', 'dead'));`);

    this.addSql(`alter table if exists "whatsapp_order_intent" add column if not exists "payment_intent_status" text null, add column if not exists "payment_intent_amount" integer null, add column if not exists "payment_intent_currency" text null, add column if not exists "late_payment_action" text null, add column if not exists "refund_id" text null, add column if not exists "refunded_at" timestamptz null, add column if not exists "expiry_blocked_reason" text null, add column if not exists "payment_last_error" text null;`);

    this.addSql(`alter table if exists "whatsapp_outbox_event" add column if not exists "claim_owner" text null;`);

    this.addSql(`alter table if exists "whatsapp_stripe_event" add column if not exists "claim_owner" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "whatsapp_inbox_event" drop constraint if exists "whatsapp_inbox_event_processing_status_check";`);

    this.addSql(`alter table if exists "whatsapp_inbox_event" drop column if exists "claim_owner";`);

    this.addSql(`alter table if exists "whatsapp_inbox_event" add constraint "whatsapp_inbox_event_processing_status_check" check("processing_status" in ('pending', 'processing', 'processed', 'failed', 'ignored'));`);

    this.addSql(`alter table if exists "whatsapp_order_intent" drop column if exists "payment_intent_status", drop column if exists "payment_intent_amount", drop column if exists "payment_intent_currency", drop column if exists "late_payment_action", drop column if exists "refund_id", drop column if exists "refunded_at", drop column if exists "expiry_blocked_reason", drop column if exists "payment_last_error";`);

    this.addSql(`alter table if exists "whatsapp_outbox_event" drop column if exists "claim_owner";`);

    this.addSql(`alter table if exists "whatsapp_stripe_event" drop column if exists "claim_owner";`);
  }

}
