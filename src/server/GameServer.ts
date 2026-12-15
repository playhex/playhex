import { playerGender } from '../shared/app/playerPronouns.js';
import { EngineGame, IllegalMove, PlayerIndex } from '../shared/game-engine/index.js';
import { CancelGameReason, GameState } from '../shared/app/Types.js';
import { ChatMessage, Player, GameToPlayer, Game, Premove } from '../shared/app/models/index.js';
import { bindTimeControlToGame } from '../shared/app/bindTimeControlToGame.js';
import { HexServer } from './server.js';
import baseLogger from './services/logger.js';
import { AbstractTimeControl } from '../shared/time-control/TimeControl.js';
import { createTimeControl } from '../shared/time-control/createTimeControl.js';
import { canPassAgain } from '../shared/app/passUtils.js';
import { canUndoWithHandicap, checkHandicapMove, getHandicapStatus, getPresetDemerHandicap, HandicapStatus, isGameInCancelWindow } from '../shared/app/handicap.js';
import { Container } from 'typedi';
import { TypedEmitter } from 'tiny-typed-emitter';
import { makeAIPlayerMove } from './services/AIManager.js';
import { recreateTimeControlAfterUndo } from '../shared/app/recreateTimeControlFromGame.js';
import ConditionalMovesRepository from './repositories/ConditionalMovesRepository.js';
import { notifier } from './services/notifications/index.js';
import { AutoSaveInterface } from './auto-save/AutoSaveInterface.js';
import { TimestampedMove, Outcome } from '../shared/game-engine/Types.js';
import { pseudoString } from '../shared/app/pseudoUtils.js';
import { errorToLogger, errorToString } from '../shared/app/utils.js';
import { areConditionalMovesEnabled, assignEngineGameData, isBotGame, isChallengeTargetOf, toEngineGameData } from '../shared/app/gameUtils.js';
import { chooseEditDistance, chooseProposer, chooseProtocolColor, createEditDistanceProtocol, isEditDistanceProtocolActive, lockPosition, placeSetupStone, undoSetupStone, type EditDistanceColor, type EditDistanceProtocolState } from '../shared/app/editDistanceProtocol.js';
import type { HexMove } from '@playhex/move-notation';
import { GameEventsEmitter } from './services/game-events-emitter/GameEventsEmitter.js';
import { SimilarPositionDetectedError } from './services/anti-cheat/SimilarPositionDetectedError.js';
import { SimilarPlayingPositionChecker } from './services/anti-cheat/SimilarPlayingPositionChecker.js';

type GameEvents = {
    played: () => void;
    started: () => void;
    ended: () => void;
    canceled: () => void;
    chat: () => void;
};

/**
 * Contains a game state,
 * mutate this, and notify obervers in the room.
 * Re-emits some game event.
 *
 * Can, and should be persisted for following purposes:
 *  - once created, to have an gameId and persist relations (e.g correspondence moves)
 *  - archive games once finished (in database)
 *  - before server restart (probably not applicable for blitz. Redis should be suffisant, as optional)
 *  - at intervals to prevent game data loss on server crash (for long games, still playing but no players activity. Redis should be suffisant, as optional)
 *  - someone create a correspondence game then logout: game should not be lost (on game create)
 *  - tournament games: should be persisted more often (every move)
 *
 * Persisting is done on repository.
 *
 * Games are persisted once created (so they have a gameId),
 * then state is saved again on game finished, after some inactivity, or before server restart.
 */
export default class GameServer extends TypedEmitter<GameEvents>
{
    /**
     * Null if not yet started, or ended and reloaded from database
     */
    private engineGame: null | EngineGame = null;

    /**
     * Players waiting in lobby including host,
     * then when game is playing, players are ordered.
     */
    private players: Player[] = [];

    private timeControl: AbstractTimeControl;

    /**
     * Players premoves, for live games.
     */
    private premoves: [null | Premove, null | Premove] = [null, null];

    /**
     * Reason of the next cancelation, set just before calling this.engineGame.cancel()
     * or doCancel(), and consumed by the "canceled" game event listener / doCancel().
     */
    private pendingCancelReason: null | CancelGameReason = null;

    /**
     * For each player, number of moves in history when they last proposed to cancel.
     * Prevents spamming cancel requests: a player can propose again only once a new move has been played.
     * In memory only, lost on server restart.
     */
    private lastCancelRequestMovesCount: [null | number, null | number] = [null, null];

    private io: HexServer = Container.get(HexServer);

    private logger = baseLogger;

    constructor(
        private game: Game,
        private autoSave: AutoSaveInterface<Game>,
        private gameEventEmitter: GameEventsEmitter = Container.get(GameEventsEmitter),
    ) {
        super();

        this.createChildLogger();
        this.init();
    }

    private init(): void
    {
        this.players = this.game.gameToPlayers
            .sort((a, b) => a.order - b.order)
            .map(h => h.player)
        ;

        try {
            this.timeControl = createTimeControl(
                this.game.timeControlType,
                this.game.timeControl,
            );
        } catch (e) {
            baseLogger.error('Could not recreate time control instance from persisted data', {
                ...errorToLogger(e),
                gamePublicId: this.game.publicId,
                game: this.game,
            });

            throw e;
        }

        if (this.game.startedAt) {
            try {
                this.engineGame = EngineGame.fromData(toEngineGameData(this.game));
                this.listenEngineGame(this.engineGame);
            } catch (e) {
                baseLogger.error('Could not recreate game from data', { data: this.game });
                throw e;
            }
        }

        // Repair games persisted as playing while engine game had ended
        if (this.engineGame !== null && this.engineGame.isEnded() && this.game.state === 'playing') {
            this.logger.warning('Game ended in engine but persisted as playing, fixing state', { winner: this.engineGame.getWinner() });
            this.game.state = this.engineGame.isCanceled() ? 'canceled' : 'ended';
        }

        if (this.engineGame !== null) {
            if (!this.isOpeningProtocolActive()) {
                this.bindTimeControl();
            }

            this.makeAutomatedMoves().catch(e => {
                this.logger.error('Error in init, while makeAutomatedMoves()', errorToLogger(e));
            });
        }
    }

