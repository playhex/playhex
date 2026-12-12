import { v4 as uuidv4 } from 'uuid';
import { Column, Entity, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { Expose, GROUP_DEFAULT } from '../class-transformer-custom.js';
import { Game, Player } from './index.js';
import { Type } from 'class-transformer';
import { ColumnUUID } from '../../app/custom-typeorm.js';

type PlayerNotificationTypes = {
    /**
     * Chat message posted in a player's game
     */
    chatMessage: {
        /**
         * Nickname of player who sent the message
         */
        player: string;

        /**
         * Preview of chat message (truncated if too long)
         */
        text: string;
    };

    /**
     * A player pinged me ("@MyNickname") in a game chat, or in a channel chat
     */
    chatPing: {
        /**
         * Nickname of player who pinged me
         */
        player: string;

        /**
         * Preview of chat message (truncated if too long)
         */
        text: string;

        /**
         * Channel name if pinged in a channel, undefined if pinged in a game chat (notification game is set)
         */
        channel?: string;
    };

    /**
     * One of my games has ended
     */
    gameEnded: {
        /**
         * Whether I won
         */
        iWon: boolean;

        /**
         * Nickname of my opponent
         */
        opponent: string;
    };

    /**
     * One of my games has been canceled
     */
    gameCanceled: null;

    /**
     * A player has nominatively challenged me to a game
     */
    gameChallenge: {
        /**
         * Nickname of player who challenged me
         */
        player: string;
    };

    /**
     * A moderation action has been taken against a player that I met
     */
    myOpponentHasBeenModerated: {
        /**
         * Who has been moderated
         */
        player: string;

        /**
         * Grammatical gender of the moderated player when the notification was created.
         * Missing on older notifications, or 'other' (now base key fallback).
         */
        context?: 'male' | 'female';

        /**
         * One of the game with the relevant moderated chat messages
         */
        game?: Game;
    };

    /**
     * A player challenged me in the ladder ("King of the Hill"), game has started
     */
    ladderChallenge: {
        /**
         * Nickname of the challenger
         */
        player: string;
    };

    /**
     * A player challenged me in the ladder and proposed to play live
     */
    ladderLiveProposal: {
        /**
         * Nickname of the challenger
         */
        player: string;
    };

    /**
     * I timed out a ladder game and got a strike
     */
    ladderStrike: {
        /**
         * Number of strikes in the current window, including this one
         */
        strikes: number;

        /**
         * Whether I have been removed from the ladder
         */
        removed: boolean;

        /**
         * Whether I have been removed on my first strike because I never ended a game since I joined.
         * Optional for older notifications.
         */
        beforeFirstGame?: boolean;
    };

    /**
     * I have been removed from the ladder for inactivity
     */
    ladderRemovedInactive: null;

    /**
     * I have been excluded from a ladder by a moderator
     */
    ladderExcluded: null;

    /**
     * Legacy, no longer created: I cheated in a ladder game, moved to the bottom
     */
    ladderCheater: {
        reason: string;
    };

    /**
     * Legacy, no longer created: my ladder opponent cheated, I got back my seat
     */
    ladderCheatVictim: {
        player: string;
    };

    /**
     * I have been flagged as cheater, in the related game if any
     */
    cheatDetected: {
        /**
         * Free text written by admin
         */
        reason: string;

        /**
         * Whether I cannot play ranked games, tournaments and ladder until this date
         */
        restrictedUntil: null | string;
    };

    /**
     * My opponent in the related game has been flagged as cheater
     */
    opponentCheatDetected: {
        /**
         * Nickname of the cheater
         */
        player: string;
    };

    /**
     * Custom notification to display any text
     */
    custom: {
        text: string;
    };
};

/**
 * List of notifications of players,
 * read or unread, to display in their header.
 * Can be new chat message in their game,
 * one of their correspondence game has ended...
 */
@Entity()
export default class PlayerNotification<NotificationType extends keyof PlayerNotificationTypes = keyof PlayerNotificationTypes>
{
    @PrimaryGeneratedColumn()
    id?: number;

    /**
     * Used to identify a notification on the front
     */
    @ColumnUUID({ unique: true })
    @Expose({ groups: [GROUP_DEFAULT, 'playerNotification'] })
    publicId: string;

    @Column()
    playerId: null | number;

    /**
     * Who should read this notification.
     */
    @ManyToOne(() => Player)
    player: Relation<Player>;

    /**
     * If this notification comes from a game,
     * link to this game.
     * Can be used to group notifications per game.
     */
    @ManyToOne(() => Game, { nullable: true })
    @Expose({ groups: [GROUP_DEFAULT, 'playerNotification'] })
    game: null | Relation<Game>;

    /**
     * Text of the notification.
     * Used to know how to display on the UI,
     * which text to use.
     */
    @Column({ length: 64 })
    @Expose({ groups: [GROUP_DEFAULT, 'playerNotification'] })
    type: NotificationType;

    /**
     * Parameters of the notification,
     * to customize notification displaying.
     * For example: text of the chat message, link parameters...
     */
    @Column({ type: 'json', nullable: true })
    @Expose({ groups: [GROUP_DEFAULT, 'playerNotification'] })
    parameters: PlayerNotificationTypes[NotificationType];

    /**
     * Whether player read this notification,
     * and should no longer be displayed as "new"
     */
    @Column({ default: false })
    @Expose({ groups: [GROUP_DEFAULT, 'playerNotification'] })
    isRead: boolean;

    /**
     * Date of the event.
     * Or in case of doubt, use new Date().
     */
    @Column({ type: Date, default: () => 'current_timestamp()' })
    @Expose({ groups: [GROUP_DEFAULT, 'playerNotification'] })
    @Type(() => Date)
    createdAt: Date;
}

export const createPlayerNotification = <T extends keyof PlayerNotificationTypes = keyof PlayerNotificationTypes>(
    type: T,
    parameters: PlayerNotificationTypes[T],
    player: Player,
    game: null | Game,
    createdAt = new Date(),
): PlayerNotification => {
    const playerNotification = new PlayerNotification<T>();

    playerNotification.publicId = uuidv4();
    playerNotification.player = player;
    playerNotification.game = game;
    playerNotification.type = type;
    playerNotification.parameters = parameters;
    playerNotification.createdAt = createdAt;
    playerNotification.isRead = false;

    return playerNotification;
};
