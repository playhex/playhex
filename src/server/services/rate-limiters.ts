import { RateLimiterMemory, RateLimiterRes } from 'rate-limiter-flexible';
import { type RateLimitReachedErrorPayload } from '../../shared/app/rate-limiters.js';
import { PUZZLE_MAX_NODES } from '../../shared/app/puzzles/puzzleTree.js';

/**
 * Limit chat message posted by player.
 * From http api or websocket message.
 */
const chatMessageLimiter = new RateLimiterMemory({
    keyPrefix: 'rate_limiter.chat_message',
    points: 5,
    duration: 12,
});

/**
 * Channel slow mode limiters, one per "messages per minute" value.
 * Keyed by channel and player.
 */
const channelSlowModeLimiters = new Map<number, RateLimiterMemory>();

const getChannelSlowModeLimiter = (messagesPerMinute: number): RateLimiterMemory => {
    let limiter = channelSlowModeLimiters.get(messagesPerMinute);

    if (!limiter) {
        limiter = new RateLimiterMemory({
            keyPrefix: 'rate_limiter.channel_slow_mode',
            points: messagesPerMinute,
            duration: 60,
        });

        channelSlowModeLimiters.set(messagesPerMinute, limiter);
    }

    return limiter;
};

/**
 * Limit a same ip creating many account.
 * Should not prevent a classroom (same ip) all creating accounts.
 */
const accountCreationLimiter = new RateLimiterMemory({
    keyPrefix: 'rate_limiter.account_creation',
    points: 30,
    duration: 900,
});

/**
 * Limit brute-force by ip.
 */
const failedLoginLimiter = new RateLimiterMemory({
    keyPrefix: 'rate_limiter.failed_login',
    points: 10,
    duration: 300,
});

/**
 * Limit games creation to prevent lobby spam.
 */
const createGameLimiter = new RateLimiterMemory({
    keyPrefix: 'rate_limiter.create_game',
    points: 10,
    duration: 120,
});

/**
 * Limit total challenges (nominative games) a player can send.
 */
const challengePlayerLimiter = new RateLimiterMemory({
    keyPrefix: 'rate_limiter.challenge_player',
    points: 8,
    duration: 300,
});

/**
 * Prevent a player from repeatedly challenging the same target (harassment).
 */
const challengeSameTargetLimiter = new RateLimiterMemory({
    keyPrefix: 'rate_limiter.challenge_same_target',
    points: 2,
    duration: 180,
});

/**
 * Prevent a player from repeatedly pinging the same player ("@Nickname") in chat.
 * When reached, message is still posted, but without ping notification.
 */
const pingSameTargetLimiter = new RateLimiterMemory({
    keyPrefix: 'rate_limiter.ping_same_target',
    points: 2,
    duration: 60,
});

/**
 * Limit brute-force of admin/moderator api key by ip.
 */
const failedApiKeyLimiter = new RateLimiterMemory({
    keyPrefix: 'rate_limiter.failed_api_key',
    points: 10,
    duration: 300,
});

/**
 * Limit hexplorer position analysis, which triggers an expensive AI backend call
 * on cache miss. Prevents a single player from overloading the analyzer.
 */
const analyzePositionLimiter = new RateLimiterMemory({
    keyPrefix: 'rate_limiter.analyze_position',
    points: 180,
    duration: 60,
});

/**
 * Same as analyzePositionLimiter, for hexplorer analysis with tree search, way more expensive.
 * Consumed in addition to analyzePositionLimiter, only when not cached.
 */
const analyzePositionMctsLimiter = new RateLimiterMemory({
    keyPrefix: 'rate_limiter.analyze_position_mcts',
    points: 30,
    duration: 60,
});

/**
 * Limit Hexplorer live sessions and matches creation, by player.
 */
const hexplorerLiveCreateLimiter = new RateLimiterMemory({
    keyPrefix: 'rate_limiter.hexplorer_live_create',
    points: 20,
    duration: 600,
});

/**
 * Limit invitations to edit a Hexplorer live analysis, by host.
 * Same player can be invited again, invitation toast may have been lost.
 */
const hexplorerLiveInviteLimiter = new RateLimiterMemory({
    keyPrefix: 'rate_limiter.hexplorer_live_invite',
    points: 5,
    duration: 120,
});

/**
 * Limit javascript errors reported from player devices, by ip.
 */
const clientErrorReportLimiter = new RateLimiterMemory({
    keyPrefix: 'rate_limiter.client_error_report',
    points: 20,
    duration: 600,
});

/**
 * Limit lobby survey answers, by ip.
 */
