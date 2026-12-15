import assert from 'assert';
import { describe, it } from 'mocha';
import {
    chooseEditDistance,
    chooseProposer,
    chooseProtocolColor,
    createEditDistanceProtocol,
    lockPosition,
    maxEditDistance,
    placeSetupStone,
    sideToMoveAfterSetup,
    undoSetupStone,
} from '../editDistanceProtocol.js';

const players = ['p1', 'p2'] as const;

const expectOk = <T extends { ok: boolean }>(
    result: T,
): Extract<T, { ok: true }> => {
    if (!result.ok) {
        const error = 'error' in result && typeof result.error === 'string'
            ? result.error
            : 'expected a successful protocol step';
        throw new Error(error);
    }

    return result as Extract<T, { ok: true }>;
};

const started = () => {
    const named = expectOk(chooseEditDistance(createEditDistanceProtocol('p1'), 'p1', 2, 5));
    const proposed = expectOk(chooseProposer(named.state, 'p2', false, players));

    return proposed.state;
};

describe('edit distance protocol', () => {
    it('caps the distance at the number of cells', () => {
        assert.strictEqual(maxEditDistance(11), 121);
        assert.strictEqual(maxEditDistance(1), 1);

        const state = createEditDistanceProtocol('p1');

        assert.strictEqual(chooseEditDistance(state, 'p1', 26, 5).ok, false);
        assert.strictEqual(chooseEditDistance(state, 'p1', 25, 5).ok, true);
        assert.strictEqual(chooseEditDistance(state, 'p1', 0, 5).ok, true);
        assert.strictEqual(chooseEditDistance(state, 'p2', 1, 5).ok, false);
    });

    it('lets the other player choose who proposes, then builds and locks', () => {
        const state = started();

        assert.strictEqual(state.proposerPublicId, 'p1');
        assert.strictEqual(state.colorChooserPublicId, 'p2');

        const placed = expectOk(placeSetupStone(state, 'p1', 'a1', 5));

        assert.strictEqual(placeSetupStone(placed.state, 'p2', 'b1', 5).ok, false);
        assert.strictEqual(placeSetupStone(placed.state, 'p1', 'pass', 5).ok, false);
        assert.strictEqual(placeSetupStone(placed.state, 'p1', 'a1', 5).ok, false);
        assert.strictEqual(placeSetupStone(placed.state, 'p1', 'z9', 5).ok, false);

        const second = expectOk(placeSetupStone(placed.state, 'p1', 'b2', 5));

        assert.strictEqual(placeSetupStone(second.state, 'p1', 'c3', 5).ok, false);

        const undone = expectOk(undoSetupStone(second.state, 'p1'));

        assert.deepStrictEqual(undone.state.setupMoves, ['a1']);
        assert.strictEqual(sideToMoveAfterSetup(undone.state.setupMoves.length), 1);

        const locked = expectOk(lockPosition(undone.state, 'p1'));
        const chosen = expectOk(chooseProtocolColor(locked.state, 'p2', 'blue', players));

        assert.strictEqual(chosen.redPublicId, 'p1');
        assert.strictEqual(chosen.state.phase, 'done');
    });

    it('allows an empty position when the distance is 0', () => {
        const named = expectOk(chooseEditDistance(createEditDistanceProtocol('p2'), 'p2', 0, 11));
        const proposed = expectOk(chooseProposer(named.state, 'p1', true, players));

        assert.strictEqual(placeSetupStone(proposed.state, 'p1', 'a1', 11).ok, false);

        const locked = expectOk(lockPosition(proposed.state, 'p1'));

        assert.strictEqual(locked.state.phase, 'color');
        assert.strictEqual(sideToMoveAfterSetup(0), 0);
    });
});