    /**
     * To call on new instance, to add context in game logs.
     */
    private createChildLogger()
    {
        const { publicId } = this.game;

        if (typeof publicId !== 'string') {
            throw new Error('game publicId must be defined');
        }

        this.logger = baseLogger.child({
            gamePublicId: publicId,
        });
    }

    getPublicId(): string
    {
        return this.game.publicId;
    }

    getEngineGame(): null | EngineGame
    {
        return this.engineGame;
    }

    getPlayers(): Player[]
    {
        return this.players;
    }

    getPlayerByPublicId(publicId: string): null | Player
    {
        return this.players
            .find(player => player.publicId === publicId)
            ?? null
        ;
    }

    getPlayerIndex(player: Player): null | 0 | 1
    {
        const index = this.players.findIndex(p => p.publicId === player.publicId);

        if (index < 0) {
            return null;
        }

        return index as 0 | 1;
    }

    getState(): GameState
    {
        return this.game.state;
    }

    /**
     * Check whether there is an automated move to play
     * as soon as a it is a player turn.
     *
     * An automated move can be:
     * - Pass forced by handicap
     * - AI move
     * - Conditional move
     */
    private async makeAutomatedMoves(): Promise<void>
    {
        if (this.isOpeningProtocolActive()) {
            return;
        }

        // Pass triggers makeAutomatedMoves() again: nothing else must be played here for this turn.
        if (this.makeHandicapPassIfApplicable()) {
            return;
        }

        this.makePremoveIfApplicable();
        await this.makeAIMoveIfApplicable();
        await this.makeConditionalMovesIfApplicable();
    }

    private getEngineMoves(): HexMove[]
    {
        return this.engineGame?.getMovesHistory().map(({ move }) => move) ?? [];
    }

    /**
     * Demer handicap imposed by game options. Positive for first player.
     */
    private getPresetDemerHandicap(): number
    {
        return getPresetDemerHandicap({
            presetHandicap: this.game.presetHandicap,
            host: this.game.host,
            gameToPlayers: this.game.gameToPlayers,
        });
    }

    /**
     * What must happen next for handicap to be in place, or null if there is nothing left to do.
     */
    getHandicapStatus(): null | HandicapStatus
    {
        return getHandicapStatus(this.getPresetDemerHandicap(), this.getEngineMoves());
    }

    /**
     * Bypass playerMove() because it is not a player decision.
     *
     * @returns Whether a pass has been played.
     */
    private makeHandicapPassIfApplicable(): boolean
    {
        if (this.engineGame === null || this.engineGame.isEnded()) {
            return false;
        }

        const status = this.getHandicapStatus();

        if (status?.type !== 'forced_pass') {
            return false;
        }

        this.engineGame.move('pass', status.playerIndex, new Date());

        return true;
    }

    private makePremoveIfApplicable()
    {
        if (this.engineGame === null) {
            return;
        }

        if (this.engineGame.isEnded()) {
            return;
        }

        const premove = this.premoves[this.engineGame.getCurrentPlayerIndex()];

        if (premove === null) {
            return;
        }

        // Ignore premove if it was for a previous move
        if (premove.moveIndex !== this.engineGame.getLastMoveIndex() + 1) {
            this.logger.notice('Premove ignored because not for current index', { premove, lastMoveIndex: this.engineGame.getLastMoveIndex() });
            this.premoves[this.engineGame.getCurrentPlayerIndex()] = null;
            return;
        }

        this.logger.info('Play premove', { premove });

        this.premoves[this.engineGame.getCurrentPlayerIndex()] = null; // Must reset premove before playerMove(), else getCurrentPlayerIndex() will point to other player

        const player = this.players[this.engineGame.getCurrentPlayerIndex()];
        const result = this.playerMove(player, premove.move);

        if (result !== true) {
            this.logger.error('Could not play premove', { result });
        }
    }

    /**
     * Should be called when player turn changed.
     * Check whether current player is a bot player, and request an AI move if true.
     */
    private async makeAIMoveIfApplicable(): Promise<void>
    {
        if (this.engineGame === null) {
            return;
        }

        const player = this.players[this.engineGame.getCurrentPlayerIndex()];

        if (!player.isBot) {
            return;
        }

        try {
            const boardPosition = this.engineGame.getMovesHistoryAsString();
            const move = await makeAIPlayerMove(player, this);

            // Player canceled or resigned while ai was processing, do nothing.
            if (this.engineGame.isEnded()) {
                return;
            }

            // Ignore, board position has changed while AI was computing. Occurs when move has been undone.
            if (this.engineGame.getMovesHistoryAsString() !== boardPosition) {
                this.logger.info('Board position changed while AI was computing, ignoring AI move');
                return;
            }

            if (move === null) {
                this.playerResign(player);
                return;
            }

            // Bot wants to refuse swap by placing a stone, but handicap gives no stone here
            const refusesSwap = this.getHandicapStatus()?.type === 'swap_decision' && move !== 'swap-pieces';
            const result = this.playerMove(player, refusesSwap ? 'pass' : move);

            if (result !== true) {
                this.logger.error('Bot tried to move but get an error', { result });
                this.playerResign(player);
            }
        } catch (e) {
            if (e instanceof SimilarPositionDetectedError) {
                this.cancelBecauseSimilarPosition(e);
                return;
            }

            if (e instanceof IllegalMove) {
                this.logger.error('From makeAIMoveIfApplicable(): an AI played an illegal move', { err: e.message, slug: player.slug });
            } else {
                this.logger.error('From makeAIMoveIfApplicable(): an AI thrown an error', { ...errorToLogger(e), slug: player.slug });
            }

            this.playerResign(player);
        }
    }

