-- One company, no branches (user decision 2026-12-03): the invoice numbering and the ZATCA unit
-- belong to the company itself. Pre-launch migration: no company has issued documents yet.

-- AlterTable: numbering moves to the company (taken from its oldest branch).
ALTER TABLE `Tenant` ADD COLUMN IF NOT EXISTS `invoicePrefix` VARCHAR(6) NULL,
    ADD COLUMN IF NOT EXISTS `invoiceNumberStart` INTEGER NOT NULL DEFAULT 1;

UPDATE `Tenant` t
JOIN (
    SELECT b.`tenantId`, b.`invoicePrefix`, b.`invoiceNumberStart`
    FROM `Branch` b
    WHERE b.`createdAt` = (SELECT MIN(b2.`createdAt`) FROM `Branch` b2 WHERE b2.`tenantId` = b.`tenantId`)
) first ON first.`tenantId` = t.`id`
SET t.`invoicePrefix` = first.`invoicePrefix`, t.`invoiceNumberStart` = first.`invoiceNumberStart`;

-- EGS units were bound to a branch (their data key's context included it), so they are dropped:
-- each company links once again from its settings.
-- (MariaDB DDL is not transactional: IF [NOT] EXISTS lets a failed run be resumed. The new unique
-- index comes before the old one is dropped: the tenantId foreign key needs an index.)
DELETE FROM `EgsUnit`;
ALTER TABLE `EgsUnit` DROP FOREIGN KEY IF EXISTS `EgsUnit_branchId_fkey`;
CREATE UNIQUE INDEX IF NOT EXISTS `EgsUnit_tenantId_env_key` ON `EgsUnit`(`tenantId`, `env`);
DROP INDEX IF EXISTS `EgsUnit_tenantId_branchId_env_key` ON `EgsUnit`;
DROP INDEX IF EXISTS `EgsUnit_branchId_idx` ON `EgsUnit`;
ALTER TABLE `EgsUnit` DROP COLUMN IF EXISTS `branchId`;

-- Documents: the immutability trigger names branchId, so it is recreated without it.
DROP TRIGGER IF EXISTS `Document_frozen_update`;
ALTER TABLE `Document` DROP FOREIGN KEY IF EXISTS `Document_branchId_fkey`;
DROP INDEX IF EXISTS `Document_tenantId_branchId_idx` ON `Document`;
ALTER TABLE `Document` DROP COLUMN IF EXISTS `branchId`;

CREATE TRIGGER `Document_frozen_update` BEFORE UPDATE ON `Document` FOR EACH ROW
BEGIN
    IF OLD.`status` <> 'DRAFT' AND (NEW.`status` = 'DRAFT' OR NOT (OLD.`tenantId` <=> NEW.`tenantId`) OR NOT (OLD.`kind` <=> NEW.`kind`) OR NOT (OLD.`profile` <=> NEW.`profile`) OR NOT (OLD.`number` <=> NEW.`number`) OR NOT (OLD.`customerId` <=> NEW.`customerId`) OR NOT (OLD.`projectId` <=> NEW.`projectId`) OR NOT (OLD.`purchaseOrderId` <=> NEW.`purchaseOrderId`) OR NOT (OLD.`originalId` <=> NEW.`originalId`) OR NOT (OLD.`noteType` <=> NEW.`noteType`) OR NOT (OLD.`reason` <=> NEW.`reason`) OR NOT (OLD.`supplyDate` <=> NEW.`supplyDate`) OR NOT (OLD.`dueDate` <=> NEW.`dueDate`) OR NOT (OLD.`paymentMethod` <=> NEW.`paymentMethod`) OR NOT (OLD.`vatRate` <=> NEW.`vatRate`) OR NOT (OLD.`discount` <=> NEW.`discount`) OR NOT (OLD.`lineExtension` <=> NEW.`lineExtension`) OR NOT (OLD.`taxExclusive` <=> NEW.`taxExclusive`) OR NOT (OLD.`taxTotal` <=> NEW.`taxTotal`) OR NOT (OLD.`taxInclusive` <=> NEW.`taxInclusive`) OR NOT (OLD.`issuedAt` <=> NEW.`issuedAt`) OR NOT (OLD.`issueDate` <=> NEW.`issueDate`) OR NOT (OLD.`issueTime` <=> NEW.`issueTime`) OR NOT (OLD.`uuid` <=> NEW.`uuid`) OR NOT (OLD.`egsUnitId` <=> NEW.`egsUnitId`) OR NOT (OLD.`icv` <=> NEW.`icv`) OR NOT (OLD.`pih` <=> NEW.`pih`) OR NOT (OLD.`invoiceHash` <=> NEW.`invoiceHash`) OR NOT (OLD.`qr` <=> NEW.`qr`) OR NOT (OLD.`signedXml` <=> NEW.`signedXml`) OR NOT (OLD.`snapshot` <=> NEW.`snapshot`) OR NOT (OLD.`createdById` <=> NEW.`createdById`) OR NOT (OLD.`approvedById` <=> NEW.`approvedById`)) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Issued document is immutable';
    END IF;
    IF OLD.`status` IN ('CLEARED', 'REPORTED', 'REJECTED') AND NEW.`status` <> OLD.`status` THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'ZATCA verdict is final';
    END IF;
    IF OLD.`clearedXml` IS NOT NULL AND NOT (OLD.`clearedXml` <=> NEW.`clearedXml`) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Cleared XML is immutable';
    END IF;
END;

-- Number series: one per company and kind.
DELETE FROM `NumberSeries`;
CREATE UNIQUE INDEX IF NOT EXISTS `NumberSeries_tenantId_kind_key` ON `NumberSeries`(`tenantId`, `kind`);
DROP INDEX IF EXISTS `NumberSeries_tenantId_branchId_kind_key` ON `NumberSeries`;
ALTER TABLE `NumberSeries` DROP COLUMN IF EXISTS `branchId`;

-- Branches and the user ↔ branch access are gone.
DROP TABLE IF EXISTS `UserBranch`;
DROP TABLE IF EXISTS `Branch`;
