import { MigrationInterface, QueryRunner } from 'typeorm';

export class PlayerCheatEndsAt1795132800000 implements MigrationInterface {
    name = 'PlayerCheatEndsAt1795132800000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query('ALTER TABLE `player_cheat` ADD `endsAt` datetime NULL');
        await queryRunner.query('ALTER TABLE `player_cheat` ADD `restricted` tinyint NOT NULL DEFAULT 1');
        // Flags created before have the default duration, 182 days
        await queryRunner.query('UPDATE `player_cheat` SET `endsAt` = DATE_ADD(`createdAt`, INTERVAL 182 DAY)');
        await queryRunner.query('ALTER TABLE `player_cheat` MODIFY `endsAt` datetime NOT NULL');
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query('ALTER TABLE `player_cheat` DROP COLUMN `restricted`');
        await queryRunner.query('ALTER TABLE `player_cheat` DROP COLUMN `endsAt`');
    }
}
