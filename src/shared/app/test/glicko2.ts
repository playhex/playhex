import assert from 'assert';
import { describe, it } from 'mocha';
import { type Glicko2Rating, type TimedGlicko2Rating, expectedGlicko2Score, liveDeviation, predictGlicko2WinProbability, updateGlicko2Ratings } from '../glicko2.js';

const gameEnd = new Date('2026-01-01T00:00:00Z');
const player = (rating: number, deviation: number, volatility = 0.06, daysInactive = 0): TimedGlicko2Rating => ({
    rating,
    deviation,
    volatility,
    createdAt: new Date(gameEnd.getTime() - daysInactive * 86400000),
});

const closeTo = (actual: number, expected: number, tolerance = 1e-6): void => {
    assert.ok(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`);
};

const assertRating = (actual: Glicko2Rating, expected: Glicko2Rating): void => {
    closeTo(actual.rating, expected.rating);
    closeTo(actual.deviation, expected.deviation);
    closeTo(actual.volatility, expected.volatility, 1e-9);
};

describe('Continuous Glicko-2', () => {
    it('rates the first game between two new players', () => {
        const [winner, loser] = updateGlicko2Ratings(player(1500, 350, 0.06, 30), player(1500, 350), 1, gameEnd);

        assertRating(winner, {
            rating: 1662.2120014703455,
            deviation: 290.23050778223865,
            volatility: 0.05999926960179855,
        });
        assertRating(loser, {
            rating: 1337.7879985296545,
            deviation: 290.23050778223865,
            volatility: 0.05999926960179855,
        });
    });

    it('updates a game immediately with no full rating period increase', () => {
        const initial = player(1500, 150);
        const [winner, loser] = updateGlicko2Ratings(initial, initial, 1, gameEnd);

        assertRating(winner, {
            rating: 1550.759265976203,
            deviation: 139.75685768857832,
            volatility: 0.05999928859453893,
        });
        closeTo(loser.rating, 2 * initial.rating - winner.rating);
        assert.strictEqual(winner.deviation, loser.deviation);
        assert.strictEqual(winner.volatility, loser.volatility);
    });

    it('ages both players using their respective fractional rating periods', () => {
        const first = player(1500, 80, 0.06, 0.5);
        const second = player(1700, 60, 0.09, 365);
        const [winner, loser] = updateGlicko2Ratings(first, second, 1, gameEnd);

        assertRating(winner, {
            rating: 1523.7956667871174,
            deviation: 78.76880774645359,
            volatility: 0.060007998922373046,
        });
        assertRating(loser, {
            rating: 1615.5992621040173,
            deviation: 141.71990058291715,
            volatility: 0.09002678587666707,
        });
        assert.deepStrictEqual(first, player(1500, 80, 0.06, 0.5));
        assert.deepStrictEqual(second, player(1700, 60, 0.09, 365));
        assert.deepStrictEqual(updateGlicko2Ratings(second, first, 0, gameEnd), [loser, winner]);
    });

    it('increases deviation continuously with elapsed time, including sub-day intervals', () => {
        const initial = player(1500, 60, 0.09);
        const preview = (days: number) => liveDeviation(initial, new Date(gameEnd.getTime() + days * 86400000));

        assert.strictEqual(preview(0), 60);
        assert.ok(preview(0.5) > 60);
        assert.ok(preview(1) > preview(0.5));
        closeTo(preview(365), Math.sqrt(60 ** 2 + 365 * 0.21436 * (173.7178 * 0.09) ** 2));
    });

    it('never shrinks deviation from a negative elapsed time and respects deviation bounds', () => {
        assert.strictEqual(liveDeviation(player(1500, 80, 0.06, -1), gameEnd), 80);
        assert.strictEqual(liveDeviation(player(1500, 80, 0.06, 1e5), gameEnd), 350);
        assert.strictEqual(liveDeviation(player(1500, 20), gameEnd), 45);
        const [winner] = updateGlicko2Ratings(player(1500, 45), player(1500, 45), 1, gameEnd);
        assert.strictEqual(winner.deviation, 45);
    });

    it('becomes more certain over rapid repeated games and less certain with inactivity', () => {
        let first = player(1500, 150);
        let second = player(1500, 150);

        for (let i = 0; i < 200; ++i) {
            const [nextFirst, nextSecond] = updateGlicko2Ratings(first, second, i % 2, gameEnd);
            assert.ok(nextFirst.deviation <= first.deviation);
            assert.ok(nextSecond.deviation <= second.deviation);
            first = { ...nextFirst, createdAt: gameEnd };
            second = { ...nextSecond, createdAt: gameEnd };
        }

        assert.strictEqual(first.deviation, 45);
        const yearLater = new Date(gameEnd.getTime() + 365 * 86400000);
        assert.ok(liveDeviation(first, yearLater) > first.deviation);
        const [immediate] = updateGlicko2Ratings(first, second, 1, gameEnd);
        const [afterBreak] = updateGlicko2Ratings(first, second, 1, yearLater);
        assert.ok(afterBreak.rating - first.rating > immediate.rating - first.rating);
    });

    it('distinguishes symmetric win probabilities from expected scores used for rating updates', () => {
        const first = player(1700, 45);
        const second = player(1500, 350);
        const afterYear = new Date(gameEnd.getTime() + 365 * 86400000);

        closeTo(expectedGlicko2Score(first, second, gameEnd), 0.683584617255716);
        closeTo(expectedGlicko2Score(second, first, gameEnd), 0.24237032594313493);
        closeTo(predictGlicko2WinProbability(first, second, gameEnd), 0.6828286666211535);
        closeTo(predictGlicko2WinProbability(second, first, gameEnd), 1 - 0.6828286666211535);
        closeTo(predictGlicko2WinProbability(first, second, afterYear), 0.6797541823060005);
        closeTo(expectedGlicko2Score(second, first, afterYear), 0.2507293946453053);
        assert.strictEqual(predictGlicko2WinProbability(first, player(1700, 350), gameEnd), 0.5);
        assert.strictEqual(expectedGlicko2Score(first, player(1700, 350), gameEnd), 0.5);
    });

    it('carries rating, deviation and volatility through games separated by different intervals', () => {
        let first = player(1500, 80);
        let second = player(1800, 60, 0.09);
        let at = gameEnd;

        const games = [
            { days: 0, score: 1 },
            { days: 0.25, score: 0 },
            { days: 30.5, score: 1 },
            { days: 365, score: 0 },
        ];

        for (const { days, score } of games) {
            at = new Date(at.getTime() + days * 86400000);
            const [nextFirst, nextSecond] = updateGlicko2Ratings(first, second, score, at);
            first = { ...nextFirst, createdAt: at };
            second = { ...nextSecond, createdAt: at };
        }

        assertRating(first, {
            rating: 1535.0008129292669,
            deviation: 118.32711717385685,
            volatility: 0.06002355401586786,
        });
        assertRating(second, {
            rating: 1792.5462577259414,
            deviation: 146.30156904972765,
            volatility: 0.09007814981401951,
        });
    });

    it('caps volatility after an upset but still allows it to decrease', () => {
        const first = player(1000, 60, 0.09999);
        const second = player(2200, 60);
        const [winner] = updateGlicko2Ratings(first, second, 1, gameEnd);
        const [loser] = updateGlicko2Ratings({ ...winner, createdAt: gameEnd }, second, 0, gameEnd);

        assert.strictEqual(winner.volatility, 0.1);
        assert.ok(loser.volatility < 0.1);
    });

    it('stays finite even for very unlikely results', () => {
        const [winner, loser] = updateGlicko2Ratings(player(0, 45, 0.1), player(10000, 45, 0.1), 1, gameEnd);

        for (const result of [winner, loser]) {
            assert.ok(Number.isFinite(result.rating));
            assert.ok(Number.isFinite(result.deviation));
            assert.ok(result.volatility > 0 && result.volatility <= 0.1);
        }
    });
});