    /**
     * If current player has valid conditional move, play it.
     */
    private async makeConditionalMovesIfApplicable(): Promise<void>
    {
        // Do not lose time querying database for conditional moves if game is not correspondence, or exploration disabled
        if (!areConditionalMovesEnabled(this.game)) {
            return;
        }

        if (this.engineGame === null) {
            return;
        }

        if (this.getHandicapStatus() !== null) {
            return;
        }

        const lastMove = this.engineGame.getLastMove();

        if (lastMove === null) {
            return;
        }

        try {
            this.logger.info('Conditional moves: checking', { lastMove });

            const player = this.players[this.engineGame.getCurrentPlayerIndex()];
            const conditionalMovesRepository = Container.get(ConditionalMovesRepository);

            const move = await conditionalMovesRepository.shift(player, this.game, lastMove.move);

            if (move === null) {
                this.logger.info('Conditional moves: no conditional move.', { lastMove });
                return;
            }

            this.logger.info('Conditional moves: conditional move matched.', { lastMove, move });

            // Game has ended, either win, or opponent resigned while fetching conditional move
            if (this.engineGame.isEnded()) {
                return;
            }

            const result = this.playerMove(player, move);

            if (result !== true) {
                this.logger.error('Could not play conditional move', { result });
            }
        } catch (e) {
            this.logger.warning('Error while checking conditional moves, ignoring.', errorToLogger(e));
        }
    }

    /**
     * In player vs bot game, returns last player move.
     * Returns null if player has not yet played, or if this is bot vs bot.
     */
    private getLastPlayerMove(): null | TimestampedMove
    {
        if (this.engineGame === null) {
            return null;
        }

        const movesHistory = this.engineGame.getMovesHistory();
        let i = movesHistory.length - 1;

        if (i < 0) {
            return null;
        }

        if (this.players[i % 2].isBot) {
            --i;

            if (i < 0 || this.players[i % 2].isBot) {
                return null;
            }
        }

        return movesHistory[i];
    }

    /**
     * Should be called after ask undo.
     * Check if opponent is a bot, and let bot make a decision to accept or reject player's undo request.
     * On ranked games, bot should only accept undo on misclicks.
     * On friendly games, bot should accept any undo to let player try another line.
     */
    private async makeAIAnswerUndoIfApplicable(): Promise<void>
    {
        if (this.game === null || this.engineGame === null || this.game.state !== 'playing' || typeof this.game.undoRequest !== 'number') {
            return;
        }

        const player = this.players[1 - this.game.undoRequest];

        if (!player.isBot) {
            return;
        }

        const { ranked } = this.game;

        if (!ranked) {
            this.playerAnswerUndo(player, true);
            return;
        }

        const lastPlayerMove = this.getLastPlayerMove();

        if (lastPlayerMove === null) {
            this.logger.warning('Could not get last player move to make decision on undo request');
            return;
        }

        // On ranked, bot accepts undo only if player ask undo quickly after misclick.
        if (new Date().getTime() < (lastPlayerMove.playedAt.getTime() + 2000)) {
            this.playerAnswerUndo(player, true);
        } else {
            // else, bot reject undo request to show that bot is reactive to undo requests.
            // Wait to prevent being instant and show the undo button does something.
            await new Promise(r => setTimeout(r, 500));
            this.playerAnswerUndo(player, false);
        }
    }

    private listenEngineGame(engineGame: EngineGame): void
    {
        /**
         * Listen on played event, move can come from AI
         */
        engineGame.on('played', (timestampedMove, moveIndex, byPlayerIndex) => {
            this.saveState();

            this.gameEventEmitter.emitMoved(this.game, timestampedMove, moveIndex, byPlayerIndex);
            this.gameEventEmitter.emitTimeControlUpdate(this.game, this.timeControl);

            if (!engineGame.isEnded()) {
                this.makeAutomatedMoves().catch(e => {
                    this.logger.error('Game played event: error in makeAutomatedMoves()', errorToLogger(e));
                });
            }

            this.cancelUndoRequestIfAny(byPlayerIndex);
            this.expireCancelRequestIfAny();
            this.emit('played');

            if (!engineGame.isEnded()) {
                notifier.emit('move', this.game, timestampedMove);
            }
        });

        /**
         * Listen on ended event, can come from game that turned into a winning position,
         * or time control that elapsed and made a winner.
         */
        engineGame.on('ended', (winner, outcome, date) => {
            this.saveState();

            this.doEnd(winner, outcome, date);
        });

        /**
         * Listen on canceled event, can come from game timed out with less than 2 moves,
         * or player canceled because nobody joined.
         */
        engineGame.on('canceled', (date) => {
            this.saveState();

            this.logger.info('Game canceled.');
            this.doCancel(date, this.pendingCancelReason);
        });
    }

    private doEnd(winner: PlayerIndex, outcome: Outcome, date: Date): void
    {
        this.game.state = 'ended';
        this.game.outcome = outcome;
        this.game.cancelRequest = null;

        this.gameEventEmitter.emitGameEnded(this.game, winner, outcome, { date });
        this.gameEventEmitter.emitTimeControlUpdate(this.game, this.timeControl);

        this.logger.info('Game ended.', { winner, outcome });

        this.emit('ended');

        notifier.emit('gameEnd', this.game);
    }

    bindTimeControl(): void
    {
        if (!this.engineGame) {
            this.logger.error('Cannot call bindTimeControl() now, game is not yet created.');
            return;
        }

        bindTimeControlToGame(this.engineGame, this.timeControl, this.getPresetDemerHandicap());
    }

    isPlayerInGame(player: Player): boolean
    {
        return this.players.some(p => p.publicId === player.publicId);
    }

    private async createAndStartGame(): Promise<void>
    {
        if (this.game.state === 'canceled') {
            this.logger.warning('Cannot init game, canceled');
            return;
        }

        if (this.engineGame !== null) {
            this.logger.warning('Cannot init game, already started');
            return;
        }

        if (this.players.length < 2) {
            this.logger.warning('Cannot init game, no opponent');
            return;
        }

        if (this.game.editDistanceProtocol) {
            const chooserIndex = Math.random() < 0.5 ? 0 : 1;
            this.game.openingProtocol = createEditDistanceProtocol(this.players[chooserIndex].publicId);
        } else {
            this.affectPlayersColors();
        }

        this.game.state = 'playing';
        this.game.startedAt = new Date();

        this.engineGame = EngineGame.fromData(toEngineGameData(this.game));

        this.listenEngineGame(this.engineGame);

        this.saveState();

        if (!this.isOpeningProtocolActive()) {
            this.bindTimeControl();
        }

        this.gameEventEmitter.emitGameStarted(this.game);
        this.gameEventEmitter.emitTimeControlUpdate(this.game, this.timeControl);

        this.logger.info('Game Started.', { startedAt: this.game.startedAt });

        notifier.emit('gameStart', this.game);

        this.emit('started');

        await this.autoSave.save();

        this.makeAutomatedMoves().catch(e => {
            this.logger.error('Error in makeAutomatedMoves() during createAndStartGame()', errorToLogger(e));
        });
    }

