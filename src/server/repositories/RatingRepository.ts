import { Inject, Service } from 'typedi';
import { Repository } from 'typeorm';
import { Game, Player, Rating } from '../../shared/app/models/index.js';
import { type RatingCategory, createInitialRating, getRatingCategoriesFromGame } from '../../shared/app/ratingUtils.js';
import { updateGlicko2Ratings } from '../../shared/app/glicko2.js';

@Service()
export default class RatingRepository
{
    constructor(
        @Inject('Repository<Rating>')
        private ratingRepository: Repository<Rating>,
    ) {}

    /**
     * Get current player rating on a given category.
     * If not yet rating, create and persist one on the fly and returns it.
     */
    async findPlayerRating(player: Player, category: RatingCategory = 'overall'): Promise<Rating>
    {
        const { id } = player;

        if (typeof id !== 'number') {
            throw new Error('Player have no id');
        }

        let rating = await this.ratingRepository.findOne({
            comment: 'find player rating',
            where: {
                player: { id },
                category,
            },
            order: {
                createdAt: 'desc',
                id: 'desc',
            },
        });

        if (rating === null) {
            rating = createInitialRating(player, category);
            await this.persistRatings([rating]);
        }

        return rating;
    }

    /**
     * Get current player rating on a given category.
     * If not yet rating, create and persist one on the fly and returns it.
     */
    async findPlayerRatingHistory(player: Player, category: RatingCategory = 'overall'): Promise<Rating[]>
    {
        const { id } = player;

        if (typeof id !== 'number') {
            throw new Error('Player have no id');
        }

        let ratings = await this.ratingRepository.find({
            comment: 'find player rating history',
            where: {
                player: { id },
                category,
            },
            order: {
                createdAt: 'asc',
                id: 'asc',
            },
        });

        if (ratings.length === 0) {
            ratings = [createInitialRating(player, category)];
            await this.persistRatings(ratings);
        }

        return ratings;
    }

    findPlayerRatings(player: Player, categories: RatingCategory[]): Promise<Rating[]>
    {
        return Promise.all(
            categories.map(category => this.findPlayerRating(player, category)),
        );
    }

    findGameRatingUpdates(game: Game, category: RatingCategory): Promise<Rating[]>
    {
        return this.ratingRepository.find({
            relations: {
                player: true,
            },
            where: {
                games: {
                    id: game.id,
                },
                category,
            },
        });
    }

    /**
     * Creates new instances of Rating from previous ones, and returns them.
     * Also update Player.currentRating,
     * so player should be persisted after this method.
     */
    async updateAfterGame(game: Game): Promise<Rating[]>
    {
        const { winner, endedAt } = game;

        if (typeof winner !== 'number' || !endedAt) {
            throw new Error('Cannot update players rating, game must have ended');
        }

        const newRatings: Rating[] = [];

        for (const category of getRatingCategoriesFromGame(game)) {

            const ratings = await Promise.all(game
                .gameToPlayers
                .map(gameToPlayer => this.findPlayerRating(gameToPlayer.player, category)),
            );

            const updatedRatings = updateGlicko2Ratings(ratings[0], ratings[1], 1 - winner, endedAt);

            updatedRatings.forEach((updated, index) => {
                const rating = new Rating();

                rating.player = game.gameToPlayers[index].player;
                rating.category = category;
                rating.createdAt = endedAt;
                rating.rating = updated.rating;
                rating.ratingChange = updated.rating - ratings[index].rating;
                rating.deviation = updated.deviation;
                rating.volatility = updated.volatility;
                rating.games = [game];

                if (category === 'overall') {
                    rating.player.currentRating = rating;
                }

                newRatings.push(rating);
            });
        }

        return newRatings;
    }

    async persistRatings(ratings: Rating[]): Promise<Rating[]>
    {
        return await this.ratingRepository.save(ratings);
    }
}
