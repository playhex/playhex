import assert from 'assert';
import { describe, it } from 'mocha';
import { v4 as uuidv4 } from 'uuid';
import { GameOptions, Player } from '../../../shared/app/models/index.js';
import { createGame } from '../../../shared/app/models/Game.js';
import GameServer from '../../GameServer.js';
import type { GameEventsEmitter } from '../../services/game-events-emitter/GameEventsEmitter.js';
import { maxEditDistance } from '../../../shared/app/editDistanceProtocol.js';

const createPlayer = (pseudo: string): Player => {
    const player = new Player();

    player.publicId = uuidv4();
    player.pseudo = pseudo;
    player.isBot = false;
    player.isGuest = false;

    return player;
};

const fakeGameEventsEmitter = new Proxy({}, {
    get: () => () => undefined,
}) as GameEventsEmitter;

const startGame = async () => {
    const host = createPlayer('Host');
    const opponent = createPlayer('Opponent');
    const gameOptions = new GameOptions();

    gameOptions.ranked = true;
    gameOptions.swapRule = true;
    gameOptions.presetHandicap = 2;
    gameOptions.boardsize = 5;
    gameOptions.editDistanceProtocol = true;

    const game = createGame({ gameOptions, host });
    const gameServer = new GameServer(game, { save: () => Promise.resolve(game) }, fakeGameEventsEmitter);

    assert.strictEqual(game.ranked, false);
    assert.strictEqual(game.swapRule, false);
    assert.strictEqual(game.presetHandicap, 0);
    assert.strictEqual(gameServer.playerJoin(opponent), true);

    await new Promise(resolve => setImmediate(resolve));

    assert.strictEqual(game.state, 'playing');
    assert.ok(game.openingProtocol);
    assert.strictEqual(game.openingProtocol.phase, 'distance');

    const chooser = gameServer.getPlayers().find(player => player.publicId === game.openingProtocol?.distanceChooserPublicId);
    const other = gameServer.getPlayers().find(player => player.publicId !== chooser?.publicId);

    assert.ok(chooser);
    assert.ok(other);

    return { game, gameServer, chooser, other };
};

describe('GameServer edit distance protocol', () => {
    it('builds a position, assigns colors, then plays', async () => {
        const { game, gameServer, chooser, other } = await startGame();

        assert.strictEqual(typeof gameServer.chooseEditDistance(other, 2), 'string');
        assert.strictEqual(typeof gameServer.chooseEditDistance(chooser, maxEditDistance(5) + 1), 'string');
        assert.strictEqual(gameServer.chooseEditDistance(chooser, 2), true);
        assert.strictEqual(gameServer.chooseEditDistanceProposer(other, false), true);
        assert.strictEqual(game.openingProtocol?.proposerPublicId, chooser.publicId);

        assert.strictEqual(typeof gameServer.playerMove(chooser, 'a1'), 'string');
        assert.strictEqual(gameServer.placeEditDistanceStone(chooser, 'a1'), true);
        assert.strictEqual(typeof gameServer.placeEditDistanceStone(other, 'b1'), 'string');
        assert.strictEqual(gameServer.undoEditDistanceStone(chooser), true);
        assert.strictEqual(gameServer.placeEditDistanceStone(chooser, 'c1'), true);
        assert.strictEqual(gameServer.lockEditDistancePosition(chooser), true);
        assert.strictEqual(gameServer.chooseEditDistanceColor(other, 'red'), true);

        assert.strictEqual(game.openingProtocol?.phase, 'done');
        assert.deepStrictEqual(gameServer.getEngineGame()!.getMovesHistory().map(({ move }) => move), ['c1']);
        assert.strictEqual(gameServer.getPlayers()[0].publicId, other.publicId);
        assert.strictEqual(game.timeControl?.state, 'running');
        assert.strictEqual(game.timeControl?.currentPlayer, 1);

        const blue = gameServer.getPlayers()[1];

        assert.strictEqual(gameServer.playerMove(blue, 'a2'), true);
        assert.deepStrictEqual(gameServer.getEngineGame()!.getMovesHistory().map(({ move }) => move), ['c1', 'a2']);
    });

    it('allows an empty board when the distance is 0', async () => {
        const { game, gameServer, chooser, other } = await startGame();

        assert.strictEqual(gameServer.chooseEditDistance(chooser, 0), true);
        assert.strictEqual(gameServer.chooseEditDistanceProposer(other, true), true);
        assert.strictEqual(typeof gameServer.placeEditDistanceStone(other, 'a1'), 'string');
        assert.strictEqual(gameServer.lockEditDistancePosition(other), true);
        assert.strictEqual(gameServer.chooseEditDistanceColor(chooser, 'blue'), true);

        assert.strictEqual(game.timeControl?.currentPlayer, 0);
        assert.strictEqual(gameServer.getPlayers()[1].publicId, chooser.publicId);
        assert.strictEqual(gameServer.playerMove(gameServer.getPlayers()[0], 'd4'), true);
    });
});
