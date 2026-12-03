import assert from 'assert';
import { describe, it } from 'mocha';
import { validate } from 'class-validator';
import PlayerDonorController, { UpdateDonorSettingsBody } from '../../controllers/http/api/PlayerDonorController.js';
import PlayerRepository from '../../repositories/PlayerRepository.js';
import { Player } from '../../../shared/app/models/index.js';
import { GROUP_DEFAULT, GROUP_ME, instanceToPlain } from '../../../shared/app/class-transformer-custom.js';
import { playerThemeIds } from '../../../shared/app/playerThemes.js';

describe('PlayerDonorController', () => {
    it('accepts only known themes, null theme, and booleans', async () => {
        for (const body of [{}, { playerTheme: null }, ...playerThemeIds.map(playerTheme => ({ playerTheme })), { showDonorSince: true }, { showDonorSince: false }]) {
            assert.deepStrictEqual(await validate(Object.assign(new UpdateDonorSettingsBody(), body)), []);
        }
        for (const body of [{ playerTheme: '' }, { playerTheme: 'unknown' }, { playerTheme: 1 }, { showDonorSince: 'yes' }, { showDonorSince: null }]) {
            assert.notStrictEqual((await validate(Object.assign(new UpdateDonorSettingsBody(), body))).length, 0);
        }
    });

    it('lets active donors update their settings, former donors only hide their donations', async () => {
        const updates: unknown[][] = [];
        const repository = { updateDonorSettings: (...args: unknown[]) => { updates.push(args); return Promise.resolve(); } } as unknown as PlayerRepository;
        const controller = new PlayerDonorController(repository);
        const player: Player = Object.assign(new Player(), { publicId: 'owner', isGuest: false, isDonorSince: new Date('2025-06-01'), alreadyDonatedMonths: 2, showDonorSince: false });

        assert.deepStrictEqual(await controller.updateDonorSettings(player, 'owner', { playerTheme: 'gold' }), { playerTheme: 'gold' });
        assert.deepStrictEqual(await controller.updateDonorSettings(player, 'owner', { playerTheme: null, showDonorSince: true }), { playerTheme: null, showDonorSince: true });
        await assert.rejects(controller.updateDonorSettings(player, 'other', { playerTheme: 'gold' }), { httpCode: 403 });

        // Former donor
        player.isDonorSince = null;
        await assert.rejects(controller.updateDonorSettings(player, 'owner', { playerTheme: 'gold' }), { httpCode: 403 });
        assert.deepStrictEqual(await controller.updateDonorSettings(player, 'owner', { showDonorSince: false }), { showDonorSince: false });

        // Never donated
        player.alreadyDonatedMonths = 0;
        await assert.rejects(controller.updateDonorSettings(player, 'owner', { showDonorSince: false }), { httpCode: 403 });

        assert.deepStrictEqual(updates, [
            ['owner', { playerTheme: 'gold' }],
            ['owner', { playerTheme: null, showDonorSince: true }],
            ['owner', { showDonorSince: false }],
        ]);
    });

    it('sends donor info, hides theme once player stopped donating', () => {
        const isDonorSince = new Date('2025-06-01');
        const player: Player = Object.assign(new Player(), { publicId: 'p', playerTheme: 'hex', showDonorSince: null, isDonorSince, alreadyDonatedMonths: 2 });

        let plain = instanceToPlain(player) as unknown as Record<string, unknown>;
        assert.strictEqual(plain.playerTheme, 'hex');
        assert.deepStrictEqual(plain.isDonorSince, isDonorSince);
        assert.strictEqual(plain.alreadyDonatedMonths, 2);

        plain = instanceToPlain(player, { groups: ['lobby'] }) as unknown as Record<string, unknown>;
        assert.deepStrictEqual(plain.isDonorSince, isDonorSince);
        assert.strictEqual(plain.showDonorSince, null);

        player.isDonorSince = null;
        plain = instanceToPlain(player) as unknown as Record<string, unknown>;
        assert.strictEqual(plain.playerTheme, null);
        assert.strictEqual(plain.isDonorSince, null);
    });

    it('hides donor info to others when player chose to, but not to the player', () => {
        const isDonorSince = new Date('2025-06-01');
        const player: Player = Object.assign(new Player(), { publicId: 'p', playerTheme: 'hex', showDonorSince: false, isDonorSince, alreadyDonatedMonths: 2 });

        for (const groups of [[GROUP_DEFAULT], ['lobby'], ['channel']]) {
            const plain = instanceToPlain(player, { groups }) as unknown as Record<string, unknown>;
            assert.strictEqual(plain.isDonorSince, null);
            assert.strictEqual(plain.alreadyDonatedMonths, 0);
            assert.strictEqual(plain.playerTheme, 'hex');
        }

        const plain = instanceToPlain(player, { groups: [GROUP_DEFAULT, GROUP_ME] }) as unknown as Record<string, unknown>;
        assert.deepStrictEqual(plain.isDonorSince, isDonorSince);
        assert.strictEqual(plain.alreadyDonatedMonths, 2);
        assert.strictEqual(plain.showDonorSince, false);
    });
});
