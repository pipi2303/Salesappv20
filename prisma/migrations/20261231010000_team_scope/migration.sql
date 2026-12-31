ALTER TABLE "users" ADD COLUMN "manager_id" TEXT REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "users_manager_id_idx" ON "users"("manager_id");
ALTER TABLE "demos" ADD COLUMN "created_by_id" TEXT;
