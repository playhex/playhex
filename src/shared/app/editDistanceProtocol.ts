import { type HexMove, isSpecialHexMove, parseMove, validateMove } from '@playhex/move-notation';

/**
 * Opening used by the edit distance protocol, before colors are assigned.
 *
 * A random player names a distance in plies. The other player chooses who
 * builds a position of at most that many stones. The remaining player then
 * picks Red or Blue, and normal Hex starts from that position.
 */
export const editDistancePhases = [
    'distance',
    'proposer',
    'position',
    'color',
    'done',
] as const;

export type EditDistancePhase = typeof editDistancePhases[number];

export type EditDistanceColor = 'red' | 'blue';

export type EditDistanceProtocolState = {
    phase: EditDistancePhase;
    /** Player who names the distance. */
    distanceChooserPublicId: string;
    /** Maximum plies. Null until named. */
    editDistance: number | null;
    /** Player who places the setup stones. Null until chosen. */
    proposerPublicId: string | null;
    /** Stones placed so far. Red plays the first, then colors alternate. */
    setupMoves: HexMove[];
    /** Player who picks Red or Blue. Null until the proposer is chosen. */
    colorChooserPublicId: string | null;
};

export type ProtocolStep =
    | { ok: true; state: EditDistanceProtocolState }
    | { ok: false; error: string };

export type ChooseColorStep =
    | { ok: true; state: EditDistanceProtocolState; redPublicId: string }
    | { ok: false; error: string };

/** Largest distance: one ply per cell. */
export const maxEditDistance = (boardsize: number): number => boardsize * boardsize;

export const isEditDistanceProtocolActive = (state: null | EditDistanceProtocolState): boolean => {
    return state !== null && state.phase !== 'done';
};

/** Color to move once the position is locked. Even stone counts leave Red to move. */
export const sideToMoveAfterSetup = (setupMoveCount: number): 0 | 1 => {
    return setupMoveCount % 2 === 0 ? 0 : 1;
};

export const createEditDistanceProtocol = (distanceChooserPublicId: string): EditDistanceProtocolState => ({
    phase: 'distance',
    distanceChooserPublicId,
    editDistance: null,
    proposerPublicId: null,
    setupMoves: [],
    colorChooserPublicId: null,
});

export const otherPublicId = (playerPublicIds: readonly string[], publicId: string): string | null => {
    return playerPublicIds.find(id => id !== publicId) ?? null;
};

/**
 * Who must act, or null once the opening is over.
 * `playerPublicIds` is the two seats, in either order.
 */
export const protocolActorPublicId = (
    state: EditDistanceProtocolState,
    playerPublicIds: readonly string[],
): string | null => {
    switch (state.phase) {
        case 'distance':
            return state.distanceChooserPublicId;
        case 'proposer':
            return otherPublicId(playerPublicIds, state.distanceChooserPublicId);
        case 'position':
            return state.proposerPublicId;
        case 'color':
            return state.colorChooserPublicId;
        case 'done':
            return null;
    }
};

const refuse = (error: string): ProtocolStep => ({ ok: false, error });

export const chooseEditDistance = (
    state: EditDistanceProtocolState,
    actorPublicId: string,
    distance: number,
    boardsize: number,
): ProtocolStep => {
    if (state.phase !== 'distance') {
        return refuse('The edit distance has already been chosen');
    }

    if (actorPublicId !== state.distanceChooserPublicId) {
        return refuse('Waiting for the other player to name the edit distance');
    }

    if (!Number.isInteger(distance) || distance < 0 || distance > maxEditDistance(boardsize)) {
        return refuse(`Edit distance must be an integer from 0 to ${maxEditDistance(boardsize)}`);
    }

    return {
        ok: true,
        state: {
            ...state,
            phase: 'proposer',
            editDistance: distance,
        },
    };
};

