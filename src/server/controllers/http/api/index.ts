import { Express, Request } from 'express';
import { Container } from 'typedi';
import { HttpError, useContainer, useExpressServer } from 'routing-controllers';
import { isbot } from 'isbot';
import logger from '../../../services/logger.js';
import GameController from './GameController.js';
import PlayerController from './PlayerController.js';
import PlayerNotificationController from './PlayerNotificationController.js';
import AuthController from './AuthController.js';
import AccountController from './AccountController.js';
import OnlinePlayersController from './OnlinePlayersController.js';
import LobbyWaitStatsController from './LobbyWaitStatsController.js';
import PlayerFavoriteTimeControlController from './PlayerFavoriteTimeControlController.js';
import PlayerSettingsController from './PlayerSettingsController.js';
import AdminController from './AdminController.js';
import PlayerRepository from '../../../repositories/PlayerRepository.js';
import { Player } from '../../../../shared/app/models/index.js';
import ChatController from './ChatController.js';
import AIConfigController from './AIConfigController.js';
import AiAvailabilityController from './AiAvailabilityController.js';
import GameAnalyzeController from './GameAnalyzeController.js';
import AiWorkerController from './AiWorkerController.js';
import AdminAiWorkersController from './AdminAiWorkersController.js';
import PlayerAiWorkerKeyController from './PlayerAiWorkerKeyController.js';
import RatingController from './RatingController.js';
import { defaultInstanceToPlainOptions, defaultPlainToInstanceOptions } from '../../../../shared/app/class-transformer-custom.js';
import ServerInfoController from './ServerInfoController.js';
import SearchController from './SearchController.js';
import GameConditionalMovesController from './GameConditionalMovesController.js';
import GameChatSubscriptionController from './GameChatSubscriptionController.js';
import ChatSeenController from './ChatSeenController.js';
import PushController from './PushController.js';
import TournamentController from './TournamentController.js';
import TournamentBanController from './TournamentBanController.js';
import TournamentSeriesController from './TournamentSeriesController.js';
import AdminModerationController from './AdminModerationController.js';
import PlayerModerationController from './PlayerModerationController.js';
import PlayerAvatarController from './PlayerAvatarController.js';
import PlayerCountryFlagController from './PlayerCountryFlagController.js';
import PlayerPronounsController from './PlayerPronounsController.js';
import PlayerDonorController from './PlayerDonorController.js';
import PlayerRetrospectiveController from '../../../retrospective/PlayerRetrospectiveController.js';
import { checkAuthorization } from '../../../services/roles.js';
import ChannelController from './ChannelController.js';
import ChangelogController from './ChangelogController.js';
import HexplorerController from './HexplorerController.js';
import ClientErrorReportController from './ClientErrorReportController.js';
import SurveyAnswerController from './SurveyAnswerController.js';
import HexGameImporterController from './HexGameImporterController.js';
import LadderController from '../../../ladder/LadderController.js';
import AdminLadderController from '../../../ladder/AdminLadderController.js';
import AdminCheatController from '../../../cheat/AdminCheatController.js';
import PlayerCheatController from '../../../cheat/PlayerCheatController.js';
import HexplorerStudyController from './HexplorerStudyController.js';
import PuzzleController from '../../../puzzles/PuzzleController.js';
import PuzzleCollectionController from '../../../puzzles/PuzzleCollectionController.js';
import VideoController from '../../../videos/VideoController.js';
import ExternalGameController from '../../../external-games/ExternalGameController.js';
import ExternalGameImportController from '../../../external-games/ExternalGameImportController.js';
import ExternalGameSourceImportController from '../../../external-games/ExternalGameSourceImportController.js';
import OAuthController from '../../../oauth/OAuthController.js';
import KatahexModelsController from '../../../katahex-models/KatahexModelsController.js';
import ShortLinkController from '../../../short-links/ShortLinkController.js';

export const registerApi = (app: Express) => {

    useContainer(Container);
    useExpressServer(app, {
        defaultErrorHandler: false,
        classTransformer: true,
        classToPlainTransformOptions: defaultInstanceToPlainOptions,
        plainToClassTransformOptions: defaultPlainToInstanceOptions,
        validation: {
            whitelist: true,
            forbidNonWhitelisted: true,
        },
        defaults: {
            undefinedResultCode: 204,
        },
        currentUserChecker: async (action): Promise<null | Player> => {
            const request = action.request as Request;

            // Third-party application acting on behalf of a player, see oauthApiMiddleware
            if (request.oauth) {
                return request.oauth.player;
            }

            const { playerId } = request.session;

            if (!playerId) {
                return null;
            }

            const player = await Container.get(PlayerRepository).getPlayer(playerId);

            if (player === null) {
                return null;
            }

            return player;
        },
        authorizationChecker: async (action, roles): Promise<boolean> => {
            const request = action.request as Request;

            return await checkAuthorization(request.get('Authorization'), roles, request.ip);
        },
        controllers: [
            OnlinePlayersController,
            LobbyWaitStatsController,
            GameController,
            GameConditionalMovesController,
            GameChatSubscriptionController,
            ChatSeenController,
            GameAnalyzeController,
            AiWorkerController,
            AdminAiWorkersController,
            PlayerAiWorkerKeyController,
            TournamentController,
            TournamentBanController,
            TournamentSeriesController,
            LadderController,
            HexplorerStudyController,
            PuzzleController,
            PuzzleCollectionController,
            VideoController,
            ExternalGameImportController,
            ExternalGameSourceImportController,
            ExternalGameController,
            ChatController,
            ChannelController,
            PlayerController,
            PlayerNotificationController,
            AuthController,
            AccountController,
            PlayerSettingsController,
            PlayerFavoriteTimeControlController,
            AdminController,
            AdminModerationController,
            AdminLadderController,
            AdminCheatController,
            PlayerCheatController,
            PlayerModerationController,
            PlayerAvatarController,
            PlayerCountryFlagController,
            PlayerPronounsController,
            PlayerDonorController,
            PlayerRetrospectiveController,
            AIConfigController,
            AiAvailabilityController,
            PushController,
            RatingController,
            SearchController,
            ServerInfoController,
            ChangelogController,
            KatahexModelsController,
            ShortLinkController,
            HexplorerController,
            ClientErrorReportController,
            SurveyAnswerController,
            HexGameImporterController,
            OAuthController,
        ],
    });

    // If an api endpoint has already been called, stop routing chain
    app.all('/{*path}', (_, res, next) => {
        if (!res.headersSent) {
            next();
        }
    });

    // Unknown api route: noise if from a bot (some crawlers turn PUT into POST), else a client calling a wrong route.
    // Only log calls from our own client (same-origin fetch): scanners often fake a browser user agent, isbot alone is not enough.
    app.all('/api/{*path}', (req, res) => {
        const userAgent = req.get('user-agent');
        const fromOurClient = req.get('sec-fetch-site') === 'same-origin';

        if (fromOurClient && !isbot(userAgent)) {
            logger.warning('Api route not found', { method: req.method, url: req.originalUrl, userAgent });
        }

        res
            .status(404)
            .send(new HttpError(404, `Route ${req.method} ${req.originalUrl} not found.`))
            .end()
        ;
    });
};
