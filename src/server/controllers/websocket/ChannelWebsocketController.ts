import { Service } from 'typedi';
import { WebsocketControllerInterface } from './index.js';
import { HexServer, HexSocket } from '../../server.js';
import { getSocketPlayerAllowedToWrite } from '../../oauth/oauthSocket.js';
import Rooms from '../../../shared/app/Rooms.js';
import { Channel, ChannelChatMessage } from '../../../shared/app/models/index.js';
import { instanceToInstance } from '../../../shared/app/class-transformer-custom.js';
import { validateOrReject } from 'class-validator';
import logger from '../../services/logger.js';
import { notifier } from '../../services/notifications/notifier.js';
import ChannelChatMessageRepository from '../../repositories/ChannelChatMessageRepository.js';
import { ChannelNotFoundError, ChannelsService } from '../../services/ChannelsService.js';
import PlayerModerationActionRepository from '../../repositories/PlayerModerationActionRepository.js';
import AutoModerationService from '../../services/AutoModerationService.js';
import { RateLimitReachedError, errorToRateLimitReachedErrorPayload, rateLimiterConsumeChannelSlowMode, rateLimiterConsumeChatMessage } from '../../services/rate-limiters.js';

const CHANNEL_ROOM_PREFIX = 'channels/';

@Service()
export default class ChannelWebsocketController implements WebsocketControllerInterface
{
    constructor(
        private io: HexServer,
        private channelChatMessageRepository: ChannelChatMessageRepository,
        private channelsService: ChannelsService,
        private playerModerationActionRepository: PlayerModerationActionRepository,
        private autoModerationService: AutoModerationService,
    ) {}

    onConnection(socket: HexSocket): void
    {
        socket.on('sendChannelChat', async (channelName, content, answer) => {
            const player = getSocketPlayerAllowedToWrite(socket);

            if (player === null) {
                answer({ reason: 'server_error' });
                return;
            }

            if (await this.playerModerationActionRepository.isCurrentlyChatRestricted(player.publicId)) {
                answer({ reason: 'client_error', payload: { translationKey: 'chat_restricted' } });
                return;
            }

            try {
                await rateLimiterConsumeChatMessage(player.publicId);
            } catch (e) {
                if (e instanceof RateLimitReachedError) {
                    answer({
                        reason: 'rate_limited',
                        payload: errorToRateLimitReachedErrorPayload(e),
                    });

                    return;
                }

                answer({ reason: 'server_error' });
                return;
            }

            let channel: Channel;

            try {
                channel = await this.channelsService.getChannel(channelName);
            } catch (e) {
                if (e instanceof ChannelNotFoundError) {
                    answer({ reason: 'client_error', payload: { translationKey: e.message } });
                    return;
                }

                answer({ reason: 'server_error' });
                return;
            }

            if (channel.slowMode !== null) {
                try {
                    await rateLimiterConsumeChannelSlowMode(channel.name, channel.slowMode, player.publicId);
                } catch (e) {
                    if (e instanceof RateLimitReachedError) {
                        answer({
                            reason: 'rate_limited',
                            payload: errorToRateLimitReachedErrorPayload(e),
                        });

                        return;
                    }

                    answer({ reason: 'server_error' });
                    return;
                }
            }

            const message = new ChannelChatMessage();

            message.player = player;
            message.content = content;
            message.createdAt = new Date();
            message.channel = channel;

            try {
                await validateOrReject(message, {
                    groups: ['playerInput'],
                });
            } catch (e) {
                logger.warning('Channel chat validation failed', { validationError: e });
                answer({ reason: 'server_error' });
                return;
            }

            this.io
                .to(Rooms.channel(channelName))
                .emit('channelChatMessagePosted', channelName, instanceToInstance(message, { groups: ['channel'] }))
            ;

            answer();

            await this.channelChatMessageRepository.save(message);

            await this.autoModerationService.moderateChatMessage(player, content, message.publicId);

            notifier.emit('channelChatMessage', channel, message);
        });
    }

    async onJoinRoom(socket: HexSocket, room: string): Promise<void>
    {
        if (!room.startsWith(CHANNEL_ROOM_PREFIX)) {
            return;
        }

        const channelName = room.slice(CHANNEL_ROOM_PREFIX.length);
        const [messages, slowMode] = await Promise.all([
            this.channelsService.getLastMessages(channelName),
            this.channelsService.getSlowMode(channelName),
        ]);

        socket.emit(
            'channelChatMessageUpdate',
            channelName,
            messages.map(m => instanceToInstance(m, { groups: ['channel'] })),
            slowMode,
        );
    }
}
