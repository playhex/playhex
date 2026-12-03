import { playerGender } from '../../shared/app/playerPronouns.js';
import { TypedEmitter } from 'tiny-typed-emitter';
import { areSamePlayers, deduplicatePlayers } from '../../shared/app/playerUtils.js';
import { Player, Tournament, TournamentAdmin, TournamentMatch, TournamentParticipant, TournamentSubscription } from '../../shared/app/models/index.js';
import baseLogger from '../services/logger.js';
import { getStrictLoserPlayer, getStrictWinnerIndex, getStrictWinnerPlayer } from '../../shared/app/gameUtils.js';
import { AccountRequiredTournamentError, CannotStartTournamentMatchError, GamePlayerNotFoundTournamentError, NotEnoughParticipantsToStartTournamentError, TournamentError } from './TournamentError.js';
import { TournamentEngineInterface } from './organizers/TournamentEngineInterface.js';
import { createGameOptionsForTournament, tournamentStartsAutomatically, tournamentMatchKey, findTournamentMatchByRoundAndNumber, parseTournamentMatchKey, getCheckInOpensDate, slugifyTournamentName, isCheckInOpen } from '../../shared/app/tournamentUtils.js';
import GameServer from '../GameServer.js';
import { addTournamentHistory } from '../../shared/app/models/TournamentHistory.js';
import { pseudoString } from '../../shared/app/pseudoUtils.js';
import { GameAccessorInterface } from './game-accessor/GameAccessorInterface.js';
import { AutoSaveInterface } from '../auto-save/AutoSaveInterface.js';
import { isSameTimeControlType, timeControlToString } from '../../shared/app/timeControlUtils.js';
import { notifier } from '../services/notifications/notifier.js';

type TournamentEvents = {
    started: () => void;
    gameStarted: (tournamentMatch: TournamentMatch) => void;
    gameEnded: (tournamentMatch: TournamentMatch) => void;
    ended: () => void;
};

/**
 * A tournament that is waiting to start, or running.
 * Matches can be started, ended, results can update...
 */
export class ActiveTournament extends TypedEmitter<TournamentEvents>
{
    private logger: typeof baseLogger;

    private startTournamentTimeout: null | NodeJS.Timeout = null;

    /**
     * Timeout when check-in period opens.
     * Used to emit event, and then notify subscribed players.
     */
    private checkInPeriodOpensTimeout: null | NodeJS.Timeout = null;

    /**
     * Whether event already been sent.
     * Security to prevent notifying players multiple times.
     *
     * But if server restart, players will be re-notified.
     */
    private checkInPeriodOpenEventAlreadySend = false;

    constructor(
        private tournament: Tournament,
        private tournamentEngine: TournamentEngineInterface,
        private gameAccessor: GameAccessorInterface,
        private autoSave: AutoSaveInterface<Tournament>,
    ) {
        super();

        this.logger = baseLogger.child({
            tournamentSlug: tournament.slug,
        });

        this.logger.debug('ActiveTournament initialized');
    }

    /**
     * Should be called synchronously when this tournament is created, or loaded from memory.
     */
    async init(): Promise<void>
    {
        if (this.tournament.state === 'ended') {
            return;
        }

        await this.tournamentEngine.reloadTournament(this.tournament);

        // Must listen before startOnDate or iterateTournament because they may emit those events
        this.on('started', () => this.save());
        this.on('gameStarted', () => this.save());
        this.on('gameEnded', () => this.save());
        this.on('ended', () => this.save());

        if (this.tournament.state === 'created') {
            this.autoNotifyCheckInPeriodOpens();
            this.autoStartOnDate();
            return;
        }

        if (this.tournament.state !== 'running') {
            throw new Error(`Unexpected tournament state: "${this.tournament.state as string}".`);
        }

        for (const tournamentMatch of this.tournament.matches) {
            if (tournamentMatch.game !== null && tournamentMatch.state === 'playing') {
                const gameServer = this.gameAccessor.getGameServer(tournamentMatch.game.publicId);

                if (gameServer === null) {
                    this.logger.notice('While tournament initialization, no active game for this tournamentMatch. Assume it will be solved in next iteration and continue with other tournamentMatches', {
                        matchKey: tournamentMatchKey(tournamentMatch),
                        tournamentMatchState: tournamentMatch.state,
                        gameState: tournamentMatch.game.state,
                    });

                    continue;
                }

                this.listenGameServer(tournamentMatch, gameServer);
            }
        }

        await this.iterateTournament();
    }

    async save(): Promise<Tournament>
    {
        return await this.autoSave.save();
    }

