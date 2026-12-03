import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261203113845 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "whatsapp_payment_intent_mapping" drop constraint if exists "whatsapp_payment_intent_mapping_payment_intent_id_unique";`);
    this.addSql(`create table if not exists "whatsapp_payment_intent_mapping" ("id" text not null, "payment_intent_id" text not null, "intent_id" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "whatsapp_payment_intent_mapping_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_whatsapp_payment_intent_mapping_payment_intent_id_unique" ON "whatsapp_payment_intent_mapping" ("payment_intent_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_whatsapp_payment_intent_mapping_deleted_at" ON "whatsapp_payment_intent_mapping" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_whatsapp_payment_intent_mapping_intent_id" ON "whatsapp_payment_intent_mapping" ("intent_id") WHERE deleted_at IS NULL;`);

    this.addSql(`alter table if exists "whatsapp_order_intent" drop constraint if exists "whatsapp_order_intent_status_check";`);

    this.addSql(`alter table if exists "whatsapp_order_intent" add constraint "whatsapp_order_intent_status_check" check("status" in ('pending', 'ready', 'failed', 'expired', 'completed', 'manual_review'));`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "whatsapp_payment_intent_mapping" cascade;`);

    this.addSql(`alter table if exists "whatsapp_order_intent" drop constraint if exists "whatsapp_order_intent_status_check";`);
    this.addSql(`update "whatsapp_order_intent" set "status" = 'failed' where "status" = 'manual_review';`);

    this.addSql(`alter table if exists "whatsapp_order_intent" add constraint "whatsapp_order_intent_status_check" check("status" in ('pending', 'ready', 'failed', 'expired', 'completed'));`);
  }

}
