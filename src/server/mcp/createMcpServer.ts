import { Container } from 'typedi';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { RateLimiterMemory, RateLimiterRes } from 'rate-limiter-flexible';
import { z } from 'zod';
import type { Player } from '../../shared/app/models/index.js';
import type SearchGamesParameters from '../../shared/app/SearchGamesParameters.js';
import { gameTypes, MAX_SEARCH_GAMES_PAGE, searchableOutcomes } from '../../shared/app/SearchGamesParameters.js';
import { MAX_BOARDSIZE, MIN_BOARDSIZE } from '../../shared/app/boardsizeLimits.js';
import PlayerRepository from '../repositories/PlayerRepository.js';
import GameRepository from '../repositories/GameRepository.js';
import { formatGame, formatGameDetails, formatPlayer } from './mcpGameFormat.js';
import logger from '../services/logger.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Each tool call is a database search.
 */
const toolCallLimiter = new RateLimiterMemory({
    keyPrefix: 'rate_limiter.mcp_tool_call',
    points: 60,
    duration: 60,
});

/**
 * Thrown by tools to return a message to the agent, e.g player not found.
 */
class ToolError extends Error {}

const json = (data: unknown): CallToolResult => ({
    content: [{ type: 'text', text: JSON.stringify(data) }],
});

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;

/**
 * Pseudo, slug or "@slug" as typed by the agent, to slug-like text.
 */
const normalizeReference = (reference: string): string => reference.trim().replace(/^@/, '');

/**
 * MCP server exposing PlayHex games archives to an agent, on behalf of a player.
 * Read only. Created for each request (stateless).
 */