    private affectPlayersColors(): void
    {
        // Do not alternate when game is created by system.
        // Assume system has already set random colors as needed.
        // If games are created by a tournament system,
        // we assume tournament system already affect players colors randomly or depending on last match.
        if (this.game.host === null) {
            if (this.game.firstPlayer === null) {
                this.logger.info('Game created by system, do not shuffle players color');
                return;
            }

            this.logger.info('Game created by system, but fixed colors, set fixed colors');

            if (this.game.firstPlayer === 1) {
                this.players.reverse();
            }

            return;
        }

        // In case of rematch, alternate colors from previous game instead of random.
        // Except with half handicap: player who has the advantage must play first, so use fixed colors.
        if (this.game.rematchedFrom !== null && Number.isInteger(this.game.presetHandicap)) {
            this.logger.info('Rematch alternate colors: should alternate?');

            if (this.shouldAlternateColorsFromRematchedGame()) {
                this.logger.info('Rematch alternate colors: yes, reversing player order');

                this.players.reverse();
            }

            return;
        }

        // Random colors
        if (this.game.firstPlayer === null) {
            this.logger.info('Affect random colors');

            if (Math.random() < 0.5) {
                this.players.reverse();
            }

            return;
        }


        // Fixed colors
        this.logger.info('Set fixed colors');

        if (this.game.firstPlayer === 1) {
            this.players.reverse();
        }
    }

    /**
     * Whether the players order should be reversed before starting the game.
     * Depends on:
     * - game config: random colors, or host plays first, or host plays second,
     * - previous players colors
     * - whether they are same players
     */
    private shouldAlternateColorsFromRematchedGame(): boolean
    {
        // no a rematch, do nothing
        if (this.game.rematchedFrom === null) {
            return false;
        }

        // Do not alternate if previous game is not played, i.e canceled
        if (this.game.rematchedFrom.state !== 'ended') {
            this.logger.info('Rematch alternate colors: no, previous game is not ended', { state: this.game.rematchedFrom.state });
            return false;
        }

        const previousPlayersIds = this.game.rematchedFrom.gameToPlayers.map(gameToPlayer => gameToPlayer.playerId);
        const currentPlayersIds = this.players.map(player => player.id ?? 0);

        const samePlayers = currentPlayersIds.every(id => previousPlayersIds.includes(id));
        const sameOrder = currentPlayersIds[0] === previousPlayersIds[0] && currentPlayersIds[1] === previousPlayersIds[1];

        // If players have fixed positions (host plays first or second), keep same colors as before
        if (this.game.firstPlayer !== null) {
            if (sameOrder) {
                this.logger.info('Rematch alternate colors: no, colors are fixed, and players have same order', { state: this.game.rematchedFrom.state });
            } else {
                this.logger.info('Rematch alternate colors: yes, colors are fixed, but players have not same order (the non-host rematched)', { state: this.game.rematchedFrom.state });
            }

            return !sameOrder;
        }

        // Do not alternate if someone else joined the rematch, so players are not the same
        if (!samePlayers) {
            this.logger.info('Rematch alternate colors: no, not same players', { previousPlayersIds, currentPlayersIds });
            return false;
        }

        // Should alternate players from previous game,
        // so alternate only if players kept same order from previous game
        // (depending on who clicked the rematch button)
        this.logger.info('Rematch alternate colors: yes, so reverse if player kept same order', { sameOrder, previousPlayersIds, currentPlayersIds });

        return sameOrder;
    }

    /**
     * A player join this game.
     *
     * @param isSystem Set true when playerJoin is called by system, not from a player action.
     */
    playerJoin(player: Player, isSystem = false): true | string
    {
        if (this.game.state !== 'created') {
            this.logger.notice('Player tried to join but game has started or ended', { joiner: player.pseudo });
            return 'Game has started or ended';
        }

        // Check whether game is full
        if (this.players.length >= 2) {
            this.logger.notice('Player tried to join but game is full', { joiner: player.pseudo });
            return 'Game is full';
        }

        // Prevent a player from joining twice
        if (this.isPlayerInGame(player)) {
            this.logger.notice('Player tried to join twice', { joiner: player.pseudo });
            return 'You already joined this game.';
        }

        // Cannot join games created by system
        if (this.game.host === null && !isSystem) {
            this.logger.notice('Player tried to join game created by system', { joiner: player.pseudo });
            return 'Cannot join game created by system.';
        }

        // Game is a nominative challenge: only the targeted player can join.
        // Checked before opponentMustBeRegistered so a challenged guest can still join.
        if (this.game.opponentType === 'player'
            && this.game.opponentPublicId !== null
            && this.game.opponentPublicId !== player.publicId
        ) {
            this.logger.notice('Player tried to join a game reserved for another player', { joiner: player.pseudo });
            return 'This game is reserved for another player.';
        }

        // Cannot join as guest if host requires opponent with account only
        if (this.game.opponentMustBeRegistered && player.isGuest) {
            this.logger.notice('Player tried to join game as guest but host wants only registered players', { joiner: player.pseudo });
            return 'Cannot join game as guest, host want only players with account.';
        }

        this.players.push(player);

        this.gameEventEmitter.emitGameJoined(this.game, player);

        this.logger.info('Player joined.', { joiner: player.pseudo });

        // Starts automatically when game is full
        if (this.players.length === 2) {
            this.createAndStartGame().catch(e => {
                this.logger.error('Error in createAndStartGame() during playerJoin()', errorToLogger(e));
            });
        }

        return true;
    }

