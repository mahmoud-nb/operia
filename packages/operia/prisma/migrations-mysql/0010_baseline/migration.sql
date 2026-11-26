-- MySQL / MariaDB : état initial, équivalent aux migrations SQLite 0001 à 0010.
-- CreateTable
CREATE TABLE `Business` (
    `id` VARCHAR(191) NOT NULL,
    `code` VARCHAR(191) NOT NULL,
    `name` LONGTEXT NOT NULL,
    `brand` LONGTEXT NOT NULL DEFAULT (''),
    `tagline` LONGTEXT NOT NULL DEFAULT (''),
    `activity` LONGTEXT NOT NULL DEFAULT (''),
    `mission` LONGTEXT NOT NULL DEFAULT (''),
    `vision` LONGTEXT NOT NULL DEFAULT (''),
    `values` LONGTEXT NOT NULL DEFAULT (''),
    `country` LONGTEXT NOT NULL DEFAULT (''),
    `language` LONGTEXT NOT NULL DEFAULT ('fr'),
    `website` LONGTEXT NOT NULL DEFAULT (''),
    `template` LONGTEXT NOT NULL DEFAULT ('generic'),
    `status` LONGTEXT NOT NULL DEFAULT ('draft'),
    `summary` LONGTEXT NOT NULL DEFAULT (''),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Business_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Source` (
    `id` VARCHAR(191) NOT NULL,
    `businessId` VARCHAR(191) NOT NULL,
    `type` LONGTEXT NOT NULL,
    `uri` LONGTEXT NOT NULL,
    `title` LONGTEXT NOT NULL DEFAULT (''),
    `status` LONGTEXT NOT NULL DEFAULT ('pending'),
    `content` LONGTEXT NOT NULL DEFAULT (''),
    `meta` JSON NOT NULL,
    `error` LONGTEXT NOT NULL DEFAULT (''),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `scannedAt` DATETIME(3) NULL,

    INDEX `Source_businessId_idx`(`businessId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `MemoryChunk` (
    `id` VARCHAR(191) NOT NULL,
    `businessId` VARCHAR(191) NOT NULL,
    `kind` VARCHAR(191) NOT NULL,
    `ref` VARCHAR(255) NOT NULL,
    `position` INTEGER NOT NULL DEFAULT 0,
    `title` LONGTEXT NOT NULL DEFAULT (''),
    `text` LONGTEXT NOT NULL,
    `hash` LONGTEXT NOT NULL,
    `model` LONGTEXT NOT NULL DEFAULT (''),
    `vector` LONGTEXT NOT NULL DEFAULT (''),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `MemoryChunk_businessId_kind_ref_idx`(`businessId`, `kind`, `ref`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Entity` (
    `id` VARCHAR(191) NOT NULL,
    `businessId` VARCHAR(191) NOT NULL,
    `type` VARCHAR(191) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `summary` LONGTEXT NOT NULL DEFAULT (''),
    `data` JSON NOT NULL,
    `status` LONGTEXT NOT NULL DEFAULT ('active'),
    `origin` LONGTEXT NOT NULL DEFAULT ('user'),
    `stage` LONGTEXT NOT NULL DEFAULT (''),
    `stageAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Entity_businessId_type_idx`(`businessId`, `type`),
    UNIQUE INDEX `Entity_businessId_type_name_key`(`businessId`, `type`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Relation` (
    `id` VARCHAR(191) NOT NULL,
    `businessId` VARCHAR(191) NOT NULL,
    `fromId` VARCHAR(191) NOT NULL,
    `toId` VARCHAR(191) NOT NULL,
    `type` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `Relation_businessId_idx`(`businessId`),
    UNIQUE INDEX `Relation_fromId_toId_type_key`(`fromId`, `toId`, `type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Question` (
    `id` VARCHAR(191) NOT NULL,
    `businessId` VARCHAR(191) NOT NULL,
    `topic` LONGTEXT NOT NULL,
    `question` LONGTEXT NOT NULL,
    `why` LONGTEXT NOT NULL DEFAULT (''),
    `priority` INTEGER NOT NULL DEFAULT 2,
    `answer` LONGTEXT NOT NULL DEFAULT (''),
    `status` VARCHAR(191) NOT NULL DEFAULT 'open',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `answeredAt` DATETIME(3) NULL,

    INDEX `Question_businessId_status_idx`(`businessId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Agent` (
    `id` VARCHAR(191) NOT NULL,
    `businessId` VARCHAR(191) NOT NULL,
    `slug` VARCHAR(191) NOT NULL,
    `name` LONGTEXT NOT NULL,
    `department` LONGTEXT NOT NULL,
    `role` LONGTEXT NOT NULL DEFAULT (''),
    `mission` LONGTEXT NOT NULL DEFAULT (''),
    `instructions` LONGTEXT NOT NULL DEFAULT (''),
    `modelTier` LONGTEXT NOT NULL DEFAULT ('balanced'),
    `model` LONGTEXT NOT NULL DEFAULT (''),
    `skills` JSON NOT NULL,
    `tools` JSON NOT NULL,
    `connectors` JSON NOT NULL,
    `permission` LONGTEXT NOT NULL DEFAULT ('prepare'),
    `criteria` JSON NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `origin` LONGTEXT NOT NULL DEFAULT ('builtin'),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Agent_businessId_slug_key`(`businessId`, `slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AgentVersion` (
    `id` VARCHAR(191) NOT NULL,
    `agentId` VARCHAR(191) NOT NULL,
    `version` INTEGER NOT NULL,
    `snapshot` JSON NOT NULL,
    `reason` LONGTEXT NOT NULL DEFAULT (''),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `AgentVersion_agentId_idx`(`agentId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Skill` (
    `id` VARCHAR(191) NOT NULL,
    `businessId` VARCHAR(191) NOT NULL,
    `slug` VARCHAR(191) NOT NULL,
    `name` LONGTEXT NOT NULL,
    `description` LONGTEXT NOT NULL DEFAULT (''),
    `category` LONGTEXT NOT NULL DEFAULT ('general'),
    `content` LONGTEXT NOT NULL DEFAULT (''),
    `tools` JSON NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `origin` LONGTEXT NOT NULL DEFAULT ('builtin'),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Skill_businessId_slug_key`(`businessId`, `slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Conversation` (
    `id` VARCHAR(191) NOT NULL,
    `businessId` VARCHAR(191) NOT NULL,
    `title` LONGTEXT NOT NULL DEFAULT ('Nouvelle conversation'),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Conversation_businessId_idx`(`businessId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Message` (
    `id` VARCHAR(191) NOT NULL,
    `conversationId` VARCHAR(191) NOT NULL,
    `role` LONGTEXT NOT NULL,
    `kind` LONGTEXT NOT NULL DEFAULT ('text'),
    `content` LONGTEXT NOT NULL,
    `meta` JSON NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `Message_conversationId_idx`(`conversationId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Mission` (
    `id` VARCHAR(191) NOT NULL,
    `businessId` VARCHAR(191) NOT NULL,
    `conversationId` LONGTEXT NULL,
    `title` LONGTEXT NOT NULL,
    `objective` LONGTEXT NOT NULL DEFAULT (''),
    `rationale` LONGTEXT NOT NULL DEFAULT (''),
    `deliverables` JSON NOT NULL,
    `workflow` LONGTEXT NOT NULL DEFAULT (''),
    `status` VARCHAR(191) NOT NULL DEFAULT 'proposed',
    `summary` LONGTEXT NOT NULL DEFAULT (''),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `startedAt` DATETIME(3) NULL,
    `finishedAt` DATETIME(3) NULL,

    INDEX `Mission_businessId_status_idx`(`businessId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Task` (
    `id` VARCHAR(191) NOT NULL,
    `businessId` VARCHAR(191) NOT NULL,
    `missionId` VARCHAR(191) NULL,
    `title` LONGTEXT NOT NULL,
    `description` LONGTEXT NOT NULL DEFAULT (''),
    `expected` LONGTEXT NOT NULL DEFAULT (''),
    `agentSlug` LONGTEXT NOT NULL DEFAULT (''),
    `skillSlug` LONGTEXT NOT NULL DEFAULT (''),
    `why` LONGTEXT NOT NULL DEFAULT (''),
    `status` VARCHAR(191) NOT NULL DEFAULT 'todo',
    `priority` INTEGER NOT NULL DEFAULT 2,
    `horizon` LONGTEXT NOT NULL DEFAULT (''),
    `order` INTEGER NOT NULL DEFAULT 0,
    `output` LONGTEXT NOT NULL DEFAULT (''),
    `dueDate` DATETIME(3) NULL,
    `completedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Task_businessId_status_idx`(`businessId`, `status`),
    INDEX `Task_missionId_idx`(`missionId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Run` (
    `id` VARCHAR(191) NOT NULL,
    `businessId` VARCHAR(191) NOT NULL,
    `missionId` LONGTEXT NULL,
    `taskId` LONGTEXT NULL,
    `agentSlug` VARCHAR(191) NOT NULL,
    `skillSlug` LONGTEXT NOT NULL DEFAULT (''),
    `purpose` LONGTEXT NOT NULL DEFAULT ('agent.step'),
    `provider` LONGTEXT NOT NULL DEFAULT (''),
    `model` LONGTEXT NOT NULL DEFAULT (''),
    `status` LONGTEXT NOT NULL DEFAULT ('running'),
    `rationale` LONGTEXT NOT NULL DEFAULT (''),
    `input` LONGTEXT NOT NULL DEFAULT (''),
    `output` LONGTEXT NOT NULL DEFAULT (''),
    `trace` JSON NOT NULL,
    `routing` JSON NOT NULL,
    `error` LONGTEXT NOT NULL DEFAULT (''),
    `inputTokens` INTEGER NOT NULL DEFAULT 0,
    `outputTokens` INTEGER NOT NULL DEFAULT 0,
    `cost` DOUBLE NOT NULL DEFAULT 0,
    `durationMs` INTEGER NOT NULL DEFAULT 0,
    `autoScore` INTEGER NULL,
    `rating` INTEGER NULL,
    `feedback` LONGTEXT NOT NULL DEFAULT (''),
    `startedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `finishedAt` DATETIME(3) NULL,

    INDEX `Run_businessId_startedAt_idx`(`businessId`, `startedAt`),
    INDEX `Run_businessId_agentSlug_idx`(`businessId`, `agentSlug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Approval` (
    `id` VARCHAR(191) NOT NULL,
    `businessId` VARCHAR(191) NOT NULL,
    `missionId` LONGTEXT NULL,
    `taskId` LONGTEXT NULL,
    `runId` LONGTEXT NULL,
    `agentSlug` LONGTEXT NOT NULL DEFAULT (''),
    `type` LONGTEXT NOT NULL,
    `title` LONGTEXT NOT NULL,
    `summary` LONGTEXT NOT NULL DEFAULT (''),
    `payload` JSON NOT NULL,
    `checks` JSON NOT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'pending',
    `note` LONGTEXT NOT NULL DEFAULT (''),
    `result` LONGTEXT NOT NULL DEFAULT (''),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `decidedAt` DATETIME(3) NULL,

    INDEX `Approval_businessId_status_idx`(`businessId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `StageChange` (
    `id` VARCHAR(191) NOT NULL,
    `businessId` VARCHAR(191) NOT NULL,
    `entityId` VARCHAR(191) NOT NULL,
    `from` LONGTEXT NOT NULL DEFAULT (''),
    `to` LONGTEXT NOT NULL,
    `source` LONGTEXT NOT NULL DEFAULT ('user'),
    `note` LONGTEXT NOT NULL DEFAULT (''),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `StageChange_businessId_createdAt_idx`(`businessId`, `createdAt`),
    INDEX `StageChange_entityId_idx`(`entityId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `KpiValue` (
    `id` VARCHAR(191) NOT NULL,
    `businessId` VARCHAR(191) NOT NULL,
    `entityId` VARCHAR(191) NOT NULL,
    `value` DOUBLE NOT NULL,
    `at` DATETIME(3) NOT NULL,
    `source` LONGTEXT NOT NULL DEFAULT ('manual'),
    `note` LONGTEXT NOT NULL DEFAULT (''),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `KpiValue_entityId_at_idx`(`entityId`, `at`),
    INDEX `KpiValue_businessId_at_idx`(`businessId`, `at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Outcome` (
    `id` VARCHAR(191) NOT NULL,
    `businessId` VARCHAR(191) NOT NULL,
    `approvalId` VARCHAR(191) NULL,
    `entityId` LONGTEXT NULL,
    `kind` LONGTEXT NOT NULL,
    `channel` LONGTEXT NOT NULL DEFAULT (''),
    `title` LONGTEXT NOT NULL DEFAULT (''),
    `agentSlug` LONGTEXT NOT NULL DEFAULT (''),
    `skillSlug` LONGTEXT NOT NULL DEFAULT (''),
    `model` LONGTEXT NOT NULL DEFAULT (''),
    `status` VARCHAR(191) NOT NULL DEFAULT 'pending',
    `metrics` JSON NOT NULL,
    `note` LONGTEXT NOT NULL DEFAULT (''),
    `source` LONGTEXT NOT NULL DEFAULT (''),
    `dueAt` DATETIME(3) NOT NULL,
    `notifiedAt` DATETIME(3) NULL,
    `collectAttempts` INTEGER NOT NULL DEFAULT 0,
    `collectedAt` DATETIME(3) NULL,
    `measuredAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Outcome_approvalId_key`(`approvalId`),
    INDEX `Outcome_businessId_status_idx`(`businessId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Decision` (
    `id` VARCHAR(191) NOT NULL,
    `businessId` VARCHAR(191) NOT NULL,
    `title` LONGTEXT NOT NULL,
    `context` LONGTEXT NOT NULL DEFAULT (''),
    `decision` LONGTEXT NOT NULL DEFAULT (''),
    `rationale` LONGTEXT NOT NULL DEFAULT (''),
    `madeBy` LONGTEXT NOT NULL DEFAULT ('user'),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `Decision_businessId_idx`(`businessId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Insight` (
    `id` VARCHAR(191) NOT NULL,
    `businessId` VARCHAR(191) NOT NULL,
    `kind` LONGTEXT NOT NULL,
    `priority` INTEGER NOT NULL DEFAULT 2,
    `title` LONGTEXT NOT NULL,
    `detail` LONGTEXT NOT NULL DEFAULT (''),
    `why` LONGTEXT NOT NULL DEFAULT (''),
    `action` JSON NOT NULL,
    `fingerprint` VARCHAR(191) NOT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'new',
    `origin` LONGTEXT NOT NULL DEFAULT ('advisor'),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Insight_businessId_status_idx`(`businessId`, `status`),
    UNIQUE INDEX `Insight_businessId_fingerprint_key`(`businessId`, `fingerprint`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Hook` (
    `id` VARCHAR(191) NOT NULL,
    `businessId` VARCHAR(191) NOT NULL,
    `slug` VARCHAR(191) NOT NULL,
    `name` LONGTEXT NOT NULL,
    `description` LONGTEXT NOT NULL DEFAULT (''),
    `event` LONGTEXT NOT NULL,
    `action` LONGTEXT NOT NULL,
    `params` JSON NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `origin` LONGTEXT NOT NULL DEFAULT ('builtin'),
    `runs` INTEGER NOT NULL DEFAULT 0,
    `lastRunAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `Hook_businessId_slug_key`(`businessId`, `slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Workflow` (
    `id` VARCHAR(191) NOT NULL,
    `businessId` VARCHAR(191) NOT NULL,
    `slug` VARCHAR(191) NOT NULL,
    `title` LONGTEXT NOT NULL,
    `description` LONGTEXT NOT NULL DEFAULT (''),
    `objective` LONGTEXT NOT NULL DEFAULT (''),
    `params` JSON NOT NULL,
    `steps` JSON NOT NULL,
    `deliverables` JSON NOT NULL,
    `basedOn` LONGTEXT NOT NULL DEFAULT (''),
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Workflow_businessId_slug_key`(`businessId`, `slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `EventLog` (
    `id` VARCHAR(191) NOT NULL,
    `businessId` VARCHAR(191) NULL,
    `type` VARCHAR(191) NOT NULL,
    `actor` LONGTEXT NOT NULL DEFAULT ('system'),
    `payload` JSON NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `EventLog_businessId_createdAt_idx`(`businessId`, `createdAt`),
    INDEX `EventLog_type_idx`(`type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Provider` (
    `id` VARCHAR(191) NOT NULL,
    `name` LONGTEXT NOT NULL,
    `kind` LONGTEXT NOT NULL,
    `baseUrl` LONGTEXT NOT NULL DEFAULT (''),
    `apiKey` LONGTEXT NOT NULL DEFAULT (''),
    `enabled` BOOLEAN NOT NULL DEFAULT false,
    `models` JSON NOT NULL,
    `options` JSON NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Connector` (
    `id` VARCHAR(191) NOT NULL,
    `slug` VARCHAR(191) NOT NULL,
    `name` LONGTEXT NOT NULL,
    `category` LONGTEXT NOT NULL,
    `kind` LONGTEXT NOT NULL,
    `description` LONGTEXT NOT NULL DEFAULT (''),
    `config` JSON NOT NULL,
    `secret` LONGTEXT NOT NULL DEFAULT (''),
    `tools` JSON NOT NULL,
    `status` LONGTEXT NOT NULL DEFAULT ('available'),
    `error` LONGTEXT NOT NULL DEFAULT (''),
    `enabled` BOOLEAN NOT NULL DEFAULT false,
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Connector_slug_key`(`slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Setting` (
    `key` VARCHAR(191) NOT NULL,
    `value` JSON NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `Source` ADD CONSTRAINT `Source_businessId_fkey` FOREIGN KEY (`businessId`) REFERENCES `Business`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `MemoryChunk` ADD CONSTRAINT `MemoryChunk_businessId_fkey` FOREIGN KEY (`businessId`) REFERENCES `Business`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Entity` ADD CONSTRAINT `Entity_businessId_fkey` FOREIGN KEY (`businessId`) REFERENCES `Business`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Relation` ADD CONSTRAINT `Relation_businessId_fkey` FOREIGN KEY (`businessId`) REFERENCES `Business`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Relation` ADD CONSTRAINT `Relation_fromId_fkey` FOREIGN KEY (`fromId`) REFERENCES `Entity`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Relation` ADD CONSTRAINT `Relation_toId_fkey` FOREIGN KEY (`toId`) REFERENCES `Entity`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Question` ADD CONSTRAINT `Question_businessId_fkey` FOREIGN KEY (`businessId`) REFERENCES `Business`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Agent` ADD CONSTRAINT `Agent_businessId_fkey` FOREIGN KEY (`businessId`) REFERENCES `Business`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AgentVersion` ADD CONSTRAINT `AgentVersion_agentId_fkey` FOREIGN KEY (`agentId`) REFERENCES `Agent`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Skill` ADD CONSTRAINT `Skill_businessId_fkey` FOREIGN KEY (`businessId`) REFERENCES `Business`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Conversation` ADD CONSTRAINT `Conversation_businessId_fkey` FOREIGN KEY (`businessId`) REFERENCES `Business`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Message` ADD CONSTRAINT `Message_conversationId_fkey` FOREIGN KEY (`conversationId`) REFERENCES `Conversation`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Mission` ADD CONSTRAINT `Mission_businessId_fkey` FOREIGN KEY (`businessId`) REFERENCES `Business`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Task` ADD CONSTRAINT `Task_businessId_fkey` FOREIGN KEY (`businessId`) REFERENCES `Business`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Task` ADD CONSTRAINT `Task_missionId_fkey` FOREIGN KEY (`missionId`) REFERENCES `Mission`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Run` ADD CONSTRAINT `Run_businessId_fkey` FOREIGN KEY (`businessId`) REFERENCES `Business`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Approval` ADD CONSTRAINT `Approval_businessId_fkey` FOREIGN KEY (`businessId`) REFERENCES `Business`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `StageChange` ADD CONSTRAINT `StageChange_entityId_fkey` FOREIGN KEY (`entityId`) REFERENCES `Entity`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `KpiValue` ADD CONSTRAINT `KpiValue_entityId_fkey` FOREIGN KEY (`entityId`) REFERENCES `Entity`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Outcome` ADD CONSTRAINT `Outcome_businessId_fkey` FOREIGN KEY (`businessId`) REFERENCES `Business`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Decision` ADD CONSTRAINT `Decision_businessId_fkey` FOREIGN KEY (`businessId`) REFERENCES `Business`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Insight` ADD CONSTRAINT `Insight_businessId_fkey` FOREIGN KEY (`businessId`) REFERENCES `Business`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Hook` ADD CONSTRAINT `Hook_businessId_fkey` FOREIGN KEY (`businessId`) REFERENCES `Business`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Workflow` ADD CONSTRAINT `Workflow_businessId_fkey` FOREIGN KEY (`businessId`) REFERENCES `Business`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

