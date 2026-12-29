-- CreateTable
CREATE TABLE "workspace_items" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "content" TEXT NOT NULL DEFAULT '',
    "destination" TEXT NOT NULL DEFAULT '',
    "topic" TEXT NOT NULL DEFAULT '',
    "frequency" TEXT NOT NULL DEFAULT 'manual',
    "nextRun" TIMESTAMP(3),
    "lastRun" TIMESTAMP(3),
    "result" JSONB,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workspace_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "workspace_items_ownerId_kind_idx" ON "workspace_items"("ownerId", "kind");

-- CreateIndex
CREATE INDEX "workspace_items_nextRun_idx" ON "workspace_items"("nextRun");

-- AddForeignKey
ALTER TABLE "workspace_items" ADD CONSTRAINT "workspace_items_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
