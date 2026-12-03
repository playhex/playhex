import { TranslatableHttpError } from '../../../../shared/app/TranslatableHttpError.js';
import { BadRequestError, Body, Delete, Get, HttpError, JsonController, NotFoundError, Param, Patch, Post, Put, QueryParam } from 'routing-controllers';
import { Service } from 'typedi';
import { AuthenticatedPlayer, mustBeTournamentOrganizer, mustBeTournamentSeriesHostOrAdmin } from '../middlewares.js';
import { Player, Tournament, TournamentSeries, TournamentSubscription } from '../../../../shared/app/models/index.js';
import PlayerRepository from '../../../repositories/PlayerRepository.js';
import TournamentStore from '../../../store/TournamentStore.js';
import { isDuplicateError } from '../../../repositories/typeormUtils.js';
import { DomainHttpError } from '../../../../shared/app/DomainHttpError.js';
import { instanceToPlain } from '../../../../shared/app/class-transformer-custom.js';
import { AccountRequiredTournamentError, GamePlayerNotFoundTournamentError, NotEnoughParticipantsToStartTournamentError, PlayerIsBannedTournamentError, TooDeepResetError, TournamentError } from '../../../tournaments/TournamentError.js';
import logger from '../../../services/logger.js';
import TournamentRepository from '../../../repositories/TournamentRepository.js';
import PlayerModerationActionRepository from '../../../repositories/PlayerModerationActionRepository.js';
import PlayerCheatRepository from '../../../cheat/PlayerCheatRepository.js';
import TournamentSeriesRepository from '../../../repositories/TournamentSeriesRepository.js';
import { TournamentListItemDto } from '../../../../shared/app/models/TournamentListItemDto.js';
import { TournamentBanManager } from '../../../tournaments/services/TournamentBanManager.js';

@JsonController()
@Service()
export default class TournamentController
{
    constructor(
        private tournamentStore: TournamentStore,
        private tournamentRepository: TournamentRepository,
        private tournamentSeriesRepository: TournamentSeriesRepository,
        private playerRepository: PlayerRepository,
        private tournamentBanManager: TournamentBanManager,
        private playerModerationActionRepository: PlayerModerationActionRepository,
        private playerCheatRepository: PlayerCheatRepository,
    ) {}

    /**
     * Active tournaments (created, running).
     * Can be filtered to get tournaments a player is related to (subscribed or participating)
     *
     * /api/tournaments/active?player=UUID
     */
    @Get('/api/tournaments/active')
    getActiveTournaments(
        @QueryParam('playerPublicId') playerPublicId?: string,
        @QueryParam('featured') featured?: boolean,
    ) {
        return this.tournamentStore.getActiveTournaments({
            playerPublicId,
            featured,
        });
    }

    @Get('/api/tournaments')
    async getTournaments()
    {
        const endedTournaments = await this.tournamentRepository.findEndedTournaments();

        return endedTournaments.map(tournament => TournamentListItemDto.fromTournament(tournament));
    }

    @Get('/api/tournaments/:slug')
    async getTournament(
        @Param('slug') slug: string,
    ) {
        const tournament = await this.tournamentStore.findBySlugFull(slug);

        if (tournament === null) {
            throw new HttpError(404, `No tournament with slug "${slug}"`);
        }

        return instanceToPlain(tournament);
    }

    @Post('/api/tournaments')
    async postTournament(
        @AuthenticatedPlayer() organizer: Player,
        @Body({
            validate: { groups: ['tournament:create'] },
            transform: { groups: ['tournament:create'] },
        }) tournament: Tournament,
    ) {
        await this.playerModerationActionRepository.mustNotBeContentRestricted(organizer);

        let series: null | TournamentSeries = null;

        if (tournament.seriesPublicId) {
            series = await this.tournamentSeriesRepository.findByPublicId(tournament.seriesPublicId);

            if (series === null) {
                throw new NotFoundError(`No tournament series with public id "${tournament.seriesPublicId}"`);
            }

            mustBeTournamentSeriesHostOrAdmin(series, organizer);
        }

        try {
            return await this.tournamentStore.createTournament(tournament, organizer, series);
        } catch (e) {
            if (isDuplicateError(e)) {
                throw new DomainHttpError(409, 'tournament_slug_duplicate', 'A tournament already exists with same slug');
            }

            throw e;
        }
    }