    /**
     * Subscribe and/or check-in a player in a tournament.
     * Check-in is effective only when in check-in period.
     *
     * @throws {PlayerIsBannedTournamentError}
     */
    async subscribeCheckIn(player: Player): Promise<TournamentSubscription>
    {
        if (this.tournament.state !== 'created') {
            throw new Error('Cannot subscribe or checkIn, tournament already started');
        }

        if (this.tournament.accountRequired && player.isGuest) {
            throw new AccountRequiredTournamentError();
        }

        const now = new Date();
        let tournamentSubscription = this.tournament.subscriptions.find(subscription => subscription.player.publicId === player.publicId);

        // subscribe
        if (undefined === tournamentSubscription) {
            tournamentSubscription = new TournamentSubscription();

            tournamentSubscription.player = player;
            tournamentSubscription.tournament = this.tournament;
            tournamentSubscription.subscribedAt = now;
            tournamentSubscription.checkedIn = null;

            this.tournament.subscriptions.push(tournamentSubscription);

            if (!isCheckInOpen(this.tournament, now)) {
                addTournamentHistory(this.tournament, 'player_subscribed', {
                    playerPublicId: player.publicId,
                    playerPseudo: pseudoString(player),
                    context: playerGender(player),
                }, now);
            }
        }

        // check in
        if (isCheckInOpen(this.tournament, now) && !tournamentSubscription.checkedIn) {
            tournamentSubscription.checkedIn = now;

            addTournamentHistory(this.tournament, 'player_checked_in', {
                playerPublicId: player.publicId,
                playerPseudo: pseudoString(player),
                context: playerGender(player),
            }, now);
        }

        await this.save();

        return tournamentSubscription;
    }

    findSubscriptionByPlayerPublicId(publicId: string): null | TournamentSubscription
    {
        return this.tournament.subscriptions
            .find(subscription => subscription.player.publicId === publicId)
            ?? null
        ;
    }

    /**
     * A player decided to not play the tournament anymore
     */
    async playerSelfUnsubscribe(playerPublicId: string): Promise<null | TournamentSubscription>
    {
        if (this.tournament.state !== 'created') {
            throw new TournamentError('Too late to unsubscribe, tournament started');
        }

        const subscription = await this.removeSubscription(playerPublicId);

        if (subscription === null) {
            return null;
        }

        addTournamentHistory(this.tournament, 'player_unsubscribed', {
            playerPublicId: subscription.player.publicId,
            playerPseudo: pseudoString(subscription.player),
            context: playerGender(subscription.player),
        });

        await this.save();

        return subscription;
    }

    /**
     * Host kicked a player from tournament.
     * Only before tournament started.
     * He may join again.
     */
    async hostKick(playerPublicId: string): Promise<null | TournamentSubscription>
    {
        if (this.tournament.state !== 'created') {
            throw new TournamentError('Cannot ban player, tournament already started');
        }

        const subscription = await this.removeSubscription(playerPublicId);

        if (subscription === null) {
            return null;
        }

        addTournamentHistory(this.tournament, 'player_kicked', {
            playerPublicId: subscription.player.publicId,
            playerPseudo: pseudoString(subscription.player),
            context: playerGender(subscription.player),
        });

        return subscription;
    }

    /**
     * Player removed by the system (flagged as cheater...).
     * Only before tournament started, does nothing after.
     */
    async systemKick(playerPublicId: string): Promise<null | TournamentSubscription>
    {
        if (this.tournament.state !== 'created') {
            return null;
        }

        const subscription = await this.removeSubscription(playerPublicId);

        if (subscription === null) {
            return null;
        }

        addTournamentHistory(this.tournament, 'player_kicked', {
            playerPublicId: subscription.player.publicId,
            playerPseudo: pseudoString(subscription.player),
            context: playerGender(subscription.player),
        });

        await this.save();

        return subscription;
    }

    /**
     * Remove subscription.
     *
     * @returns TournamentSubscription that has been removed, or null if subscription not in list.
     */
    // eslint-disable-next-line @typescript-eslint/require-await, require-await
    async removeSubscription(playerPublicId: string): Promise<null | TournamentSubscription>
    {
        const tournamentSubscription = this.tournament.subscriptions
            .find(subscription => subscription.player.publicId === playerPublicId)
        ;

        if (!tournamentSubscription) {
            this.logger.notice('removeSubscription() called, but playerPublicId not found', {
                playerPublicId,
            });

            return null;
        }

        this.tournament.subscriptions = this.tournament.subscriptions
            .filter(subscription => subscription !== tournamentSubscription)
        ;

        return tournamentSubscription;
    }

    /**
     * Unsubscribe player from tournament.
     *
     * @returns TournamentSubscription that has been removed, or null if player wasn't subscribed
     */
    unsubscribePlayer(playerPublicId: string): null | TournamentSubscription
    {
        const tournamentSubscription = this.tournament.subscriptions
            .find(subscription => subscription.player.publicId === playerPublicId)
        ;

        if (!tournamentSubscription) {
            return null;
        }

        this.tournament.subscriptions = this.tournament.subscriptions
            .filter(subscription => subscription !== tournamentSubscription)
        ;

        return tournamentSubscription;
    }

