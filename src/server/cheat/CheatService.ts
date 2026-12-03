import { Service } from 'typedi';
import { ChatMessage, Game, Player, PlayerCheat } from '../../shared/app/models/index.js';
import { pseudoString } from '../../shared/app/pseudoUtils.js';
import { getPlayers } from '../../shared/app/gameUtils.js';
import { CHEAT_FLAG_DEFAULT_DAYS, cheatFlagEndsAt } from '../../shared/app/cheatUtils.js';
import PlayerRepository from '../repositories/PlayerRepository.js';
import GameStore from '../store/GameStore.js';
import TournamentStore from '../store/TournamentStore.js';
import LadderService from '../ladder/LadderService.js';
import { notifier } from '../services/notifications/notifier.js';
import logger from '../services/logger.js';
import PlayerCheatRepository from './PlayerCheatRepository.js';
import { CheatError } from './CheatError.js';
import { isDuplicateError } from '../repositories/typeormUtils.js';

export type FlagCheaterInput = {
    playerPublicId: string;

    /**
     * Game in which player cheated, if any
     */
    gamePublicId?: null | string;

    /**
     * Free text, sent to the cheater only
     */
    reason: string;

    /**
     * Whether player cannot play ranked games, tournaments and ladder while flagged
     */
    restricted?: boolean;

    /**
     * Flag duration
     */
    days?: number;
};

@Service()
export default class CheatService
{
    constructor(
        private playerCheatRepository: PlayerCheatRepository,
        private playerRepository: PlayerRepository,
        private gameStore: GameStore,
        private tournamentStore: TournamentStore,
        private ladderService: LadderService,
    ) {}

    /**
     * Flags a player as cheater, for some days:
     * - flag displayed on their profile and their games
     * - if restricted: no ranked games, no tournaments, no ladder, kicked from not yet started tournaments, excluded from ladders
     * - if on a game:
     *     - game becomes unranked; if already ended, rating changes are kept until ratings are recalculated
     *     - King of the Hill game: result voided, cheater excluded, victim gets back their seat
     *     - message posted in game chat
     * - cheater and victim notified in their mailbox
     */
    async flagCheater({ playerPublicId, gamePublicId = null, reason, restricted = true, days = CHEAT_FLAG_DEFAULT_DAYS }: FlagCheaterInput, now = new Date()): Promise<PlayerCheat>
    {
        const cheater = await this.playerRepository.getPlayer(playerPublicId);

        if (cheater === null) {
            throw new CheatError('anti_cheat.player_not_found', 404);
        }

        const game = gamePublicId === null ? null : await this.getPersistedGame(gamePublicId);
        let victim: null | Player = null;

        if (game !== null) {
            const players = getPlayers(game);

            if (!players.some(player => player.publicId === playerPublicId)) {
                throw new CheatError('anti_cheat.player_not_in_game', 400);
            }

            victim = players.find(player => player.publicId !== playerPublicId) ?? null;
        }

        // Ladder first: refuses if ladder game is not over or already reported, so nothing else is done
        const ladderChallenge = game === null
            ? null
            : await this.ladderService.onCheaterFlagged(game.publicId, playerPublicId, now)
        ;

        const playerCheat = new PlayerCheat();

        playerCheat.player = cheater;
        playerCheat.playerId = cheater.id!;
        playerCheat.game = game;
        playerCheat.gameId = game?.id ?? null;
        playerCheat.reason = reason;
        playerCheat.restricted = restricted;
        playerCheat.createdAt = now;
        playerCheat.endsAt = cheatFlagEndsAt(days, now);

        try {
            await this.playerCheatRepository.save(playerCheat);
        } catch (e) {
            if (isDuplicateError(e)) {
                throw new CheatError('anti_cheat.cheat_already_reported', 409);
            }

            throw e;
        }

        if (game !== null) {
            const wasRanked = game.ranked;

            if (wasRanked) {
                await this.gameStore.unrankGame(game.publicId);
            }

            await this.postChatMessage(game, cheater, wasRanked, ladderChallenge !== null);
        }

        if (restricted) {
            await this.kickFromTournaments(cheater);

            try {
                await this.ladderService.excludeCheater(cheater.publicId, now);
            } catch (e) {
                logger.error('Could not exclude cheater from ladders', { player: cheater.publicId, message: e?.message });
            }
        }

        notifier.emit('cheaterFlagged', playerCheat, victim);

        return playerCheat;
    }

    /**
     * Game must be persisted to be referenced by PlayerCheat.
     */
    private async getPersistedGame(gamePublicId: string): Promise<Game>
    {
        const gameServer = this.gameStore.getActiveGame(gamePublicId);

        if (gameServer !== null) {
            return gameServer.getGame().id === undefined
                ? await gameServer.persist()
                : gameServer.getGame()
            ;
        }

        const game = await this.gameStore.getActiveOrArchivedGame(gamePublicId);

        if (game === null) {
            throw new CheatError('anti_cheat.game_not_found', 404);
        }

        return game;
    }

    private async kickFromTournaments(player: Player): Promise<void>
    {
        for (const tournament of this.tournamentStore.getActiveTournaments({ playerPublicId: player.publicId })) {
            const activeTournament = this.tournamentStore.getActiveTournament(tournament.publicId);

            try {
                await activeTournament?.systemKick(player.publicId);
            } catch (e) {
                logger.error('Could not kick cheater from tournament', { tournament: tournament.publicId, player: player.publicId, message: e?.message });
            }
        }
    }

    private async postChatMessage(game: Game, cheater: Player, wasRanked: boolean, isLadderGame: boolean): Promise<void>
    {
        const player = pseudoString(cheater);
        const chatMessage = new ChatMessage();

        chatMessage.player = null;
        chatMessage.translationParameters = { player };
        chatMessage.createdAt = new Date();

        if (isLadderGame) {
            chatMessage.content = `${player} has been flagged for cheating in this game, which is no longer ranked, and its King of the Hill result has been canceled.`;
            chatMessage.contentTranslationKey = 'anti_cheat.cheat_chat_message_ladder';
        } else if (wasRanked) {
            chatMessage.content = `${player} has been flagged for cheating in this game, which is no longer ranked.`;
            chatMessage.contentTranslationKey = 'anti_cheat.cheat_chat_message_unranked';
        } else {
            chatMessage.content = `${player} has been flagged for cheating in this game.`;
            chatMessage.contentTranslationKey = 'anti_cheat.cheat_chat_message';
        }

        const result = await this.gameStore.postChatMessage(game.publicId, chatMessage);

        if (result !== true) {
            logger.error('Could not post cheat chat message', { game: game.publicId, result });
        }
    }
}