    playerMove(player: Player, move: HexMove, playedAt: Date = new Date()): true | string
    {
        this.logger.info('Move played', { move, player: player.pseudo });

        if (this.isOpeningProtocolActive()) {
            this.logger.notice('Player tried to move during the edit distance protocol', { player: player.pseudo });
            return 'The opening is still being chosen';
        }

        if (this.game.state !== 'playing') {
            this.logger.notice('Player tried to move but game is not playing', { player: player.pseudo });
            return 'Game is not playing';
        }

        if (!this.engineGame) {
            this.logger.warning('Tried to make a move but game is not yet created.', { player: player.pseudo });
            return 'Game not yet started, cannot make a move';
        }

        if (!this.isPlayerInGame(player)) {
            this.logger.notice('A player not in the game tried to make a move', { player: player.pseudo });
            return 'you are not a player of this game';
        }

        if (move === 'pass' && !canPassAgain(this.engineGame)) {
            this.logger.notice('Tried to pass again', { player: player.pseudo });
            return 'cannot pass infinitely. Now, play';
        }

        const handicapCheck = checkHandicapMove(this.getPresetDemerHandicap(), this.getEngineMoves(), move);

        if (handicapCheck !== true) {
            this.logger.notice('Move refused during handicap setup', { player: player.pseudo, move });
            return handicapCheck;
        }

        try {
            this.engineGame.move(move, this.getPlayerIndex(player) as PlayerIndex, playedAt);

            return true;
        } catch (e) {
            if (e instanceof IllegalMove) {
                return e.message;
            }

            this.logger.warning('Unexpected error from player.move', { err: errorToString(e) });
            return 'Unexpected error: ' + errorToString(e);
        }
    }

    /**
     * Receiving player premove.
     *
     * Race conditions to avoid:
     * - receiving premove too late, for previous move, must not be played now (https://github.com/playhex/playhex/issues/131)
     * - receiving premove too late, after opponent player, must play it now (https://github.com/playhex/playhex/issues/160)
     */
    playerPremove(player: Player, premove: Premove): true | string
    {
        if (this.isOpeningProtocolActive()) {
            return 'cannot premove while the opening is being chosen';
        }

        if (this.game.state !== 'playing') {
            this.logger.notice('Player tried to register a premove but game is not playing', { player: player.pseudo });
            return 'Game is not playing';
        }

        if (!this.engineGame) {
            this.logger.warning('Tried to register a premove but game is not yet created.', { player: player.pseudo });
            return 'Game not yet started, cannot make a move';
        }

        const playerIndex = this.getPlayerIndex(player);

        if (playerIndex === null) {
            this.logger.notice('A player not in the game tried to register a premove', { player: player.pseudo });
            return 'you are not a player of this game';
        }

        if (this.getHandicapStatus() !== null) {
            this.logger.notice('Tried to register a premove during handicap setup', { player: player.pseudo });
            return 'cannot premove while handicap is being set up';
        }

        if (premove.moveIndex <= this.engineGame.getLastMoveIndex()) {
            this.logger.notice('Premove received too late, a move has already been played for this index', { player: player.pseudo, premove, lastMoveIndex: this.engineGame.getLastMoveIndex() });
            return 'a move is already played at this index';
        }

        if (playerIndex === this.engineGame.getCurrentPlayerIndex()) {
            this.logger.notice('Premove received too late, but still my turn to play, fire it now', { player: player.pseudo });
            this.playerMove(player, premove.move);
            return true;
        }

        this.premoves[playerIndex] = premove;

        return true;
    }

    playerCancelPremove(player: Player): true | string
    {
        const playerIndex = this.getPlayerIndex(player);

        if (playerIndex === null) {
            this.logger.notice('A player not in the game tried to cancel a premove', { player: player.pseudo });
            return 'you are not a player of this game';
        }

        this.premoves[playerIndex] = null;

        return true;
    }

    playerAskUndo(player: Player): true | string
    {
        this.logger.info('Player ask undo', { player: player.pseudo });

        if (this.isOpeningProtocolActive()) {
            return 'cannot take back while the opening is being chosen';
        }

        if (this.game.state !== 'playing') {
            this.logger.notice('Player tried to ask undo but game is not playing', { player: player.pseudo });
            return 'Game is not playing';
        }

        if (!this.engineGame) {
            this.logger.warning('Tried to ask undo but game is not yet created.', { player: player.pseudo });
            return 'Game not yet started, cannot ask undo';
        }

        const playerIndex = this.getPlayerIndex(player);

        if (playerIndex === null) {
            this.logger.notice('A player not in the game tried to ask undo', { player: player.pseudo });
            return 'you are not a player of this game';
        }

        const game = this.getGame();

        if (game.undoRequest !== null) {
            this.logger.notice('A player tried to ask undo but there is already an undo request', { player: player.pseudo, undoRequest: game.undoRequest });
            return 'there is already an undo request';
        }

        const reason = this.engineGame.canPlayerUndo(playerIndex);

        if (reason !== true) {
            return reason;
        }

        if (!canUndoWithHandicap(this.getPresetDemerHandicap(), this.getEngineMoves(), this.engineGame.playerUndoDryRun(playerIndex).length)) {
            this.logger.notice('Player tried to undo a handicap move', { player: player.pseudo });
            return 'cannot undo handicap moves';
        }

        game.undoRequest = playerIndex;
        this.gameEventEmitter.emitAskUndo(this.game, playerIndex);

        this.makeAIAnswerUndoIfApplicable().catch(e => {
            this.logger.error('Error in makeAIAnswerUndoIfApplicable()', errorToLogger(e));
        });

        return true;
    }

