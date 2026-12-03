-- CreateIndex
CREATE INDEX IF NOT EXISTS "Entry_partnerId_voidedAt_entryDate_idx" ON "Entry"("partnerId", "voidedAt", "entryDate");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Entry_partnerId_createdAt_idx" ON "Entry"("partnerId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PeriodClosing_partnerId_status_periodEnd_idx" ON "PeriodClosing"("partnerId", "status", "periodEnd");
