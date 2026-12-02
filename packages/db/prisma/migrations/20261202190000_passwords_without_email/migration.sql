-- No email in the system any more: passwords are set by whoever creates the account
-- (platform admin -> company managers, company manager -> users) and changed by the user.

-- Accounts still waiting on an invite link can no longer finish it. They stay unable to sign in
-- (no password) until a manager sets a password and re-enables them.
UPDATE `User` SET `status` = 'DISABLED' WHERE `status` = 'INVITED';

-- DropForeignKey
ALTER TABLE `AuthToken` DROP FOREIGN KEY `AuthToken_userId_fkey`;

-- AlterTable: email becomes optional contact information.
ALTER TABLE `User` MODIFY `email` VARCHAR(190) NULL,
    MODIFY `status` VARCHAR(20) NOT NULL DEFAULT 'ACTIVE';

-- DropTable: one-time invite / reset links are gone.
DROP TABLE `AuthToken`;
