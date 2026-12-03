import { Service } from 'typedi';
import { Body, CurrentUser, Delete, Get, JsonController, Post, Req, ResponseClassTransformOptions, Session } from 'routing-controllers';
import type { SessionData } from 'express-session';
import PlayerRepository, { MustBeGuestError, PseudoAlreadyTakenError } from '../../../repositories/PlayerRepository.js';
import { authenticate, InvalidPasswordError, LoginNotExistingError } from '../../../services/security/authentication.js';
import { Player } from '../../../../shared/app/models/index.js';
import { defaultInstanceToPlainOptions, GROUP_DEFAULT, GROUP_ME } from '../../../../shared/app/class-transformer-custom.js';
import { AuthenticatedPlayer } from '../middlewares.js';
import type { Request } from 'express';
import { IsString } from 'class-validator';
import { DomainHttpError } from '../../../../shared/app/DomainHttpError.js';
import { InvalidPseudoError, PseudoTooLongError, PseudoTooShortError } from '../../../../shared/app/pseudoUtils.js';
import { rateLimiterConsumeAccountCreation, rateLimiterConsumeFailedLogin } from '../../../services/rate-limiters.js';

// Logged in player receives its own hidden donor info
const meTransformOptions = { ...defaultInstanceToPlainOptions, groups: [GROUP_DEFAULT, GROUP_ME] };

class LoginPasswordInput
{
    /**
     * For login: must match PlayerAccountPassword.login, not Player.pseudo
     * For account creation, will be used for both login and nickname
     */
    @IsString()
    pseudo: string;

    @IsString()
    password: string;
}

class ChangePasswordInput
{
    @IsString()
    oldPassword: string;

    @IsString()
    newPassword: string;
}

/**
 * Start a fresh session for a player who just authenticated (login or account creation).
 *
 * The session id must be renewed here: a session id known before authentication
 * (e.g set by an attacker on a victim's browser) must not stay valid once it carries
 * an authenticated account. See session fixation.
 */
export const regenerateSessionFor = (request: Request, player: Player): Promise<void> => {
    return new Promise((resolve, reject) => {
        request.session.regenerate(err => {
            if (err) {
                reject(err instanceof Error ? err : new Error(String(err)));
                return;
            }

            request.session.playerId = player.publicId;
            resolve();
        });
    });
};

@JsonController()
@Service()
export default class AuthController
{
    constructor(
        private playerRepository: PlayerRepository,
    ) {}

    @Post('/api/auth/me-or-guest')
    @ResponseClassTransformOptions(meTransformOptions)
    async meOrGuest(
        @CurrentUser() player: Player,
        @Session() session: SessionData,
    ) {
        if (player === null) {
            player = await this.playerRepository.createGuest();
        }

        session.playerId = player.publicId;

        return player;
    }

    @Post('/api/auth/guest')
    async guest(
        @Session() session: SessionData,
    ) {
        const player = await this.playerRepository.createGuest();

        session.playerId = player.publicId;

        return player;
    }

    @Post('/api/auth/signup')
    async signup(
        @Body() body: LoginPasswordInput,
        @Req() request: Request,
    ) {
        await rateLimiterConsumeAccountCreation(request.ip);

        try {
            const player = await this.playerRepository.createPlayer(body.pseudo.trim(), body.password);

            await regenerateSessionFor(request, player);

            return player;
        } catch (e) {
            if (e instanceof PseudoAlreadyTakenError) {
                throw new DomainHttpError(409, 'pseudo_already_taken');
            }

            if (e instanceof PseudoTooShortError) {
                throw new DomainHttpError(400, 'pseudo_too_short');
            }

            if (e instanceof PseudoTooLongError) {
                throw new DomainHttpError(400, 'pseudo_too_long');
            }

            if (e instanceof InvalidPseudoError) {
                throw new DomainHttpError(400, 'invalid_pseudo');
            }

            throw e;
        }
    }

    @Post('/api/auth/signup-from-guest')
    async signupFromGuest(
        @AuthenticatedPlayer() player: Player,
        @Body() body: LoginPasswordInput,
        @Req() request: Request,
    ) {
        await rateLimiterConsumeAccountCreation(request.ip);

        try {
            const upgradedPlayer = await this.playerRepository.upgradeGuest(player.publicId, body.pseudo.trim(), body.password);

            await regenerateSessionFor(request, upgradedPlayer);

            return upgradedPlayer;
        } catch (e) {
            if (e instanceof MustBeGuestError) {
                throw new DomainHttpError(403, 'must_be_logged_in_as_guest');
            }

            if (e instanceof PseudoAlreadyTakenError) {
                throw new DomainHttpError(409, 'pseudo_already_taken');
            }

            if (e instanceof PseudoTooShortError) {
                throw new DomainHttpError(400, 'pseudo_too_short');
            }

            if (e instanceof PseudoTooLongError) {
                throw new DomainHttpError(400, 'pseudo_too_long');
            }

            if (e instanceof InvalidPseudoError) {
                throw new DomainHttpError(400, 'invalid_pseudo');
            }

            throw e;
        }
    }

    @Post('/api/auth/login')
    @ResponseClassTransformOptions(meTransformOptions)
    async login(
        @Body() body: LoginPasswordInput,
        @Req() request: Request,
    ) {
        try {
            const player = await authenticate(body.pseudo.trim(), body.password);

            await regenerateSessionFor(request, player);

            return player;
        } catch (e) {
            if (e instanceof LoginNotExistingError) {
                await rateLimiterConsumeFailedLogin(request.ip);
                throw new DomainHttpError(403, 'pseudo_not_existing');
            }

            if (e instanceof InvalidPasswordError) {
                await rateLimiterConsumeFailedLogin(request.ip);
                throw new DomainHttpError(403, 'invalid_password');
            }

            throw e;
        }
    }

    @Get('/api/auth/me')
    @ResponseClassTransformOptions(meTransformOptions)
    me(
        @AuthenticatedPlayer() player: Player,
    ) {
        return player;
    }

    @Delete('/api/auth/logout')
    logout(
        // Use express session to have the new req.session after regenerate.
        @Req() req: Request,
    ) {
        return new Promise(resolve => {
            req.session.regenerate(async (err) => {
                if (err) {
                    throw new Error(err);
                }

                const player = await this.playerRepository.createGuest();

                req.session.playerId = player.publicId;

                resolve(player);
            });
        });
    }

    @Post('/api/auth/change-password')
    async changePassword(
        @AuthenticatedPlayer() player: Player,
        @Body() body: ChangePasswordInput,
    ) {
        try {
            const newPlayer = await this.playerRepository.changePassword(player.publicId, body.oldPassword, body.newPassword);

            return newPlayer;
        } catch (e) {
            if (e instanceof InvalidPasswordError) {
                throw new DomainHttpError(403, 'invalid_password');
            }

            throw e;
        }
    }
}
