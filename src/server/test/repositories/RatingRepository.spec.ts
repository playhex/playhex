import assert from 'assert';
import { describe, it } from 'mocha';
import { Game, GameToPlayer, Player, Rating } from '../../../shared/app/models/index.js';
import type { RatingCategory } from '../../../shared/app/ratingUtils.js';
import { updateGlicko2Ratings } from '../../../shared/app/glicko2.js';
import RatingRepository from '../../repositories/RatingRepository.js';

type RepositoryDependency = ConstructorParameters<typeof RatingRepository>[0];
type RatingLookup = { where: { player: { id: number }, category: RatingCategory } };

const createGame = (players: Player[], endedAt: Date, winner: 0 | 1): Game => Object.assign(new Game(), {
    winner,
    endedAt,
    boardsize: 13,
    timeControlType: { family: 'fischer', options: { initialTime: 600000, timeIncrement: 5000 } },
    gameToPlayers: players.map((player, order) => Object.assign(new GameToPlayer(), { player, order })),
});

describe('RatingRepository', () => {
    it('updates each category using its own previous timestamps and the game end date', async () => {
        const endedAt = new Date('2026-01-01T00:00:00Z');
        const players = [Object.assign(new Player(), { id: 1 }), Object.assign(new Player(), { id: 2 })];
        const game = createGame(players, endedAt, 1);

        const categories: RatingCategory[] = ['overall', 'medium', 'normal', 'medium.normal'];
        const previous = categories.flatMap((category, i) => players.map((player, j) => Object.assign(new Rating(), {
            player,
            category,
            rating: 1500 + 100 * j,
            deviation: 80,
            volatility: 0.06,
            createdAt: new Date(endedAt.getTime() - (365 * i + j) * 86400000),
        })));

        const repository = new RatingRepository({
            findOne: ({ where }: RatingLookup) => Promise.resolve(
                previous.find(r => r.player.id === where.player.id && r.category === where.category) ?? null,
            ),
        } as unknown as RepositoryDependency);

        const updates = await repository.updateAfterGame(game);
        assert.strictEqual(updates.length, 8);

        for (const [i, category] of categories.entries()) {
            const old = previous.filter(r => r.category === category);
            const expected = updateGlicko2Ratings(old[0], old[1], 0, endedAt);

            for (const [j, player] of players.entries()) {
                const update = updates[2 * i + j];
                assert.strictEqual(update.player, player);
                assert.strictEqual(update.category, category);
                assert.strictEqual(update.createdAt, endedAt);
                assert.strictEqual(update.rating, expected[j].rating);
                assert.strictEqual(update.deviation, expected[j].deviation);
                assert.strictEqual(update.volatility, expected[j].volatility);
                assert.strictEqual(update.ratingChange, expected[j].rating - old[j].rating);
                assert.deepStrictEqual(update.games, [game]);

                if (category === 'overall') {
                    assert.strictEqual(player.currentRating, update);
                }
            }
        }

        assert.ok(updates[0].rating < previous[0].rating);
        assert.ok(updates[1].rating > previous[1].rating);
        assert.ok(updates[6].rating < updates[0].rating);
    });

    it('starts an unplayed category at the default rating rather than using the overall rating', async () => {
        const registeredAt = new Date('2025-01-01T00:00:00Z');
        const endedAt = new Date('2026-01-01T00:00:00Z');
        const first = Object.assign(new Player(), { id: 1, createdAt: registeredAt });
        const second = Object.assign(new Player(), { id: 2, createdAt: registeredAt });
        const game = createGame([first, second], endedAt, 0);
        const unplayedCategory = 'medium.normal';
        const saved: Rating[] = [];
        const previousRating = {
            rating: 1700,
            deviation: 60,
            volatility: 0.06,
            createdAt: new Date('2025-12-31T00:00:00Z'),
        };
        const repository = new RatingRepository({
            findOne: ({ where }: RatingLookup) => Promise.resolve(
                where.category === unplayedCategory && where.player.id === first.id
                    ? null
                    : Object.assign(new Rating(), previousRating),
            ),
            save: (ratings: Rating[]) => {
                saved.push(...ratings);
                return Promise.resolve(ratings);
            },
        } as unknown as RepositoryDependency);

        const updates = await repository.updateAfterGame(game);

        assert.strictEqual(saved.length, 1);
        const [initial] = saved;
        assert.strictEqual(initial.category, unplayedCategory);
        assert.strictEqual(initial.player, first);
        assert.strictEqual(initial.createdAt, registeredAt);
        assert.strictEqual(initial.rating, 1500);
        assert.strictEqual(initial.deviation, 350);
        assert.strictEqual(initial.volatility, 0.06);

        const update = updates.find(r => r.player === first && r.category === unplayedCategory);
        assert.ok(update);
        const [expected] = updateGlicko2Ratings(initial, previousRating, 1, endedAt);
        assert.strictEqual(update.createdAt, endedAt);
        assert.strictEqual(update.rating, expected.rating);
        assert.strictEqual(update.deviation, expected.deviation);
        assert.strictEqual(update.volatility, expected.volatility);
        assert.strictEqual(update.ratingChange, expected.rating - 1500);
        assert.strictEqual(first.currentRating?.category, 'overall');
    });
});
