import { v4 as uuidv4 } from 'uuid';
import { Column, Entity, ManyToOne, OneToOne, OneToMany, PrimaryGeneratedColumn, JoinColumn, Index, ManyToMany, AfterLoad, type Relation } from 'typeorm';
import { ColumnUUID, longText } from '../custom-typeorm.js';
import Player from './Player.js';
import type { CancelGameReason, GameState } from '../Types.js';
import GameOptions from './GameOptions.js';
import type { GameTimeData } from '../../time-control/TimeControl.js';
import type { ByoYomiPlayerTimeData } from '../../time-control/time-controls/ByoYomiTimeControl.js';
import ChatMessage from './ChatMessage.js';
import GameToPlayer from './GameToPlayer.js';
import { Expose, GROUP_DEFAULT } from '../class-transformer-custom.js';
import { Transform, TransformationType, Type } from 'class-transformer';
import Rating from './Rating.js';
import TournamentMatch from './TournamentMatch.js';
import LadderChallenge from './LadderChallenge.js';
import type TimeControlType from '../../time-control/TimeControlType.js';
import { GameOptionsTimeControl, GameOptionsTimeControlByoYomi, GameOptionsTimeControlFischer } from './GameOptionsTimeControl.js';
import { TimeControlBoardsize } from './TimeControlBoardsize.js';
import { keysOf } from '../utils.js';
import { type Outcome } from '../../game-engine/Types.js';
import type { HexMove } from '@playhex/move-notation';
import { deserializeMoves, serializeMoves } from '../movesSerializer.js';
import { normalizeHandicapOptions } from '../handicap.js';
import { isChatMessageVisibleToEveryone } from '../chatMessageVisibility.js';
import type { EditDistanceProtocolState } from '../editDistanceProtocol.js';

@Entity()
@Index(keysOf<Game>()('state', 'opponentType', 'ranked')) // To fetch ended 1v1 games, and sort by ranked/friendly in archive page
@Index(keysOf<Game>()('state', 'boardsize')) // For stats on boardsizes
// For archive page
// The ones ending with "_desc": set index order desc manually on endedAt column
@Index('index_endedAt', keysOf<Game>()('endedAt'))
@Index('index_endedAt_desc', keysOf<Game>()('endedAt'))
@Index('index_state_endedAt', keysOf<Game>()('state', 'endedAt'))
@Index('index_state_endedAt_desc', keysOf<Game>()('state', 'endedAt'))
@Index('index_state_opponentType_endedAt', keysOf<Game>()('state', 'opponentType', 'endedAt'))
@Index('index_state_opponentType_endedAt_desc', keysOf<Game>()('state', 'opponentType', 'endedAt'))
@Index('index_state_ranked_opponentType_endedAt', keysOf<Game>()('state', 'ranked', 'opponentType', 'endedAt'))
@Index('index_state_ranked_opponentType_endedAt_desc', keysOf<Game>()('state', 'ranked', 'opponentType', 'endedAt'))
@Index('index_ranked_opponentType_endedAt', keysOf<Game>()('ranked', 'opponentType', 'endedAt'))
@Index('index_ranked_opponentType_endedAt_desc', keysOf<Game>()('ranked', 'opponentType', 'endedAt'))
@Index('index_opponentType_endedAt', keysOf<Game>()('opponentType', 'endedAt'))
@Index('index_opponentType_endedAt_desc', keysOf<Game>()('opponentType', 'endedAt'))
export default class Game implements TimeControlBoardsize, GameOptions
{
    @PrimaryGeneratedColumn()
    id?: number;

    @ColumnUUID({ unique: true })
    @Expose({ groups: [GROUP_DEFAULT, 'playerNotification', 'lobby', 'puzzle', 'player_moderation_action', 'moderation'] })
    publicId: string;

    /**
     * Player who created this game.
     * Null if game has not been created by someone, but by system,
     * e.g during a tournament, or by a script than trigger a bot vs bot game.
     *
     * Player cannot join system game by itself.
     */
    @ManyToOne(() => Player, { nullable: true })
    @Expose({ groups: [GROUP_DEFAULT, 'lobby'] })
    @Type(() => Player)
    host: null | Relation<Player>;

