-- CreateTable
CREATE TABLE `EgsUnit` (
    `id` VARCHAR(191) NOT NULL,
    `tenantId` VARCHAR(191) NOT NULL,
    `branchId` VARCHAR(191) NOT NULL,
    `env` VARCHAR(12) NOT NULL,
    `invoiceType` VARCHAR(4) NOT NULL,
    `unitUuid` CHAR(36) NOT NULL,
    `step` VARCHAR(12) NOT NULL DEFAULT 'CSID',
    `lastError` JSON NULL,
    `runningSince` DATETIME(3) NULL,
    `dekEnc` VARCHAR(255) NOT NULL,
    `privateKeyEnc` TEXT NOT NULL,
    `csrPem` TEXT NOT NULL,
    `complianceRequestId` VARCHAR(40) NULL,
    `complianceTokenEnc` TEXT NULL,
    `complianceSecretEnc` VARCHAR(255) NULL,
    `productionTokenEnc` TEXT NULL,
    `productionSecretEnc` VARCHAR(255) NULL,
    `certSerial` VARCHAR(80) NULL,
    `certExpiresAt` DATETIME(3) NULL,
    `linkedAt` DATETIME(3) NULL,
    `icv` BIGINT NOT NULL DEFAULT 0,
    `pih` VARCHAR(100) NOT NULL DEFAULT 'NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `EgsUnit_branchId_idx`(`branchId`),
    INDEX `EgsUnit_certExpiresAt_idx`(`certExpiresAt`),
    UNIQUE INDEX `EgsUnit_tenantId_branchId_env_key`(`tenantId`, `branchId`, `env`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `EgsUnit` ADD CONSTRAINT `EgsUnit_tenantId_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EgsUnit` ADD CONSTRAINT `EgsUnit_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

