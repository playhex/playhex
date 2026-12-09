import { Service } from 'typedi';
import { Player } from '../../shared/app/models/index.js';
import { keysOf } from '../../shared/app/utils.js';

/**
 * Null when not joined: must not erase the loaded relation on the instance.
 */
const relations: string[] = keysOf<Player>()('aiConfig', 'currentRating');

/**
 * Keeps a single Player instance per publicId.
 *
 * Players are kept in memory for a long time: in active games (GameServer),
 * in socket data, in online players list... Without a single instance,
 * a player updating his avatar or country flag still appears with his old ones
 * on games created before the update, until server restart.
 * Same for rating, updated in memory when a ranked game ends.
 */
@Service()
export default class PlayerIdentityMap
{
    private instances: { [publicId: string]: Player } = {};

    private finalizationRegistry = new FinalizationRegistry<string>(publicId => {
        if (undefined === this.instances[publicId]) {
            delete this.instances[publicId];
        }
    });

    /**
     * @returns The instance used everywhere for this player,
     *          updated with values of the player passed as argument.
     */
    resolve(player: Player): Player
    {
        const instance = this.get(player.publicId);

        if (instance === null) {
            this.instances[player.publicId] = player;
            this.finalizationRegistry.register(player, player.publicId);

            return player;
        }

        if (instance !== player) {
            // Undefined means not selected. Null is copied: column set back to null in database.
            for (const [key, value] of Object.entries(player)) {
                if (value !== undefined && (value !== null || !relations.includes(key))) {
                    Object.assign(instance, { [key]: value });
                }
            }
        }

        return instance;
    }

    /**
     * @returns The instance used everywhere for this player, or null if there is none in memory.
     */
    get(publicId: string): null | Player
    {
        return this.instances[publicId] ?? null;
    }
}
