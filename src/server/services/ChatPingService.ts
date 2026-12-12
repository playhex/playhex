import { Service } from 'typedi';
import { Player } from '../../shared/app/models/index.js';
import { extractPingSlugs } from '../../shared/app/chatUtils.js';
import { containsForbiddenWords } from '../../shared/app/autoModeration.js';
import PlayerRepository from '../repositories/PlayerRepository.js';
import { rateLimiterConsumePingSameTarget, RateLimitReachedError } from './rate-limiters.js';

@Service()
export default class ChatPingService
{
    constructor(
        private playerRepository: PlayerRepository,
    ) {}

    /**
     * Players pinged with "@Nickname" in a chat message, who should be notified.
     * Excludes guests, bots, the author, and players pinged too often by this author.
     * Empty if message will be auto-moderated.
     */
    async getPingedPlayers(content: string, author: Player): Promise<Player[]>
    {
        if (containsForbiddenWords(content)) {
            return [];
        }

        const pinged: Player[] = [];

        for (const player of await this.playerRepository.getPlayersBySlugs(extractPingSlugs(content))) {
            if (player.isGuest || player.isBot || player.publicId === author.publicId) {
                continue;
            }

            try {
                await rateLimiterConsumePingSameTarget(author.publicId, player.publicId);
            } catch (e) {
                if (e instanceof RateLimitReachedError) {
                    continue;
                }

                throw e;
            }

            pinged.push(player);
        }

        return pinged;
    }
}
