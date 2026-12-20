-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "condition" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "gate" BOOLEAN NOT NULL DEFAULT false;

