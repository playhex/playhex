import { hexplorerLiveChannelSessionId } from './hexplorerLive.js';

/**
 * Number of last messages sent to a player when joining a channel.
 */
export const CHANNEL_LAST_MESSAGES_COUNT = 16;

/**
 * Number of older messages fetched each time a player loads more messages in a channel.
 */
export const CHANNEL_OLDER_MESSAGES_PAGE_SIZE = 100;

/**
 * Lobby channels by language: "lobby-en", "lobby-fr"...
 */
export const LOBBY_CHANNEL_PATTERN = /^lobby-([a-z]{2})$/;

export type ChannelRoute = { name: string, params?: Record<string, string> };

/**
 * Channels created manually, and the page where they are displayed.
 */
const MANUAL_CHANNEL_ROUTES: Record<string, ChannelRoute> = {
    'cijm-paris-2026': { name: 'cijm2026' },
};

/**
 * Route of the page where a channel chat is displayed, guessed from channel name, or null if unknown.
 */
export const channelRouteFromName = (channelName: string): null | ChannelRoute => {
    if (MANUAL_CHANNEL_ROUTES[channelName]) {
        return MANUAL_CHANNEL_ROUTES[channelName];
    }

    if (LOBBY_CHANNEL_PATTERN.test(channelName)) {
        return { name: 'home' };
    }

    const hexplorerLiveId = hexplorerLiveChannelSessionId(channelName);

    if (hexplorerLiveId !== null) {
        return { name: 'hexplorer-live', params: { publicId: hexplorerLiveId } };
    }

    const match = channelName.match(/^(tournament|kotl)-(.+)$/);

    if (!match) {
        return null;
    }

    const [, prefix, slug] = match;

    return { name: prefix === 'kotl' ? 'ladder' : 'tournament', params: { slug } };
};
