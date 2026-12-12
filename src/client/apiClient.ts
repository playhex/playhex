import qs from 'qs';
import type { OwnPlayerCheat, PlayerCheatFlag } from '../shared/app/cheatUtils.js';
import { AiAvailabilityData, PlayHexContributors, WithRequired } from '../shared/app/Types.js';
import { GameOptions, Game, Player, ClientErrorReport, ChatMessage, OnlinePlayers, PlayerFavoriteTimeControl, PlayerSettings, AIConfig, GameAnalyze, Rating, PlayerStats, PlayerHeadToHeadStats, PlayerBeatenBots, ConditionalMoves, PlayerPushSubscription, PlayerAiWorkerKey, Tournament, TournamentSeries, TournamentSubscription, TournamentBannedPlayer, PlayerNotification, PlayerModerationAction, ChannelChatMessage, HexplorerStudy, Puzzle, PuzzleCollection, Video, ExternalGame, ExternalGameImportJob, PlayerLittleGolemAccount } from '../shared/app/models/index.js';
import { TournamentListItemDto } from '../shared/app/models/TournamentListItemDto.js';
import { TournamentSeriesDto, TournamentSeriesListItemDto } from '../shared/app/models/TournamentSeriesDto.js';
import { denormalizeDomainHttpError, isDomainHttpErrorPayload } from '../shared/app/DomainHttpError.js';
import { isTranslatableHttpErrorPayload } from '../shared/app/TranslatableHttpError.js';
import { instanceToPlain, plainToInstance } from '../shared/app/class-transformer-custom.js';
import { RatingCategory } from '../shared/app/ratingUtils.js';
import SearchGamesParameters from '../shared/app/SearchGamesParameters.js';
import type GamesStatsParameters from '../shared/app/GamesStatsParameters.js';
import { parse } from 'content-range';
import SearchPlayersParameters from '../shared/app/SearchPlayersParameters.js';
import type SearchExternalGamesParameters from '../shared/app/SearchExternalGamesParameters.js';
import { isValidationError, AppValidationError } from '../shared/app/ValidationError.js';
import { ActiveTournamentsFilters } from '../shared/app/tournamentUtils.js';
import { ConditionalMovesStruct } from '@playhex/conditional-moves';
import { isRateLimitReachedErrorPayload } from '../shared/app/rate-limiters.js';
import { showToastFromRateLimitPayload } from './services/rate-limiter.js';
import { showToastForTranslatableError } from './services/showToastForTranslatableError.js';
import { AnalysisEngineUnavailableError, AnalysisInput, AnalysisOutput } from '../shared/app/hexplorer.js';
import { GameChatSubscriptionItem } from '../shared/app/GameChatSubscriptionItem.js';
import { LadderDto, LadderHallOfFameDto, LadderMeDto, LadderPlayerStatusDto } from '../shared/app/models/LadderDto.js';
import { LadderChallenge, LadderEvent, LadderPlayer } from '../shared/app/models/index.js';
import type TimeControlType from '../shared/time-control/TimeControlType.js';
import type { HexplorerStudyInput } from '../shared/app/hexplorerStudy.js';
import type SearchHexplorerStudiesParameters from '../shared/app/SearchHexplorerStudiesParameters.js';
import type { PuzzleInput } from '../shared/app/puzzles/puzzleTree.js';
import type { PuzzleCheckInput, PuzzleCheckState, PuzzleSolvePositionInput, PuzzleSolvePositionOutput } from '../shared/app/puzzles/puzzleCheck.js';
import type { PuzzleGenerateInput, PuzzleGenerateState } from '../shared/app/puzzles/puzzleGenerate.js';
import type { PuzzleCollectionInput } from '../shared/app/puzzles/puzzleCollection.js';
import type { Move } from '@playhex/move-notation';
import type { PuzzleMonitorUncoveredLineCount } from '../shared/app/puzzles/puzzleMonitor.js';
import type { VideoInput, VideoMetadata } from '../shared/app/videos/videoInput.js';
import type { OAuthConnectedApplication, OAuthInteractionDetails } from '../shared/app/oauth.js';
import type { AccountInfo } from '../shared/app/AccountInfo.js';
import type { FormerPseudo } from '../shared/app/pseudoHistoryRules.js';
import type { PlayerRetrospectiveData, PlayerRetrospectiveSummary, RetrospectiveLink } from '../shared/app/retrospective/retrospectiveTypes.js';

/**
 * @throws {DomainHttpError}
 * @throws {AppValidationError}
 * @throws {Error}
 */
const checkResponse = async (response: Response): Promise<void> => {
    if (response.ok) {
        return;
    }

    if (response.status >= 500) {
        throw new Error('Server error');
    }

    if (response.status >= 400) {
        const body = await response.clone().text();
        let payload = null;

        try {
            payload = JSON.parse(body);
        } catch (e) {
            throw new Error(`Api error ${response.status}: "${body.substring(0, 128)}"`);
        }

        // IP banned while app was open: reload to let server render the banned page.
        // Never resolve to prevent callers from throwing unhandled errors until reload.
        if (response.status === 403 && payload?.error === 'banned') {
            window.location.reload();
            return new Promise<never>(() => {});
        }

        if (isDomainHttpErrorPayload(payload)) {
            throw denormalizeDomainHttpError(payload);
        }

        if (isTranslatableHttpErrorPayload(payload)) {
            showToastForTranslatableError(payload);
            throw new Error(payload.translationKey);
        }

        if (isRateLimitReachedErrorPayload(payload)) {
            showToastFromRateLimitPayload(payload);
            throw new Error(payload.type);
        }

        if (isValidationError(payload)) {
            throw new AppValidationError(payload.errors);
        }

        throw new Error(payload.message ?? payload.reason ?? 'API error');
    }
};

export const authGetMe = async (): Promise<Player> => {
    const response = await fetch('/api/auth/me', {
        method: 'get',
        headers: {
            'Accept': 'application/json',
        },
    });

    return plainToInstance(Player, await response.json());
};

export const authLogin = async (pseudo: string, password: string): Promise<Player> => {
    const response = await fetch('/api/auth/login', {
        method: 'post',
        headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            pseudo,
            password,
        }),
    });

    await checkResponse(response);

    return plainToInstance(Player, await response.json());
};

export const authSignup = async (pseudo: string, password: string): Promise<Player> => {
    const response = await fetch('/api/auth/signup', {
        method: 'post',
        headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            pseudo,
            password,
        }),
    });

    await checkResponse(response);

    return plainToInstance(Player, await response.json());
};

export const authSignupFromGuest = async (pseudo: string, password: string): Promise<Player> => {
    const response = await fetch('/api/auth/signup-from-guest', {
        method: 'post',
        headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            pseudo,
            password,
        }),
    });

    await checkResponse(response);

    return plainToInstance(Player, await response.json());
};

export const authMeOrSignupGuest = async (): Promise<Player> => {
    const response = await fetch('/api/auth/me-or-guest', {
        method: 'post',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return plainToInstance(Player, await response.json());
};

export const authLogout = async (): Promise<Player> => {
    const response = await fetch('/api/auth/logout', {
        method: 'delete',
        headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
        },
    });

    await checkResponse(response);

    return plainToInstance(Player, await response.json());
};

export const authChangePassword = async (oldPassword: string, newPassword: string): Promise<Player> => {
    const response = await fetch('/api/auth/change-password', {
        method: 'post',
        headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            oldPassword,
            newPassword,
        }),
    });

    await checkResponse(response);

    return plainToInstance(Player, await response.json());
};