    @OneToMany(() => GameToPlayer, gameToPlayer => gameToPlayer.game, { cascade: true, persistence: false })
    @Expose({ groups: [GROUP_DEFAULT, 'playerNotification', 'lobby', 'puzzle'] })
    @Type(() => GameToPlayer)
    gameToPlayers: GameToPlayer[];

    @Column({ type: String, length: 15 })
    @Expose({ groups: [GROUP_DEFAULT, 'lobby'] })
    state: GameState;

    @Expose({ groups: [GROUP_DEFAULT, 'lobby'] })
    @Column()
    ranked: boolean;

    @Expose({ groups: [GROUP_DEFAULT, 'lobby'] })
    @Column({ type: 'smallint' })
    boardsize: number;

    /**
     * Who plays first.
     * null: random
     * 0: Host begins
     * 1: Opponent or bot begins
     */
    @Column({ type: 'smallint', nullable: true })
    @Expose({ groups: [GROUP_DEFAULT, 'lobby'] })
    firstPlayer: null | 0 | 1;

    /**
     * Whether the swap rule is enabled or not.
     * Should be true by default for 1v1 games.
     */
    @Column()
    @Expose({ groups: [GROUP_DEFAULT, 'lobby'] })
    swapRule: boolean;

    /**
     * Handicap imposed when creating the game, see GameOptions.presetHandicap.
     * Actual game handicap must be guessed from moves with guessDemerHandicap().
     */
    @Column({ type: 'float', default: 0 })
    @Expose({ groups: [GROUP_DEFAULT, 'lobby'] })
    presetHandicap: number;

    /**
     * Which opponent type I want.
     */
    @Column({ length: 15 })
    @Expose({ groups: [GROUP_DEFAULT, 'lobby', 'moderation'] })
    opponentType: 'player' | 'ai';

    /**
     * If set, only this player can join.
     * If it is a bot player, it will automatically join.
     */
    @ColumnUUID({ nullable: true })
    @Expose({ groups: [GROUP_DEFAULT, 'lobby'] })
    opponentPublicId: null | string;

    /**
     * If true, only registered players can join,
     * i.e guests cannot join.
     * By default, should be: enabled for correspondence, disabled for live.
     */
    @Column({ default: false })
    @Expose({ groups: [GROUP_DEFAULT, 'lobby'] })
    opponentMustBeRegistered: boolean;

    /**
     * If true, game is not listed while waiting for an opponent:
     * only people having the game link can join.
     * Once started, it is a public game like any other.
     */
    @Column({ default: false })
    @Expose({ groups: [GROUP_DEFAULT, 'lobby'] })
    closed: boolean;

    /**
     * Whether this game uses the edit distance protocol.
     */
    @Column({ default: false })
    @Expose({ groups: [GROUP_DEFAULT, 'lobby'] })
    editDistanceProtocol: boolean = false;

    /**
     * In-game phase of the edit distance protocol.
     * Null when the game does not use it.
     * Kept after the opening, with phase "done", so the choices stay on the game.
     */
    @Column({ type: 'json', nullable: true })
    @Expose()
    openingProtocol: null | EditDistanceProtocolState = null;

    @Column({ type: 'json' })
    @Expose({ groups: [GROUP_DEFAULT, 'lobby'] })
    @Type((type) => {
        // Made by hand because discriminator is buggy, waiting for: https://github.com/typestack/class-transformer/pull/1118
        switch ((type?.object as Game).timeControlType?.family) {
            case 'fischer': return GameOptionsTimeControlFischer;
            case 'byoyomi': return GameOptionsTimeControlByoYomi;
            default: return GameOptionsTimeControl;
        }
    })
    timeControlType: TimeControlType;

    @Column({ type: 'json', transformer: { from: (value: null | GameTimeData) => deserializeTimeControlValue(value), to: value => value } })
    @Expose()
    @Transform(({ value }: { value: GameTimeData }) => deserializeTimeControlValue(value), { toClassOnly: true })
    timeControl: null | GameTimeData; // TODO create model for transform

    /**
     * Whether players are allowed to explore lines while playing.
     * If disabled, this won't be possible: exploration, conditional moves, Hexworld link.
     */
    @Column({ default: true })
    @Expose({ groups: [GROUP_DEFAULT, 'lobby'] })
    explorationAllowed: boolean;

