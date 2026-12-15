import { Container, Service } from 'typedi';
import { Game, Player, ChatMessage, Rating } from '../../../shared/app/models/index.js';
import { HexServer } from '../../server.js';
import Rooms from '../../../shared/app/Rooms.js';
import { isBotGame, isChallengeGame, isWaitingClosedGame } from '../../../shared/app/gameUtils.js';
import { instanceToInstance } from '../../../shared/app/class-transformer-custom.js';
import { Outcome, TimestampedMove } from '../../../shared/game-engine/Types.js';
import { AbstractTimeControl } from '../../../shared/time-control/TimeControl.js';
import { HexMove } from '@playhex/move-notation';
import { isChatMessageVisibleToEveryone } from '../../../shared/app/chatMessageVisibility.js';

/**
 * Socket io instance.
 *
 * Needs to retrieve io at runtime.
 * Getting issues (message not sent) if trying to inject as service dependency.
 */
const io = () => Container.get(HexServer);

/**
 * Rooms for all players in given game,
 * plus the challenged opponent room when it's a nominative challenge they have not joined yet.
 */
const gamePlayersRooms = (game: Game): string[] => {
    const rooms = new Set(game.gameToPlayers.map(({ player }) => Rooms.playerGames(player.publicId)));

    if (isChallengeGame(game) && game.opponentPublicId !== null) {
        rooms.add(Rooms.playerGames(game.opponentPublicId));
    }

    return [...rooms];
};

/**
 * Rooms for game lobby, or bot lobby.
 * Challenge games are reserved for a specific opponent and must never appear in a public lobby:
 * only the host and the challenged opponent should see it there.
 * Closed games are sent only to their players (the host, while waiting): their id is what allows to join,
 * but host should still find it back in lobby.
 *
 * Can be empty: do not emit in this case, io().to([]) would broadcast to all sockets.
 */
const lobbyRooms = (game: Game): string[] => {
    if (isChallengeGame(game) || isWaitingClosedGame(game)) {
        return gamePlayersRooms(game);
    }

    return startedGameLobbyRooms(game);
};

/**
 * Same as lobbyRooms(), but also for challenge games:
 * once started, a challenge game is a public game like any other,
 * and must appear then disappear in observable games lists.
 */
const startedGameLobbyRooms = (game: Game): string[] => [
    isBotGame(game)
        ? Rooms.lobbyBotGames
        : Rooms.lobby
    ,
];

/**
 * Rooms for lobby to notify a game has been canceled.
 * A closed game that never started has never been public: its id must stay private.
 * Cannot rely on isWaitingClosedGame() here: game state is already canceled.
 */
const canceledGameLobbyRooms = (game: Game): string[] => {
    if (game.closed && game.startedAt === null) {
        return [];
    }

    return startedGameLobbyRooms(game);
};

/**
 * Emits game events through websocket.
 * Knows which rooms to emit given event,
 * and how to serialize the event.
 */
@Service()
export class GameEventsEmitter
{
    emitGameCreated(game: Game): void
    {
        const rooms = lobbyRooms(game);

        if (rooms.length > 0) {
            io().to(rooms).emit('lobbyGameCreated', instanceToInstance(game, { groups: ['lobby'] }));
        }

        io().to([
            ...gamePlayersRooms(game),
        ]).emit('gameCreated', instanceToInstance(game));
    }

    emitGameJoined(game: Game, player: Player): void
    {
        io().to([
            Rooms.game(game.publicId),
            ...gamePlayersRooms(game),
            Rooms.thumbnailGame(game.publicId),
        ]).emit('gameJoined', game.publicId, player);
    }

    emitGameStarted(game: Game): void
    {
        const gameSerialized = instanceToInstance(game);

        io().to([
            ...startedGameLobbyRooms(game),
        ]).emit('lobbyGameStarted', gameSerialized);

        io().to([
            Rooms.game(game.publicId),
            ...gamePlayersRooms(game),
            Rooms.thumbnailGame(game.publicId),
        ]).emit('gameStarted', gameSerialized);
    }

    /**
     * Edit distance protocol changed.
     * When the opening is done, playerPublicIds is Red then Blue, so clients can reorder seats.
     */
    emitOpeningProtocol(game: Game): void
    {
        const protocol = game.openingProtocol;
        const playerPublicIds: null | [string, string] = protocol?.phase === 'done'
            ? [game.gameToPlayers[0].player.publicId, game.gameToPlayers[1].player.publicId]
            : null
        ;

        io().to([
            Rooms.game(game.publicId),
            ...gamePlayersRooms(game),
            Rooms.thumbnailGame(game.publicId),
        ]).emit('openingProtocol', game.publicId, protocol, playerPublicIds);
    }

    emitMoved(game: Game, timestampedMove: TimestampedMove, moveIndex: number, byPlayerIndex: 0 | 1): void
    {
        io().to([
            Rooms.game(game.publicId),
            ...gamePlayersRooms(game),
            Rooms.thumbnailGame(game.publicId),
        ]).emit('moved', game.publicId, timestampedMove, moveIndex, byPlayerIndex);
    }

    emitTimeControlUpdate(game: Game, timeControl: AbstractTimeControl): void
    {
        io().to([
            Rooms.game(game.publicId),
            ...gamePlayersRooms(game),
        ]).emit('timeControlUpdate', game.publicId, timeControl.getValues());
    }

