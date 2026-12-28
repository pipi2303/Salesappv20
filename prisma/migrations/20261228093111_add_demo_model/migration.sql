-- CreateTable
CREATE TABLE "demos" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "lead_name" TEXT NOT NULL,
    "company" TEXT NOT NULL,
    "client_name" TEXT,
    "date" TIMESTAMP(3) NOT NULL,
    "time" TEXT NOT NULL,
    "duration" INTEGER NOT NULL DEFAULT 60,
    "presenter" TEXT NOT NULL,
    "product" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "meeting_link" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "attendees" JSONB,
    "resources" JSONB,
    "buffer_time" JSONB,
    "rating" INTEGER,
    "review_text" TEXT,
    "reviewer_name" TEXT,
    "review_date" TIMESTAMP(3),
    "reschedule_history" JSONB,
    "conflicts" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "demos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "demos_status_idx" ON "demos"("status");

-- CreateIndex
CREATE INDEX "demos_date_idx" ON "demos"("date");
