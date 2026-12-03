import { Service } from 'typedi';
import { IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';
import GameStore from '../../../store/GameStore.js';
import PlayerRepository from '../../../repositories/PlayerRepository.js';
import { Authorized, BadRequestError, Body, Delete, Get, HttpError, JsonController, NotFoundError, Param, Patch, Post, QueryParam, Req } from 'routing-controllers';
import type { Request } from 'express';
import { ChatMessage, Player, Tournament, GameOptions } from '../../../../shared/app/models/index.js';
import { pseudoString } from '../../../../shared/app/pseudoUtils.js';
import { RANKED_BOARDSIZE_MAX, RANKED_BOARDSIZE_MIN } from '../../../../shared/app/ratingUtils.js';
import { PushNotificationSender } from '../../../services/PushNotificationsSender.js';
import { PushPayload } from '../../../../shared/app/PushPayload.js';
import TournamentStore from '../../../store/TournamentStore.js';
import { GROUP_DEFAULT, instanceToPlain } from '../../../../shared/app/class-transformer-custom.js';
import { GameStaleEvaluator } from '../../../services/auto-cancel-stale-games/GameStaleEvaluator.js';
import { AutoCancelStaleGames } from '../../../services/auto-cancel-stale-games/AutoCancelStaleGames.js';
import { ROLE_ADMIN } from '../../../services/roles.js';
import { TournamentError } from '../../../tournaments/TournamentError.js';
import FeatureUsageRepository from '../../../repositories/FeatureUsageRepository.js';
import LiveLobbyHistoryRepository from '../../../repositories/LiveLobbyHistoryRepository.js';
import AdminStatsService from '../../../services/admin-stats/AdminStatsService.js';
import { ADMIN_STATS_PERIODS, type AdminStatsPeriod } from '../../../services/admin-stats/computeAdminStats.js';

class CreateAiVsAiInput
{
    @IsString()
    ai0Slug: string;

    @IsString()
    ai1Slug: string;

    @IsNumber()
    @Min(RANKED_BOARDSIZE_MIN)
    @Max(RANKED_BOARDSIZE_MAX)
    boardsize: number = 11;
}

class EngineAnalyzedInput
{
    @IsOptional()
    @IsString()
    playerPublicId?: string;
}

@JsonController()
@Service()
@Authorized(ROLE_ADMIN)
export default class AdminController
{
    constructor(
        private gameStore: GameStore,
        private tournamentStore: TournamentStore,
        private playerRepository: PlayerRepository,
        private pushNotificationSender: PushNotificationSender,
        private gameStaleEvaluator: GameStaleEvaluator,
        private autoCancelStaleGames: AutoCancelStaleGames,
        private featureUsageRepository: FeatureUsageRepository,
        private liveLobbyHistoryRepository: LiveLobbyHistoryRepository,
        private adminStatsService: AdminStatsService,
    ) {}

    /**
     * Returns the client IP as seen by the server (req.ip).
     * Useful to verify the "trust proxy" setting: check whether an
     * attacker-supplied X-Forwarded-For header can spoof req.ip
     * (which feeds IP bans and rate limiters).
     *
     * @example
     * curl -H 'Authorization: Bearer <ADMIN_PASSWORD>' http://localhost:3000/api/admin/ip
     * curl -H 'Authorization: Bearer <ADMIN_PASSWORD>' -H 'X-Forwarded-For: 1.2.3.4' http://localhost:3000/api/admin/ip
     */
    @Get('/api/admin/ip')
    getIp(
        @Req() req: Request,
    ) {
        return {
            ip: req.ip,
            ips: req.ips,
            forwardedFor: req.headers['x-forwarded-for'],
            trustProxy: process.env.TRUST_PROXY ?? null,
        };
    }

    /**
     * How many players use some features (pronouns, linked accounts, avatars...),
     * and last players who used it when known.
     */
    @Get('/api/admin/feature-usage')
    async getFeatureUsage()
    {
        return await this.featureUsageRepository.getFeatureUsage();
    }

    /**
     * Live games that have been waiting for an opponent in lobby,
     * with when they appeared and left the lobby, and whether they have been accepted or canceled.
     */
    @Get('/api/admin/live-lobby-history')
    async getLiveLobbyHistory(
        @QueryParam('since', { required: true }) since: string,
    ) {
        const sinceDate = new Date(since);

        if (isNaN(sinceDate.getTime())) {
            throw new BadRequestError('Invalid "since" date');
        }

        return await this.liveLobbyHistoryRepository.getLiveLobbyHistory(sinceDate);
    }

    /**
     * Activity, acquisition, retention, lobby and games quality stats on last 2 years.
     * Cached 24h, unless `refresh` is set.
     *
     * @param period "day", "week" or "28d"
     */
    @Get('/api/admin/stats')
    async getStats(
        @QueryParam('period', { required: true }) period: string,
        @QueryParam('refresh') refresh?: string,
    ) {
        if (!(ADMIN_STATS_PERIODS as readonly string[]).includes(period)) {
            throw new BadRequestError(`Invalid "period", expected one of: ${ADMIN_STATS_PERIODS.join(', ')}`);
        }

        return await this.adminStatsService.getStats(period as AdminStatsPeriod, refresh === '1' || refresh === 'true');
    }

    @Post('/api/admin/persist-games')
    async persistGames()
    {
        const allSuccess = await this.gameStore.persistPlayingGames();

        if (!allSuccess) {
            throw new HttpError(500, 'Some games could not be persisted');
        }
    }

    @Post('/api/admin/games/:gamePublicId/players/:playerPublicId/forfeit')
    forfeitGame(
        @Param('gamePublicId') gamePublicId: string,
        @Param('playerPublicId') playerPublicId: string,
    ) {
        const activeGame = this.gameStore.getActiveGame(gamePublicId);

        if (!activeGame) {
            throw new HttpError(400, 'No active game with this public id');
        }

        const player = activeGame.getPlayerByPublicId(playerPublicId);

        if (!player) {
            throw new HttpError(400, 'This game has no player with this public id');
        }

        activeGame.systemForfeit(player);
    }

    @Post('/api/admin/create-ai-vs-ai')
    async createAIvsAI(
        @Body() body: CreateAiVsAiInput,
    ) {
        const findAIBySlug = async (slug: string): Promise<Player> => {
            const ai = await this.playerRepository.getAIPlayerBySlug(slug);

            if (ai === null) {
                throw new HttpError(400, `No AI with slug '${slug}'.`);
            }

            return ai;
        };

        const ai0 = await findAIBySlug(body.ai0Slug);
        const ai1 = await findAIBySlug(body.ai1Slug);

        const gameOptions = new GameOptions();

        gameOptions.opponentType = 'ai';
        gameOptions.opponentPublicId = ai1.publicId;
        gameOptions.ranked = true;
        gameOptions.boardsize = body.boardsize;
        gameOptions.timeControlType = {
            family: 'fischer',
            options: {
                initialTime: 3600000, // Fixed time so we can compare time consumed by both ai
            },
        };

        const gameServer = await this.gameStore.createGame({ gameOptions }, { persist: false, aiJoinAuto: false });

        gameServer.playerJoin(ai0, true);
        gameServer.playerJoin(ai1, true);

        return gameServer.getGame();
    }

    @Post('/api/admin/players/:publicId/push-notification')
    async postPush(
        @Param('publicId') publicId: string,
        @Body() payload: PushPayload,
    ) {
        const player = await this.playerRepository.getPlayer(publicId);

        if (player === null) {
            throw new NotFoundError(`Player "${publicId}" not found`);
        }

        return await this.pushNotificationSender.sendPush(player, payload);
    }

    @Post('/api/admin/games/:publicId/cancel')
    cancelGame(
        @Param('publicId') publicId: string,
    ) {
        const gameServer = this.gameStore.getActiveGame(publicId);

        if (gameServer === null) {
            throw new NotFoundError(`Game "${publicId}" not found`);
        }

        gameServer.systemCancel('admin');
    }

    /**
     * Posts a system message in game chat: this position was analyzed with an engine, by given player if known.
     */
    @Post('/api/admin/games/:gamePublicId/engine-analyzed')
    async postEngineAnalyzedMessage(
        @Param('gamePublicId') gamePublicId: string,
        @Body({ required: false }) input?: EngineAnalyzedInput,
    ) {
        const chatMessage = new ChatMessage();

        chatMessage.player = null;
        chatMessage.content = 'This position was analyzed with an engine during the game.';
        chatMessage.contentTranslationKey = 'anti_cheat.engine_analyzed';
        chatMessage.createdAt = new Date();

        if (input?.playerPublicId) {
            const player = await this.playerRepository.getPlayer(input.playerPublicId);

            if (player === null) {
                throw new NotFoundError(`Player "${input.playerPublicId}" not found`);
            }

            chatMessage.content = `${pseudoString(player)} analyzed this position with an engine during the game.`;
            chatMessage.contentTranslationKey = 'anti_cheat.engine_analyzed_by_player';
            chatMessage.translationParameters = { player: pseudoString(player) };
        }

        const result = await this.gameStore.postChatMessage(gamePublicId, chatMessage);

        if (result !== true) {
            throw new HttpError(500, `Could not post chat message: ${result}`);
        }
    }

    @Post('/api/admin/persist-tournaments')
    async persistTournaments()
    {
        const allSuccess = await this.tournamentStore.persistAllTournaments();

        if (!allSuccess) {
            throw new HttpError(500, 'Some games could not be persisted');
        }
    }

    @Patch('/api/admin/tournaments/:slug')
    async editTournament(
        @Param('slug') slug: string,
        @Body({
            validate: { groups: ['tournament:admin:edit'] },
            transform: { groups: ['tournament:admin:edit'] },
        }) edited: Tournament,
    ) {
        const activeTournament = this.tournamentStore.getActiveTournamentBySlug(slug);

        if (activeTournament === null) {
            throw new NotFoundError(`No active tournament "${slug}"`);
        }

        return instanceToPlain(await activeTournament.editTournamentAdmin(edited), {
            groups: [GROUP_DEFAULT, 'tournament:admin:edit'],
        });
    }

    /**
     * Cancel tournament if upcoming or running,
     * or only hide it if already ended (e.g test or spam tournament).
     */
    @Delete('/api/admin/tournaments/:slug')
    async cancelTournament(
        @Param('slug') slug: string,
    ) {
        const tournament = await this.tournamentStore.findBySlug(slug);

        if (tournament === null) {
            throw new NotFoundError(`No tournament "${slug}"`);
        }

        try {
            if (tournament.state === 'ended') {
                await this.tournamentStore.hideEndedTournament(tournament);

                return instanceToPlain(tournament);
            }

            const activeTournament = this.tournamentStore.getActiveTournamentBySlug(slug);

            if (activeTournament === null) {
                throw new HttpError(409, `Cannot cancel tournament "${slug}" in state "${tournament.state}"`);
            }

            await this.tournamentStore.cancelActiveTournament(activeTournament);

            return instanceToPlain(activeTournament.getTournament());
        } catch (e) {
            if (e instanceof TournamentError) {
                throw new HttpError(409, e.message);
            }

            throw e;
        }
    }

    @Post('/api/admin/tournaments/:slug/iterate')
    async iterateTournament(
        @Param('slug') slug: string,
    ) {
        const activeTournament = this.tournamentStore.getActiveTournamentBySlug(slug);

        if (activeTournament === null) {
            throw new NotFoundError(`No active tournament "${slug}"`);
        }

        await activeTournament.iterateTournament();

        return await activeTournament.save();
    }

    @Post('/api/admin/games/debug-staleness')
    postDebugStalenessAllGames()
    {
        return this.autoCancelStaleGames.checkAllGames(false);
    }

    @Post('/api/admin/games/:gamePublicId/debug-staleness')
    postDebugStaleness(
        @Param('gamePublicId') gamePublicId: string,
    ) {
        const activeGame = this.gameStore.getActiveGame(gamePublicId);

        if (!activeGame) {
            throw new HttpError(400, 'No active game with this public id');
        }

        return this.gameStaleEvaluator.isStale(activeGame);
    }
}
