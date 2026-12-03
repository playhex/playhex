import { MigrationInterface, QueryRunner } from 'typeorm';

export class PlayerDonor1796328286000 implements MigrationInterface {
    name = 'PlayerDonor1796328286000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query('ALTER TABLE `player` ADD `isDonorSince` datetime NULL DEFAULT NULL, ADD `alreadyDonatedMonths` int UNSIGNED NOT NULL DEFAULT 0, ADD `playerTheme` varchar(24) NULL DEFAULT NULL, ADD `showDonorSince` tinyint NULL DEFAULT NULL');
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query('ALTER TABLE `player` DROP COLUMN `showDonorSince`, DROP COLUMN `playerTheme`, DROP COLUMN `alreadyDonatedMonths`, DROP COLUMN `isDonorSince`');
    }
}
