ALTER TABLE "contracts" ADD COLUMN "created_by_id" TEXT;
ALTER TABLE "leads" ADD COLUMN "created_by_id" TEXT;
ALTER TABLE "territories" ADD COLUMN "assigned_user_id" TEXT;
ALTER TABLE "clients" ADD COLUMN "requested_discount" DECIMAL(5,2);
