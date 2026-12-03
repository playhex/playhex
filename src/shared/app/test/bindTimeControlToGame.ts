import { describe, it } from 'mocha';
import assert from 'assert';
import { EngineGame } from '../../game-engine/index.js';
import { FischerTimeControl } from '../../time-control/time-controls/FischerTimeControl.js';
import { bindTimeControlToGame } from '../bindTimeControlToGame.js';
import { dateDiff } from '../../time-control/test/utils.js';

const createFischer = () => new FischerTimeControl({
    initialTime: 10000,
    maxTime: 10000,
    timeIncrement: 0,
});

describe('bindTimeControlToGame', () => {
    it('does not throw when a player resigns after the opponent clock should have elapsed', () => {
        const now = new Date();
        const game = new EngineGame(11);
        const timeControl = createFischer();

        bindTimeControlToGame(game, timeControl);

        game.move('a1', 0, now);
        game.move('b2', 1, now);
        game.move('c3', 0, now);

        // Resign date is past player 1 elapse date, but elapse timeout has not fired yet
        assert.doesNotThrow(() => game.resign(0, dateDiff(now, 20000)));

        assert.strictEqual(game.getWinner(), 1);
        assert.strictEqual(game.getOutcome(), 'resign');
    });

    it('does not throw when binding an already ended game to an elapsed time control', () => {
        const now = new Date();
        const game = new EngineGame(11);

        game.move('a1', 0, dateDiff(now, -20000));
        game.move('b2', 1, dateDiff(now, -20000));
        game.move('c3', 0, dateDiff(now, -20000));
        game.resign(0, dateDiff(now, -5000));

        const timeControl = createFischer();
        timeControl.start(dateDiff(now, -20000), null);
        timeControl.push(0, dateDiff(now, -20000), null);
        timeControl.push(1, dateDiff(now, -20000), null);
        timeControl.push(0, dateDiff(now, -20000));

        assert.strictEqual(timeControl.getState(), 'elapsed');
        assert.doesNotThrow(() => bindTimeControlToGame(game, timeControl));

        assert.strictEqual(game.getWinner(), 1);
        assert.strictEqual(game.getOutcome(), 'resign');
    });
});