    /**
     * Contains private and malkovich messages in memory.
     * They are filtered out when serialized: they must not be sent to other people than their author.
     */
    @OneToMany(() => ChatMessage, chatMessage => chatMessage.game, { cascade: true })
    @Expose()
    @Type(() => ChatMessage)
    @Transform(({ value, obj, type }) => type === TransformationType.PLAIN_TO_CLASS || !Array.isArray(value)
        ? value
        : value.filter((chatMessage: ChatMessage) => isChatMessageVisibleToEveryone(chatMessage, obj)),
    )
    chatMessages: Relation<ChatMessage>[];

    @Column({ type: 'text', transformer: {
        from: value => deserializeMoves(value),
        to: moves => serializeMoves(moves),
    } })
    @Expose()
    @Type(() => String)
    moves: HexMove[];

    @Column({ type: longText, transformer: {
        from: value => deserializeMoveTimestamps(value),
        to: moveTimestamps => serializeMoveTimestamps(moveTimestamps),
    } })
    @Expose()
    @Type(() => Date)
    moveTimestamps: Date[];

    @Column({ type: 'smallint', default: 0 })
    @Expose()
    currentPlayerIndex: 0 | 1;

    @Column({ type: 'smallint', nullable: true })
    @Expose()
    winner: null | 0 | 1 = null;

    @Column({ type: String, length: 15, nullable: true })
    @Expose()
    outcome: null | Outcome;

    /**
     * Why this game has been canceled, if state is "canceled".
     */
    @Column({ type: String, length: 15, nullable: true })
    @Expose()
    cancelReason: null | CancelGameReason;

    /**
     * When this game is played in a tournament, else null.
     */
    @OneToOne(() => TournamentMatch, tournamentMatch => tournamentMatch.game)
    @Expose()
    @Type(() => TournamentMatch)
    tournamentMatch: null | Relation<TournamentMatch> = null;

    /**
     * When this game is played in a ladder, else null.
     */
    @OneToOne(() => LadderChallenge, ladderChallenge => ladderChallenge.game)
    @Expose()
    @Type(() => LadderChallenge)
    ladderChallenge: null | Relation<LadderChallenge> = null;

    /**
     * Whether there is a current player undo request.
     * Equals to the index of the player who asked for undo.
     */
    @Column({ type: 'smallint', nullable: true })
    @Expose()
    undoRequest: null | number = null;

    /**
     * Whether a player proposed to cancel the game, and waits for opponent agreement.
     * Equals to the index of the player who proposed to cancel.
     */
    @Column({ type: 'smallint', nullable: true })
    @Expose()
    cancelRequest: null | number = null;

    /**
     * Link to next game if this game has been rematched.
     */
    @OneToOne(() => Game)
    @JoinColumn()
    @Expose()
    @Type(() => Game)
    rematch: null | Relation<Game> = null;

    /**
     * Link to previous game if this game is a rematch.
     */
    @OneToOne(() => Game)
    @JoinColumn()
    @Expose()
    @Type(() => Game)
    rematchedFrom: null | Relation<Game> = null;

    @Column({ type: Date, default: () => 'current_timestamp(3)', precision: 3 })
    @Expose({ groups: [GROUP_DEFAULT, 'playerNotification', 'lobby', 'puzzle'] })
    @Type(() => Date)
    createdAt: Date;

    @Column({ type: Date, precision: 3, nullable: true })
    @Expose({ groups: [GROUP_DEFAULT, 'puzzle'] })
    @Type(() => Date)
    startedAt: null | Date;

    @Column({ type: Date, precision: 3, nullable: true })
    @Expose()
    @Type(() => Date)
    lastMoveAt: null | Date;

    /**
     * Ended at, or canceled at date.
     */
    @Column({ type: Date, precision: 3, nullable: true })
    @Expose()
    @Type(() => Date)
    endedAt: null | Date;

    /**
     * Which new ratings have been issued from this game.
     * Can be used to take rating.ratingChange for each player.
     * Other games can also have issued a same rating in case of tournament for example.
     */
    @ManyToMany(() => Rating, rating => rating.games)
    @Expose()
    ratings: Rating[];

