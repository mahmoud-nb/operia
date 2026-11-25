-- Choix du modèle de chaque exécution : stratégie, source, replis, escalade.
ALTER TABLE "Run" ADD COLUMN "routing" JSONB NOT NULL DEFAULT '{}';