    playerAnswerUndo(player: Player, accept: boolean): true | string
    {
        this.logger.info('Player answer undo request', { player: player.pseudo, accept });

        if (this.game.state !== 'playing') {
            this.logger.notice('Player tried to answer undo but game is not playing', { player: player.pseudo });
            return 'Game is not playing';
        }

        const playerIndex = this.getPlayerIndex(player);

        if (playerIndex === null) {
            this.logger.notice('A player not in the game tried to answer undo', { player: player.pseudo });
            return 'you are not a player of this game';
        }

        if (!this.engineGame) {
            this.logger.warning('Tried to answer undo but game is not yet created.', { player: player.pseudo });
            return 'Game not yet started, cannot answer undo';
        }

        const game = this.getGame();
        const now = new Date();

        if (game.undoRequest === null) {
            this.logger.notice('A player tried to answer undo but there is no undo request', { player: player.pseudo, undoRequest: game.undoRequest });
            return 'there is no undo request';
        }

        if (game.undoRequest === playerIndex) {
            this.logger.notice('A player tried to answer his own undo request', { player: player.pseudo, undoRequest: game.undoRequest });
            return 'cannot answer own undo request';
        }

        const timeControlAfterUndo = recreateTimeControlAfterUndo(game, this.engineGame.playerUndoDryRun(game.undoRequest as PlayerIndex).length, now);

        if (accept && timeControlAfterUndo === null) {
            this.logger.notice('An undo request has been accepted, but will make time control elapsing. Ignoring');
            return 'too late to accept undo request, it will elapse time control';
        }

        let undoneMoves: HexMove[] = [];

        if (accept) {
            undoneMoves = this.engineGame.playerUndo(game.undoRequest as PlayerIndex).map(({ move }) => move);
        }

        const playerUndoing = this.players[game.undoRequest];
        this.saveGameState();
        game.undoRequest = null;
        this.gameEventEmitter.emitAnswerUndo(this.game, accept, undoneMoves);

        if (accept) {
            this.timeControl.setValues(timeControlAfterUndo!.getValues(), now);
            game.timeControl = this.timeControl.getValues();
            this.gameEventEmitter.emitTimeControlUpdate(this.game, this.timeControl);

            if (!isBotGame(this.game)) {
                this.postSystemChatMessage(
                    pseudoString(playerUndoing) + ' took back their move.',
                    'undo.player_takeback_his_move',
                    { player: pseudoString(playerUndoing), context: playerGender(playerUndoing) },
                    now,
                );
            }

            this.expireCancelRequestIfAny();
        }

        return true;
    }

    /**
     * A player undo request is automatically canceled when this same player make a move.
     */
    private cancelUndoRequestIfAny(playerIndex: number): void
    {
        if (!this.game || typeof this.game.undoRequest !== 'number') {
            return;
        }

        if (playerIndex === this.game.undoRequest) {
            this.game.undoRequest = null;
            this.gameEventEmitter.emitCancelUndo(this.game);
        }
    }

    private canAskCancel(player: Player): { playerIndex: PlayerIndex, movesCount: number } | string
    {
        const playerIndex = this.getPlayerIndex(player);

        if (playerIndex === null) {
            this.logger.notice('A player not in the game tried to ask cancel', { player: player.pseudo });
            return 'you are not a player of this game';
        }

        if (this.game.state !== 'playing' || this.engineGame === null) {
            this.logger.notice('Player tried to ask cancel but game is not playing', { player: player.pseudo });
            return 'Game is not playing';
        }

        if (this.game.ladderChallenge) {
            this.logger.notice('Player tried to ask cancel on a ladder game', { player: player.pseudo });
            return 'Cannot cancel a ladder game';
        }

        if (isBotGame(this.game)) {
            this.logger.notice('Player tried to ask cancel on a bot game', { player: player.pseudo });
            return 'Cannot ask a bot to cancel the game';
        }

        if (this.game.cancelRequest !== null) {
            this.logger.notice('A player tried to ask cancel but there is already a cancel request', { player: player.pseudo, cancelRequest: this.game.cancelRequest });
            return 'there is already a cancel request';
        }

        const movesCount = this.engineGame.getMovesHistory().length;

        if (this.lastCancelRequestMovesCount[playerIndex] === movesCount) {
            this.logger.notice('A player tried to ask cancel again without any new move', { player: player.pseudo });
            return 'already asked to cancel at this position';
        }

        return { playerIndex, movesCount };
    }

    /**
     * Player proposes to cancel the game. Opponent must accept.
     */
    playerAskCancel(player: Player): true | string
    {
        this.logger.info('Player ask cancel', { player: player.pseudo });

        const canAskCancel = this.canAskCancel(player);

        if (typeof canAskCancel === 'string') {
            return canAskCancel;
        }

        const { playerIndex, movesCount } = canAskCancel;

        this.lastCancelRequestMovesCount[playerIndex] = movesCount;
        this.game.cancelRequest = playerIndex;
        this.gameEventEmitter.emitAskCancel(this.game, playerIndex);

        return true;
    }

    playerAnswerCancel(player: Player, accept: boolean): true | string
    {
        this.logger.info('Player answer cancel request', { player: player.pseudo, accept });

        if (this.game.state !== 'playing' || this.engineGame === null) {
            this.logger.notice('Player tried to answer cancel but game is not playing', { player: player.pseudo });
            return 'Game is not playing';
        }

        const playerIndex = this.getPlayerIndex(player);

        if (playerIndex === null) {
            this.logger.notice('A player not in the game tried to answer cancel', { player: player.pseudo });
            return 'you are not a player of this game';
        }

        if (this.game.cancelRequest === null) {
            this.logger.notice('A player tried to answer cancel but there is no cancel request', { player: player.pseudo });
            return 'there is no cancel request';
        }

        if (this.game.cancelRequest === playerIndex) {
            this.logger.notice('A player tried to answer their own cancel request', { player: player.pseudo });
            return 'cannot answer own cancel request';
        }

        const playerAsking = this.players[this.game.cancelRequest];

        this.game.cancelRequest = null;
        this.gameEventEmitter.emitAnswerCancel(this.game, accept);

        if (!accept) {
            return true;
        }

        const now = new Date();

        this.postSystemChatMessage(
            `Game canceled by agreement of both players, proposed by ${pseudoString(playerAsking)}.`,
            'cancel_request.game_canceled_by_agreement',
            { player: pseudoString(playerAsking) },
            now,
        );

        this.pendingCancelReason = 'mutual';
        this.engineGame.cancel(now);

        return true;
    }

    /**
     * A cancel request is no longer valid as soon as position changes.
     */
    private expireCancelRequestIfAny(): void
    {
        if (typeof this.game.cancelRequest !== 'number') {
            return;
        }

        this.game.cancelRequest = null;
        this.gameEventEmitter.emitCancelRequestExpired(this.game);
    }

