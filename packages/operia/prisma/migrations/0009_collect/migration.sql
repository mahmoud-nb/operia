-- Lecture automatique des résultats par les connecteurs
ALTER TABLE "Outcome" ADD COLUMN "collectAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Outcome" ADD COLUMN "collectedAt" DATETIME;
