import type { HexMove } from '@playhex/move-notation';
import type { EditDistanceColor, EditDistanceProtocolState } from './editDistanceProtocol.js';
import { TimestampedMove, Outcome } from '../game-engine/Types.js';
import { PlayerIndex } from '../game-engine/index.js';
import { GameTimeData } from '../time-control/TimeControl.js';
import { OnlinePlayerPage } from './OnlinePlayerPage.js';
import { ChatMessage, GameAnalyze, Game, Player, Rating } from './models/index.js';
import type { ChatMessageVisibility } from './chatMessageVisibility.js';
import type { ChannelChatMessage, OnlinePlayers, PlayerNotification, Premove } from './models/index.js';
import { PlayerOnlineStatus, WebsocketActionError } from './Types.js';
import type { HexplorerLiveCursor, HexplorerLiveSession, HexplorerLiveSnapshot, HexplorerLiveSnapshotAnswer, HexplorerMatch, HexplorerMatchCreateInput } from './hexplorerLive.js';

/**
 * Answers error, or posted chat message publicId.
 */
type SendChatAnswer = (error?: WebsocketActionError, chatMessagePublicId?: string) => void;

export type HexClientToServerEvents = {
    /**
     * A player wants to join a game, at position 'playerIndex'.
     * Answer contains a boolean whether the player has joined or not.
     */
    joinGame: (gameId: string, answer: (joined: true | string) => void) => void;

    /**
     * A player wants to join a room.
     * answer is called when room is joined.
     */
    joinRoom: (room: string, answer: () => void) => void;

    /**
     * A player wants to leave a room.
     */
    leaveRoom: (room: string) => void;

    /**
     * A player wants to play a move.
     * Answer contains either true on success move, either a string containing an error message.
     */
    move: (gameId: string, move: HexMove, answer: (result: true | string) => void) => void;

    /** Player 1 names the edit distance, in plies. */
    editDistanceChoose: (gameId: string, distance: number, answer: (result: true | string) => void) => void;

    /** The other player chooses whether they propose the position. */
    editDistanceChooseProposer: (gameId: string, proposeMyself: boolean, answer: (result: true | string) => void) => void;

    /** The proposer places one setup stone. */
    editDistancePlace: (gameId: string, move: HexMove, answer: (result: true | string) => void) => void;

    /** The proposer takes back the last setup stone. */
    editDistanceUndo: (gameId: string, answer: (result: true | string) => void) => void;

    /** The proposer locks the position. */
    editDistanceLock: (gameId: string, answer: (result: true | string) => void) => void;

    /** The other player picks which color they play. */
    editDistanceChooseColor: (gameId: string, color: EditDistanceColor, answer: (result: true | string) => void) => void;

    /**
     * A player registers a premove.
     * Answer contains either true on success premove register,
     * or a string containing an error message.
     */
    premove: (gameId: string, premove: Premove, answer: (result: true | string) => void) => void;

    /**
     * A player cancel its registered premove.
     * Answer contains either true on success premove register,
     * or a string containing an error message.
     */
    cancelPremove: (gameId: string, answer: (result: true | string) => void) => void;

    /**
     * A player send a chat message on a game.
     * visibility is omitted for public messages (also by clients loaded before visibility was added).
     * moveNumber, to attach a malkovich or private message to a move, is omitted when null.
     */
    sendChat: (
        gameId: string,
        content: string,
        ...args:
            [answer: SendChatAnswer]
            | [visibility: Exclude<ChatMessageVisibility, 'public'>, answer: SendChatAnswer]
            | [visibility: Exclude<ChatMessageVisibility, 'public'>, moveNumber: number, answer: SendChatAnswer]
    ) => void;

    /**
     * I am active.
     *
     * If currentPage is provided, it changes the player current page on server.
     *
     * Warning: don't do .emit('activity', undefined); because it will be replaced with null
     */
    activity: (currentPage?: OnlinePlayerPage) => void;

    /**
     * Returns info about server:
     *  - serverDate: Used to allow client to synchronize with server date,
     *      and prevent displaying a shifted chrono in games.
     */
    getServerStatus: (answer: (serverStatus: { serverDate: Date }) => void) => void;

    /**
     * Message sent when requested by a game thumbnail.
     *
     * Cannot use onRoomJoin event here because there can be 2 thumbnails for a same game,
     * and only one thumbnail may receive the event.
     * So we need that each thumbnail request independently a full update.
     */
    thumbnailGameUpdateRequest: (gameId: string, answer: (game: Game | null, spectatorsCount: number) => void) => void;

    /**
     * A player send a chat message in a channel
     */
    sendChannelChat: (channel: string, content: string, answer: (error?: WebsocketActionError) => void) => void;

    /**
     * Host creates a Hexplorer live session, to stream analysis or play a match from a position.
     * Ends previous session of this host, if any.
     *
     * @param studyPublicId Study the session is hosted from, authored by host. Session has same publicId, so its link never changes.
     */
    hexplorerLiveCreate: (studyPublicId: string, answer: (result: { publicId: string } | WebsocketActionError) => void) => void;

    /**
     * Host starts or stops streaming its analysis.
     */
    hexplorerLiveSetStreaming: (publicId: string, streaming: boolean, answer: (error?: WebsocketActionError) => void) => void;

    /**
     * Host or an editor sends its whole analysis. Ignored when not streaming.
     *
     * @param baseRevision Revision of the last snapshot sender knows. Rejected if another one has been accepted since.
     */
    hexplorerLiveSnapshot: (
        publicId: string,
        baseRevision: number,
        snapshot: HexplorerLiveSnapshot,
        answer: (result: HexplorerLiveSnapshotAnswer | WebsocketActionError) => void,
    ) => void;

    /**
     * Host or editor cursor moved over the board.
     */
    hexplorerLiveCursor: (publicId: string, cursor: HexplorerLiveCursor) => void;

    /**
     * Host invites a player to edit streamed analysis together.
     */
    hexplorerLiveInviteEditor: (publicId: string, playerPublicId: string, answer: (error?: WebsocketActionError) => void) => void;

    /**
     * Host removes an editor, or an editor leaves.
     */
    hexplorerLiveRemoveEditor: (publicId: string, playerPublicId: string, answer: (error?: WebsocketActionError) => void) => void;

    /**
     * Host ends the session: stream and match. Its link can be used again by restarting a session from same study.
     */
    hexplorerLiveEnd: (publicId: string) => void;

    /**
     * Host starts a match from a position. Replaces previous match if ended.
     */
    hexplorerMatchCreate: (publicId: string, input: HexplorerMatchCreateInput, answer: (error?: WebsocketActionError) => void) => void;

    /**
     * A player takes the free seat of the match.
     */
    hexplorerMatchJoin: (publicId: string, answer: (error?: WebsocketActionError) => void) => void;

    /**
     * A match player plays a move.
     */
    hexplorerMatchMove: (publicId: string, move: HexMove, answer: (error?: WebsocketActionError) => void) => void;

    /**
     * A match player resigns, or host cancels a match not yet started.
     */
    hexplorerMatchResign: (publicId: string, answer: (error?: WebsocketActionError) => void) => void;
};

