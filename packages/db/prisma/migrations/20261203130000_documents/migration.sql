-- CreateTable
CREATE TABLE `Document` (
    `id` VARCHAR(191) NOT NULL,
    `tenantId` VARCHAR(191) NOT NULL,
    `branchId` VARCHAR(191) NOT NULL,
    `kind` VARCHAR(8) NOT NULL,
    `profile` VARCHAR(10) NOT NULL,
    `status` VARCHAR(10) NOT NULL DEFAULT 'DRAFT',
    `number` VARCHAR(40) NULL,
    `customerId` VARCHAR(191) NULL,
    `projectId` VARCHAR(191) NULL,
    `purchaseOrderId` VARCHAR(191) NULL,
    `originalId` VARCHAR(191) NULL,
    `noteType` VARCHAR(10) NULL,
    `reason` VARCHAR(500) NULL,
    `supplyDate` DATE NOT NULL,
    `dueDate` DATE NOT NULL,
    `paymentMethod` VARCHAR(16) NOT NULL,
    `vatRate` DECIMAL(5, 2) NOT NULL,
    `discount` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `lineExtension` DECIMAL(18, 2) NOT NULL,
    `taxExclusive` DECIMAL(18, 2) NOT NULL,
    `taxTotal` DECIMAL(18, 2) NOT NULL,
    `taxInclusive` DECIMAL(18, 2) NOT NULL,
    `issuedAt` DATETIME(3) NULL,
    `issueDate` DATE NULL,
    `issueTime` CHAR(8) NULL,
    `uuid` CHAR(36) NULL,
    `egsUnitId` VARCHAR(191) NULL,
    `icv` BIGINT NULL,
    `pih` VARCHAR(100) NULL,
    `invoiceHash` VARCHAR(100) NULL,
    `qr` TEXT NULL,
    `signedXml` LONGTEXT NULL,
    `snapshot` JSON NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `nextAttemptAt` DATETIME(3) NULL,
    `claimedUntil` DATETIME(3) NULL,
    `zatcaStatus` INTEGER NULL,
    `zatcaWarnings` JSON NULL,
    `zatcaErrors` JSON NULL,
    `clearedXml` LONGTEXT NULL,
    `decidedAt` DATETIME(3) NULL,
    `createdById` VARCHAR(191) NULL,
    `approvedById` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Document_uuid_key`(`uuid`),
    INDEX `Document_tenantId_kind_status_createdAt_idx`(`tenantId`, `kind`, `status`, `createdAt`),
    INDEX `Document_tenantId_customerId_idx`(`tenantId`, `customerId`),
    INDEX `Document_tenantId_branchId_idx`(`tenantId`, `branchId`),
    INDEX `Document_originalId_idx`(`originalId`),
    INDEX `Document_status_nextAttemptAt_idx`(`status`, `nextAttemptAt`),
    UNIQUE INDEX `Document_tenantId_number_key`(`tenantId`, `number`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `DocumentLine` (
    `id` VARCHAR(191) NOT NULL,
    `tenantId` VARCHAR(191) NOT NULL,
    `documentId` VARCHAR(191) NOT NULL,
    `position` INTEGER NOT NULL,
    `description` VARCHAR(1000) NOT NULL,
    `quantity` DECIMAL(18, 6) NOT NULL,
    `unitPrice` DECIMAL(18, 6) NOT NULL,
    `net` DECIMAL(18, 2) NOT NULL,
    `vat` DECIMAL(18, 2) NOT NULL,
    `total` DECIMAL(18, 2) NOT NULL,

    INDEX `DocumentLine_tenantId_documentId_idx`(`tenantId`, `documentId`),
    INDEX `DocumentLine_documentId_position_idx`(`documentId`, `position`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `NumberSeries` (
    `id` VARCHAR(191) NOT NULL,
    `tenantId` VARCHAR(191) NOT NULL,
    `branchId` VARCHAR(191) NOT NULL,
    `kind` VARCHAR(8) NOT NULL,
    `last` INTEGER NOT NULL DEFAULT 0,

    UNIQUE INDEX `NumberSeries_tenantId_branchId_kind_key`(`tenantId`, `branchId`, `kind`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `Document` ADD CONSTRAINT `Document_tenantId_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Document` ADD CONSTRAINT `Document_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Document` ADD CONSTRAINT `Document_customerId_fkey` FOREIGN KEY (`customerId`) REFERENCES `Customer`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Document` ADD CONSTRAINT `Document_projectId_fkey` FOREIGN KEY (`projectId`) REFERENCES `Project`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Document` ADD CONSTRAINT `Document_purchaseOrderId_fkey` FOREIGN KEY (`purchaseOrderId`) REFERENCES `PurchaseOrder`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Document` ADD CONSTRAINT `Document_originalId_fkey` FOREIGN KEY (`originalId`) REFERENCES `Document`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `DocumentLine` ADD CONSTRAINT `DocumentLine_tenantId_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `DocumentLine` ADD CONSTRAINT `DocumentLine_documentId_fkey` FOREIGN KEY (`documentId`) REFERENCES `Document`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `NumberSeries` ADD CONSTRAINT `NumberSeries_tenantId_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;


-- Issued documents are immutable (CLAUDE.md §6): only the ZATCA submission fields may change, a
-- verdict is final, and an issued document or its lines can never be edited or deleted.
CREATE TRIGGER `Document_frozen_update` BEFORE UPDATE ON `Document` FOR EACH ROW
BEGIN
    IF OLD.`status` <> 'DRAFT' AND (NEW.`status` = 'DRAFT' OR NOT (OLD.`tenantId` <=> NEW.`tenantId`) OR NOT (OLD.`branchId` <=> NEW.`branchId`) OR NOT (OLD.`kind` <=> NEW.`kind`) OR NOT (OLD.`profile` <=> NEW.`profile`) OR NOT (OLD.`number` <=> NEW.`number`) OR NOT (OLD.`customerId` <=> NEW.`customerId`) OR NOT (OLD.`projectId` <=> NEW.`projectId`) OR NOT (OLD.`purchaseOrderId` <=> NEW.`purchaseOrderId`) OR NOT (OLD.`originalId` <=> NEW.`originalId`) OR NOT (OLD.`noteType` <=> NEW.`noteType`) OR NOT (OLD.`reason` <=> NEW.`reason`) OR NOT (OLD.`supplyDate` <=> NEW.`supplyDate`) OR NOT (OLD.`dueDate` <=> NEW.`dueDate`) OR NOT (OLD.`paymentMethod` <=> NEW.`paymentMethod`) OR NOT (OLD.`vatRate` <=> NEW.`vatRate`) OR NOT (OLD.`discount` <=> NEW.`discount`) OR NOT (OLD.`lineExtension` <=> NEW.`lineExtension`) OR NOT (OLD.`taxExclusive` <=> NEW.`taxExclusive`) OR NOT (OLD.`taxTotal` <=> NEW.`taxTotal`) OR NOT (OLD.`taxInclusive` <=> NEW.`taxInclusive`) OR NOT (OLD.`issuedAt` <=> NEW.`issuedAt`) OR NOT (OLD.`issueDate` <=> NEW.`issueDate`) OR NOT (OLD.`issueTime` <=> NEW.`issueTime`) OR NOT (OLD.`uuid` <=> NEW.`uuid`) OR NOT (OLD.`egsUnitId` <=> NEW.`egsUnitId`) OR NOT (OLD.`icv` <=> NEW.`icv`) OR NOT (OLD.`pih` <=> NEW.`pih`) OR NOT (OLD.`invoiceHash` <=> NEW.`invoiceHash`) OR NOT (OLD.`qr` <=> NEW.`qr`) OR NOT (OLD.`signedXml` <=> NEW.`signedXml`) OR NOT (OLD.`snapshot` <=> NEW.`snapshot`) OR NOT (OLD.`createdById` <=> NEW.`createdById`) OR NOT (OLD.`approvedById` <=> NEW.`approvedById`)) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Issued document is immutable';
    END IF;
    IF OLD.`status` IN ('CLEARED', 'REPORTED', 'REJECTED') AND NEW.`status` <> OLD.`status` THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'ZATCA verdict is final';
    END IF;
    IF OLD.`clearedXml` IS NOT NULL AND NOT (OLD.`clearedXml` <=> NEW.`clearedXml`) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Cleared XML is immutable';
    END IF;
END;

CREATE TRIGGER `Document_frozen_delete` BEFORE DELETE ON `Document` FOR EACH ROW
BEGIN
    IF OLD.`status` <> 'DRAFT' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Issued document cannot be deleted';
    END IF;
END;

CREATE TRIGGER `DocumentLine_frozen_insert` BEFORE INSERT ON `DocumentLine` FOR EACH ROW
BEGIN
    IF (SELECT `status` FROM `Document` WHERE `id` = NEW.`documentId`) <> 'DRAFT' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Issued document lines are immutable';
    END IF;
END;

CREATE TRIGGER `DocumentLine_frozen_update` BEFORE UPDATE ON `DocumentLine` FOR EACH ROW
BEGIN
    IF (SELECT `status` FROM `Document` WHERE `id` = OLD.`documentId`) <> 'DRAFT' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Issued document lines are immutable';
    END IF;
END;

CREATE TRIGGER `DocumentLine_frozen_delete` BEFORE DELETE ON `DocumentLine` FOR EACH ROW
BEGIN
    IF (SELECT `status` FROM `Document` WHERE `id` = OLD.`documentId`) <> 'DRAFT' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Issued document lines are immutable';
    END IF;
END;