    /**
     * Starts tournament automatically if start date past,
     * or set a timeout to start it at the start date.
     *
     * If tournament auto start is disabled, do nothing.
     */
    private autoStartOnDate(): void
    {
        if (this.startTournamentTimeout !== null) {
            clearTimeout(this.startTournamentTimeout);
            this.startTournamentTimeout = null;
        }

        if (this.tournament.state !== 'created') {
            return;
        }

        const autoStartDate = tournamentStartsAutomatically(this.tournament);

        if (autoStartDate === null) {
            return;
        }

        const startsInMs = autoStartDate.getTime() - new Date().getTime();

        // Tournament date past, start now
        if (startsInMs <= 0) {
            void this.iterateTournament();
            return;
        }

        this.startTournamentTimeout = setTimeout(
            () => this.autoStartOnDate(),
            Math.min(startsInMs, 86400000 * 7), // Prevent setting a large number. Instead, retry later
        );
    }

    /**
     * Emits event when check-in period opens,
     * or set a timeout to emit it at date.
     */
    private autoNotifyCheckInPeriodOpens(): void
    {
        if (this.checkInPeriodOpensTimeout !== null) {
            clearTimeout(this.checkInPeriodOpensTimeout);
            this.startTournamentTimeout = null;
        }

        if (this.checkInPeriodOpenEventAlreadySend) {
            return;
        }

        if (this.tournament.state !== 'created') {
            return;
        }

        const checkInOpensIn = getCheckInOpensDate(this.tournament).getTime() - new Date().getTime();

        if (checkInOpensIn <= 0) {
            notifier.emit('tournamentCheckInOpen', this.tournament);
            this.checkInPeriodOpenEventAlreadySend = true;
            return;
        }

        setTimeout(
            () => this.autoNotifyCheckInPeriodOpens(),
            Math.min(checkInOpensIn, 86400000 * 7), // Prevent setting a large number. Instead, retry later
        );
    }

    getTournament(): Tournament
    {
        return this.tournament;
    }

    async startNow(): Promise<void>
    {
        this.logger.info('Tournament started now, with startNow()');

        this.doStartTournament();
        await this.createNextGames();
    }

    /**
     * Run tournament workflow:
     * start it can be started,
     * start games, progress...
     */
    async iterateTournament(): Promise<void>
    {
        this.logger.debug('Workflow begin');

        if (this.tournament.state === 'ended') {
            this.logger.debug('Ended, do nothing');
            return;
        }

        const now = new Date();

        if (this.tournament.state === 'created') {
            if (now < this.tournament.startOfficialAt) {
                this.logger.debug('Tournament not yet started, do nothing');
                return;
            }

            const autoStartDate = tournamentStartsAutomatically(this.tournament);

            if (autoStartDate === null) {
                this.logger.debug('Tournament do not starts automatically, waiting for host to start manually');
                return;
            }

            if (now < autoStartDate) {
                this.logger.debug('Tournament start is imminent, waiting for start delay, or host to start manually', {
                    delayStartInSeconds: this.tournament.startDelayInSeconds,
                    autoStartDate,
                });
                return;
            }

            this.logger.info('Tournament auto start date is past, start it');

            try {
                this.doStartTournament();
            } catch (e) {
                if (e instanceof TournamentError) {
                    this.logger.error('Could not start tournament', { reason: e.message });
                    return;
                }

                throw e;
            }
        }

        this.logger.debug('Tournament is playing, progress tournament matchs');


        // First mark games as ended
        await this.endPlayingMatchesIfEnded();
        this.checkEndedGamesAreReported();

        // Then create new games from updated bracket
        await this.createNextGames();

        this.endTournamentIfEnded();

        this.logger.debug('Workflow end');
    }

    /**
     * Double check games.
     *
     * Matches in playing state:
     * check whether their game has ended
     */
    private async endPlayingMatchesIfEnded(): Promise<void>
    {
        this.logger.debug('Check if playing matches have ended');

        for (const tournamentMatch of this.tournament.matches) {
            if (tournamentMatch.state === 'playing') {
                await this.checkPlayingGameHasEnded(tournamentMatch);
            }
        }
    }

    /**
     * Double check games.
     *
     * Active matches from engine:
     * check whether they have ended, if yes, we need to report winner to tournament engine
     */
    private checkEndedGamesAreReported(): void
    {
        let hasUpdates = false;
        let i = 0;

        do {
            hasUpdates = false;
            const activeTournamentMatches = this.tournamentEngine.getActiveMatches(this.tournament);

            for (const tournamentMatch of activeTournamentMatches) {
                if (tournamentMatch.state === 'done') {
                    this.logger.warning('A game was done, but still active in tournament engine. Reporting winner.', {
                        tournamentMatchId: tournamentMatch.id,
                        gamePublicId: tournamentMatch.game?.publicId,
                        matchKey: tournamentMatchKey(tournamentMatch),
                    });

                    this.doMarkGameAsEnded(tournamentMatch);
                    hasUpdates = true;
                }
            }

            if (++i > 10) {
                this.logger.warning('Still founding ended games that have not been reported, abort');
                break;
            }
        } while (hasUpdates);
    }