    playerResign(player: Player): true | string
    {
        if (this.game.state !== 'playing') {
            this.logger.notice('Player tried to resign but game is not playing', { joiner: player.pseudo });
            return 'Game is not playing';
        }

        if (!this.engineGame) {
            this.logger.warning('Tried to resign but game is not yet created.', { player: player.pseudo });
            return 'Game not yet started, cannot resign';
        }

        if (!this.isPlayerInGame(player)) {
            this.logger.notice('A player not in the game tried to resign', { player: player.pseudo });
            return 'you are not a player of this game';
        }

        const now = new Date();

        try {
            this.engineGame.resign(this.getPlayerIndex(player) as PlayerIndex, now);

            return true;
        } catch (e) {
            this.logger.warning('Unexpected error from player.resign', errorToLogger(e));
            return errorToString(e);
        }
    }

    private canCancel(player: Player): true | string
    {
        if (!this.isPlayerInGame(player) && !isChallengeTargetOf(this.game, player)) {
            this.logger.notice('A player not in the game tried to cancel game', { player: player.pseudo });
            return 'you are not a player of this game';
        }

        if (this.game.state !== 'playing' && this.game.state !== 'created') {
            this.logger.notice('Player tried to cancel but game is not playing nor created', { joiner: player.pseudo });
            return 'Game is not playing nor created';
        }

        // Ladder challenges cannot be declined, only resigned
        if (this.game.ladderChallenge) {
            this.logger.notice('Player tried to cancel a ladder game', { player: player.pseudo });
            return 'Cannot cancel a ladder game';
        }

        if (this.engineGame === null) {
            return true;
        }

        if (!isGameInCancelWindow(this.getPresetDemerHandicap(), this.getEngineMoves())) {
            this.logger.notice('A player tried to cancel, but too late, every player played a move', { player: player.pseudo });
            return 'cannot cancel now, each player has played at least one move';
        }

        return true;
    }

    playerCancel(player: Player): true | string
    {
        this.logger.info('Player cancel game', { player: player.pseudo });

        const canCancel = this.canCancel(player);

        if (canCancel !== true) {
            this.logger.notice('Player tried to cancel game, but cannot', { player: player.pseudo, canCancel });
            return canCancel;
        }

        const now = new Date();

        this.pendingCancelReason = isChallengeTargetOf(this.game, player)
            ? 'declined'
            : this.game.host?.publicId === player.publicId
                ? 'by_host'
                : 'by_opponent'
        ;

        if (this.engineGame !== null) {
            this.engineGame.cancel(now);
        } else {
            this.doCancel(now, this.pendingCancelReason);
        }

        return true;
    }

    /**
     * Strong AI refused to play because position is too similar to a currently playing 1v1 game.
     * Cancel this bot game instead of letting the AI resign or wait forever.
     */
    private cancelBecauseSimilarPosition(error: SimilarPositionDetectedError): void
    {
        const humanPlayer = this.players.find(player => !player.isBot);
        const { position: { source }, mirror } = error.getComparisonResult();
        const mirrorSuffix = mirror ? `, mirrored around the ${mirror.replaceAll('-', ' ')}` : '';

        void Container.get(SimilarPlayingPositionChecker).flag(error, {
            context: 'bot_game',
            playerPublicId: humanPlayer?.publicId ?? null,
            botGamePublicId: this.getPublicId(),
        });

        this.postSystemChatMessage(
            `Game canceled: this position is too similar to a currently playing game (${source}${mirrorSuffix}). AI refuses to play it.`,
            mirror
                ? `anti_cheat.bot_game_canceled_mirrored_${mirror.replaceAll('-', '_')}`
                : 'anti_cheat.bot_game_canceled',
            { source },
        );

        this.systemCancel('anti_cheat');
    }

    systemCancel(cancelReason: CancelGameReason): void
    {
        this.logger.info('System cancel game', { cancelReason });

        const now = new Date();

        this.pendingCancelReason = cancelReason;

        if (this.engineGame !== null) {
            if (this.engineGame.isEnded()) {
                this.logger.warning('systemCancel() but game is already canceled. Ignore');
            } else {
                this.engineGame.cancel(now);
            }
        } else {
            this.doCancel(now, cancelReason);
        }
    }

    private doCancel(date: Date, cancelReason: null | CancelGameReason): void
    {
        this.game.state = 'canceled';
        this.game.cancelReason = cancelReason;
        this.game.cancelRequest = null;
        this.pendingCancelReason = null;
        this.game.endedAt = date;

        this.gameEventEmitter.emitGameCanceled(this.game, { date });
        this.gameEventEmitter.emitTimeControlUpdate(this.game, this.timeControl);

        this.logger.info('game server canceled', { date });

        this.emit('canceled');

        notifier.emit('gameCanceled', this.game);
    }

    systemForfeit(player: Player): void
    {
        this.logger.info('System cancel game');

        if (!this.isPlayerInGame(player)) {
            throw new Error('Cannot forfeit this player, not in game');
        }

        if (this.game.state !== 'playing' && this.game.state !== 'created') {
            throw new Error('Game is not playing nor created');
        }

        const now = new Date();
        const playerIndex = this.getPlayerIndex(player);

        if (playerIndex === null) {
            throw new Error('Cannot forfeit this player, not in game');
        }

        if (this.engineGame !== null) {
            this.engineGame.forfeit(playerIndex, now);
        } else {
            this.doEnd(1 - playerIndex as PlayerIndex, 'forfeit', now);
        }
    }

    postSystemChatMessage(content: string, translationKey: string, translationParameters: null | { [key: string]: unknown } = null, now = new Date())
    {
        const chatMessage = new ChatMessage();

        chatMessage.player = null;
        chatMessage.content = content;
        chatMessage.game = this.game;
        chatMessage.createdAt = now;
        chatMessage.contentTranslationKey = translationKey;
        chatMessage.translationParameters = translationParameters;

        this.postChatMessage(chatMessage);
    }

    postChatMessage(chatMessage: ChatMessage)
    {
        this.logger.info('Chat message posted', { gamePublicId: this.getPublicId(), author: chatMessage.player?.pseudo, content: chatMessage.content, createdAt: chatMessage.createdAt });
        this.game.chatMessages.push(chatMessage);
        notifier.emit('chatMessage', this.game, chatMessage);
        this.gameEventEmitter.emitChat(this.game, chatMessage);
        this.emit('chat');
    }