export const apiGetAccount = async (): Promise<AccountInfo> => {
    const response = await fetch('/api/account', {
        method: 'get',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    const accountInfo: AccountInfo = await response.json();
    const { pseudoChange } = accountInfo;

    if (pseudoChange.nextAllowedAt !== null) {
        pseudoChange.nextAllowedAt = new Date(pseudoChange.nextAllowedAt);
    }

    if (pseudoChange.formerPseudoIfRenamedNow !== null) {
        pseudoChange.formerPseudoIfRenamedNow.until = new Date(pseudoChange.formerPseudoIfRenamedNow.until);
    }

    return accountInfo;
};

export const apiSetAccountEmail = async (email: string): Promise<void> => {
    const response = await fetch('/api/account/email', {
        method: 'put',
        headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            email,
        }),
    });

    await checkResponse(response);
};

export const apiDeleteAccountEmail = async (): Promise<void> => {
    const response = await fetch('/api/account/email', {
        method: 'delete',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);
};

export const apiUnlinkDiscord = async (): Promise<void> => {
    const response = await fetch('/api/account/discord', {
        method: 'delete',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);
};

export const apiChangePseudo = async (pseudo: string): Promise<Player> => {
    const response = await fetch('/api/account/pseudo', {
        method: 'post',
        headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            pseudo,
        }),
    });

    await checkResponse(response);

    return plainToInstance(Player, await response.json());
};

/**
 * Former pseudo to display on player profile ("formerly ..."), if any.
 */