    /**
     * Get next games from tournament engine bracket,
     * and start games if needed.
     */
    private async createNextGames(): Promise<void>
    {
        this.logger.debug('Add/update tournament matches');

        this.tournamentEngine.updateTournamentMatches(this.tournament);

        this.logger.debug('Check if created games can be started');

        for (const tournamentMatch of this.tournament.matches) {
            if (tournamentMatch.state !== 'waiting') {
                continue;
            }

            const matchKey = tournamentMatchKey(tournamentMatch);

            this.logger.debug('Check if waiting game can start', { matchKey });

            if (!tournamentMatch.player1) {
                this.logger.debug('No, player1 not yet known');
                continue;
            }

            if (!tournamentMatch.player2) {
                this.logger.debug('No, player2 not yet known');
                continue;
            }

            try {
                this.tournamentEngine.checkBeforeStart(this.tournament, tournamentMatch);
                await this.doStartTournamentMatch(tournamentMatch);

                this.logger.info('Started a tournament match', {
                    matchKey,
                    player1: tournamentMatch.player1?.pseudo ?? '-',
                    player2: tournamentMatch.player2?.pseudo ?? '-',
                });
            } catch (e) {
                if (!(e instanceof CannotStartTournamentMatchError)) {
                    throw e;
                }

                this.logger.debug('Cannot start yet, waiting again', {
                    matchKey,
                    reason: e.message,
                });
            }
        }

        this.logger.debug('Update scores and rankings');

        this.updateRanking();
    }

    private endTournamentIfEnded(): void
    {
        this.logger.debug('Check whether tournament has ended');

        if (!this.tournamentEngine.isFinished(this.tournament)) {
            this.logger.debug('Tournament has not yet ended');
            return;
        }

        this.tournament.state = 'ended';
        this.tournament.endedAt = new Date();

        addTournamentHistory(this.tournament, 'ended', {}, this.tournament.endedAt);

        this.logger.info('Tournament has ended');

        this.emit('ended');
    }

    /**
     * Start tournament.
     * Either automatically when start date is now,
     * or manually by host.
     */
    private doStartTournament(): void
    {
        if (this.tournament.state !== 'created') {
            throw new Error('Cannot start, already started');
        }

        const checkedInSubscriptions = this.tournament.subscriptions.filter(subscription => subscription.checkedIn);

        this.tournament.participants = [];

        for (const subscription of checkedInSubscriptions) {
            const participant = new TournamentParticipant();

            participant.tournament = this.tournament;
            participant.player = subscription.player;

            this.tournament.participants.push(participant);
        }

        try {
            this.tournamentEngine.start(this.tournament);
            this.tournament.state = 'running';
            this.tournament.startedAt = new Date();

            if (this.startTournamentTimeout !== null) {
                clearTimeout(this.startTournamentTimeout);
                this.startTournamentTimeout = null;
            }

            addTournamentHistory(this.tournament, 'started');

            this.emit('started');
        } catch (e) {
            // If tournament hasn't started, participants array must be empty because will be rebuilt again
            this.tournament.participants = [];

            if (e instanceof NotEnoughParticipantsToStartTournamentError) {
                this.logger.notice('Tried to start tournament, but could not: not enough participants', {
                    tournamentSlug: this.tournament.slug,
                });
                throw e;
            }

            this.logger.error('Unexpected error when starting tournament', {
                message: e.message,
                errorFull: e,
                tournamentSlug: this.tournament.slug,
            });
            throw e;
        }
    }

    /**
     * If game was playing and is now over,
     * mark tournament match as finished and report winner to tournament engine.
     */
    private async checkPlayingGameHasEnded(tournamentMatch: TournamentMatch): Promise<void>
    {
        const { game } = tournamentMatch;
        const matchKey = tournamentMatchKey(tournamentMatch);

        this.logger.debug('Check if game has ended', {
            matchKey,
            gameState: tournamentMatch.game?.state,
        });

        if (!game) {
            this.logger.error('No game for active tournamentMatch', { matchKey });
            return;
        }

        if (game.state === 'playing') {
            this.logger.debug('still playing, do nothing.', { matchKey });
            return;
        }

        if (game.state === 'created') {
            this.logger.error('Unexpected tournament match state: "created"', { matchKey, gamePublicId: game.publicId });
            return;
        }

        if (game.state === 'canceled') {
            if (this.tournament.state !== 'running') {
                this.logger.info('game has been canceled, but do not recreate because tournament is no longer running', {
                    matchKey,
                    gamePublicId: game.publicId,
                    tournamentState: this.tournament.state,
                });

                return;
            }

            this.logger.info('game has been canceled, recreate', { matchKey, gamePublicId: game.publicId });
            await this.doStartTournamentMatch(tournamentMatch);
            addTournamentHistory(this.tournament, 'match_canceled_recreated', {
                group: tournamentMatch.group,
                round: tournamentMatch.round,
                number: tournamentMatch.number,
            });
            return;
        }

        if (game.state !== 'ended') {
            this.logger.error('Unexpected tournament match state', { gamePublicId: game.publicId, state: game.state });
            return;
        }

        this.doMarkGameAsEnded(tournamentMatch);
    }

