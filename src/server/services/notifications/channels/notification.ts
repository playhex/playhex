import { Container } from 'typedi';
import { notifier } from '../notifier.js';
import { truncateText } from '../../../../shared/app/utils.js';
import { pseudoString } from '../../../../shared/app/pseudoUtils.js';
import { playerGender } from '../../../../shared/app/playerPronouns.js';
import { createPlayerNotification } from '../../../../shared/app/models/PlayerNotification.js';
import { getLoserPlayer, getOtherPlayer, getPlayers, getWinnerPlayer, hasPlayer } from '../../../../shared/app/gameUtils.js';
import logger from '../../../services/logger.js';
import { isChatMessageVisibleToEveryone } from '../../../../shared/app/chatMessageVisibility.js';
import OnlinePlayersService from '../../../services/OnlinePlayersService.js';
import { PlayerNotificationsService } from '../../../services/PlayerNotificationsService.js';
import GameRepository from '../../../repositories/GameRepository.js';
import GameChatNotificationService from '../../../services/GameChatNotificationService.js';
import ChatPingService from '../../../services/ChatPingService.js';

const onlinePlayerService = Container.get(OnlinePlayersService);
const playerNotificationService = Container.get(PlayerNotificationsService);
const gamePersister = Container.get(GameRepository);
const gameChatNotificationService = Container.get(GameChatNotificationService);
const chatPingService = Container.get(ChatPingService);

/*
 * Adds notifications in the player header, in the UI.
 *
 * Should only add notification when player is not on the game page,
 * even when online.
 */

/**
 * Tells player that he received a chat message on one of his game.
 * Use case: not miss a message that my opponent posted on a game that ended days ago.
 *
 * Recipients are players of the game, plus observers who explicitly subscribed
 * to this game chat, minus players who explicitly unsubscribed.
 *
 * Should send when player is:
 * - offline or inactive => always
 * - active => in ended games only, if not already on this game page
 *   (an active observer who subscribed is notified even while the game is playing,
 *   unless they are already on the game page: that is the point of subscribing)
 */
notifier.on('chatMessage', async (game, chatMessage) => {

    // No notification for system messages
    if (chatMessage.player === null) {
        return;
    }

    // No notification for moderated chat messages
    if (chatMessage.deletedByModeration) {
        return;
    }

    // No notification for private or not yet revealed malkovich messages
    if (!isChatMessageVisibleToEveryone(chatMessage, game)) {
        return;
    }

    const pingedPlayers = await chatPingService.getPingedPlayers(chatMessage.content, chatMessage.player);

    for (const player of pingedPlayers) {
        await playerNotificationService.addNotification(createPlayerNotification(
            'chatPing',
            {
                player: pseudoString(chatMessage.player),
                text: truncateText(chatMessage.content),
            },
            player,
            game,
            chatMessage.createdAt,
        ));
    }

    const recipients = await gameChatNotificationService.getChatNotificationRecipients(game);

    for (const player of recipients) {

        // Do not notify chat message sender
        if (player.publicId === chatMessage.player.publicId) {
            continue;
        }

        // Already notified by ping
        if (pingedPlayers.some(pinged => pinged.publicId === player.publicId)) {
            continue;
        }

        // Do not add notifications for bots
        if (player.isBot) {
            continue;
        }

        // Do not add notification if player is active, and game is active or player is on the page already
        if (onlinePlayerService.isActive(player)) {
            const isGameActive = game.state === 'playing' || game.state === 'created';
            const playerIsWatching = onlinePlayerService.isOnGamePage(player, game.publicId);

            if (playerIsWatching || (isGameActive && hasPlayer(game, player))) {
                continue;
            }
        }

        const playerNotification = createPlayerNotification(
            'chatMessage',
            {
                player: pseudoString(chatMessage.player),
                text: truncateText(chatMessage.content),
            },
            player,
            game,
            chatMessage.createdAt,
        );

        await playerNotificationService.addNotification(playerNotification);
    }
});

/**
 * Tells player they have been pinged ("@Nickname") in a channel chat (lobby, tournament...).
 * Always notified, even when active.
 */
notifier.on('channelChatMessage', async (channel, chatMessage) => {
    if (chatMessage.player === null || chatMessage.deletedByModeration) {
        return;
    }

    const pingedPlayers = await chatPingService.getPingedPlayers(chatMessage.content, chatMessage.player);

    for (const player of pingedPlayers) {
        await playerNotificationService.addNotification(createPlayerNotification(
            'chatPing',
            {
                player: pseudoString(chatMessage.player),
                text: truncateText(chatMessage.content),
                channel: channel.name,
            },
            player,
            null,
            chatMessage.createdAt,
        ));
    }
});

/**
 * Tells player that one of their game has ended.
 * Use case: know that my opponent resigned in correpondence game while I was offline.
 *
 * Should send only when player is offline.
 * May notify both players, e.g in case of a player timeout while offline.
 */
