-- CreateTable
CREATE TABLE `ReviewLink` (
    `id` VARCHAR(191) NOT NULL,
    `businessId` VARCHAR(191) NOT NULL,
    `recipient` LONGTEXT NOT NULL,
    `sender` LONGTEXT NOT NULL DEFAULT (''),
    `message` LONGTEXT NOT NULL DEFAULT (''),
    `hash` VARCHAR(191) NOT NULL,
    `code` LONGTEXT NOT NULL,
    `createdBy` LONGTEXT NOT NULL DEFAULT ('user'),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expiresAt` DATETIME(3) NOT NULL,
    `revokedAt` DATETIME(3) NULL,
    `seenAt` DATETIME(3) NULL,

    UNIQUE INDEX `ReviewLink_hash_key`(`hash`),
    INDEX `ReviewLink_businessId_createdAt_idx`(`businessId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ReviewItem` (
    `id` VARCHAR(191) NOT NULL,
    `linkId` VARCHAR(191) NOT NULL,
    `approvalId` VARCHAR(191) NOT NULL,
    `answer` LONGTEXT NOT NULL DEFAULT (''),
    `comment` LONGTEXT NOT NULL DEFAULT (''),
    `content` LONGTEXT NOT NULL DEFAULT (''),
    `source` LONGTEXT NOT NULL DEFAULT ('link'),
    `answeredAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ReviewItem_approvalId_idx`(`approvalId`),
    UNIQUE INDEX `ReviewItem_linkId_approvalId_key`(`linkId`, `approvalId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `ReviewLink` ADD CONSTRAINT `ReviewLink_businessId_fkey` FOREIGN KEY (`businessId`) REFERENCES `Business`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReviewItem` ADD CONSTRAINT `ReviewItem_linkId_fkey` FOREIGN KEY (`linkId`) REFERENCES `ReviewLink`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