export const chooseProposer = (
    state: EditDistanceProtocolState,
    actorPublicId: string,
    proposeMyself: boolean,
    playerPublicIds: readonly string[],
): ProtocolStep => {
    if (state.phase !== 'proposer') {
        return refuse('The proposer has already been chosen');
    }

    const actor = protocolActorPublicId(state, playerPublicIds);

    if (actorPublicId !== actor) {
        return refuse('Waiting for the other player to choose who proposes the position');
    }

    const other = otherPublicId(playerPublicIds, actorPublicId);

    if (other === null) {
        return refuse('Both players are required');
    }

    const proposerPublicId = proposeMyself ? actorPublicId : other;

    return {
        ok: true,
        state: {
            ...state,
            phase: 'position',
            proposerPublicId,
            colorChooserPublicId: proposeMyself ? other : actorPublicId,
        },
    };
};

const stoneOnBoard = (move: string, boardsize: number): move is HexMove => {
    if (!validateMove(move) || isSpecialHexMove(move)) {
        return false;
    }

    const { row, col } = parseMove(move);

    return row >= 0 && row < boardsize && col >= 0 && col < boardsize;
};

export const placeSetupStone = (
    state: EditDistanceProtocolState,
    actorPublicId: string,
    move: string,
    boardsize: number,
): ProtocolStep => {
    if (state.phase !== 'position' || state.proposerPublicId === null || state.editDistance === null) {
        return refuse('The position is not being built');
    }

    if (actorPublicId !== state.proposerPublicId) {
        return refuse('Waiting for the proposer to build the position');
    }

    if (!stoneOnBoard(move, boardsize)) {
        return refuse('Place a stone on an empty cell');
    }

    if (state.setupMoves.length >= state.editDistance) {
        return refuse('That position already uses the whole edit distance');
    }

    if (state.setupMoves.includes(move)) {
        return refuse('That cell is already occupied');
    }

    return {
        ok: true,
        state: {
            ...state,
            setupMoves: [...state.setupMoves, move],
        },
    };
};

export const undoSetupStone = (
    state: EditDistanceProtocolState,
    actorPublicId: string,
): ProtocolStep => {
    if (state.phase !== 'position' || state.proposerPublicId === null) {
        return refuse('The position is not being built');
    }

    if (actorPublicId !== state.proposerPublicId) {
        return refuse('Waiting for the proposer to build the position');
    }

    if (state.setupMoves.length === 0) {
        return refuse('There is no stone to undo');
    }

    return {
        ok: true,
        state: {
            ...state,
            setupMoves: state.setupMoves.slice(0, -1),
        },
    };
};

export const lockPosition = (
    state: EditDistanceProtocolState,
    actorPublicId: string,
): ProtocolStep => {
    if (state.phase !== 'position' || state.proposerPublicId === null || state.editDistance === null) {
        return refuse('The position is not being built');
    }

    if (actorPublicId !== state.proposerPublicId) {
        return refuse('Waiting for the proposer to lock the position');
    }

    if (state.setupMoves.length > state.editDistance) {
        return refuse('That position is beyond the edit distance');
    }

    return {
        ok: true,
        state: {
            ...state,
            phase: 'color',
        },
    };
};

export const chooseProtocolColor = (
    state: EditDistanceProtocolState,
    actorPublicId: string,
    color: EditDistanceColor,
    playerPublicIds: readonly string[],
): ChooseColorStep => {
    if (state.phase !== 'color' || state.colorChooserPublicId === null) {
        return { ok: false, error: 'The color has already been chosen' };
    }

    if (actorPublicId !== state.colorChooserPublicId) {
        return { ok: false, error: 'Waiting for the other player to choose a color' };
    }

    if (color !== 'red' && color !== 'blue') {
        return { ok: false, error: 'Choose red or blue' };
    }

    const other = otherPublicId(playerPublicIds, actorPublicId);

    if (other === null) {
        return { ok: false, error: 'Both players are required' };
    }

    const redPublicId = color === 'red' ? actorPublicId : other;

    return {
        ok: true,
        redPublicId,
        state: {
            ...state,
            phase: 'done',
        },
    };
};
