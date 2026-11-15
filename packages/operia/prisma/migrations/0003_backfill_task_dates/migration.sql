-- Complète les tâches créées avant l'ajout des dates.

-- Date de réalisation : à défaut, la dernière modification de la tâche terminée.
UPDATE "Task"
SET "completedAt" = "updatedAt"
WHERE "status" = 'done' AND "completedAt" IS NULL;

-- Échéance proposée d'après l'horizon, comptée depuis la création de la tâche :
-- un mois pour « maintenant », trois mois pour « ensuite ». Modifiable ensuite.
UPDATE "Task"
SET "dueDate" = strftime('%Y-%m-%dT%H:%M:%f+00:00', "createdAt", '+30 days')
WHERE "dueDate" IS NULL AND "horizon" = 'now' AND "status" IN ('todo', 'in_progress');

UPDATE "Task"
SET "dueDate" = strftime('%Y-%m-%dT%H:%M:%f+00:00', "createdAt", '+90 days')
WHERE "dueDate" IS NULL AND "horizon" = 'next' AND "status" IN ('todo', 'in_progress');