    private doMarkGameAsEnded(tournamentMatch: TournamentMatch): void
    {
        const { game } = tournamentMatch;
        const matchKey = tournamentMatchKey(tournamentMatch);

        if (!game) {
            this.logger.error('No game for active tournamentMatch', { matchKey });
            return;
        }

        if (game.state !== 'ended') {
            this.logger.error('doMarkGameAsEnded must be used on "ended" game', { matchKey, gamePublicId: game.publicId, state: game.state });
            return;
        }

        const winnerIndex = getStrictWinnerIndex(game);

        this.logger.info('Tournament game has ended, report winner', { matchKey, winnerIndex });

        this.tournamentEngine.reportWinner(this.tournament, tournamentMatch, winnerIndex);
        tournamentMatch.state = 'done';
        let endedAt = game.endedAt;

        if (!endedAt) {
            this.logger.warning('No game endedAt date for an ended tournament match. Assume match just ended now.', {
                matchKey,
            });

            endedAt = new Date();
        }

        addTournamentHistory(this.tournament, 'match_ended', {
            gamePublicId: game.publicId,
            group: tournamentMatch.group,
            round: tournamentMatch.round,
            number: tournamentMatch.number,
            winnerPseudo: pseudoString(getStrictWinnerPlayer(game)),
            loserPseudo: pseudoString(getStrictLoserPlayer(game)),
        }, endedAt);

        this.emit('gameEnded', tournamentMatch);
    }

    private async doStartTournamentMatch(tournamentMatch: TournamentMatch): Promise<void>
    {
        const matchKey = tournamentMatchKey(tournamentMatch);

        this.logger.debug('Create and start tournament match', { matchKey });

        if (!tournamentMatch.player1 || !tournamentMatch.player2) {
            this.logger.error('startTournamentMatch() called on tournamentMatch, but still a player missing', { matchKey });
            return;
        }

        tournamentMatch.tournament = this.tournament;

        const gameServer = await this.gameAccessor.createGameServer(createGameOptionsForTournament(this.tournament), tournamentMatch);

        tournamentMatch.state = 'playing';
        tournamentMatch.game = gameServer.getGame();

        this.listenGameServer(tournamentMatch, gameServer);

        this.emit('gameStarted', tournamentMatch);
    }

    private listenGameServer(tournamentMatch: TournamentMatch, gameServer: GameServer): void
    {
        gameServer.on('ended', async () => {
            this.doMarkGameAsEnded(tournamentMatch);
            this.checkEndedGamesAreReported(); // For round robin, report wins from next rounds if any, because it may not be supported by tournament library
            await this.createNextGames();
            this.endTournamentIfEnded();
        });

        gameServer.on('canceled', async () => {
            // Prevent recreate game when tournament has been canceled or is over.
            if (this.tournament.state !== 'running') {
                this.logger.info('game has been canceled, but do not recreate because tournament is no longer running', {
                    gamePublicId: tournamentMatch.game?.publicId,
                    matchKey: tournamentMatchKey(tournamentMatch),
                    tournamentState: this.tournament.state,
                });

                return;
            }

            // Prevent recreate game while we "reset and recreate" previous game.
            if (!tournamentMatch.player1 || !tournamentMatch.player2) {
                this.logger.info('game has been canceled, but do not recreate because players have been removed', {
                    gamePublicId: tournamentMatch.game?.publicId,
                    matchKey: tournamentMatchKey(tournamentMatch),
                });

                return;
            }

            this.logger.info('game has been canceled, recreate', {
                gamePublicId: tournamentMatch.game?.publicId,
                matchKey: tournamentMatchKey(tournamentMatch),
            });

            await this.doStartTournamentMatch(tournamentMatch);

            addTournamentHistory(this.tournament, 'match_canceled_recreated', {
                group: tournamentMatch.group,
                round: tournamentMatch.round,
                number: tournamentMatch.number,
            });
        });
    }

    private updateRanking(): void
    {
        this.tournamentEngine.updateParticipantsScore(this.tournament);
    }

