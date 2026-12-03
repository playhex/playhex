import { BadRequestError, Get, JsonController, QueryParam } from 'routing-controllers';
import { Service } from 'typedi';
import { OwnPlayerCheat, PlayerCheatFlag } from '../../shared/app/cheatUtils.js';
import { Player } from '../../shared/app/models/index.js';
import { AuthenticatedPlayer } from '../controllers/http/middlewares.js';
import PlayerCheatRepository from './PlayerCheatRepository.js';

@JsonController()
@Service()
export default class PlayerCheatController
{
    constructor(
        private playerCheatRepository: PlayerCheatRepository,
    ) {}

    /**
     * Players currently flagged as cheater, by publicId, among given comma separated publicIds.
     * Reason is only shown to the flagged player, see /api/player-cheats.
     */
    @Get('/api/cheat-flags')
    async getFlags(
        @QueryParam('players', { required: true }) players: string,
    ): Promise<Record<string, PlayerCheatFlag>> {
        const publicIds = players.split(',').filter(publicId => publicId !== '');

        if (publicIds.length > 10) {
            throw new BadRequestError('Too many players');
        }

        return await this.playerCheatRepository.getFlags(publicIds);
    }

    /**
     * My cheat flags, active and past, with reason.
     */
    @Get('/api/player-cheats')
    async getMine(
        @AuthenticatedPlayer() player: Player,
    ): Promise<OwnPlayerCheat[]> {
        return (await this.playerCheatRepository.findForPlayer(player.id!)).map(playerCheat => ({
            reason: playerCheat.reason,
            restricted: playerCheat.restricted,
            createdAt: playerCheat.createdAt,
            endsAt: playerCheat.endsAt,
            gamePublicId: playerCheat.game?.publicId ?? null,
        }));
    }
}
