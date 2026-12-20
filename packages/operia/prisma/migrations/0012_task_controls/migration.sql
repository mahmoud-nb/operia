-- Contrôle de l'exécution des missions : pause avant une étape (validation de
-- l'utilisateur) et condition sur les résultats précédents, vérifiée par l'orchestrateur.
ALTER TABLE "Task" ADD COLUMN "gate" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Task" ADD COLUMN "condition" TEXT NOT NULL DEFAULT '';