export const apiGetPlayerFormerPseudo = async (publicId: string): Promise<null | FormerPseudo> => {
    const response = await fetch(`/api/players/${publicId}/former-pseudo`, {
        method: 'get',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    const { formerPseudo } = await response.json() as { formerPseudo: null | FormerPseudo };

    if (formerPseudo === null) {
        return null;
    }

    return {
        pseudo: formerPseudo.pseudo,
        until: new Date(formerPseudo.until),
    };
};

export const apiGetActiveGames = async (): Promise<Game[]> => {
    const response = await fetch('/api/games/active', {
        method: 'get',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return (await response.json() as Game[])
        .map(game => plainToInstance(Game, game))
    ;
};

/**
 * Won't return active games, but can return created and playing games if persisted.
 */
export const getGames = async (searchGamesParameters: SearchGamesParameters = {}): Promise<{ results: Game[], count: null | number }> => {
    const response = await fetch(`/api/games?${qs.stringify(searchGamesParameters)}`, {
        method: 'get',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    const games = (await response.json() as Game[])
        .map(game => plainToInstance(Game, game))
    ;

    return {
        results: games,
        count: parse(response.headers.get('Content-Range') ?? '')?.size ?? null,
    };
};

/**
 * Games played outside PlayHex, latest imported first.
 */
export const getExternalGames = async (params: SearchExternalGamesParameters = {}): Promise<{ results: ExternalGame[], count: null | number }> => {
    const response = await fetch(`/api/external-games?${qs.stringify(params)}`, {
        method: 'get',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    const externalGames = (await response.json() as ExternalGame[])
        .map(externalGame => plainToInstance(ExternalGame, externalGame))
    ;

    return {
        results: externalGames,
        count: parse(response.headers.get('Content-Range') ?? '')?.size ?? null,
    };
};

/**
 * @returns null if not found
 */
export const getExternalGame = async (publicId: string): Promise<null | ExternalGame> => {
    const response = await fetch(`/api/external-games/${publicId}`, {
        method: 'get',
        headers: {
            'Accept': 'application/json',
        },
    });

    if (response.status === 404) {
        return null;
    }

    await checkResponse(response);

    return plainToInstance(ExternalGame, await response.json());
};

/**
 * @returns null if player has not linked a Little Golem account
 */
export const apiGetPlayerLittleGolemAccount = async (playerPublicId: string): Promise<null | PlayerLittleGolemAccount> => {
    const response = await fetch(`/api/players/${playerPublicId}/little-golem`, {
        method: 'get',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    if (response.status === 204) {
        return null;
    }

    return plainToInstance(PlayerLittleGolemAccount, await response.json());
};

export const apiLinkLittleGolem = async (pseudo: string): Promise<PlayerLittleGolemAccount> => {
    const response = await fetch('/api/players/me/little-golem', {
        method: 'put',
        headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ pseudo }),
    });

    await checkResponse(response);

    return plainToInstance(PlayerLittleGolemAccount, await response.json());
};

export const apiUnlinkLittleGolem = async (): Promise<void> => {
    const response = await fetch('/api/players/me/little-golem', {
        method: 'delete',
    });

    await checkResponse(response);
};

/**
 * Import all games of linked Little Golem account, in background.
 */
export const apiImportLittleGolem = async (): Promise<ExternalGameImportJob> => {
    const response = await fetch('/api/external-games/imports/little-golem', {
        method: 'post',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return plainToInstance(ExternalGameImportJob, await response.json());
};

/**
 * Last import requested by current player, to show progress.
 */
export const apiGetMyLastImport = async (): Promise<null | ExternalGameImportJob> => {
    const response = await fetch('/api/external-games/imports/me', {
        method: 'get',
        headers: {
            'Accept': 'application/json',
        },
    });

    if (response.status === 204) {
        return null;
    }

    await checkResponse(response);

    return plainToInstance(ExternalGameImportJob, await response.json());
};

export const getGamesStats = async (gamesStatsParameters: GamesStatsParameters = {}): Promise<{ date: Date, totalGames: number }[]> => {
    const response = await fetch(`/api/games-stats?${qs.stringify(gamesStatsParameters)}`, {
        method: 'get',
        headers: {
            'Accept': 'application/json',
        },
    });

    const results: { date: string, totalGames: number }[] = await response.json();

    return results.map(result => ({
        date: new Date(result.date),
        totalGames: result.totalGames,
    }));
};

export const getPlayer = async (publicId: string): Promise<Player> => {
    const response = await fetch(`/api/players/${publicId}`, {
        method: 'get',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return plainToInstance(Player, await response.json());
};

export const getPlayerBySlug = async (slug: string): Promise<Player> => {
    const response = await fetch(`/api/players?slug=${encodeURIComponent(slug)}`, {
        method: 'get',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return plainToInstance(Player, await response.json());
};

export const getSearchPlayers = async (searchPlayersParameters: SearchPlayersParameters): Promise<Player[]> => {
    const response = await fetch(`/api/search/players?${qs.stringify(searchPlayersParameters)}`, {
        method: 'get',
        headers: {
            'Accept': 'application/json',
        },
    });

    return (await response.json() as Player[])
        .map(player => plainToInstance(Player, player))
    ;
};

export const getGame = async (gameId: string): Promise<null | Game> => {
    const response = await fetch(`/api/games/${gameId}`, {
        method: 'get',
        headers: {
            'Accept': 'application/json',
        },
    });

    if (!response.ok) {
        return null;
    }

    return plainToInstance(Game, await response.json());
};

export const apiPostGame = async (gameOptions: Partial<GameOptions> = {}): Promise<Game> => {
    const response = await fetch('/api/games', {
        method: 'post',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        body: JSON.stringify(gameOptions),
    });

    await checkResponse(response);

    return plainToInstance(Game, await response.json());
};

export const apiPostAskUndo = async (gameId: string): Promise<true | string> => {
    const response = await fetch(`/api/games/${gameId}/ask-undo`, {
        method: 'post',
        headers: {
            'Accept': 'application/json',
        },
    });

    if (response.status === 204) {
        return true;
    }

    return response.text();
};

export const apiPostAskCancel = async (gameId: string): Promise<true | string> => {
    const response = await fetch(`/api/games/${gameId}/ask-cancel`, {
        method: 'post',
        headers: {
            'Accept': 'application/json',
        },
    });

    if (response.status === 204) {
        return true;
    }

    return response.text();
};

export const apiPostAnswerCancel = async (gameId: string, accept: boolean): Promise<true | string> => {
    const response = await fetch(`/api/games/${gameId}/answer-cancel`, {
        method: 'post',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        body: JSON.stringify({
            accept,
        }),
    });

    if (response.status === 204) {
        return true;
    }

    return response.text();
};

export const apiPostAnswerUndo = async (gameId: string, accept: boolean): Promise<true | string> => {
    const response = await fetch(`/api/games/${gameId}/answer-undo`, {
        method: 'post',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        body: JSON.stringify({
            accept,
        }),
    });

    if (response.status === 204) {
        return true;
    }

    return response.text();
};

export const apiPostResign = async (gameId: string): Promise<true | string> => {
    const response = await fetch(`/api/games/${gameId}/resign`, {
        method: 'post',
        headers: {
            'Accept': 'application/json',
        },
    });

    if (response.status === 204) {
        return true;
    }

    return response.text();
};

export const apiPostCancel = async (gameId: string): Promise<true | string> => {
    const response = await fetch(`/api/games/${gameId}/cancel`, {
        method: 'post',
        headers: {
            'Accept': 'application/json',
        },
    });

    if (response.status === 204) {
        return true;
    }

    return response.text();
};

export const apiPostRematch = async (gameId: string): Promise<Game> => {
    const response = await fetch(`/api/games/${gameId}/rematch`, {
        method: 'post',
        headers: {
            'Accept': 'application/json',
        },
    });

    return plainToInstance(Game, await response.json());
};

export const apiGetOnlinePlayers = async (): Promise<OnlinePlayers> => {
    const response = await fetch(`/api/online-players`, {
        method: 'get',
        headers: {
            'Accept': 'application/json',
        },
    });

    return plainToInstance(OnlinePlayers, await response.json());
};

export const apiGetPlayerSettings = async (): Promise<PlayerSettings> => {
    const response = await fetch(`/api/player-settings`, {
        method: 'get',
        headers: {
            'Accept': 'application/json',
        },
    });

    return response.json();
};

export const apiPatchPlayerSettings = async (playerSettings: PlayerSettings): Promise<void> => {
    const response = await fetch(`/api/player-settings`, {
        method: 'PATCH',
        headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(playerSettings),
    });

    await checkResponse(response);
};

export const apiGetPlayerFavoriteTimeControls = async (): Promise<PlayerFavoriteTimeControl[]> => {
    const response = await fetch('/api/player-favorite-time-controls', {
        method: 'GET',
        headers: {
            'Accept': 'application/json',
        },
    });

    return response.json();
};

export const apiPutPlayerFavoriteTimeControls = async (cadency: 'live' | 'correspondence', favorites: PlayerFavoriteTimeControl[]): Promise<void> => {
    const response = await fetch(`/api/player-favorite-time-controls?cadency=${cadency}`, {
        method: 'PUT',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(favorites),
    });

    await checkResponse(response);
};

export const apiPostChatMessage = async (chatMessage: Pick<ChatMessage, 'content' | 'gameId'>): Promise<void> => {
    const response = await fetch(`/api/games/${chatMessage.gameId}/chat-messages`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            content: chatMessage.content,
        }),
    });

    await checkResponse(response);
};

export const apiGetGameChatSubscriptions = async (): Promise<GameChatSubscriptionItem[]> => {
    const response = await fetch('/api/game-chat-subscriptions', {
        method: 'GET',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return await response.json();
};

export const apiPutGameChatSubscription = async (gamePublicId: string, enabled: boolean): Promise<void> => {
    const response = await fetch(`/api/games/${gamePublicId}/chat-subscription`, {
        method: 'PUT',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ enabled }),
    });

    await checkResponse(response);
};

export const apiDeleteGameChatSubscription = async (gamePublicId: string): Promise<void> => {
    const response = await fetch(`/api/games/${gamePublicId}/chat-subscription`, {
        method: 'DELETE',
    });

    await checkResponse(response);
};

const apiGetChatSeen = async (url: string): Promise<null | Date> => {
    const response = await fetch(url, {
        method: 'GET',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    const { seenAt } = await response.json() as { seenAt: null | string };

    return seenAt === null ? null : new Date(seenAt);
};

const apiPutChatSeen = async (url: string, seenAt: Date): Promise<void> => {
    const response = await fetch(url, {
        method: 'PUT',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ seenAt }),
    });

    await checkResponse(response);
};

export const apiGetGameChatSeen = (gamePublicId: string) => apiGetChatSeen(`/api/games/${gamePublicId}/chat-seen`);
export const apiPutGameChatSeen = (gamePublicId: string, seenAt: Date) => apiPutChatSeen(`/api/games/${gamePublicId}/chat-seen`, seenAt);
export const apiGetChannelChatSeen = (channelName: string) => apiGetChatSeen(`/api/channels/${channelName}/chat-seen`);
export const apiPutChannelChatSeen = (channelName: string, seenAt: Date) => apiPutChatSeen(`/api/channels/${channelName}/chat-seen`, seenAt);

export const apiGetAiConfigs = async (): Promise<WithRequired<AIConfig, 'player'>[]> => {
    const response = await fetch(`/api/ai-configs`, {
        method: 'GET',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return await response.json();
};

export const apiGetAiAvailability = async (): Promise<AiAvailabilityData> => {
    const response = await fetch(`/api/ai-availability`, {
        method: 'GET',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return await response.json();
};

/**
 * Analyzes of PlayHex games are under /api/games,
 * analyzes of external games are under /api/external-games.
 */
export type AnalyzeApiBase = '/api/games' | '/api/external-games';

export const apiGetGameAnalyze = async (gamePublicId: string, apiBase: AnalyzeApiBase = '/api/games'): Promise<null | GameAnalyze> => {
    const response = await fetch(`${apiBase}/${gamePublicId}/analyze`, {
        method: 'GET',
        headers: {
            'Accept': 'application/json',
        },
    });

    if (response.status === 404) {
        return null;
    }

    if (response.status === 204) {
        return null;
    }

    await checkResponse(response);

    return plainToInstance(GameAnalyze, await response.json());
};

export const apiRequestGameAnalyze = async (gamePublicId: string, apiBase: AnalyzeApiBase = '/api/games'): Promise<GameAnalyze> => {
    const response = await fetch(`${apiBase}/${gamePublicId}/analyze`, {
        method: 'PUT',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return plainToInstance(GameAnalyze, await response.json());
};

/**
 * Request deep analyzes of a range of moves, clamped to game moves.
 *
 * @returns Moves being processed in this range, results will come with socket events.
 */
export const apiRequestGameAnalyzeMovesMcts = async (gamePublicId: string, from: number, to: number, apiBase: AnalyzeApiBase = '/api/games'): Promise<number[]> => {
    const response = await fetch(`${apiBase}/${gamePublicId}/analyze/moves/mcts?from=${from}&to=${to}`, {
        method: 'PUT',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    const { moveIndexes } = await response.json() as { moveIndexes: number[] };

    return moveIndexes;
};

export const apiGetGameRatingUpdates = async (gamePublicId: string, category: RatingCategory = 'overall'): Promise<null | Rating[]> => {
    const response = await fetch(`/api/games/${gamePublicId}/ratings/${category}`, {
        method: 'GET',
        headers: {
            'Accept': 'application/json',
        },
    });

    if (response.status === 404) {
        return null;
    }

    await checkResponse(response);

    return (await response.json() as Rating[])
        .map(rating => plainToInstance(Rating, rating))
    ;
};

export const apiGetPlayerRatingHistory = async (playerPublicId: string, category: RatingCategory = 'overall'): Promise<null | Rating[]> => {
    const response = await fetch(`/api/players/${playerPublicId}/ratings/${category}`, {
        method: 'GET',
        headers: {
            'Accept': 'application/json',
        },
    });

    if (response.status === 404) {
        return null;
    }

    await checkResponse(response);

    return (await response.json() as Rating[])
        .map(rating => plainToInstance(Rating, rating))
    ;
};

export const apiGetPlayerCurrentRatings = async (playerPublicId: string): Promise<null | Rating[]> => {
    const response = await fetch(`/api/players/${playerPublicId}/current-ratings`, {
        method: 'GET',
        headers: {
            'Accept': 'application/json',
        },
    });

    if (response.status === 404) {
        return null;
    }

    await checkResponse(response);

    return (await response.json() as Rating[])
        .map(rating => plainToInstance(Rating, rating))
    ;
};

export const apiGetServerInfo = async (): Promise<{ version: string }> => {
    const response = await fetch('/api/server-info', {
        method: 'GET',
        headers: {
            'Accept': 'application/json',
        },
    });

    return await response.json();
};

export const apiGetContributors = async (): Promise<PlayHexContributors> => {
    const response = await fetch('/api/contributors', {
        method: 'GET',
        headers: {
            'Accept': 'application/json',
        },
    });

    return await response.json();
};

export const apiGetChangelog = async (): Promise<string> => {
    const response = await fetch('/api/changelog', {
        method: 'GET',
        headers: {
            'Accept': 'application/json',
        },
    });

    return await response.json();
};

export const apiGetPlayerActiveGames = async (playerPublicId: string): Promise<Game[]> => {
    const response = await fetch(`/api/players/${playerPublicId}/active-games`, {
        method: 'GET',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return (await response.json() as Game[])
        .map(game => plainToInstance(Game, game))
    ;
};

export const apiGetPlayerStats = async (playerPublicId: string): Promise<null | PlayerStats> => {
    const response = await fetch(`/api/players/${playerPublicId}/stats`, {
        method: 'GET',
        headers: {
            'Accept': 'application/json',
        },
    });

    if (response.status === 404) {
        return null;
    }

    await checkResponse(response);

    return plainToInstance(PlayerStats, await response.json());
};

export const apiGetBeatenBots = async (playerPublicId: string): Promise<null | PlayerBeatenBots> => {
    const response = await fetch(`/api/players/${playerPublicId}/beaten-bots`, {
        method: 'GET',
        headers: {
            'Accept': 'application/json',
        },
    });

    if (response.status === 404) {
        return null;
    }

    await checkResponse(response);

    return plainToInstance(PlayerBeatenBots, await response.json());
};

/**
 * Published yearly retrospectives of logged in player, most recent first, with their share codes.
 */
export const apiGetMyRetrospectives = async (): Promise<PlayerRetrospectiveSummary[]> => {
    const response = await fetch('/api/retrospectives', {
        method: 'GET',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return (await response.json() as { retrospectives: PlayerRetrospectiveSummary[] }).retrospectives;
};

/**
 * Null if not generated yet, or wrong share code.
 * Previous and next years links are only set for the player itself.
 */
export const apiGetPlayerRetrospective = async (playerPublicId: string, year: number, shareCode: string): Promise<null | { retrospective: PlayerRetrospectiveData, previous: null | RetrospectiveLink, next: null | RetrospectiveLink }> => {
    const response = await fetch(`/api/players/${playerPublicId}/retrospectives/${year}/${encodeURIComponent(shareCode)}`, {
        method: 'GET',
        headers: {
            'Accept': 'application/json',
        },
    });

    if (response.status === 404) {
        return null;
    }

    await checkResponse(response);

    return await response.json() as { retrospective: PlayerRetrospectiveData, previous: null | RetrospectiveLink, next: null | RetrospectiveLink };
};

/**
 * Stats of playerPublicId against opponentPublicId, from playerPublicId point of view.
 */
export const apiGetHeadToHeadStats = async (playerPublicId: string, opponentPublicId: string): Promise<null | PlayerHeadToHeadStats> => {
    const response = await fetch(`/api/players/${playerPublicId}/head-to-head/${opponentPublicId}`, {
        method: 'GET',
        headers: {
            'Accept': 'application/json',
        },
    });

    if (response.status === 404) {
        return null;
    }

    await checkResponse(response);

    return plainToInstance(PlayerHeadToHeadStats, await response.json());
};

export const apiGetConditionalMoves = async (gamePublicId: string): Promise<ConditionalMoves> => {
    const response = await fetch(`/api/games/${gamePublicId}/conditional-moves`, {
        method: 'get',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return plainToInstance(ConditionalMoves, await response.json());
};

export const apiPatchConditionalMoves = async (gamePublicId: string, conditionalMoves: ConditionalMovesStruct): Promise<ConditionalMoves> => {
    const response = await fetch(`/api/games/${gamePublicId}/conditional-moves`, {
        method: 'PATCH',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        body: JSON.stringify(instanceToPlain(conditionalMoves)),
    });

    await checkResponse(response);

    return plainToInstance(ConditionalMoves, await response.json());
};

export const apiGetPushSubscriptions = async (): Promise<PlayerPushSubscription[]> => {
    const response = await fetch(`/api/push-subscriptions`, {
        method: 'get',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return (await response.json() as PlayerPushSubscription[])
        .map(subscription => plainToInstance(PlayerPushSubscription, subscription))
    ;
};

export const apiPutPushSubscription = async (pushSubscription: PushSubscription): Promise<PlayerPushSubscription> => {
    const response = await fetch(`/api/push-subscriptions`, {
        method: 'put',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(pushSubscription),
    });

    await checkResponse(response);

    return plainToInstance(PlayerPushSubscription, await response.json());
};

export const apiPostClientErrorReport = async (clientErrorReport: ClientErrorReport): Promise<void> => {
    const response = await fetch(`/api/client-error-reports`, {
        method: 'post',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(clientErrorReport),
    });

    await checkResponse(response);
};

export const apiPostSurveyAnswer = async (text: string): Promise<void> => {
    const response = await fetch(`/api/survey-answers`, {
        method: 'post',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ text }),
    });

    await checkResponse(response);
};

export const apiGetPlayerAiWorkerKeys = async (): Promise<PlayerAiWorkerKey[]> => {
    const response = await fetch(`/api/player-ai-worker-keys`, {
        method: 'get',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return (await response.json() as PlayerAiWorkerKey[])
        .map(key => plainToInstance(PlayerAiWorkerKey, key))
    ;
};

export const apiPostPushTest = async (): Promise<void> => {
    const response = await fetch(`/api/push/test`, {
        method: 'post',
    });

    await checkResponse(response);
};

export const apiGetActiveTournaments = async (activeTournamentsFilters?: ActiveTournamentsFilters): Promise<Tournament[]> => {
    const params = new URLSearchParams();

    if (activeTournamentsFilters?.playerPublicId) {
        params.append('playerPublicId', activeTournamentsFilters.playerPublicId);
    }

    if (activeTournamentsFilters?.featured) {
        params.append('featured', activeTournamentsFilters.featured ? 'true' : 'false');
    }

    const response = await fetch('/api/tournaments/active?' + params.toString());

    await checkResponse(response);

    return (await response.json() as Tournament[])
        .map(subscription => plainToInstance(Tournament, subscription))
    ;
};

export const apiGetEndedTournaments = async (): Promise<TournamentListItemDto[]> => {
    const response = await fetch(`/api/tournaments`);

    await checkResponse(response);

    return await response.json();
};

export const apiGetTournament = async (slug: string): Promise<null | Tournament> => {
    const response = await fetch(`/api/tournaments/${slug}`);

    if (response.status === 404) {
        return null;
    }

    await checkResponse(response);

    return plainToInstance(Tournament, await response.json());
};

export const apiPostTournament = async (tournament: Tournament): Promise<null | Tournament> => {
    const response = await fetch(`/api/tournaments`, {
        method: 'post',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        body: JSON.stringify(instanceToPlain(tournament, { groups: ['tournament:create'] })),
    });

    await checkResponse(response);

    return plainToInstance(Tournament, await response.json());
};

export const apiPatchTournament = async (tournament: Tournament): Promise<null | Tournament> => {
    const response = await fetch(`/api/tournaments/${tournament.publicId}`, {
        method: 'PATCH',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        body: JSON.stringify(instanceToPlain(tournament, { groups: ['tournament:edit'] })),
    });

    await checkResponse(response);

    return plainToInstance(Tournament, await response.json());
};

export const apiPutTournamentSubscription = async (tournamentSlug: string): Promise<TournamentSubscription> => {
    const response = await fetch(`/api/tournaments/${tournamentSlug}/subscriptions`, {
        method: 'put',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return plainToInstance(TournamentSubscription, await response.json());
};

/**
 * Unsubscribe or kick
 */
export const apiDeleteTournamentSubscription = async (tournamentSlug: string, playerPublicId: string): Promise<null | TournamentSubscription> => {
    const response = await fetch(`/api/tournaments/${tournamentSlug}/subscriptions/${playerPublicId}`, {
        method: 'delete',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    const json = await response.json();

    if (json === null) {
        return null;
    }

    return plainToInstance(TournamentSubscription, json);
};

export const apiPostStartTournament = async (tournamentSlug: string): Promise<Tournament> => {
    const response = await fetch(`/api/tournaments/${tournamentSlug}/start`, {
        method: 'post',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return plainToInstance(Tournament, await response.json());
};

export const apiPostIterateTournament = async (tournamentSlug: string): Promise<Tournament> => {
    const response = await fetch(`/api/tournaments/${tournamentSlug}/iterate`, {
        method: 'post',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return plainToInstance(Tournament, await response.json());
};

export const apiGetTournamentBannedPlayers = async (tournamentSlug: string): Promise<TournamentBannedPlayer[]> => {
    const response = await fetch(`/api/tournaments/${tournamentSlug}/banned-players`);

    await checkResponse(response);

    return (await response.json() as TournamentBannedPlayer[])
        .map(tournamentBannedPlayer => plainToInstance(TournamentBannedPlayer, tournamentBannedPlayer))
    ;
};

export const apiPutTournamentBannedPlayer = async (tournamentSlug: string, player: Player): Promise<TournamentBannedPlayer> => {
    const response = await fetch(`/api/tournaments/${tournamentSlug}/banned-players/${player.publicId}`, {
        method: 'put',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return plainToInstance(TournamentBannedPlayer, await response.json());
};

export const apiDeleteTournamentBannedPlayer = async (tournamentSlug: string, player: Player): Promise<void> => {
    const response = await fetch(`/api/tournaments/${tournamentSlug}/banned-players/${player.publicId}`, {
        method: 'delete',
    });

    await checkResponse(response);
};

export const apiPostForfeitTournamentMatchPlayer = async (tournamentSlug: string, gamePublicId: string, player: Player): Promise<void> => {
    const response = await fetch(`/api/tournaments/${tournamentSlug}/games/${gamePublicId}/players/${player.publicId}/forfeit`, {
        method: 'post',
    });

    await checkResponse(response);
};

export const apiPostResetAndRecreateGame = async (tournamentSlug: string, gamePublicId: string): Promise<void> => {
    const response = await fetch(`/api/tournaments/${tournamentSlug}/games/${gamePublicId}/reset-recreate`, {
        method: 'post',
    });

    await checkResponse(response);
};

export const apiCancelTournament = async (tournamentSlug: string): Promise<void> => {
    const response = await fetch(`/api/tournaments/${tournamentSlug}`, {
        method: 'delete',
    });

    await checkResponse(response);
};

export const apiPutTournamentAdmins = async (tournamentSlug: string, players: Player[]): Promise<void> => {
    const response = await fetch(`/api/tournaments/${tournamentSlug}/admins`, {
        method: 'put',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        body: JSON.stringify(players.map(player => ({ publicId: player.publicId }))),
    });

    await checkResponse(response);
};

export const apiGetTournamentSeriesList = async (): Promise<TournamentSeriesListItemDto[]> => {
    const response = await fetch('/api/tournament-series', {
        headers: { 'Accept': 'application/json' },
    });

    await checkResponse(response);

    return (await response.json() as TournamentSeriesListItemDto[])
        .map(dto => plainToInstance(TournamentSeriesListItemDto, dto))
    ;
};

export const apiGetTournamentSeries = async (slug: string): Promise<null | TournamentSeriesDto> => {
    const response = await fetch(`/api/tournament-series/${slug}`, {
        headers: { 'Accept': 'application/json' },
    });

    if (response.status === 404) {
        return null;
    }

    await checkResponse(response);

    return plainToInstance(TournamentSeriesDto, await response.json());
};

export const apiPostTournamentSeries = async (tournamentSeries: TournamentSeries): Promise<TournamentSeries> => {
    const response = await fetch('/api/tournament-series', {
        method: 'post',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        body: JSON.stringify(instanceToPlain(tournamentSeries, { groups: ['tournamentSeries:create'] })),
    });

    await checkResponse(response);

    return plainToInstance(TournamentSeries, await response.json());
};

export const apiPatchTournamentSeries = async (publicId: string, tournamentSeries: TournamentSeries): Promise<TournamentSeries> => {
    const response = await fetch(`/api/tournament-series/${publicId}`, {
        method: 'PATCH',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        body: JSON.stringify(instanceToPlain(tournamentSeries, { groups: ['tournamentSeries:edit'] })),
    });

    await checkResponse(response);

    return plainToInstance(TournamentSeries, await response.json());
};

export const apiPutTournamentSeriesAdmins = async (slug: string, players: Player[]): Promise<void> => {
    const response = await fetch(`/api/tournament-series/${slug}/admins`, {
        method: 'put',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        body: JSON.stringify(players.map(player => ({ publicId: player.publicId }))),
    });

    await checkResponse(response);
};

export const apiPutTournamentSeriesAutoCreate = async (slug: string, tournamentSeries: TournamentSeries): Promise<void> => {
    const response = await fetch(`/api/tournament-series/${slug}/auto-create`, {
        method: 'put',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        body: JSON.stringify(instanceToPlain(tournamentSeries, { groups: ['tournamentSeries:autoCreate'] })),
    });

    await checkResponse(response);
};

export const apiDeleteTournamentSeries = async (slug: string): Promise<void> => {
    const response = await fetch(`/api/tournament-series/${slug}`, {
        method: 'delete',
    });

    await checkResponse(response);
};

export const apiGetPlayerNotifications = async (): Promise<PlayerNotification[]> => {
    const response = await fetch('/api/player-notifications', {
        headers: {
            'Accept': 'application/json',
        },
    });

    if (!response.ok) {
        if (response.status >= 500) {
            throw new Error('Server error from apiGetPlayerNotifications');
        }

        return [];
    }

    return (await response.json() as PlayerNotification[])
        .map(playerNotification => plainToInstance(PlayerNotification, playerNotification))
    ;
};

/**
 * @param before publicId of the last read notification already loaded, to get older ones
 */
export const apiGetPlayerReadNotifications = async (before?: string, limit?: number): Promise<PlayerNotification[]> => {
    const response = await fetch('/api/player-notifications/read?' + qs.stringify({ before, limit }), {
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return (await response.json() as PlayerNotification[])
        .map(playerNotification => plainToInstance(PlayerNotification, playerNotification))
    ;
};

export const apiGetPlayerIsCurrentlyChatRestricted = async (playerPublicId: string): Promise<boolean> => {
    const response = await fetch(`/api/players/${playerPublicId}/has-moderation-actions`);

    if (!response.ok) {
        return false;
    }

    return response.json();
};

/**
 * Players currently flagged as cheater, by publicId. Players not flagged are absent.
 */
export const apiGetPlayersCheatFlags = async (playerPublicIds: string[]): Promise<Record<string, PlayerCheatFlag>> => {
    if (playerPublicIds.length === 0) {
        return {};
    }

    const response = await fetch(`/api/cheat-flags?players=${playerPublicIds.join(',')}`);

    await checkResponse(response);

    const flags = await response.json() as Record<string, { endsAt: string, restricted: boolean }>;

    return Object.fromEntries(Object.entries(flags).map(([publicId, flag]) => [publicId, { ...flag, endsAt: new Date(flag.endsAt) }]));
};

export const apiGetMyPlayerCheats = async (): Promise<OwnPlayerCheat[]> => {
    const response = await fetch('/api/player-cheats');

    await checkResponse(response);

    return (await response.json() as (Omit<OwnPlayerCheat, 'createdAt' | 'endsAt'> & { createdAt: string, endsAt: string })[])
        .map(playerCheat => ({ ...playerCheat, createdAt: new Date(playerCheat.createdAt), endsAt: new Date(playerCheat.endsAt) }))
    ;
};

export const apiGetPlayerModerationActions = async (withPastActions?: boolean): Promise<PlayerModerationAction[]> => {
    const parameters = withPastActions ? '?withPastActions' : '';

    const response = await fetch('/api/player-moderation-actions' + parameters, {
        headers: { 'Accept': 'application/json' },
    });

    if (!response.ok) {
        if (response.status >= 500) {
            throw new Error('Server error from apiGetPlayerModerationActions');
        }

        return [];
    }

    if (response.status === 204) {
        return [];
    }

    return (await response.json() as PlayerModerationAction[])
        .map(action => plainToInstance(PlayerModerationAction, action))
    ;
};

export const apiPatchPlayerModerationActionAcknowledge = async (publicId: string): Promise<void> => {
    const response = await fetch(`/api/player-moderation-actions/${publicId}/acknowledge`, {
        method: 'PATCH',
    });

    await checkResponse(response);
};

export const apiPostPlayerNotificationsAcknowledge = async (gamePublicId?: string): Promise<void> => {
    let url = '/api/player-notifications/acknowledge';

    if (gamePublicId) {
        url += '?gamePublicId=' + gamePublicId;
    }

    const response = await fetch(url, {
        method: 'post',
    });

    await checkResponse(response);
};

export const apiGetChannelMessagesCount = async (channelName: string): Promise<number> => {
    const url = `/api/channels/${channelName}/messages/count`;

    const response = await fetch(url);

    await checkResponse(response);

    return await response.json();
};

export const apiGetChannelMessagesBefore = async (channelName: string, before: Date): Promise<ChannelChatMessage[]> => {
    const url = `/api/channels/${channelName}/messages?before=${encodeURIComponent(before.toISOString())}`;

    const response = await fetch(url);

    await checkResponse(response);

    return (await response.json() as ChannelChatMessage[])
        .map(message => plainToInstance(ChannelChatMessage, message))
    ;
};

export const apiUpdatePlayerCountryFlag = async (publicId: string, countryFlag: string | null): Promise<void> => {
    const response = await fetch(`/api/players/${publicId}/country-flag`, {
        method: 'PATCH',
        headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ countryFlag }),
    });

    await checkResponse(response);
};

export const apiUpdatePlayerPronouns = async (publicId: string, pronouns: Player['pronouns']): Promise<void> => {
    const response = await fetch(`/api/players/${publicId}/pronouns`, {
        method: 'PATCH',
        headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ pronouns }),
    });

    await checkResponse(response);
};

export const apiUpdateDonorSettings = async (publicId: string, settings: Pick<Player, 'playerTheme' | 'showDonorSince'>): Promise<Pick<Player, 'playerTheme' | 'showDonorSince'>> => {
    const response = await fetch(`/api/players/${publicId}/donor-settings`, {
        method: 'PATCH',
        headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(settings),
    });

    await checkResponse(response);

    return await response.json() as Pick<Player, 'playerTheme' | 'showDonorSince'>;
};

export const apiGetHexplorerStudies = async (params: SearchHexplorerStudiesParameters = {}): Promise<{ results: HexplorerStudy[], count: null | number }> => {
    const response = await fetch(`/api/hexplorer/studies?${qs.stringify(params)}`);

    await checkResponse(response);

    return {
        results: (await response.json() as object[]).map(study => plainToInstance(HexplorerStudy, study)),
        count: parse(response.headers.get('Content-Range') ?? '')?.size ?? null,
    };
};

/**
 * @returns Null if this study does not exist
 */
export const apiGetHexplorerStudy = async (publicId: string): Promise<null | HexplorerStudy> => {
    const response = await fetch(`/api/hexplorer/studies/${publicId}`);

    if (response.status === 404) {
        return null;
    }

    await checkResponse(response);

    return plainToInstance(HexplorerStudy, await response.json());
};

export const apiPostHexplorerStudy = async (input: HexplorerStudyInput): Promise<HexplorerStudy> => {
    const response = await fetch('/api/hexplorer/studies', {
        method: 'post',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        body: JSON.stringify(input),
    });

    await checkResponse(response);

    return plainToInstance(HexplorerStudy, await response.json());
};

export const apiPutHexplorerStudy = async (publicId: string, input: HexplorerStudyInput): Promise<HexplorerStudy> => {
    const response = await fetch(`/api/hexplorer/studies/${publicId}`, {
        method: 'PUT',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        body: JSON.stringify(input),
    });

    await checkResponse(response);

    return plainToInstance(HexplorerStudy, await response.json());
};

export const apiDeleteHexplorerStudy = async (publicId: string): Promise<void> => {
    const response = await fetch(`/api/hexplorer/studies/${publicId}`, { method: 'DELETE' });

    await checkResponse(response);
};

export const apiGetPuzzle = async (publicId: string): Promise<null | Puzzle> => {
    const response = await fetch(`/api/puzzles/${publicId}`);

    if (response.status === 404) {
        return null;
    }

    await checkResponse(response);

    return plainToInstance(Puzzle, await response.json());
};

/**
 * @throws {AnalysisEngineUnavailableError} If no worker is online for this engine.
 */
export const apiPostHexplorerAnalyzePosition = async (input: AnalysisInput): Promise<AnalysisOutput> => {
    const response = await fetch('/api/hexplorer/analyze-position', {
        method: 'post',
        headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(input),
    });

    if (response.status === 503) {
        throw new AnalysisEngineUnavailableError(`No worker online for engine "${input.engine}"`);
    }

    await checkResponse(response);

    return await response.json();
};

export const apiUploadPlayerAvatar = async (publicId: string, blob: Blob, mimeType: string): Promise<{ avatarPath: string, avatarThumbnailPath: string }> => {
    const ext = mimeType.split('/')[1] ?? 'jpg';
    const formData = new FormData();
    formData.append('avatar', blob, `avatar.${ext}`);

    const response = await fetch(`/api/players/${publicId}/avatar`, {
        method: 'put',
        headers: {
            'Accept': 'application/json',
        },
        body: formData,
    });

    await checkResponse(response);

    return await response.json();
};

export const apiGetLadder = async (slug: string): Promise<null | LadderDto> => {
    const response = await fetch(`/api/ladders/${slug}`);

    if (response.status === 404) {
        return null;
    }

    await checkResponse(response);

    return plainToInstance(LadderDto, await response.json());
};

export const apiGetLadderMe = async (slug: string): Promise<LadderMeDto> => {
    const response = await fetch(`/api/ladders/${slug}/me`);

    await checkResponse(response);

    return plainToInstance(LadderMeDto, await response.json());
};

export const apiGetLadderPlayerStatus = async (slug: string, playerPublicId: string): Promise<LadderPlayerStatusDto> => {
    const response = await fetch(`/api/ladders/${slug}/players/${playerPublicId}`);

    await checkResponse(response);

    return plainToInstance(LadderPlayerStatusDto, await response.json());
};

export const apiPatchLadderMe = async (slug: string, incomingSlots: number): Promise<LadderPlayer> => {
    const response = await fetch(`/api/ladders/${slug}/me`, {
        method: 'PATCH',
        headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ incomingSlots }),
    });

    await checkResponse(response);

    return plainToInstance(LadderPlayer, await response.json());
};

/**
 * @param playerPublicId Only events concerning this player
 */
export const apiGetLadderHistory = async (slug: string, page = 0, playerPublicId: null | string = null): Promise<LadderEvent[]> => {
    const params = new URLSearchParams({ page: String(page) });

    if (playerPublicId !== null) {
        params.set('player', playerPublicId);
    }

    const response = await fetch(`/api/ladders/${slug}/history?${params}`);

    await checkResponse(response);

    return (await response.json() as object[]).map(event => plainToInstance(LadderEvent, event));
};

export const apiGetLadderEndedChallenges = async (slug: string, page = 0): Promise<LadderChallenge[]> => {
    const response = await fetch(`/api/ladders/${slug}/ended-challenges?page=${page}`);

    await checkResponse(response);

    return (await response.json() as object[]).map(challenge => plainToInstance(LadderChallenge, challenge));
};

export const apiGetLadderHallOfFame = async (slug: string): Promise<LadderHallOfFameDto> => {
    const response = await fetch(`/api/ladders/${slug}/hall-of-fame`);

    await checkResponse(response);

    return plainToInstance(LadderHallOfFameDto, await response.json());
};

export const apiPostLadderJoin = async (slug: string): Promise<LadderPlayer> => {
    const response = await fetch(`/api/ladders/${slug}/join`, {
        method: 'POST',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return plainToInstance(LadderPlayer, await response.json());
};

export const apiPostLadderLeave = async (slug: string): Promise<void> => {
    const response = await fetch(`/api/ladders/${slug}/leave`, {
        method: 'POST',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);
};

export const apiPostLadderChallenge = async (
    slug: string,
    defenderPublicId: string,
    boardsize: number,
    liveTimeControlType: null | TimeControlType,
): Promise<LadderChallenge> => {
    const response = await fetch(`/api/ladders/${slug}/challenges`, {
        method: 'POST',
        headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            defenderPublicId,
            boardsize,
            liveTimeControlType,
        }),
    });

    await checkResponse(response);

    return plainToInstance(LadderChallenge, await response.json());
};

export const apiPostLadderAnswerLive = async (challengePublicId: string, accept: boolean): Promise<LadderChallenge> => {
    const response = await fetch(`/api/ladder-challenges/${challengePublicId}/${accept ? 'accept-live' : 'decline-live'}`, {
        method: 'POST',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return plainToInstance(LadderChallenge, await response.json());
};

export const apiGetPuzzles = async (): Promise<Puzzle[]> => {
    const response = await fetch('/api/puzzles');

    await checkResponse(response);

    return (await response.json() as object[]).map(puzzle => plainToInstance(Puzzle, puzzle));
};

/**
 * Published and unpublished puzzles of current player.
 */
export const apiGetMyPuzzles = async (): Promise<Puzzle[]> => {
    const response = await fetch('/api/puzzles/mine');

    await checkResponse(response);

    return (await response.json() as object[]).map(puzzle => plainToInstance(Puzzle, puzzle));
};

export const apiPostPuzzle = async (input: PuzzleInput): Promise<Puzzle> => {
    const response = await fetch('/api/puzzles', {
        method: 'post',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        body: JSON.stringify(input),
    });

    await checkResponse(response);

    return plainToInstance(Puzzle, await response.json());
};

/**
 * Starts katahex check of puzzle, or returns its current state.
 * Send same input again to poll until check is done.
 */
export const apiPuzzleCheck = async (input: PuzzleCheckInput): Promise<PuzzleCheckState> => {
    const response = await fetch('/api/puzzles/katahex-check', {
        method: 'post',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        body: JSON.stringify(input),
    });

    await checkResponse(response);

    return await response.json();
};

/**
 * Starts generating puzzle tree with Mohex solver, or returns its current state.
 * Send same input again to poll until generation is done.
 *
 * @throws {AnalysisEngineUnavailableError} If no worker can solve positions
 */
export const apiPuzzleGenerateTree = async (input: PuzzleGenerateInput): Promise<PuzzleGenerateState> => {
    const response = await fetch('/api/puzzles/generate-tree', {
        method: 'post',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        body: JSON.stringify(input),
    });

    if (response.status === 503) {
        throw new AnalysisEngineUnavailableError('No worker online for mohex solver');
    }

    await checkResponse(response);

    return await response.json();
};

/**
 * @throws {AnalysisEngineUnavailableError} If no worker can solve positions
 */
export const apiPuzzleSolvePosition = async (input: PuzzleSolvePositionInput): Promise<PuzzleSolvePositionOutput> => {
    const response = await fetch('/api/puzzles/solve-position', {
        method: 'post',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        body: JSON.stringify(input),
    });

    if (response.status === 503) {
        throw new AnalysisEngineUnavailableError('No worker online for mohex solver');
    }

    await checkResponse(response);

    return await response.json();
};

export const apiPutPuzzle = async (publicId: string, input: PuzzleInput): Promise<Puzzle> => {
    const response = await fetch(`/api/puzzles/${publicId}`, {
        method: 'PUT',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        body: JSON.stringify(input),
    });

    await checkResponse(response);

    return plainToInstance(Puzzle, await response.json());
};

export const apiPublishPuzzle = async (publicId: string): Promise<Puzzle> => {
    const response = await fetch(`/api/puzzles/${publicId}/publish`, {
        method: 'post',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return plainToInstance(Puzzle, await response.json());
};

export const apiDeletePuzzle = async (publicId: string): Promise<void> => {
    const response = await fetch(`/api/puzzles/${publicId}`, {
        method: 'delete',
    });

    await checkResponse(response);
};

/**
 * Logs a player move not covered by puzzle tree, see PuzzleMonitorUncoveredLine.
 *
 * @param moves Moves played from initial position, last one is the uncovered move
 */
export const apiPostPuzzleMonitorUncoveredLine = async (publicId: string, moves: Move[]): Promise<void> => {
    const response = await fetch(`/api/puzzles/${publicId}/monitor/uncovered-lines`, {
        method: 'post',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ moves }),
    });

    await checkResponse(response);
};

export const apiGetPuzzleMonitorUncoveredLines = async (publicId: string): Promise<PuzzleMonitorUncoveredLineCount[]> => {
    const response = await fetch(`/api/puzzles/${publicId}/monitor/uncovered-lines`);

    await checkResponse(response);

    return await response.json() as PuzzleMonitorUncoveredLineCount[];
};

/**
 * Marks an uncovered line as false positive, or not anymore.
 */
export const apiSetPuzzleMonitorUncoveredLineIgnored = async (publicId: string, moves: Move[], ignored: boolean): Promise<void> => {
    const response = await fetch(`/api/puzzles/${publicId}/monitor/uncovered-lines/${ignored ? 'ignore' : 'unignore'}`, {
        method: 'post',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ moves }),
    });

    await checkResponse(response);
};

/**
 * Next puzzle to play after this one, or null if this is the last one.
 * Only publicId and title are set.
 */
export const apiGetNextPuzzle = async (publicId: string): Promise<null | Puzzle> => {
    const response = await fetch(`/api/puzzles/${publicId}/next`);

    await checkResponse(response);

    if (response.status === 204) {
        return null;
    }

    return plainToInstance(Puzzle, await response.json());
};

const fetchPuzzleCollections = async (url: string): Promise<PuzzleCollection[]> => {
    const response = await fetch(url);

    await checkResponse(response);

    return (await response.json() as object[]).map(collection => plainToInstance(PuzzleCollection, collection));
};

/**
 * Collections having at least one published puzzle.
 */
export const apiGetPuzzleCollections = (): Promise<PuzzleCollection[]> => fetchPuzzleCollections('/api/puzzle-collections');

/**
 * All collections of current player, even empty ones.
 */
export const apiGetMyPuzzleCollections = (): Promise<PuzzleCollection[]> => fetchPuzzleCollections('/api/puzzle-collections/mine');

/**
 * Collection and its puzzles in order, drafts included for collection author.
 */
export const apiGetPuzzleCollection = async (publicId: string): Promise<null | { collection: PuzzleCollection, puzzles: Puzzle[] }> => {
    const response = await fetch(`/api/puzzle-collections/${publicId}`);

    if (response.status === 404) {
        return null;
    }

    await checkResponse(response);

    const { collection, puzzles } = await response.json() as { collection: object, puzzles: object[] };

    return {
        collection: plainToInstance(PuzzleCollection, collection),
        puzzles: puzzles.map(puzzle => plainToInstance(Puzzle, puzzle)),
    };
};

export const apiPostPuzzleCollection = async (input: PuzzleCollectionInput): Promise<PuzzleCollection> => {
    const response = await fetch('/api/puzzle-collections', {
        method: 'post',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        body: JSON.stringify(input),
    });

    await checkResponse(response);

    return plainToInstance(PuzzleCollection, await response.json());
};

export const apiPutPuzzleCollection = async (publicId: string, input: PuzzleCollectionInput): Promise<PuzzleCollection> => {
    const response = await fetch(`/api/puzzle-collections/${publicId}`, {
        method: 'PUT',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        body: JSON.stringify(input),
    });

    await checkResponse(response);

    return plainToInstance(PuzzleCollection, await response.json());
};

/**
 * Sets puzzles of collection, in this order. Used to add, remove and reorder puzzles.
 */
export const apiPutPuzzleCollectionPuzzles = async (publicId: string, puzzlePublicIds: string[]): Promise<void> => {
    const response = await fetch(`/api/puzzle-collections/${publicId}/puzzles`, {
        method: 'PUT',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ puzzlePublicIds }),
    });

    await checkResponse(response);
};

export const apiDeletePuzzleCollection = async (publicId: string): Promise<void> => {
    const response = await fetch(`/api/puzzle-collections/${publicId}`, {
        method: 'delete',
    });

    await checkResponse(response);
};

/**
 * Accepted videos, most recently added first.
 */
export const apiGetVideos = async (): Promise<Video[]> => {
    const response = await fetch('/api/videos');

    await checkResponse(response);

    return (await response.json() as object[]).map(video => plainToInstance(Video, video));
};

/**
 * Get video infos from a link (youtube, vimeo, or any page) to prefill video submission form.
 */
export const apiGetVideoMetadata = async (url: string): Promise<VideoMetadata> => {
    const response = await fetch('/api/videos/metadata', {
        method: 'post',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        body: JSON.stringify({ url }),
    });

    await checkResponse(response);

    return await response.json();
};

/**
 * Submit a video, listed immediately.
 * Thumbnail is either an uploaded file, or an url the server will download.
 */
export const apiPostVideo = async (input: VideoInput, thumbnail: { file: File } | { url: string }): Promise<Video> => {
    const formData = new FormData();

    formData.append('url', input.url);
    formData.append('title', input.title);
    formData.append('authorName', input.authorName);
    formData.append('durationSeconds', String(input.durationSeconds));
    formData.append('publishedAt', input.publishedAt ?? '');
    formData.append('keywords', input.keywords);
    formData.append('secondaryUrls', JSON.stringify(input.secondaryUrls));

    if ('file' in thumbnail) {
        formData.append('thumbnail', thumbnail.file);
    } else {
        formData.append('thumbnailUrl', thumbnail.url);
    }

    const response = await fetch('/api/videos', {
        method: 'post',
        headers: {
            'Accept': 'application/json',
        },
        body: formData,
    });

    await checkResponse(response);

    return plainToInstance(Video, await response.json());
};

export const apiGetOAuthInteraction = async (uid: string): Promise<OAuthInteractionDetails> => {
    const response = await fetch(`/oauth/interaction/${encodeURIComponent(uid)}/details`, {
        method: 'get',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return await response.json();
};

/**
 * @returns Url to redirect player to, to continue OAuth flow
 */
export const apiPostOAuthInteraction = async (uid: string, action: 'confirm' | 'abort'): Promise<string> => {
    const response = await fetch(`/oauth/interaction/${encodeURIComponent(uid)}/${action}`, {
        method: 'post',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return (await response.json() as { redirectTo: string }).redirectTo;
};

export const apiGetOAuthConnectedApplications = async (): Promise<OAuthConnectedApplication[]> => {
    const response = await fetch('/api/oauth/connected-applications', {
        method: 'get',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return (await response.json() as OAuthConnectedApplication[])
        .map(application => ({ ...application, authorizedAt: new Date(application.authorizedAt) }))
    ;
};

export const apiRevokeOAuthConnectedApplication = async (clientId: string): Promise<void> => {
    const response = await fetch(`/api/oauth/connected-applications/${encodeURIComponent(clientId)}`, {
        method: 'delete',
    });

    await checkResponse(response);
};

/**
 * Percent chances for a live lobby game to be joined, for each UTC hour of day:
 * within first minute, and within next 10 minutes when still not joined after first minute.
 * Response is cached 7 days by browser (Cache-Control).
 */
export type LobbyJoinChances = {
    firstMinute: null | number;
    nextTenMinutes: null | number;
};

export const apiGetLobbyJoinChances = async (): Promise<{ joinChancesByUtcHour: LobbyJoinChances[] }> => {
    const response = await fetch('/api/lobby-join-chances', {
        method: 'get',
        headers: {
            'Accept': 'application/json',
        },
    });

    await checkResponse(response);

    return await response.json() as { joinChancesByUtcHour: LobbyJoinChances[] };
};

export const apiGetMirroredKatahexModels = async (): Promise<string[]> => {
    const response = await fetch('/api/katahex-models/mirrored', {
        method: 'GET',
        headers: {
            'Accept': 'application/json',
        },
    });

    return await response.json();
};

/**
 * @returns Relative url to redirect to, or null if short link does not exist.
 */
export const apiGetShortLinkTarget = async (slug: string): Promise<null | string> => {
    const response = await fetch(`/api/short-links/${encodeURIComponent(slug)}`);

    if (response.status === 404) {
        return null;
    }

    await checkResponse(response);

    return (await response.json() as { target: string }).target;
};
