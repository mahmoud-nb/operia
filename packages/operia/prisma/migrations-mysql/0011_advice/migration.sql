-- CreateTable
CREATE TABLE `Advice` (
    `id` VARCHAR(191) NOT NULL,
    `businessId` VARCHAR(191) NOT NULL,
    `subject` VARCHAR(191) NOT NULL,
    `subjectId` VARCHAR(191) NOT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'pending',
    `verdict` LONGTEXT NOT NULL DEFAULT (''),
    `summary` LONGTEXT NOT NULL DEFAULT (''),
    `points` JSON NOT NULL,
    `suggestion` LONGTEXT NOT NULL DEFAULT (''),
    `sources` JSON NOT NULL,
    `runId` LONGTEXT NULL,
    `error` LONGTEXT NOT NULL DEFAULT (''),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Advice_businessId_status_idx`(`businessId`, `status`),
    UNIQUE INDEX `Advice_subject_subjectId_key`(`subject`, `subjectId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `Advice` ADD CONSTRAINT `Advice_businessId_fkey` FOREIGN KEY (`businessId`) REFERENCES `Business`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

