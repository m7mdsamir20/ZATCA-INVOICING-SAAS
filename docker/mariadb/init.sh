#!/bin/bash
# Runs once, on first container start. Creates two least-privilege users:
#   zatca_app      — runtime data access only (no DDL)
#   zatca_migrator — schema changes (prisma migrate), incl. shadow databases in dev
set -euo pipefail

mariadb -uroot -p"${MARIADB_ROOT_PASSWORD}" <<SQL
CREATE DATABASE IF NOT EXISTS zatca CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS zatca_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE USER IF NOT EXISTS 'zatca_app'@'%' IDENTIFIED BY '${MARIADB_APP_PASSWORD}';
GRANT SELECT, INSERT, UPDATE, DELETE ON zatca.* TO 'zatca_app'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON zatca_test.* TO 'zatca_app'@'%';

-- Dev only: prisma migrate dev needs to create/drop a shadow database.
CREATE USER IF NOT EXISTS 'zatca_migrator'@'%' IDENTIFIED BY '${MARIADB_MIGRATOR_PASSWORD}';
GRANT ALL PRIVILEGES ON *.* TO 'zatca_migrator'@'%';
FLUSH PRIVILEGES;
SQL
