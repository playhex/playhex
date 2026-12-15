import assert from 'assert';
import { describe, it } from 'mocha';
import { Game } from '../models/index.js';
import { addMove, undoMoves } from '../gameUtils.js';

const createGame = (): Game => Object.assign(new Game(), {
    moves: [],
    moveTimestamps: [],
    currentPlayerIndex: 0,
});

describe('undoMoves', () => {
    it('gives turn back to the player who undid, so their next move is added', () => {
        const game = createGame();

        addMove(game, { move: 'b2', playedAt: new Date() }, 0, 0);
        addMove(game, { move: 'f6', playedAt: new Date() }, 1, 1);
        addMove(game, { move: 'g4', playedAt: new Date() }, 2, 0);
        undoMoves(game, ['g4']);

        assert.strictEqual(game.currentPlayerIndex, 0);

        addMove(game, { move: 'd7', playedAt: new Date() }, 2, 0);

        assert.deepStrictEqual(game.moves, ['b2', 'f6', 'd7']);
        assert.strictEqual(game.moveTimestamps.length, 3);
    });

    it('keeps turn when two moves are undone', () => {
        const game = createGame();

        addMove(game, { move: 'b2', playedAt: new Date() }, 0, 0);
        addMove(game, { move: 'f6', playedAt: new Date() }, 1, 1);
        undoMoves(game, ['f6', 'b2']);

        assert.strictEqual(game.currentPlayerIndex, 0);
        assert.deepStrictEqual(game.moves, []);
    });
});
