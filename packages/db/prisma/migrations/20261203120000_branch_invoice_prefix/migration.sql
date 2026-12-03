-- AlterTable
ALTER TABLE `Branch` ADD COLUMN `invoicePrefix` VARCHAR(6) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `Branch_tenantId_invoicePrefix_key` ON `Branch`(`tenantId`, `invoicePrefix`);