    /**
     * Forfeit a player in a tournament match.
     * Useful if a player does not play and make the tournament stuck.
     *
     * @throws {GamePlayerNotFoundTournamentError} If this game does not exists in this tournament, or if player is not in this game
     * @throws {TournamentError} If cannot forfeit now, because game not yet started or game is already ended
     * @throws {Error} In case of unnexpected error
     */
    forfeitGamePlayer(gamePublicId: string, playerPublicId: string): void
    {
        const tournamentMatch = this.tournament.matches
            .find(g => g.game?.publicId === gamePublicId)
        ;

        if (!tournamentMatch) {
            throw new GamePlayerNotFoundTournamentError('No game with this public id');
        }

        if (tournamentMatch.state !== 'playing') {
            throw new TournamentError('Cannot forfeit now, tournament match is not playing');
        }

        if (!tournamentMatch.game) {
            throw new Error('Missing game');
        }

        const gameServer = this.gameAccessor.getGameServer(gamePublicId);

        if (!gameServer) {
            throw new Error('Missing game server');
        }

        const player = gameServer.getPlayerByPublicId(playerPublicId);

        if (!player) {
            throw new GamePlayerNotFoundTournamentError('This player is not in this game');
        }

        gameServer.systemForfeit(player);
    }

    /**
     * Clear results of a tournament match.
     * For ended games only: results will be reset to 0, and game will be recreated.
     * Depth limited: only for games where next games in brackets are not yet ended.
     *
     * @throws {GamePlayerNotFoundTournamentError} If this game does not exists in this tournament, or if player is not in this game
     * @throws {TooDeepResetError} When trying to reset a match when its child are already done too. Try reset next matches first, then deeper ones.
     * @throws {TournamentError} If cannot forfeit now, because game not yet started or game is already ended
     * @throws {Error} In case of unnexpected error
     */
    async resetAndRecreateGame(gamePublicId: string): Promise<void>
    {
        const tournamentMatch = this.tournament.matches
            .find(g => g.game?.publicId === gamePublicId)
        ;

        if (!tournamentMatch) {
            throw new GamePlayerNotFoundTournamentError('No game with this public id');
        }

        if (tournamentMatch.state !== 'done') {
            throw new TournamentError('Cannot clear results now, tournament match is not ended');
        }

        if (!tournamentMatch.game) {
            throw new Error('Missing game');
        }

        const cancelNextGame = (matchKey: null | string): void => {
            if (matchKey === null) {
                return;
            }

            const { group, round, number } = parseTournamentMatchKey(matchKey);
            const tournamentMatch = findTournamentMatchByRoundAndNumber(this.tournament, group, round, number);

            if (!tournamentMatch) {
                return;
            }

            // Must set player1 and player2 to null before cancel game to prevent recreating game
            tournamentMatch.state = 'waiting';
            tournamentMatch.player1 = null;
            tournamentMatch.player2 = null;

            if (tournamentMatch.game) {
                this.gameAccessor
                    .getGameServer(tournamentMatch.game.publicId)
                    ?.systemCancel('tourney_system')
                ;

                tournamentMatch.game = null;
            }
        };

        this.tournamentEngine.resetAndRecreateMatch(this.tournament, tournamentMatch);

        // Cancel next games, and set game to null
        cancelNextGame(tournamentMatch.winnerPath);
        cancelNextGame(tournamentMatch.loserPath);

        tournamentMatch.state = 'waiting';

        this.tournamentEngine.updateTournamentMatches(this.tournament);
        await this.doStartTournamentMatch(tournamentMatch);
    }

