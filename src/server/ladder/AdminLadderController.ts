import { Authorized, JsonController, Param, Post } from 'routing-controllers';
import { Service } from 'typedi';
import { instanceToPlain } from '../../shared/app/class-transformer-custom.js';
import { ROLE_ADMIN } from '../services/roles.js';
import LadderService from './LadderService.js';

@JsonController()
@Service()
@Authorized(ROLE_ADMIN)
export default class AdminLadderController
{
    constructor(
        private ladderService: LadderService,
    ) {}

    /**
     * Excludes player from the ladder,
     * can rejoin after same delay as when removed for timeouts.
     *
     * @example
     * curl -X POST -H 'Authorization: Bearer <ADMIN_PASSWORD>' \
     *     http://localhost:3000/api/admin/ladders/main/players/<playerPublicId>/exclude
     */
    @Post('/api/admin/ladders/:slug/players/:playerPublicId/exclude')
    async exclude(
        @Param('slug') slug: string,
        @Param('playerPublicId') playerPublicId: string,
    ) {
        const ladder = await this.ladderService.getLadderBySlug(slug);

        return instanceToPlain(await this.ladderService.exclude(ladder, playerPublicId));
    }
}
