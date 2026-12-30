ALTER TABLE "quotations" ADD COLUMN "discount_approval_id" TEXT;
CREATE UNIQUE INDEX "quotations_discount_approval_id_key" ON "quotations"("discount_approval_id");
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_discount_approval_id_fkey"
 FOREIGN KEY ("discount_approval_id") REFERENCES "discount_approval_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