notifier.on('gameEnd', async game => {
    // No notification for bot game ended
    if (game.opponentType === 'ai') {
        return;
    }

    const winner = getWinnerPlayer(game);
    const loser = getLoserPlayer(game);

    if (!winner || !loser) {
        logger.warning('Cannot add notification for gameEnded, no winner or loser', {
            gamePublicId: game.publicId,
        });

        return;
    }

    for (const { player } of game.gameToPlayers) {
        // Do not notify player if active
        if (onlinePlayerService.isActive(player)) {
            continue;
        }

        const opponent = getOtherPlayer(game, player);

        const playerNotification = createPlayerNotification(
            'gameEnded',
            {
                iWon: winner.publicId === player.publicId,
                opponent: opponent ? pseudoString(opponent) : '?',
            },
            player,
            game,
            game.endedAt ?? new Date(),
        );

        await playerNotificationService.addNotification(playerNotification);
    }
});

/**
 * Tells player that one of their game has been canceled.
 * Use case: know that my opponent canceled the game.
 *
 * Should send only when player is offline.
 */
notifier.on('gameCanceled', async game => {
    // No notification for bot game canceled
    if (game.opponentType === 'ai') {
        return;
    }

    for (const { player } of game.gameToPlayers) {
        // Do not notify player if active
        if (onlinePlayerService.isActive(player)) {
            continue;
        }

        const playerNotification = createPlayerNotification(
            'gameCanceled',
            null,
            player,
            game,
            game.endedAt ?? new Date(),
        );

        await playerNotificationService.addNotification(playerNotification);
    }
});

/**
 * Tells player that they have been nominatively challenged by another player.
 *
 * Should send only when player is offline or inactive,
 * as active players are already notified in real time (toast + sound).
 */
notifier.on('gameChallengeCreated', async (game, opponent) => {
    if (onlinePlayerService.isActive(opponent)) {
        return;
    }

    if (game.host === null) {
        return;
    }

    const playerNotification = createPlayerNotification(
        'gameChallenge',
        {
            player: pseudoString(game.host),
        },
        opponent,
        game,
        game.createdAt,
    );

    await playerNotificationService.addNotification(playerNotification);
});

notifier.on('moderationActionTaken', async action => {
    if (action.relatedChatMessages.length === 0) {
        return;
    }

    const game = await gamePersister.findGameFromChatMessage(action.relatedChatMessages[0].publicId);

    if (!game) {
        return;
    }

    for (const participant of getPlayers(game)) {
        if (participant.publicId === action.player.publicId) {
            continue;
        }

        if (participant.isBot) {
            continue;
        }

        const playerNotification = createPlayerNotification(
            'myOpponentHasBeenModerated',
            {
                player: pseudoString(action.player),
                context: playerGender(action.player),
                game: undefined,
            },
            participant,
            game,
            action.createdAt,
        );

        await playerNotificationService.addNotification(playerNotification);
    }

});

/**
 * Tells defender they have been challenged in a ladder, and the game started.
 * Always notified: correspondence games, defender must know they have a game to play.
 */
notifier.on('ladderChallenge', async challenge => {
    const playerNotification = createPlayerNotification(
        'ladderChallenge',
        {
            player: pseudoString(challenge.challenger),
        },
        challenge.defender,
        challenge.game,
        challenge.createdAt,
    );

    await playerNotificationService.addNotification(playerNotification);
});

/**
 * Tells defender they have been challenged in a ladder,
 * and must accept or decline to play live.
 */
notifier.on('ladderLiveProposal', async challenge => {
    const playerNotification = createPlayerNotification(
        'ladderLiveProposal',
        {
            player: pseudoString(challenge.challenger),
        },
        challenge.defender,
        null,
        challenge.createdAt,
    );

    await playerNotificationService.addNotification(playerNotification);
});

/**
 * Warns player they timed out a ladder game.
 */
notifier.on('ladderStrike', async (player, strikes, removed, beforeFirstGame) => {
    const playerNotification = createPlayerNotification(
        'ladderStrike',
        {
            strikes,
            removed,
            beforeFirstGame,
        },
        player,
        null,
    );

    await playerNotificationService.addNotification(playerNotification);
});

/**
 * Tells cheater they have been detected, and victim their opponent has been flagged.
 */
notifier.on('cheaterFlagged', async (playerCheat, victim) => {
    await playerNotificationService.addNotification(createPlayerNotification(
        'cheatDetected',
        {
            reason: playerCheat.reason,
            restrictedUntil: playerCheat.restricted ? playerCheat.endsAt.toISOString() : null,
        },
        playerCheat.player,
        playerCheat.game,
    ));

    if (victim !== null && !victim.isBot) {
        await playerNotificationService.addNotification(createPlayerNotification(
            'opponentCheatDetected',
            { player: pseudoString(playerCheat.player) },
            victim,
            playerCheat.game,
        ));
    }
});

notifier.on('ladderExcluded', async player => {
    await playerNotificationService.addNotification(createPlayerNotification(
        'ladderExcluded',
        null,
        player,
        null,
    ));
});

notifier.on('ladderRemovedInactive', async player => {
    const playerNotification = createPlayerNotification(
        'ladderRemovedInactive',
        null,
        player,
        null,
    );

    await playerNotificationService.addNotification(playerNotification);
});