    /**
     * Patch endpoint uses publicId as identifier because slug can be edited
     */
    @Patch('/api/tournaments/:publicId')
    async patchTournament(
        @AuthenticatedPlayer() player: Player,
        @Param('publicId') publicId: string,
        @Body({
            validate: { groups: ['tournament:edit'] },
            transform: { groups: ['tournament:edit'] },
        }) edited: Tournament,
    ) {
        const activeTournament = this.tournamentStore.getActiveTournament(publicId);

        if (activeTournament === null) {
            throw new NotFoundError(`No active tournament with public id "${publicId}"`);
        }

        mustBeTournamentOrganizer(activeTournament.getTournament(), player);
        await this.playerModerationActionRepository.mustNotBeContentRestricted(player);

        try {
            return await activeTournament.editTournament(edited);
        } catch (e) {
            if (isDuplicateError(e)) {
                throw new DomainHttpError(409, 'tournament_slug_duplicate', 'A tournament already exists with same url name');
            }

            throw e;
        }
    }

    @Put('/api/tournaments/:slug/subscriptions')
    async putSubscription(
        @AuthenticatedPlayer() player: Player,
        @Param('slug') slug: string,
    ): Promise<TournamentSubscription> {
        const activeTournament = this.tournamentStore.getActiveTournamentBySlug(slug);

        if (activeTournament === null) {
            throw new NotFoundError(`No active tournament "${slug}"`);
        }

        if (await this.playerCheatRepository.isRestricted(player)) {
            throw new TranslatableHttpError(403, 'anti_cheat.cheater_cannot_play_tournaments');
        }

        try {
            if (await this.tournamentBanManager.isBanned(activeTournament.getTournament(), player)) {
                throw new PlayerIsBannedTournamentError();
            }

            return await activeTournament.subscribeCheckIn(player);
        } catch (e) {
            if (e instanceof PlayerIsBannedTournamentError) {
                throw new DomainHttpError(403, 'tournament_player_is_banned');
            }

            if (e instanceof AccountRequiredTournamentError) {
                throw new DomainHttpError(403, 'tournament_account_required');
            }

            throw e;
        }
    }

    /**
     * Unsubscribe, or kick by host.
     */
    @Delete('/api/tournaments/:slug/subscriptions/:playerPublicId')
    async deleteSubscription(
        @AuthenticatedPlayer() authenticatedPlayer: Player,
        @Param('slug') slug: string,
        @Param('playerPublicId') playerPublicId: string,
    ): Promise<null | TournamentSubscription> {
        const activeTournament = this.tournamentStore.getActiveTournamentBySlug(slug);

        if (activeTournament === null) {
            throw new NotFoundError(`No active tournament "${slug}"`);
        }

        const subscription = activeTournament.findSubscriptionByPlayerPublicId(playerPublicId);

        if (subscription === null) {
            return null;
        }

        if (subscription.player.publicId === authenticatedPlayer.publicId) {
            return await activeTournament.playerSelfUnsubscribe(playerPublicId);
        }

        mustBeTournamentOrganizer(activeTournament.getTournament(), authenticatedPlayer);

        return await activeTournament.hostKick(playerPublicId);
    }

    @Post('/api/tournaments/:slug/start')
    async postSartTournament(
        @AuthenticatedPlayer() player: Player,
        @Param('slug') slug: string,
    ): Promise<Tournament> {
        const activeTournament = this.tournamentStore.getActiveTournamentBySlug(slug);

        if (activeTournament === null) {
            throw new NotFoundError(`No active tournament "${slug}"`);
        }

        mustBeTournamentOrganizer(activeTournament.getTournament(), player);

        if (activeTournament.getTournament().state !== 'created') {
            throw new HttpError(409, 'Cannot start tournament, already started');
        }

        try {
            await activeTournament.startNow();
            await activeTournament.save();

            return activeTournament.getTournament();
        } catch (e) {
            if (e instanceof NotEnoughParticipantsToStartTournamentError) {
                throw new DomainHttpError(409, 'tournament_not_enough_participants_to_start');
            }

            logger.error('Host tried to start tournament but unhandled error', {
                reason: e.message,
                error: e instanceof Error ? e.stack : e,
            });

            throw new HttpError(500, 'Error while starting tournament');
        }
    }

