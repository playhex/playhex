import { Service } from 'typedi';
import { Body, HttpError, JsonController, Param, Patch } from 'routing-controllers';
import { IsBoolean, IsIn, IsOptional, ValidateIf } from 'class-validator';
import { Expose } from '../../../../shared/app/class-transformer-custom.js';
import { Player } from '../../../../shared/app/models/index.js';
import { AuthenticatedPlayer } from '../middlewares.js';
import { playerThemeIds, type PlayerThemeId } from '../../../../shared/app/playerThemes.js';
import PlayerRepository from '../../../repositories/PlayerRepository.js';

export class UpdateDonorSettingsBody
{
    @Expose()
    @IsOptional()
    @IsIn(playerThemeIds)
    playerTheme?: PlayerThemeId | null;

    @Expose()
    @ValidateIf((body: UpdateDonorSettingsBody) => body.showDonorSince !== undefined)
    @IsBoolean()
    showDonorSince?: boolean;
}

@JsonController()
@Service()
export default class PlayerDonorController
{
    constructor(
        private playerRepository: PlayerRepository,
    ) {}

    @Patch('/api/players/:publicId/donor-settings')
    async updateDonorSettings(
        @AuthenticatedPlayer() player: Player,
        @Param('publicId') publicId: string,
        @Body() body: UpdateDonorSettingsBody,
    ): Promise<Pick<Player, 'playerTheme' | 'showDonorSince'>>
    {
        if (player.publicId !== publicId) {
            throw new HttpError(403, 'Cannot update donor settings for another player');
        }

        const settings: Pick<Player, 'playerTheme' | 'showDonorSince'> = {};

        if (body.playerTheme !== undefined) {
            if (!player.isDonorSince) {
                throw new HttpError(403, 'Only current donors can choose a theme');
            }

            settings.playerTheme = body.playerTheme;
        }

        // Also former donors, so they can hide their past donations
        if (body.showDonorSince !== undefined) {
            if (!player.isDonorSince && !player.alreadyDonatedMonths) {
                throw new HttpError(403, 'Only donors can update donor settings');
            }

            settings.showDonorSince = body.showDonorSince;
        }

        if (Object.keys(settings).length > 0) {
            await this.playerRepository.updateDonorSettings(publicId, settings);
        }

        return settings;
    }
}