    /**
     * Edit tournament properties.
     * Logs edits in tournament history.
     *
     * @param edited New values to set.
     *
     * @throws {TournamentError} If tournament has already started, or has ended.
     */
    async editTournament(edited: Tournament): Promise<Tournament>
    {
        if (this.tournament.state !== 'created') {
            throw new TournamentError('Cannot edit, tournament has already started');
        }

        edited.slug = slugifyTournamentName(edited.slug);

        const now = new Date();

        // In case tournament persist in database make an error,
        // we have to revert fields changes, and not add history changes.
        const onUpdated: (() => void)[] = [];
        const onFailed: (() => void)[] = [];

        if (edited.title !== this.tournament.title) {
            const oldValue = this.tournament.title;
            this.tournament.title = edited.title;

            onUpdated.push(() => {
                addTournamentHistory(this.tournament, 'edited', {
                    field: 'title',
                    value: edited.title,
                    oldValue,
                }, now);
            });

            onFailed.push(() => this.tournament.title = oldValue);
        }

        if (edited.slug !== this.tournament.slug) {
            const oldValue = this.tournament.slug;
            this.tournament.slug = edited.slug;

            onUpdated.push(() => {
                addTournamentHistory(this.tournament, 'edited', {
                    field: 'slug',
                    value: edited.slug,
                    oldValue,
                }, now);
            });

            onFailed.push(() => this.tournament.slug = oldValue);
        }

        if (edited.description !== this.tournament.description) {
            const oldValue = this.tournament.description;
            this.tournament.description = edited.description;

            onUpdated.push(() => {
                addTournamentHistory(this.tournament, 'edited', {
                    field: 'description',
                    value: edited.description?.substring(0, 12) ?? '',
                    oldValue: oldValue?.substring(0, 12) ?? '',
                }, now);
            });

            onFailed.push(() => this.tournament.description = oldValue);
        }

        if (edited.stage1Format !== this.tournament.stage1Format) {
            const oldValue = this.tournament.stage1Format;
            this.tournament.stage1Format = edited.stage1Format;

            onUpdated.push(() => {
                addTournamentHistory(this.tournament, 'edited', {
                    field: 'stage1Format',
                    value: edited.stage1Format,
                    oldValue,
                }, now);
            });

            onFailed.push(() => this.tournament.stage1Format = oldValue);
        }

        if (edited.stage1Rounds !== this.tournament.stage1Rounds) {
            const oldValue = this.tournament.stage1Rounds;
            this.tournament.stage1Rounds = edited.stage1Rounds;

            onUpdated.push(() => {
                addTournamentHistory(this.tournament, 'edited', {
                    field: 'stage1Rounds',
                    value: edited.stage1Rounds,
                    oldValue,
                }, now);
            });

            onFailed.push(() => this.tournament.stage1Rounds = oldValue);
        }

        if (edited.consolation !== this.tournament.consolation) {
            const oldValue = this.tournament.consolation;
            this.tournament.consolation = edited.consolation;

            onUpdated.push(() => {
                addTournamentHistory(this.tournament, 'edited', {
                    field: 'consolation',
                    value: edited.consolation,
                    oldValue,
                }, now);
            });

            onFailed.push(() => this.tournament.consolation = oldValue);
        }

        if (edited.ranked !== this.tournament.ranked) {
            const oldValue = this.tournament.ranked;
            this.tournament.ranked = edited.ranked;

            onUpdated.push(() => {
                addTournamentHistory(this.tournament, 'edited', {
                    field: 'ranked',
                    value: edited.ranked,
                    oldValue,
                }, now);
            });

            onFailed.push(() => this.tournament.ranked = oldValue);
        }

        if (edited.boardsize !== this.tournament.boardsize) {
            const oldValue = this.tournament.boardsize;
            this.tournament.boardsize = edited.boardsize;

            onUpdated.push(() => {
                addTournamentHistory(this.tournament, 'edited', {
                    field: 'boardsize',
                    value: edited.boardsize,
                    oldValue,
                }, now);
            });

            onFailed.push(() => this.tournament.boardsize = oldValue);
        }

        if (edited.explorationAllowed !== this.tournament.explorationAllowed) {
            const oldValue = this.tournament.explorationAllowed;
            this.tournament.explorationAllowed = edited.explorationAllowed;

            onUpdated.push(() => {
                addTournamentHistory(this.tournament, 'edited', {
                    field: 'explorationAllowed',
                    value: edited.explorationAllowed ? 'yes' : 'no',
                    oldValue: oldValue ? 'yes' : 'no',
                }, now);
            });

            onFailed.push(() => this.tournament.explorationAllowed = oldValue);
        }

        if (!isSameTimeControlType(edited.timeControlType, this.tournament.timeControlType)) {
            const oldValue = this.tournament.timeControlType;
            this.tournament.timeControlType = edited.timeControlType;

            onUpdated.push(() => {
                addTournamentHistory(this.tournament, 'edited', {
                    field: 'timeControl',
                    value: timeControlToString(edited.timeControlType),
                    oldValue: timeControlToString(oldValue),
                }, now);
            });

            onFailed.push(() => this.tournament.timeControlType = oldValue);
        }

        if (edited.accountRequired !== this.tournament.accountRequired) {
            const oldValue = this.tournament.accountRequired;
            this.tournament.accountRequired = edited.accountRequired;

            onUpdated.push(() => {
                addTournamentHistory(this.tournament, 'edited', {
                    field: 'accountRequired',
                    value: edited.accountRequired,
                    oldValue,
                }, now);
            });

            onFailed.push(() => this.tournament.accountRequired = oldValue);
        }

        if (edited.startOfficialAt.getTime() !== this.tournament.startOfficialAt.getTime()) {
            const oldValue = this.tournament.startOfficialAt;
            this.tournament.startOfficialAt = edited.startOfficialAt;

            onUpdated.push(() => {
                addTournamentHistory(this.tournament, 'edited', {
                    field: 'officiallyStartsAt',
                    value: edited.startOfficialAt,
                    oldValue,
                }, now);
            });

            onFailed.push(() => this.tournament.startOfficialAt = oldValue);
        }

        if (edited.checkInOpenOffsetSeconds !== this.tournament.checkInOpenOffsetSeconds) {
            const oldValue = this.tournament.checkInOpenOffsetSeconds;
            this.tournament.checkInOpenOffsetSeconds = edited.checkInOpenOffsetSeconds;

            onUpdated.push(() => {
                addTournamentHistory(this.tournament, 'edited', {
                    field: 'checkInOpenOffsetSeconds',
                    value: edited.checkInOpenOffsetSeconds,
                    oldValue,
                }, now);
            });

            onFailed.push(() => this.tournament.checkInOpenOffsetSeconds = oldValue);
        }

        if (edited.startDelayInSeconds !== this.tournament.startDelayInSeconds) {
            const oldValue = this.tournament.startDelayInSeconds;
            this.tournament.startDelayInSeconds = edited.startDelayInSeconds;

            onUpdated.push(() => {
                addTournamentHistory(this.tournament, 'edited', {
                    field: 'startDelayInSeconds',
                    value: edited.startDelayInSeconds,
                    oldValue,
                }, now);
            });

            onFailed.push(() => this.tournament.startDelayInSeconds = oldValue);
        }

        if (edited.seedingMethod !== undefined && edited.seedingMethod !== this.tournament.seedingMethod) {
            const oldValue = this.tournament.seedingMethod;
            this.tournament.seedingMethod = edited.seedingMethod;

            onUpdated.push(() => {
                addTournamentHistory(this.tournament, 'edited', {
                    field: 'seedingMethod',
                    value: edited.seedingMethod,
                    oldValue,
                }, now);
            });

            onFailed.push(() => this.tournament.seedingMethod = oldValue);
        }

        try {
            await this.autoSave.save();
        } catch (e) {
            // probable tournament slug duplicate, in this case, revert changes
            for (const callback of onFailed) {
                callback();
            }

            throw e;
        }

        for (const callback of onUpdated) {
            callback();
        }

        await this.autoSave.save(); // save history changes

        // Recalculate timeout in case one of these field changed: start date, check in or delay time.
        // Will maybe start tournament, so should persist tournament first, then maybe start tournament.
        this.autoNotifyCheckInPeriodOpens();
        this.autoStartOnDate();

        return this.tournament;
    }