const surveyAnswerLimiter = new RateLimiterMemory({
    keyPrefix: 'rate_limiter.survey_answer',
    points: 5,
    duration: 600,
});

/**
 * Limit puzzle katahex checks started by a player.
 * Only new checks count, polling a running check or a cached one does not.
 */
const puzzleCheckLimiter = new RateLimiterMemory({
    keyPrefix: 'rate_limiter.puzzle_katahex_check',
    points: 20,
    duration: 600,
});

/**
 * Limit puzzle editor positions solved by a player, only when not cached.
 */
const puzzleSolvePositionLimiter = new RateLimiterMemory({
    keyPrefix: 'rate_limiter.puzzle_solve_position',
    points: 30,
    duration: 600,
});

/**
 * Limit uncovered moves logged by a player while playing puzzles.
 */
const puzzleMonitorLimiter = new RateLimiterMemory({
    keyPrefix: 'rate_limiter.puzzle_monitor',
    points: 30,
    duration: 60,
});

/**
 * Limit puzzle trees generations started by a player.
 * Only new generations count, polling a running one does not.
 */
const puzzleGenerateLimiter = new RateLimiterMemory({
    keyPrefix: 'rate_limiter.puzzle_generate',
    points: 60,
    duration: 600,
});

/**
 * Limit game analyze moves deep analyzes (tree search), by player.
 * One point by move, enough to deeply analyze a whole game at once.
 */
const analyzeMoveMctsLimiter = new RateLimiterMemory({
    keyPrefix: 'rate_limiter.analyze_move_mcts',
    points: 200,
    duration: 600,
});

/**
 * Limit jobs an AI worker key can take, to prevent a key taking jobs in loop without processing them.
 * Generous: fast jobs (raw neural network move) can take less than a second,
 * and puzzle tree generation solves one position by node.
 */
const aiWorkerNextJobLimiter = new RateLimiterMemory({
    keyPrefix: 'rate_limiter.ai_worker_next_job',
    points: 2 * PUZZLE_MAX_NODES, // generate twice a puzzle tree of max size in a minute
    duration: 60,
});

/**
 * Linking a Little Golem account searches the player on Little Golem.
 */
const linkExternalAccountLimiter = new RateLimiterMemory({
    keyPrefix: 'rate_limiter.link_external_account',
    points: 10,
    duration: 600,
});

/**
 * Import of all games of a player crawls an external site for a long time.
 */
const importExternalGamesLimiter = new RateLimiterMemory({
    keyPrefix: 'rate_limiter.import_external_games',
    points: 3,
    duration: 3600,
});

/**
 * Import of a single game from any source (link, SGF...), by an application (e.g Discord bot).
 * By application, so a high limit: application limits its own users.
 */
const importExternalGameLimiter = new RateLimiterMemory({
    keyPrefix: 'rate_limiter.import_external_game',
    points: 60,
    duration: 60,
});

/**
 * Limit new hexplorer studies by player, forks included. Deleting a study gives back a point.
 */
const createHexplorerStudyLimiter = new RateLimiterMemory({
    keyPrefix: 'rate_limiter.create_hexplorer_study',
    points: 5,
    duration: 3600,
});

/**
 * Error thrown from rate limiter
 */
export class RateLimiterError extends Error {}

/**
 * Error thrown from rate limiter when action has been rate limited
 */
export class RateLimitReachedError extends RateLimiterError
{
    constructor(
        readonly rateLimiterName: string,
        readonly nextActionAvailableInMs: number,
    ) {
        super('This action has been blocked by rate limiter');
    }
}

/**
 * Error thrown from rate limiter for an unexpected error (storage not available, misconfiguration...)
 */
export class RateLimiterServerError extends RateLimiterError {}

/**
 * Transforms a catched rate limiter error to a payload to send to client
 */
export const errorToRateLimitReachedErrorPayload = (error: RateLimitReachedError): RateLimitReachedErrorPayload => {
    return {
        type: 'rate_limit_reached',
        rateLimiterName: error.rateLimiterName,
        nextActionAvailableInMs: error.nextActionAvailableInMs,
    };
};

/**
 * Decorator for consume, transforms error to a RateLimiterError
 */
const consume = async (limiter: RateLimiterMemory, key: string, pointsToConsume = 1) => {
    try {
        await limiter.consume(key, pointsToConsume);
    } catch (e) {
        if (e instanceof RateLimiterRes) {
            throw new RateLimitReachedError(limiter.keyPrefix, e.msBeforeNext);
        }

        if (e instanceof Error) {
            throw new RateLimiterServerError(e.message);
        }

        throw new RateLimiterServerError(String(e));
    }
};

export const rateLimiterConsumeHexplorerLiveCreate = async (playerPublicId: string) => {
    await consume(hexplorerLiveCreateLimiter, playerPublicId);
};

