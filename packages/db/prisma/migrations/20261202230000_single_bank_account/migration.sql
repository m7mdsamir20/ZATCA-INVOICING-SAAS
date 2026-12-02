-- One bank account per company, edited in place (user decision 2026-12-02).
-- Dev data had at most one account per company; a company with more would fail on the unique index.

-- DropForeignKey (MariaDB needs it gone before the index it uses can change)
ALTER TABLE `BankAccount` DROP FOREIGN KEY `BankAccount_tenantId_fkey`;

-- DropIndex
DROP INDEX `BankAccount_tenantId_isActive_idx` ON `BankAccount`;

-- AlterTable
ALTER TABLE `BankAccount` DROP COLUMN `isActive`;

-- CreateIndex
CREATE UNIQUE INDEX `BankAccount_tenantId_key` ON `BankAccount`(`tenantId`);

-- AddForeignKey
ALTER TABLE `BankAccount` ADD CONSTRAINT `BankAccount_tenantId_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
