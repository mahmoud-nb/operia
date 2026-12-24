-- AlterTable
ALTER TABLE `Business` ADD COLUMN `budget` DOUBLE NULL,
    ADD COLUMN `budgetAlert` INTEGER NOT NULL DEFAULT 80,
    ADD COLUMN `budgetStop` BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE `Report` (
    `id` VARCHAR(191) NOT NULL,
    `businessId` VARCHAR(191) NOT NULL,
    `title` LONGTEXT NOT NULL,
    `language` LONGTEXT NOT NULL DEFAULT ('fr'),
    `periodFrom` DATETIME(3) NOT NULL,
    `periodTo` DATETIME(3) NOT NULL,
    `intro` LONGTEXT NOT NULL DEFAULT (''),
    `next` LONGTEXT NOT NULL DEFAULT (''),
    `author` LONGTEXT NOT NULL DEFAULT (''),
    `sections` JSON NOT NULL,
    `data` JSON NOT NULL,
    `origin` LONGTEXT NOT NULL DEFAULT ('user'),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Report_businessId_createdAt_idx`(`businessId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Routine` (
    `id` VARCHAR(191) NOT NULL,
    `businessId` VARCHAR(191) NULL,
    `name` LONGTEXT NOT NULL,
    `description` LONGTEXT NOT NULL DEFAULT (''),
    `steps` JSON NOT NULL,
    `targets` JSON NOT NULL,
    `every` LONGTEXT NOT NULL DEFAULT ('manual'),
    `day` INTEGER NOT NULL DEFAULT 1,
    `hour` INTEGER NOT NULL DEFAULT 8,
    `enabled` BOOLEAN NOT NULL DEFAULT false,
    `enabledAt` DATETIME(3) NULL,
    `lastRunAt` DATETIME(3) NULL,
    `origin` LONGTEXT NOT NULL DEFAULT ('user'),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Routine_businessId_idx`(`businessId`),
    INDEX `Routine_enabled_idx`(`enabled`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `RoutineRun` (
    `id` VARCHAR(191) NOT NULL,
    `routineId` VARCHAR(191) NOT NULL,
    `businessId` VARCHAR(191) NOT NULL,
    `trigger` LONGTEXT NOT NULL DEFAULT ('manual'),
    `status` VARCHAR(191) NOT NULL DEFAULT 'queued',
    `steps` JSON NOT NULL,
    `missionId` VARCHAR(191) NULL,
    `error` LONGTEXT NOT NULL DEFAULT (''),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `startedAt` DATETIME(3) NULL,
    `finishedAt` DATETIME(3) NULL,

    INDEX `RoutineRun_businessId_createdAt_idx`(`businessId`, `createdAt`),
    INDEX `RoutineRun_routineId_idx`(`routineId`),
    INDEX `RoutineRun_status_idx`(`status`),
    INDEX `RoutineRun_missionId_idx`(`missionId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `Report` ADD CONSTRAINT `Report_businessId_fkey` FOREIGN KEY (`businessId`) REFERENCES `Business`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Routine` ADD CONSTRAINT `Routine_businessId_fkey` FOREIGN KEY (`businessId`) REFERENCES `Business`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RoutineRun` ADD CONSTRAINT `RoutineRun_routineId_fkey` FOREIGN KEY (`routineId`) REFERENCES `Routine`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RoutineRun` ADD CONSTRAINT `RoutineRun_businessId_fkey` FOREIGN KEY (`businessId`) REFERENCES `Business`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