    /**
     * Notes from admin relative to this game.
     * Only used by admin for now.
     */
    @Column({ type: 'text', nullable: true })
    adminComments: null | string;

    /**
     * Not persisted, only set when searching games:
     * whether a player posted at least one chat message in this game.
     */
    @Expose()
    hasChat?: boolean;

    /**
     * Not persisted, only set when searching games:
     * whether this game has a completed analyze.
     */
    @Expose()
    hasAnalyze?: boolean;

    @AfterLoad()
    sortPlayersPosition()
    {
        if (this?.gameToPlayers?.length > 1) {
            this.gameToPlayers.sort((a, b) => a.order - b.order);
        }
    }
}

export type CreateGameParams = {
    gameOptions?: GameOptions;
    host?: null | Player;
    rematchedFrom?: null | Game;
    tournamentMatch?: null | TournamentMatch;
    ladderChallenge?: null | LadderChallenge;
};

/**
 * Create a new Game
 * from parameters provided while creating a new game.
 */
export const createGame = (params: CreateGameParams = {}): Game => {
    const game = new Game();

    const gameOptions = normalizeHandicapOptions(params.gameOptions ?? new GameOptions());

    game.publicId = uuidv4();
    game.state = 'created';
    game.ranked = gameOptions.ranked;
    game.boardsize = gameOptions.boardsize;
    game.firstPlayer = gameOptions.firstPlayer;
    game.swapRule = gameOptions.swapRule;
    game.presetHandicap = gameOptions.presetHandicap;
    game.opponentType = gameOptions.opponentType;
    game.opponentPublicId = gameOptions.opponentPublicId;
    game.timeControlType = structuredClone(gameOptions.timeControlType);
    game.timeControl = null;
    game.explorationAllowed = params.gameOptions?.explorationAllowed ?? true;
    game.opponentMustBeRegistered = params.gameOptions?.opponentMustBeRegistered ?? false;
    game.closed = params.gameOptions?.closed ?? false;

    const protocolRequested = params.gameOptions?.editDistanceProtocol === true
        && gameOptions.opponentType === 'player'
        && (params.tournamentMatch ?? null) === null
        && (params.ladderChallenge ?? null) === null;

    game.editDistanceProtocol = protocolRequested;
    game.openingProtocol = null;

    if (protocolRequested) {
        game.ranked = false;
        game.swapRule = false;
        game.presetHandicap = 0;
    }
    game.host = params.host ?? null;
    game.chatMessages = [];
    game.moves = [];
    game.moveTimestamps = [];
    game.currentPlayerIndex = 0;
    game.winner = null;
    game.outcome = null;
    game.cancelReason = null;
    game.gameToPlayers = [];
    game.rematchedFrom = params.rematchedFrom ?? null;
    game.tournamentMatch = params.tournamentMatch ?? null;
    game.ladderChallenge = params.ladderChallenge ?? null;
    game.createdAt = new Date();
    game.startedAt = null;
    game.lastMoveAt = null;
    game.endedAt = null;

    if (params.host) {
        const gameToPlayer = new GameToPlayer();

        gameToPlayer.game = game;
        gameToPlayer.player = params.host;
        gameToPlayer.order = 0;

        game.gameToPlayers.push(gameToPlayer);
    }

    return game;
};

const deserializeTimeControlValue = (timeControlValue: null | GameTimeData): null | GameTimeData => {
    if (timeControlValue === null) {
        return null;
    }

    timeControlValue.players.forEach(player => {
        if (typeof player.totalRemainingTime === 'string') {
            player.totalRemainingTime = new Date(player.totalRemainingTime);
        }

        if (typeof (player as ByoYomiPlayerTimeData).remainingMainTime === 'string') {
            (player as ByoYomiPlayerTimeData).remainingMainTime = new Date((player as ByoYomiPlayerTimeData).remainingMainTime);
        }
    });

    return timeControlValue;
};

const serializeMoveTimestamps = (moveTimestamp: Date[]): string => {
    return moveTimestamp.map(date => date.toISOString()).join(' ');
};

const deserializeMoveTimestamps = (value: unknown): Date[] => {
    return typeof value === 'string' && value.length > 0
        ? value.split(' ').map(s => new Date(s))
        : []
    ;
};
