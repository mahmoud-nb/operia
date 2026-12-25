-- Mode équipe : qui a décidé d'une validation. Colonne ajoutée par ALTER TABLE :
-- recréer « Approval » (proposition de Prisma) est inutile et risqué.
ALTER TABLE "Approval" ADD COLUMN "decidedBy" TEXT NOT NULL DEFAULT '';
