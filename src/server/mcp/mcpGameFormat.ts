import type { Game, Player } from '../../shared/app/models/index.js';
import { timeControlToCadencyName } from '../../shared/app/timeControlUtils.js';
import { isChatMessageVisibleToEveryone } from '../../shared/app/chatMessageVisibility.js';
import { getGameType } from '../../shared/app/gameUtils.js';
import { getBaseUrl } from '../services/baseUrl.js';

/**
 * Compact representations of games and players returned by MCP tools:
 * only what an agent needs to answer, with links to open on PlayHex.
 */

export const formatPlayer = (player: Player) => ({
    publicId: player.publicId,
    pseudo: player.pseudo,
    slug: player.slug,
    isBot: player.isBot,
    isGuest: player.isGuest,
    currentRating: player.currentRating ? Math.round(player.currentRating.rating) : undefined,
    url: `${getBaseUrl()}/@${player.slug}`,
});

/**
 * @param player When searching games of a player, adds whether this player won or lost
 */
export const formatGame = (game: Game, player: null | Player = null) => {
    const players = [...(game.gameToPlayers ?? [])]
        .sort((a, b) => a.order - b.order)
        .map(gameToPlayer => ({
            pseudo: gameToPlayer.player.pseudo,
            slug: gameToPlayer.player.slug,
            publicId: gameToPlayer.player.publicId,
            isBot: gameToPlayer.player.isBot,
            // red plays first
            color: gameToPlayer.order === 0 ? 'red' : 'blue',
            currentRating: gameToPlayer.player.currentRating ? Math.round(gameToPlayer.player.currentRating.rating) : undefined,
        }))
    ;

    return {
        publicId: game.publicId,
        url: `${getBaseUrl()}/games/${game.publicId}`,
        state: game.state,
        type: getGameType(game),
        boardsize: game.boardsize,
        players,
        winner: game.winner === null ? null : players[game.winner]?.pseudo ?? null,
        playerResult: player === null || game.winner === null
            ? undefined
            : players[game.winner]?.publicId === player.publicId ? 'won' : 'lost',
        outcome: game.outcome,
        cancelReason: game.cancelReason ?? undefined,
        movesCount: game.moves.length,
        timeControl: game.timeControlType,
        cadency: timeControlToCadencyName({ timeControlType: game.timeControlType, boardsize: game.boardsize }),
        startedAt: game.startedAt,
        endedAt: game.endedAt,
        hasChat: game.hasChat,
        hasAnalyze: game.hasAnalyze,
    };
};

export const formatGameDetails = (game: Game) => ({
    ...formatGame(game),
    swapRule: game.swapRule,
    moves: game.moves,
    moveTimestamps: game.moveTimestamps,
    chatMessages: (game.chatMessages ?? [])
        .filter(chatMessage => isChatMessageVisibleToEveryone(chatMessage, game))
        .map(chatMessage => ({
            author: chatMessage.player?.pseudo ?? null,
            content: chatMessage.content,
            createdAt: chatMessage.createdAt,
        })),
});