export const createMcpServer = (me: Player): McpServer => {
    const playerRepository = Container.get(PlayerRepository);
    const gameRepository = Container.get(GameRepository);

    const server = new McpServer({
        name: 'playhex',
        title: 'PlayHex',
        version: '1.0.0',
    }, {
        instructions: 'Search Hex games played on PlayHex, on behalf of the connected player. '
            + 'Players are identified by pseudo, slug, public id, or "me" for the connected player. '
            + 'Only ended or canceled games can be found, not games in progress. '
            + 'Each game has a url to open it on PlayHex.',
    });

    /**
     * Runs a tool with rate limit and errors returned to the agent.
     */
    const tool = <Args>(handler: (args: Args) => Promise<unknown>) => async (args: Args): Promise<CallToolResult> => {
        try {
            await toolCallLimiter.consume(me.publicId);

            return json(await handler(args));
        } catch (e) {
            if (e instanceof ToolError) {
                return { isError: true, content: [{ type: 'text', text: e.message }] };
            }

            if (e instanceof RateLimiterRes) {
                return { isError: true, content: [{ type: 'text', text: `Rate limit reached, retry in ${Math.ceil(e.msBeforeNext / 1000)} seconds` }] };
            }

            logger.error('MCP tool error', { errorMessage: (e as Error)?.message, stack: (e as Error)?.stack });

            return { isError: true, content: [{ type: 'text', text: 'Internal error' }] };
        }
    };

    /**
     * "me", public id, slug, former slug, or pseudo.
     */
    const resolvePlayer = async (reference: string): Promise<Player> => {
        reference = normalizeReference(reference);

        if (reference.toLowerCase() === 'me') {
            return me;
        }

        if (UUID_REGEX.test(reference)) {
            const player = await playerRepository.getPlayer(reference);

            if (player === null) {
                throw new ToolError(`No player with public id "${reference}"`);
            }

            return player;
        }

        const player = await playerRepository.getPlayerBySlug(reference)
            ?? await playerRepository.getPlayerByOldSlug(reference)
        ;

        if (player !== null) {
            return player;
        }

        const candidates = await playerRepository.searchPlayers({ slugLike: reference, isGuest: false, limit: 5 });

        if (candidates.length === 1) {
            return candidates[0];
        }

        if (candidates.length === 0) {
            throw new ToolError(`No player found for "${reference}"`);
        }

        throw new ToolError(`Several players match "${reference}", use one of these slugs: ${candidates.map(p => p.slug).join(', ')}`);
    };

    server.registerTool('whoami', {
        title: 'Connected player',
        description: 'Player on whose behalf this agent is connected.',
        annotations: READ_ONLY,
    }, tool(() => Promise.resolve(formatPlayer(me))));

    server.registerTool('find_player', {
        title: 'Find players',
        description: 'Find PlayHex players whose pseudo starts with given text (case and accents ignored).',
        inputSchema: {
            query: z.string().min(1).max(64),
        },
        annotations: READ_ONLY,
    }, tool(async ({ query }: { query: string }) => {
        const players = await playerRepository.searchPlayers({ slugLike: normalizeReference(query), isGuest: false, limit: 10 });

        return players.map(formatPlayer);
    }));

    const searchGamesShape = {
        player: z.string().optional().describe('Only games of this player: "me", pseudo, slug or public id. Each ended game then has "playerResult": "won" or "lost".'),
        opponent: z.string().optional().describe('Only games against this player: "me", pseudo, slug or public id. Requires "player".'),
        outcomes: z.array(z.enum(searchableOutcomes)).optional().describe('How the game ended: "path" (connection), "resign", "time" (timeout), "forfeit". E.g ["time"] for games won or lost on time.'),
        minMoves: z.number().int().min(0).optional().describe('Minimum number of moves, swap included'),
        maxMoves: z.number().int().min(0).optional().describe('Maximum number of moves, swap included. "in less than N moves" => maxMoves: N - 1'),
        minBoardsize: z.number().int().min(MIN_BOARDSIZE).max(MAX_BOARDSIZE).optional(),
        maxBoardsize: z.number().int().min(MIN_BOARDSIZE).max(MAX_BOARDSIZE).optional(),
        gameTypes: z.array(z.enum(gameTypes)).optional().describe('"ranked", "friendly" (unranked between humans), "ai" (against a bot). Default: all'),
        from: z.iso.datetime({ offset: true }).or(z.iso.date()).optional().describe('Only games ended after this date (ISO 8601)'),
        to: z.iso.datetime({ offset: true }).or(z.iso.date()).optional().describe('Only games ended before this date (ISO 8601)'),
        sort: z.enum(['desc', 'asc']).optional().describe('By end date, default "desc" (latest first)'),
        page: z.number().int().min(0).max(MAX_SEARCH_GAMES_PAGE).optional().describe('Page number, first page is 0'),
        pageSize: z.number().int().min(1).max(50).optional().describe('Games per page, default 20, max 50'),
    };

    server.registerTool('search_games', {
        title: 'Search games',
        description: 'Search ended or canceled games played on PlayHex. Returns total count and one page of games, latest first. '
            + 'There is no won/lost filter: use "playerResult" of each game, and fetch next pages if needed. '
            + 'Examples: games of player X ended on time: { player: "X", outcomes: ["time"] }, keep playerResult "lost". '
            + 'My games lost in less than 20 moves: { player: "me", maxMoves: 19 }, keep playerResult "lost".',
        inputSchema: searchGamesShape,
        annotations: READ_ONLY,
    }, tool(async (args: z.infer<z.ZodObject<typeof searchGamesShape>>) => {
        if (args.opponent && !args.player) {
            throw new ToolError('"opponent" requires "player"');
        }

        const player = args.player ? await resolvePlayer(args.player) : null;
        const players: NonNullable<SearchGamesParameters['players']> = [];

        if (player) {
            players.push({ publicId: player.publicId });
        }

        if (args.opponent) {
            players.push({ publicId: (await resolvePlayer(args.opponent)).publicId });
        }

        const params: SearchGamesParameters = {
            states: ['ended', 'canceled'],
            gameTypes: args.gameTypes,
            outcomes: args.outcomes,
            minMovesCount: args.minMoves,
            maxMovesCount: args.maxMoves,
            minBoardsize: args.minBoardsize,
            maxBoardsize: args.maxBoardsize,
            fromEndedAt: args.from ? new Date(args.from) : undefined,
            toEndedAt: args.to ? new Date(args.to) : undefined,
            endedAtSort: args.sort ?? 'desc',
            players: players.length > 0 ? players : undefined,
            paginationPage: args.page ?? 0,
            paginationPageSize: args.pageSize ?? 20,
        };

        const { results, count } = await gameRepository.search(params);

        return {
            total: count,
            page: params.paginationPage,
            pageSize: params.paginationPageSize,
            games: results.map(game => formatGame(game, player)),
        };
    }));

    server.registerTool('get_game', {
        title: 'Get a game',
        description: 'Details of an ended or canceled PlayHex game by its public id: moves, move timestamps, public chat messages.',
        inputSchema: {
            publicId: z.string().regex(UUID_REGEX).describe('Game public id, as returned by search_games'),
        },
        annotations: READ_ONLY,
    }, tool(async ({ publicId }: { publicId: string }) => {
        const game = await gameRepository.findUnique(publicId);

        // Games in progress are not persisted on each move, and closed waiting games must not be revealed
        if (game === null || (game.state !== 'ended' && game.state !== 'canceled')) {
            throw new ToolError(`No game with public id "${publicId}"`);
        }

        return formatGameDetails(game);
    }));

    return server;
};