    private isOpeningProtocolActive(): boolean
    {
        return isEditDistanceProtocolActive(this.game.openingProtocol);
    }

    private playerPublicIds(): string[]
    {
        return this.players.map(player => player.publicId);
    }

    private requireOpeningPlayer(player: Player): true | string
    {
        if (this.game.state !== 'playing' || this.engineGame === null) {
            return 'Game is not playing';
        }

        if (!this.isPlayerInGame(player)) {
            return 'you are not a player of this game';
        }

        if (!this.isOpeningProtocolActive() || this.game.openingProtocol === null) {
            return 'The opening has already been chosen';
        }

        return true;
    }

    private commitOpeningProtocol(state: EditDistanceProtocolState, now: Date): void
    {
        this.game.openingProtocol = state;
        this.engineGame?.setLastMoveAt(now);
        this.saveState();
        this.gameEventEmitter.emitOpeningProtocol(this.game);
    }

    /**
     * Colors are assigned, setup stones are already on the board, and the side to move starts its clock.
     */
    private finishOpeningProtocol(state: EditDistanceProtocolState, redPublicId: string, now: Date): void
    {
        if (this.engineGame === null) {
            return;
        }

        const redIndex = this.players.findIndex(player => player.publicId === redPublicId);

        if (redIndex === 1) {
            this.players.reverse();
        }

        this.game.openingProtocol = state;
        this.saveState();
        this.bindTimeControl();

        const values = this.timeControl.getValues();
        values.currentPlayer = this.engineGame.getCurrentPlayerIndex();
        this.timeControl.setValues(values, now);
        this.timeControl.start(now);
        this.saveTimeControlState();

        this.gameEventEmitter.emitTimeControlUpdate(this.game, this.timeControl);
        this.gameEventEmitter.emitOpeningProtocol(this.game);
    }

    chooseEditDistance(player: Player, distance: number): true | string
    {
        const allowed = this.requireOpeningPlayer(player);

        if (allowed !== true || this.game.openingProtocol === null) {
            return allowed;
        }

        const step = chooseEditDistance(this.game.openingProtocol, player.publicId, distance, this.game.boardsize);

        if (!step.ok) {
            return step.error;
        }

        this.commitOpeningProtocol(step.state, new Date());

        return true;
    }

    chooseEditDistanceProposer(player: Player, proposeMyself: boolean): true | string
    {
        const allowed = this.requireOpeningPlayer(player);

        if (allowed !== true || this.game.openingProtocol === null) {
            return allowed;
        }

        const step = chooseProposer(this.game.openingProtocol, player.publicId, proposeMyself, this.playerPublicIds());

        if (!step.ok) {
            return step.error;
        }

        this.commitOpeningProtocol(step.state, new Date());

        return true;
    }

    placeEditDistanceStone(player: Player, move: HexMove): true | string
    {
        const allowed = this.requireOpeningPlayer(player);

        if (allowed !== true || this.game.openingProtocol === null || this.engineGame === null) {
            return allowed;
        }

        const step = placeSetupStone(this.game.openingProtocol, player.publicId, move, this.game.boardsize);

        if (!step.ok) {
            return step.error;
        }

        const color = this.engineGame.getCurrentPlayerIndex();

        try {
            this.engineGame.move(move, color, new Date());
        } catch (e) {
            if (e instanceof IllegalMove) {
                return e.message;
            }

            throw e;
        }

        this.commitOpeningProtocol(step.state, new Date());

        return true;
    }

    undoEditDistanceStone(player: Player): true | string
    {
        const allowed = this.requireOpeningPlayer(player);

        if (allowed !== true || this.game.openingProtocol === null || this.engineGame === null) {
            return allowed;
        }

        const step = undoSetupStone(this.game.openingProtocol, player.publicId);

        if (!step.ok) {
            return step.error;
        }

        this.engineGame.undoMove();
        this.commitOpeningProtocol(step.state, new Date());

        return true;
    }

    lockEditDistancePosition(player: Player): true | string
    {
        const allowed = this.requireOpeningPlayer(player);

        if (allowed !== true || this.game.openingProtocol === null) {
            return allowed;
        }

        const step = lockPosition(this.game.openingProtocol, player.publicId);

        if (!step.ok) {
            return step.error;
        }

        this.commitOpeningProtocol(step.state, new Date());

        return true;
    }

    chooseEditDistanceColor(player: Player, color: EditDistanceColor): true | string
    {
        const allowed = this.requireOpeningPlayer(player);

        if (allowed !== true || this.game.openingProtocol === null) {
            return allowed;
        }

        const step = chooseProtocolColor(this.game.openingProtocol, player.publicId, color, this.playerPublicIds());

        if (!step.ok) {
            return step.error;
        }

        this.finishOpeningProtocol(step.state, step.redPublicId, new Date());

        return true;
    }

    /**
     * Save game state into game.
     */
    private saveGameState(): void
    {
        if (this.engineGame === null) {
            return;
        }

        assignEngineGameData(this.game, this.engineGame.toData());
    }

    private savePlayersState(): void
    {
        for (let i = 0; i < this.players.length; ++i) {
            const player = this.players[i];
            let gameToPlayer = this.game.gameToPlayers.find(h => h.player.publicId === player.publicId);

            if (undefined === gameToPlayer) {
                gameToPlayer = new GameToPlayer();
                this.game.gameToPlayers.push(gameToPlayer);
            }

            gameToPlayer.game = this.game;
            gameToPlayer.player = player;
            gameToPlayer.order = i;
        }

        this.game.gameToPlayers.sort((a, b) => a.order - b.order);
    }

    private saveTimeControlState(): void
    {
        this.game.timeControl = this.timeControl.getValues();
    }

    /**
     * Save players, game and time control state from this attributes to entity attributes.
     * Should be called to have a fresh game entity, e.g before sending it as an event,
     * or before persisting to database.
     */
    saveState(): void
    {
        this.saveGameState();
        this.savePlayersState();
        this.saveTimeControlState();
    }

    persist(): Promise<Game>
    {
        this.saveState();
        return this.autoSave.save();
    }

    getGame(): Game
    {
        this.saveState();

        return this.game;
    }
}
