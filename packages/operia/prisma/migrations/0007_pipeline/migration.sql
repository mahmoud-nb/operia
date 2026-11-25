-- Pipeline commercial : étape de chaque prospect, historique des changements,
-- et lien entre un résultat mesuré (email) et le prospect visé.
ALTER TABLE "Entity" ADD COLUMN "stage" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Entity" ADD COLUMN "stageAt" DATETIME;
ALTER TABLE "Outcome" ADD COLUMN "entityId" TEXT;

CREATE TABLE "StageChange" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "businessId" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "from" TEXT NOT NULL DEFAULT '',
    "to" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'user',
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StageChange_entityId_fkey" FOREIGN KEY ("entityId") REFERENCES "Entity" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "StageChange_businessId_createdAt_idx" ON "StageChange"("businessId", "createdAt");
CREATE INDEX "StageChange_entityId_idx" ON "StageChange"("entityId");
