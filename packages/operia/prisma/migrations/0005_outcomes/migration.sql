-- CreateTable
CREATE TABLE "Outcome" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "businessId" TEXT NOT NULL,
    "approvalId" TEXT,
    "kind" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT '',
    "title" TEXT NOT NULL DEFAULT '',
    "agentSlug" TEXT NOT NULL DEFAULT '',
    "skillSlug" TEXT NOT NULL DEFAULT '',
    "model" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "metrics" JSONB NOT NULL DEFAULT '{}',
    "note" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT '',
    "dueAt" DATETIME NOT NULL,
    "notifiedAt" DATETIME,
    "measuredAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Outcome_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "Outcome_approvalId_key" ON "Outcome"("approvalId");

-- CreateIndex
CREATE INDEX "Outcome_businessId_status_idx" ON "Outcome"("businessId", "status");


-- Publications et emails réalisés ces 30 derniers jours : résultats à mesurer dès maintenant.
INSERT INTO "Outcome" ("id", "businessId", "approvalId", "kind", "channel", "title", "agentSlug", "status", "metrics", "note", "source", "dueAt", "createdAt", "updatedAt")
SELECT
  lower(hex(randomblob(12))),
  a."businessId",
  a."id",
  a."type",
  COALESCE(json_extract(a."payload", '$.channel'), ''),
  a."title",
  a."agentSlug",
  'pending',
  '{}',
  '',
  '',
  strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'),
  strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'),
  strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')
FROM "Approval" a
WHERE a."type" IN ('publication', 'email')
  AND a."status" IN ('executed', 'done_manually')
  AND a."decidedAt" >= strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now', '-30 days');
