-- Budget mensuel d'un business, rapports d'activité et routines.
-- Colonnes ajoutées par ALTER TABLE : recréer « Business » (proposition de Prisma)
-- supprimerait en cascade tout ce qui en dépend.
ALTER TABLE "Business" ADD COLUMN "budget" REAL;
ALTER TABLE "Business" ADD COLUMN "budgetAlert" INTEGER NOT NULL DEFAULT 80;
ALTER TABLE "Business" ADD COLUMN "budgetStop" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "Report" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "businessId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'fr',
    "periodFrom" DATETIME NOT NULL,
    "periodTo" DATETIME NOT NULL,
    "intro" TEXT NOT NULL DEFAULT '',
    "next" TEXT NOT NULL DEFAULT '',
    "author" TEXT NOT NULL DEFAULT '',
    "sections" JSONB NOT NULL DEFAULT '[]',
    "data" JSONB NOT NULL DEFAULT '{}',
    "origin" TEXT NOT NULL DEFAULT 'user',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Report_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Routine" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "businessId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "steps" JSONB NOT NULL DEFAULT '[]',
    "targets" JSONB NOT NULL DEFAULT '[]',
    "every" TEXT NOT NULL DEFAULT 'manual',
    "day" INTEGER NOT NULL DEFAULT 1,
    "hour" INTEGER NOT NULL DEFAULT 8,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "enabledAt" DATETIME,
    "lastRunAt" DATETIME,
    "origin" TEXT NOT NULL DEFAULT 'user',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Routine_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "RoutineRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "routineId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "trigger" TEXT NOT NULL DEFAULT 'manual',
    "status" TEXT NOT NULL DEFAULT 'queued',
    "steps" JSONB NOT NULL DEFAULT '[]',
    "missionId" TEXT,
    "error" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    CONSTRAINT "RoutineRun_routineId_fkey" FOREIGN KEY ("routineId") REFERENCES "Routine" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RoutineRun_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "Report_businessId_createdAt_idx" ON "Report"("businessId", "createdAt");

-- CreateIndex
CREATE INDEX "Routine_businessId_idx" ON "Routine"("businessId");

-- CreateIndex
CREATE INDEX "Routine_enabled_idx" ON "Routine"("enabled");

-- CreateIndex
CREATE INDEX "RoutineRun_businessId_createdAt_idx" ON "RoutineRun"("businessId", "createdAt");

-- CreateIndex
CREATE INDEX "RoutineRun_routineId_idx" ON "RoutineRun"("routineId");

-- CreateIndex
CREATE INDEX "RoutineRun_status_idx" ON "RoutineRun"("status");

-- CreateIndex
CREATE INDEX "RoutineRun_missionId_idx" ON "RoutineRun"("missionId");

