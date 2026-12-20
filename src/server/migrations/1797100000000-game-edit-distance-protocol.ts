import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Friendly games can use the edit distance protocol.
 * The in-game phase is stored on the game until colors are chosen.
 */
export class GameEditDistanceProtocol1797100000000 implements MigrationInterface {
    name = 'GameEditDistanceProtocol1797100000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE \`game\` ADD \`editDistanceProtocol\` tinyint NOT NULL DEFAULT 0`);
        await queryRunner.query(`ALTER TABLE \`game\` ADD \`openingProtocol\` json NULL`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE \`game\` DROP COLUMN \`openingProtocol\``);
        await queryRunner.query(`ALTER TABLE \`game\` DROP COLUMN \`editDistanceProtocol\``);
    }
}
