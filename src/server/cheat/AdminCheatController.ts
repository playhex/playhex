import { Authorized, Body, JsonController, Param, Post } from 'routing-controllers';
import { Service } from 'typedi';
import { IsBoolean, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { instanceToPlain } from '../../shared/app/class-transformer-custom.js';
import { CHEAT_FLAG_DEFAULT_DAYS, CHEAT_FLAG_MAX_DAYS } from '../../shared/app/cheatUtils.js';
import { ROLE_MODERATOR } from '../services/roles.js';
import CheatService from './CheatService.js';

class FlagCheaterBody
{
    /**
     * Sent to the cheater in their notification.
     */
    @IsString()
    @IsNotEmpty()
    @MaxLength(255)
    reason: string;

    /**
     * Whether player cannot play ranked games, tournaments and ladder while flagged.
     */
    @IsOptional()
    @IsBoolean()
    restricted: boolean = true;

    @IsOptional()
    @IsInt()
    @Min(1)
    @Max(CHEAT_FLAG_MAX_DAYS)
    days: number = CHEAT_FLAG_DEFAULT_DAYS;
}

@JsonController()
@Service()
@Authorized(ROLE_MODERATOR)
export default class AdminCheatController
{
    constructor(
        private cheatService: CheatService,
    ) {}

    /**
     * Player cheated in this game. See CheatService.flagCheater().
     */
    @Post('/api/admin/games/:gamePublicId/players/:playerPublicId/cheat')
    async flagOnGame(
        @Param('gamePublicId') gamePublicId: string,
        @Param('playerPublicId') playerPublicId: string,
        @Body() input: FlagCheaterBody,
    ) {
        return instanceToPlain(await this.cheatService.flagCheater({ ...input, playerPublicId, gamePublicId }));
    }

    /**
     * Player cheated, not related to a specific game.
     */
    @Post('/api/admin/players/:playerPublicId/cheat')
    async flag(
        @Param('playerPublicId') playerPublicId: string,
        @Body() input: FlagCheaterBody,
    ) {
        return instanceToPlain(await this.cheatService.flagCheater({ ...input, playerPublicId }));
    }
}