export type HexServerToClientEvents = {
    /**
     * A game has been created.
     */
    gameCreated: (game: Game) => void;

    /**
     * A game has been created.
     * Just the info needed to display game on lobby
     */
    lobbyGameCreated: (game: Game) => void;

    /**
     * A player joined gameId.
     */
    gameJoined: (gameId: string, player: Player) => void;

    /**
     * Game has started.
     * All info are sent again.
     */
    gameStarted: (game: Game) => void;

    /**
     * Edit distance protocol updated.
     * playerPublicIds is Red then Blue once the opening is done, otherwise null.
     */
    openingProtocol: (gameId: string, protocol: null | EditDistanceProtocolState, playerPublicIds: null | [string, string]) => void;

    /**
     * Game has started.
     * All info are sent again.
     * Just the info needed to display game on lobby
     */
    lobbyGameStarted: (game: Game) => void;

    /**
     * Game has been canceled.
     */
    gameCanceled: (gameId: string, canceledAt: { date: Date }) => void;

    /**
     * A move has been played by a player.
     */
    moved: (gameId: string, timestampedMove: TimestampedMove, moveIndex: number, byPlayerIndex: PlayerIndex) => void;

    /**
     * Players remaining time should be updated.
     */
    timeControlUpdate: (gameId: string, gameTimeData: GameTimeData) => void;

    /**
     * A rematch game is now available and can be accepted.
     */
    rematchAvailable: (gameId: string, rematch: Game) => void;

    /**
     * A game has ended and there is a winner.
     * endedAt is in object to allow date normalization (or will denormalize date as string instead of Date).
     */
    ended: (gameId: string, winner: PlayerIndex, outcome: Outcome, endedAt: { date: Date }) => void;

    /**
     * A game has ended and there is a winner.
     *
     * This event is for lobby, and contains
     */
    lobbyGameEnded: (game: Game) => void;

    /**
     * Some players ratings have been updated
     * due to a ranked game ended.
     *
     * Only overall ratings are emitted in "ratings" parameter.
     *
     * Used to display rating changes on game page,
     * and update rating displayed next to player username.
     */
    ratingsUpdated: (gameId: string, ratings: Rating[]) => void;

    /**
     * A player just connected to server.
     * player can be null in case player data were not in list.
     * totalPlayers is the count of players connected now.
     */
    playerConnected: (player: Player | null, totalPlayers: number) => void;

    /**
     * A player just disconnected from server.
     * player can be null in case player data were not in list.
     * Only publicId is sent, client already has player data from playerConnected.
     * totalPlayers is the count of players connected now.
     */
    playerDisconnected: (player: Pick<Player, 'publicId'> | null, totalPlayers: number) => void;

    /**
     * A player become active.
     * Only publicId is sent, client already has player data from playerConnected.
     */
    playerActive: (player: Pick<Player, 'publicId'>) => void;

    /**
     * A player become inactive.
     * Only publicId is sent, client already has player data from playerConnected.
     */
    playerInactive: (player: Pick<Player, 'publicId'>) => void;

    /**
     * A chat message has been posted in a game.
     *
     * Should not be used to notify player directly:
     * message is sent on the game room, and player's active games.
     * When game is ended and player not watching it, he won't receive
     * the message, and not be notified.
     *
     * Instead, we should create a new event for ended game
     * that is sent directly to players of the games
     * (and later, to players who subscribed to the game).
     */
    chat: (gameId: string, chatMessage: ChatMessage) => void;

    /**
     * A player wants to undo his last move.
     */
    askUndo: (gameId: string, byPlayerIndex: number) => void;

    /**
     * Opponent accepted or rejected undo request,
     * game has been updated server side, or not.
     * Undo request is over.
     * First move in the undoneMoves array is the last move played in the history.
     */
    answerUndo: (gameId: string, accept: boolean, undoneMoves: HexMove[]) => void;

    /**
     * Undo request has been automatically canceled
     */
    cancelUndo: (gameId: string) => void;

    /**
     * A player proposed to cancel the game, and waits for opponent agreement.
     */
    askCancel: (gameId: string, byPlayerIndex: number) => void;

    /**
     * Opponent accepted or rejected the cancel request.
     * If accepted, "gameCanceled" event is also emitted.
     */
    answerCancel: (gameId: string, accept: boolean) => void;

    /**
     * Cancel request is no longer valid because position changed (a move has been played or undone).
     */
    cancelRequestExpired: (gameId: string) => void;

    /**
     * Analyze has been requested for a given game, or has finished.
     * See gameAnalyze.analyze and gameAnalyze.endedAt
     * to know if game analyze has finished, or is just requested.
     */
    analyze: (gameId: string, gameAnalyze: GameAnalyze) => void;

    /**
     * Deep analyze (tree search) of a move has failed, can be requested again.
     * When succeeded, "analyze" event is sent instead, with gameAnalyze.analyze[moveIndex].mcts set.
     */
    analyzeMoveMctsFailed: (gameId: string, moveIndex: number) => void;

    /**
     * Player just received a player notification,
     * should add it in header.
     */
    playerNotification: (playerNotification: PlayerNotification) => void;

    /**
     * I have just been challenged by another player (nominative game, opponentPublicId set to me).
     * Sent to my private player room, whatever page I'm on.
     */
    gameChallengeCreated: (game: Game) => void;

    /**
     * A spectator (non-player) started watching a game.
     */
    spectatorJoined: (gameId: string, player: Player) => void;

    /**
     * A spectator (non-player) stopped watching a game.
     */
    spectatorLeft: (gameId: string, player: Player) => void;

    /**
     * Current list of spectators watching a game.
     * Sent to a client when they join a game room.
     */
    spectatorUpdate: (gameId: string, players: Player[]) => void;

    // Room updates

    /** State for the `Rooms.lobby` room. */
    lobbyUpdate: (games: Game[]) => void;

    /** State for the `Rooms.onlinePlayers` room. */
    onlinePlayersUpdate: (onlinePlayers: OnlinePlayers) => void;

    /**
     * State for the `Rooms.onlinePlayersCount` room. Active and inactive players count.
     */
    onlinePlayersCount: (counts: { active: number, inactive: number }) => void;

    /**
     * State for the `Rooms.playerStatus(playerPublicId)` room.
     * Sent on room join, then every time this player status changes.
     */
    playerStatus: (playerPublicId: string, status: PlayerOnlineStatus) => void;

    /**
     * State for the `Rooms.game` room.
     *
     * game can be null e.g when a player enters a room of a game that doesn't exists,
     * so we should show a message like "game not found" or redirect player.
     * Happens in dev, when I restart server, game no longer in memory
     *
     * myHiddenChatMessages: my own chat messages not visible to everyone (private, not yet revealed malkovich),
     * not included in game.chatMessages, so I still see them after a page reload.
     */
    gameUpdate: (gameId: string, game: Game | null, myHiddenChatMessages?: ChatMessage[]) => void;

    /** State for the `Rooms.playerGames` room. */
    playerGamesUpdate: (myGames: Game[]) => void;

    /**
     * Message sent when joining featured games room.
     * List of few games interesting to display on lobby.
     */
    featuredLiveGamesUpdate: (publicIds: string[]) => void;

    /**
     * Message sent when joining featured correspondence games room.
     * List of few high-rated correspondence games with enough moves to display on lobby.
     */
    featuredCorrespondenceGamesUpdate: (publicIds: string[]) => void;

    /**
     * State for the `Rooms.playingGamesCount` room.
     * Count of human playing games, split by live and correspondence.
     */
    playingGamesCountUpdate: (counts: { live: number, correspondence: number }) => void;

    /**
     * I just subscribed to a channel, receive last chat messages
     */
    channelChatMessageUpdate: (channel: string, channelChatMessages: ChannelChatMessage[], slowMode: null | number) => void;

    /**
     * A message has been posted in a channel I subscribed for.
     */
    channelChatMessagePosted: (channel: string, channelChatMessage: ChannelChatMessage) => void;

    /**
     * Sent when joining a Hexplorer live room, and when session changed (streaming, match, ended).
     * Null if session does not exist (anymore).
     */
    hexplorerLiveUpdate: (publicId: string, session: null | HexplorerLiveSession) => void;

    /**
     * Streamed analysis changed, by host or an editor.
     */
    hexplorerLiveSnapshot: (publicId: string, revision: number, snapshot: HexplorerLiveSnapshot) => void;

    /**
     * Cursor of host or an editor moved.
     */
    hexplorerLiveCursor: (publicId: string, playerPublicId: string, cursor: HexplorerLiveCursor) => void;

    /**
     * Match created, joined, move played, or ended.
     */
    hexplorerMatchUpdate: (publicId: string, match: HexplorerMatch) => void;

    /**
     * I have been invited to play a match from a Hexplorer position.
     */
    hexplorerMatchInvitation: (publicId: string, host: Player) => void;

    /**
     * I have been invited to edit a streamed Hexplorer analysis.
     */
    hexplorerLiveInvitation: (publicId: string, host: Player) => void;
};