export const rateLimiterConsumeHexplorerLiveInvite = async (playerPublicId: string) => {
    await consume(hexplorerLiveInviteLimiter, playerPublicId);
};

export const rateLimiterConsumeChatMessage = async (playerPublicId: string) => {
    await consume(chatMessageLimiter, playerPublicId);
};

export const rateLimiterConsumeChannelSlowMode = async (channelName: string, messagesPerMinute: number, playerPublicId: string) => {
    await consume(getChannelSlowModeLimiter(messagesPerMinute), `${channelName}:${playerPublicId}`);
};

export const rateLimiterConsumeAccountCreation = async (ip: string | undefined) => {
    if (ip) {
        await consume(accountCreationLimiter, ip);
    }
};

export const rateLimiterConsumeFailedLogin = async (ip: string | undefined) => {
    if (ip) {
        await consume(failedLoginLimiter, ip);
    }
};

export const rateLimiterConsumeCreateGame = async (playerPublicId: string) => {
    await consume(createGameLimiter, playerPublicId);
};

export const rateLimiterConsumeChallengePlayer = async (playerPublicId: string) => {
    await consume(challengePlayerLimiter, playerPublicId);
};

export const rateLimiterConsumeChallengeSameTarget = async (playerPublicId: string, targetPublicId: string) => {
    await consume(challengeSameTargetLimiter, `${playerPublicId}:${targetPublicId}`);
};

export const rateLimiterConsumePingSameTarget = async (playerPublicId: string, targetPublicId: string) => {
    await consume(pingSameTargetLimiter, `${playerPublicId}:${targetPublicId}`);
};

export const rateLimiterConsumeFailedApiKey = async (ip: string | undefined) => {
    if (ip) {
        await consume(failedApiKeyLimiter, ip);
    }
};

export const rateLimiterConsumeAnalyzePosition = async (ip: string | undefined) => {
    if (ip) {
        await consume(analyzePositionLimiter, ip);
    }
};

export const rateLimiterConsumeAnalyzePositionMcts = async (ip: string | undefined) => {
    if (ip) {
        await consume(analyzePositionMctsLimiter, ip);
    }
};

export const rateLimiterConsumeAnalyzeMoveMcts = async (playerPublicId: string, movesCount = 1) => {
    await consume(analyzeMoveMctsLimiter, playerPublicId, movesCount);
};

export const rateLimiterConsumeClientErrorReport = async (ip: string | undefined) => {
    if (ip) {
        await consume(clientErrorReportLimiter, ip);
    }
};

export const rateLimiterConsumeSurveyAnswer = async (ip: string | undefined) => {
    if (ip) {
        await consume(surveyAnswerLimiter, ip);
    }
};

export const rateLimiterConsumePuzzleCheck = async (playerPublicId: string) => {
    await consume(puzzleCheckLimiter, playerPublicId);
};

export const rateLimiterConsumePuzzleSolvePosition = async (playerPublicId: string) => {
    await consume(puzzleSolvePositionLimiter, playerPublicId);
};

export const rateLimiterConsumePuzzleMonitor = async (playerPublicId: string) => {
    await consume(puzzleMonitorLimiter, playerPublicId);
};

export const rateLimiterConsumePuzzleGenerate = async (playerPublicId: string) => {
    await consume(puzzleGenerateLimiter, playerPublicId);
};

export const rateLimiterConsumeAiWorkerNextJob = async (aiWorkerKeyId: number) => {
    await consume(aiWorkerNextJobLimiter, String(aiWorkerKeyId));
};

export const rateLimiterConsumeLinkExternalAccount = async (playerPublicId: string) => {
    await consume(linkExternalAccountLimiter, playerPublicId);
};

export const rateLimiterConsumeImportExternalGames = async (playerPublicId: string) => {
    await consume(importExternalGamesLimiter, playerPublicId);
};

export const rateLimiterConsumeCreateHexplorerStudy = async (playerPublicId: string) => {
    try {
        await consume(createHexplorerStudyLimiter, playerPublicId);
    } catch (e) {
        // Refused attempts are also counted, then deleting a study would not unblock player
        if (e instanceof RateLimitReachedError) {
            await createHexplorerStudyLimiter.reward(playerPublicId);
        }

        throw e;
    }
};

export const rateLimiterRewardCreateHexplorerStudy = async (playerPublicId: string) => {
    await createHexplorerStudyLimiter.reward(playerPublicId);
};

export const rateLimiterConsumeImportExternalGame = async (oauthClientId: string) => {
    await consume(importExternalGameLimiter, oauthClientId);
};
