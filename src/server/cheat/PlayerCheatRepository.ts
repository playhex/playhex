import { Inject, Service } from 'typedi';
import { In, MoreThan, Repository } from 'typeorm';
import { Player, PlayerCheat } from '../../shared/app/models/index.js';
import { PlayerCheatFlag } from '../../shared/app/cheatUtils.js';

@Service()
export default class PlayerCheatRepository
{
    constructor(
        @Inject('Repository<PlayerCheat>')
        private playerCheatRepository: Repository<PlayerCheat>,
    ) {}

    /**
     * Players currently flagged as cheater, by publicId. Players not flagged are absent.
     * With several active flags: latest end date, and restricted if any restricted flag is still active.
     */
    async getFlags(playerPublicIds: string[], now = new Date()): Promise<Record<string, PlayerCheatFlag>>
    {
        const flags: Record<string, PlayerCheatFlag> = {};

        if (playerPublicIds.length === 0) {
            return flags;
        }

        const playerCheats = await this.playerCheatRepository.find({
            where: {
                player: { publicId: In(playerPublicIds) },
                endsAt: MoreThan(now),
            },
            relations: { player: true },
        });

        for (const { player, endsAt, restricted } of playerCheats) {
            const flag = flags[player.publicId];

            flags[player.publicId] = {
                endsAt: flag === undefined || endsAt > flag.endsAt ? endsAt : flag.endsAt,
                restricted: restricted || (flag?.restricted ?? false),
            };
        }

        return flags;
    }

    async isRestricted(player: Pick<Player, 'id'>, now = new Date()): Promise<boolean>
    {
        if (player.id === undefined) {
            return false;
        }

        return await this.playerCheatRepository.existsBy({
            playerId: player.id,
            endsAt: MoreThan(now),
            restricted: true,
        });
    }

    /**
     * All flags of a player, active and past, latest first.
     */
    async findForPlayer(playerId: number): Promise<PlayerCheat[]>
    {
        return await this.playerCheatRepository.find({
            where: { playerId },
            relations: { game: true },
            order: { createdAt: 'desc' },
        });
    }

    async save(playerCheat: PlayerCheat): Promise<PlayerCheat>
    {
        return await this.playerCheatRepository.save(playerCheat);
    }
}
