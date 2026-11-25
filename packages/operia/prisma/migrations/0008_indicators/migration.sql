-- Valeurs des indicateurs (saisies ou importées)
CREATE TABLE "KpiValue" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "businessId" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "value" REAL NOT NULL,
    "at" DATETIME NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "KpiValue_entityId_fkey" FOREIGN KEY ("entityId") REFERENCES "Entity" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "KpiValue_entityId_at_idx" ON "KpiValue"("entityId", "at");
CREATE INDEX "KpiValue_businessId_at_idx" ON "KpiValue"("businessId", "at");
