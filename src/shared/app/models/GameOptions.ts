import { Type } from 'class-transformer';
import { BOARD_DEFAULT_SIZE, type PlayerIndex } from '../../game-engine/index.js';
import { IsBoolean, IsIn, IsNumber, IsObject, IsOptional, IsUUID, Max, Min, Validate, ValidateNested } from 'class-validator';
import { Expose } from '../class-transformer-custom.js';
import { GameOptionsTimeControl, GameOptionsTimeControlByoYomi, GameOptionsTimeControlFischer } from './GameOptionsTimeControl.js';
import type TimeControlType from '../../time-control/TimeControlType.js';
import { BoardsizeEligibleForRanked, EditDistanceEligibleForRanked, FirstPlayerEligibleForRanked, OpponentTypeEligibleForRanked, PresetHandicapEligibleForRanked, SwapRuleEligibleForRanked } from '../validator/OptionsEligibleForRanked.js';
import { TimeControlBoardsize } from './TimeControlBoardsize.js';
import { defaultTimeControlTypes } from '../timeControlUtils.js';
import { TimeControlIsLiveOrCorrespondence } from '../validator/TimeControlIsLiveOrCorrespondence.js';
import { MAX_BOARDSIZE, MIN_BOARDSIZE } from '../boardsizeLimits.js';
import { PresetHandicapIsValid } from '../validator/PresetHandicapIsValid.js';

export const DEFAULT_BOARDSIZE = BOARD_DEFAULT_SIZE;
export { MIN_BOARDSIZE, MAX_BOARDSIZE };

/**
 * DTO for game options, must have default values
 * for when we POST a games through api with partial values:
 * class-transformer will use default values.
 */
export default class GameOptions implements TimeControlBoardsize
{
    @Expose()
    @IsBoolean()
    @Validate(BoardsizeEligibleForRanked)
    @Validate(FirstPlayerEligibleForRanked)
    @Validate(SwapRuleEligibleForRanked)
    @Validate(PresetHandicapEligibleForRanked)
    @Validate(OpponentTypeEligibleForRanked)
    @Validate(EditDistanceEligibleForRanked)
    ranked: boolean = true;

    /**
     * Defaults to BOARD_DEFAULT_SIZE.
     */
    @Min(MIN_BOARDSIZE)
    @Max(MAX_BOARDSIZE)
    @Expose()
    boardsize: number = DEFAULT_BOARDSIZE;

    /**
     * Who plays first.
     * null: random (default)
     * 0: Host begins
     * 1: Opponent or bot begins
     */
    @IsNumber()
    @IsOptional()
    @Expose()
    firstPlayer: null | PlayerIndex = null;

    /**
     * Whether the swap rule is enabled or not.
     * Should be true by default for 1v1 games.
     */
    @IsBoolean()
    @Expose()
    swapRule: boolean = true;

    /**
     * Handicap imposed when creating the game, in Demer moves, by steps of 0.5.
     * Positive: advantage for host. Negative: advantage for opponent or bot.
     *
     * This is not the actual handicap of the game, which is guessed from played moves
     * with guessDemerHandicap(): a game with 0 here can still have an actual handicap.
     */
    @IsNumber()
    @Validate(PresetHandicapIsValid)
    @Expose()
    presetHandicap: number = 0;

    /**
     * Which opponent type I want.
     */
    @IsIn(['player', 'ai'])
    @Expose()
    opponentType: 'player' | 'ai' = 'player';

    /**
     * If set, only this player can join.
     * If it is a bot player, it will automatically join.
     */
    @IsUUID()
    @IsOptional()
    @Expose()
    opponentPublicId: null | string = null;

    @Expose()
    @IsObject()
    @Validate(TimeControlIsLiveOrCorrespondence)
    @ValidateNested()
    @Type((type) => {
        // Made by hand because discriminator is buggy, waiting for: https://github.com/typestack/class-transformer/pull/1118
        switch ((type?.object as GameOptions).timeControlType?.family) {
            case 'fischer': return GameOptionsTimeControlFischer;
            case 'byoyomi': return GameOptionsTimeControlByoYomi;
            default: return GameOptionsTimeControl;
        }
    })
    timeControlType: TimeControlType = structuredClone(defaultTimeControlTypes.normal);

    /**
     * Whether players are allowed to explore lines while playing.
     * If disabled, this won't be possible: exploration, conditional moves, Hexworld link.
     */
    @IsBoolean()
    @IsOptional()
    @Expose()
    explorationAllowed = true;

    /**
     * If true, only registered players (non-guests) can join.
     * Default: false for live games, true for correspondence games.
     */
    @IsBoolean()
    @IsOptional()
    @Expose()
    opponentMustBeRegistered = false;

    /**
     * If true, game is not listed while waiting for an opponent:
     * only people having the game link can join.
     */
    @IsBoolean()
    @IsOptional()
    @Expose()
    closed = false;

    /**
     * Edit distance protocol: a random player names a ply budget,
     * the other chooses who builds the opening, then the remaining player picks a color.
     * Friendly human games only. Forces unranked, no swap, and no handicap.
     */
    @IsBoolean()
    @Expose()
    editDistanceProtocol: boolean = false;
}

/**
 * Recreate a new game options instance to attribute to a new game with same options.
 * Cannot reuse same instance because two game cannot share same instance (one to one).
 */
export const cloneGameOptions = (gameOptions: GameOptions): GameOptions => {
    const clone = new GameOptions();

    clone.ranked = gameOptions.ranked;
    clone.boardsize = gameOptions.boardsize;
    clone.firstPlayer = gameOptions.firstPlayer;
    clone.swapRule = gameOptions.swapRule;
    clone.presetHandicap = gameOptions.presetHandicap;
    clone.opponentType = gameOptions.opponentType;
    clone.opponentPublicId = gameOptions.opponentPublicId;
    clone.timeControlType = gameOptions.timeControlType;
    clone.explorationAllowed = gameOptions.explorationAllowed;
    clone.opponentMustBeRegistered = gameOptions.opponentMustBeRegistered;
    clone.closed = gameOptions.closed;
    clone.editDistanceProtocol = gameOptions.editDistanceProtocol === true;

    return clone;
};