    emitChat(game: Game, chatMessage: ChatMessage): void
    {
        if (chatMessage.deletedByModeration) {
            return;
        }

        // Private and not yet revealed malkovich messages are only sent to their author
        if (!isChatMessageVisibleToEveryone(chatMessage, game)) {
            if (chatMessage.player !== null) {
                io().to(Rooms.player(chatMessage.player.publicId)).emit('chat', game.publicId, instanceToInstance(chatMessage));
            }

            return;
        }

        io().to([
            Rooms.game(game.publicId),
            ...gamePlayersRooms(game),
        ]).emit('chat', game.publicId, instanceToInstance(chatMessage));
    }

    /**
     * Game is now over: send malkovich messages to everyone,
     * except to their author who already have them.
     */
    private emitRevealedMalkovichMessages(game: Game): void
    {
        const rooms = [
            Rooms.game(game.publicId),
            ...gamePlayersRooms(game),
        ];

        for (const chatMessage of game.chatMessages) {
            if (chatMessage.visibility !== 'malkovich' || chatMessage.deletedByModeration || chatMessage.player === null) {
                continue;
            }

            io()
                .to(rooms)
                .except(Rooms.player(chatMessage.player.publicId))
                .emit('chat', game.publicId, instanceToInstance(chatMessage))
            ;
        }
    }

    emitAskUndo(game: Game, byPlayerIndex: number): void
    {
        io().to([
            Rooms.game(game.publicId),
            ...gamePlayersRooms(game),
        ]).emit('askUndo', game.publicId, byPlayerIndex);
    }

    emitAnswerUndo(game: Game, accept: boolean, undoneMoves: HexMove[]): void
    {
        io().to([
            Rooms.game(game.publicId),
            ...gamePlayersRooms(game),
            Rooms.thumbnailGame(game.publicId),
        ]).emit('answerUndo', game.publicId, accept, undoneMoves);
    }

    emitCancelUndo(game: Game): void
    {
        io().to([
            Rooms.game(game.publicId),
            ...gamePlayersRooms(game),
        ]).emit('cancelUndo', game.publicId);
    }

    emitAskCancel(game: Game, byPlayerIndex: number): void
    {
        io().to([
            Rooms.game(game.publicId),
            ...gamePlayersRooms(game),
        ]).emit('askCancel', game.publicId, byPlayerIndex);
    }

    emitAnswerCancel(game: Game, accept: boolean): void
    {
        io().to([
            Rooms.game(game.publicId),
            ...gamePlayersRooms(game),
        ]).emit('answerCancel', game.publicId, accept);
    }

    emitCancelRequestExpired(game: Game): void
    {
        io().to([
            Rooms.game(game.publicId),
            ...gamePlayersRooms(game),
        ]).emit('cancelRequestExpired', game.publicId);
    }

    emitGameEnded(game: Game, winner: 0 | 1, outcome: Outcome, endedAt: { date: Date }): void
    {
        io().to([
            Rooms.game(game.publicId),
            ...gamePlayersRooms(game),
            Rooms.thumbnailGame(game.publicId),
        ]).emit('ended', game.publicId, winner, outcome, endedAt);

        io().to([
            ...startedGameLobbyRooms(game),
        ]).emit('lobbyGameEnded', instanceToInstance(game));

        this.emitRevealedMalkovichMessages(game);
    }

    emitGameCanceled(game: Game, canceledAt: { date: Date }): void
    {
        io().to([
            Rooms.game(game.publicId),
            ...canceledGameLobbyRooms(game),
            ...gamePlayersRooms(game),
            Rooms.thumbnailGame(game.publicId),
        ]).emit('gameCanceled', game.publicId, canceledAt);

        this.emitRevealedMalkovichMessages(game);
    }

    emitRatingsUpdated(game: Game, newRatings: Rating[]): void
    {
        io().to([
            Rooms.game(game.publicId),
            ...startedGameLobbyRooms(game),
        ]).emit('ratingsUpdated', game.publicId, instanceToInstance(newRatings.filter(rating => rating.category === 'overall'), {
            groups: ['rating'],
        }));
    }

    emitGameChallengeCreated(game: Game): void
    {
        if (game.opponentPublicId === null) {
            return;
        }

        io().to([
            Rooms.player(game.opponentPublicId),
        ]).emit('gameChallengeCreated', instanceToInstance(game));
    }

    emitRematchAvailable(game: Game, rematch: Game): void
    {
        io().to([
            Rooms.game(game.publicId),
        ]).emit('rematchAvailable', game.publicId, instanceToInstance(rematch, { groups: ['lobby'] }));
    }

    emitSpectatorJoined(gameId: string, player: Player): void
    {
        io().to([
            Rooms.game(gameId),
            Rooms.thumbnailGame(gameId),
        ]).emit('spectatorJoined', gameId, instanceToInstance(player));
    }

    emitSpectatorLeft(gameId: string, player: Player): void
    {
        io().to([
            Rooms.game(gameId),
            Rooms.thumbnailGame(gameId),
        ]).emit('spectatorLeft', gameId, instanceToInstance(player));
    }
}
