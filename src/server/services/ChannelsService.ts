import { Repository } from 'typeorm';
import { Channel, ChannelChatMessage } from '../../shared/app/models/index.js';
import { Inject, Service } from 'typedi';
import ChannelChatMessageRepository from '../repositories/ChannelChatMessageRepository.js';
import { languagesCodesISO6391 } from '../../shared/app/codes.js';
import TournamentStore from '../store/TournamentStore.js';
import LadderRepository from '../ladder/LadderRepository.js';
import HexplorerLiveService from '../hexplorer-live/HexplorerLiveService.js';
import { CHANNEL_LAST_MESSAGES_COUNT, CHANNEL_OLDER_MESSAGES_PAGE_SIZE, LOBBY_CHANNEL_PATTERN } from '../../shared/app/channelUtils.js';
import { hexplorerLiveChannelSessionId } from '../../shared/app/hexplorerLive.js';

export class ChannelNotFoundError extends Error {}

@Service()
export class ChannelsService
{
    constructor(
        private channelChatMessageRepository: ChannelChatMessageRepository,
        private tournamentStore: TournamentStore,
        private ladderRepository: LadderRepository,
        private hexplorerLiveService: HexplorerLiveService,

        @Inject('Repository<Channel>')
        private channelRepository: Repository<Channel>,
    ) {}

    async getLastMessages(channelName: string): Promise<ChannelChatMessage[]>
    {
        const recentMessages = await this.channelChatMessageRepository
            .findLastMessages(channelName, CHANNEL_LAST_MESSAGES_COUNT)
        ;

        return recentMessages.reverse();
    }

    /**
     * Messages posted before a given date, used to load older messages.
     */
    async getMessagesBefore(channelName: string, before: Date): Promise<ChannelChatMessage[]>
    {
        const olderMessages = await this.channelChatMessageRepository
            .findLastMessages(channelName, CHANNEL_OLDER_MESSAGES_PAGE_SIZE, before)
        ;

        return olderMessages.reverse();
    }

    /**
     * Slow mode of a channel (max messages per minute per player), or null if none.
     * Does not create channel.
     */
    async getSlowMode(channelName: string): Promise<null | number>
    {
        const channel = await this.channelRepository.findOne({
            select: { slowMode: true },
            where: { name: channelName },
        });

        return channel?.slowMode ?? null;
    }

    /**
     * @throws {ChannelNotFoundError} If channel not existing (and cannot be auto created)
     */
    async getChannel(channelName: string): Promise<Channel>
    {
        return await this.loadOrCreateChannelIfAllowed(channelName);
    }

    private async loadOrCreateChannelIfAllowed(channelName: string): Promise<Channel>
    {
        // Hexplorer live chat is closed once session ended
        const hexplorerLiveId = hexplorerLiveChannelSessionId(channelName);

        if (hexplorerLiveId !== null && !this.hexplorerLiveService.sessionExists(hexplorerLiveId)) {
            throw new ChannelNotFoundError('hexplorer_live.errors.session_not_found');
        }

        let channel = await this.channelRepository.findOne({
            where: { name: channelName },
        });

        if (channel) {
            return channel;
        }

        if (!await this.allowedToAutoCreateChannel(channelName)) {
            throw new ChannelNotFoundError(`No channel "${channelName}"`);
        }

        channel = new Channel();

        channel.name = channelName;

        return await this.channelRepository.save(channel);
    }

    /**
     * Create channel in database if needed,
     * instead of being forced to do it manually when installing project.
     */
    private async allowedToAutoCreateChannel(channelName: string): Promise<boolean>
    {
        // Allow "lobby-en", "lobby-.." as soon as language code is valid
        const lobbyByLanguage = channelName.match(LOBBY_CHANNEL_PATTERN);

        if (lobbyByLanguage) {
            return languagesCodesISO6391.has(lobbyByLanguage[1]);
        }

        // Allow tournament channels "tourament-[slug]"
        const tournament = channelName.match(/^tournament-(.*)$/);

        if (tournament) {
            const slug = tournament[1];

            return await this.tournamentStore.slugExists(slug);
        }

        // Allow King of the Hill channels "kotl-[slug]"
        const ladder = channelName.match(/^kotl-(.*)$/);

        if (ladder) {
            return await this.ladderRepository.findLadderBySlug(ladder[1]) !== null;
        }

        // Allow Hexplorer live session channels "hexplorer-live-[publicId]", only while session is running, see above
        if (hexplorerLiveChannelSessionId(channelName) !== null) {
            return true;
        }

        return false;
    };
}