    /**
     * Change some tournament values from admin API (not tournament admins)
     */
    async editTournamentAdmin(edited: Tournament): Promise<Tournament>
    {
        if (undefined !== edited.featuredFromInSeconds) {
            this.tournament.featuredFromInSeconds = edited.featuredFromInSeconds;
        }

        return await this.autoSave.save();
    }

    /**
     * Replace tournament admins by these new ones.
     * Players must have been loaded from database to link them to tournament.
     */
    async changeTournamentAdmins(players: Player[]): Promise<void>
    {
        if (areSamePlayers(players, this.tournament.admins.map(admin => admin.player))) {
            return;
        }

        if (players.some(player => !player.id)) {
            throw new Error('Players must have been loaded from database to link them to tournament');
        }

        players = deduplicatePlayers(players);

        const previousAdmins = this.tournament.admins;
        this.tournament.admins = [];

        for (const player of players) {
            const previousAdmin = previousAdmins.find(admin => admin.player.publicId === player.publicId);

            if (previousAdmin) {
                this.tournament.admins.push(previousAdmin);
                continue;
            }

            const admin = new TournamentAdmin();

            admin.player = player;
            admin.tournament = this.tournament;

            this.tournament.admins.push(admin);
        }

        try {
            await this.save();

            addTournamentHistory(this.tournament, 'changed_admins', {
                newAdmins: this.tournament.admins.length === 0
                    ? '- none -'
                    : this.tournament.admins
                        .map(admin => admin.player.pseudo)
                        .join(', ')
                ,
            }, new Date());
        } catch (e) {
            this.tournament.admins = previousAdmins;

            this.logger.error('Error while changing tournament admins', {
                message: e.message,
                e,
            });
        }
    }

    cancelGamesAndCancelTournament(): void
    {
        if (this.tournament.state === 'canceled') {
            throw new TournamentError('Cannot cancel, tournament is already canceled');
        }

        if (this.tournament.state === 'ended') {
            throw new TournamentError('Cannot cancel, tournament is already ended');
        }

        if (this.tournament.state === 'running') {
            // Must mark tournament as canceled before canceling games,
            // to prevent canceled games to be recreated.
            this.doCancelTournament();

            for (const match of this.tournament.matches) {
                // Back to "waiting" to prevent match still displayed as playing in a canceled tournament
                if (match.state === 'playing') {
                    match.state = 'waiting';
                }

                if (!match.game) {
                    continue;
                }

                const gameServer = this.gameAccessor.getGameServer(match.game.publicId);

                if (!gameServer) {
                    this.logger.warning('Trying to cancel game in tournament, but gameServer not found', {
                        gamePublicId: match.game.publicId,
                    });

                    continue;
                }

                gameServer.systemCancel('tourney_system');
            }

            return;
        }

        if (this.tournament.state === 'created') {
            this.doCancelTournament();
            return;
        }

        throw new TournamentError(`Unexpected tournament state: "${String(this.tournament.state)}"`);
    }

    private doCancelTournament(): void
    {
        this.tournament.state = 'canceled';
        this.tournament.canceledAt = new Date();
    }
}
