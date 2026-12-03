import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261203115045 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "whatsapp_payment_intent_mapping" add column if not exists "session_id" text null, add column if not exists "cart_id" text null, add column if not exists "instance_id" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "whatsapp_payment_intent_mapping" drop column if exists "session_id", drop column if exists "cart_id", drop column if exists "instance_id";`);
  }

}