    @Post('/api/tournaments/:slug/games/:gamePublicId/players/:playerPublicId/forfeit')
    postForfeitGamePlayer(
        @AuthenticatedPlayer() player: Player,
        @Param('slug') slug: string,
        @Param('gamePublicId') gamePublicId: string,
        @Param('playerPublicId') playerPublicId: string,
    ) {
        const activeTournament = this.tournamentStore.getActiveTournamentBySlug(slug);

        if (activeTournament === null) {
            throw new NotFoundError(`No active tournament "${slug}"`);
        }

        mustBeTournamentOrganizer(activeTournament.getTournament(), player);

        try {
            activeTournament.forfeitGamePlayer(gamePublicId, playerPublicId);
        } catch (e) {
            if (e instanceof GamePlayerNotFoundTournamentError) {
                throw new NotFoundError(e.message);
            }

            if (e instanceof TournamentError) {
                throw new BadRequestError(e.message);
            }

            throw e;
        }
    }

    @Post('/api/tournaments/:slug/games/:gamePublicId/reset-recreate')
    async postResetAndRecreateGame(
        @AuthenticatedPlayer() player: Player,
        @Param('slug') slug: string,
        @Param('gamePublicId') gamePublicId: string,
    ) {
        const activeTournament = this.tournamentStore.getActiveTournamentBySlug(slug);

        if (activeTournament === null) {
            throw new NotFoundError(`No active tournament "${slug}"`);
        }

        mustBeTournamentOrganizer(activeTournament.getTournament(), player);

        try {
            await activeTournament.resetAndRecreateGame(gamePublicId);
        } catch (e) {
            if (e instanceof TooDeepResetError) {
                throw new BadRequestError(e.message);
            }

            if (e instanceof GamePlayerNotFoundTournamentError) {
                throw new NotFoundError(e.message);
            }

            if (e instanceof TournamentError) {
                throw new BadRequestError(e.message);
            }

            throw e;
        }
    }

    @Post('/api/tournaments/:slug/iterate')
    async postIterateTournament(
        @AuthenticatedPlayer() player: Player,
        @Param('slug') slug: string,
    ): Promise<Tournament> {
        const activeTournament = this.tournamentStore.getActiveTournamentBySlug(slug);

        if (activeTournament === null) {
            throw new NotFoundError(`No active tournament "${slug}"`);
        }

        mustBeTournamentOrganizer(activeTournament.getTournament(), player);

        await activeTournament.iterateTournament();

        await activeTournament.save();

        return activeTournament.getTournament();
    }

    @Delete('/api/tournaments/:slug')
    async cancelTournament(
        @AuthenticatedPlayer() player: Player,
        @Param('slug') slug: string,
    ): Promise<void> {
        const activeTournament = this.tournamentStore.getActiveTournamentBySlug(slug);

        if (activeTournament === null) {
            throw new NotFoundError(`No active tournament "${slug}"`);
        }

        mustBeTournamentOrganizer(activeTournament.getTournament(), player);

        try {
            await this.tournamentStore.cancelActiveTournament(activeTournament);
        } catch (e) {
            if (e instanceof TournamentError) {
                throw new HttpError(409, e.message);
            }

            throw e;
        }
    }

    @Put('/api/tournaments/:slug/admins')
    async putTournamentAdmins(
        @AuthenticatedPlayer() player: Player,
        @Param('slug') slug: string,
        @Body() players: Player[],
    ) {
        const activeTournament = this.tournamentStore.getActiveTournamentBySlug(slug);

        if (activeTournament === null) {
            throw new NotFoundError(`No active tournament "${slug}"`);
        }

        mustBeTournamentOrganizer(activeTournament.getTournament(), player);

        const loadedPlayers = await Promise.all(players.map(player => this.playerRepository.getPlayer(player.publicId)));

        if (!this.isAllPlayersLoaded(loadedPlayers)) {
            throw new NotFoundError(`On of these publicIds does not belong to a player: "${players.map(p => p.publicId).join('", "')}"`);
        }

        await activeTournament.changeTournamentAdmins(loadedPlayers);
    }

    private isAllPlayersLoaded(players: (null | Player)[]): players is Player[]
    {
        return players.every(player => player !== null);
    }
}
