// Continuous Glicko-2: It is a Lichess-style implementation of Glicko-2 that updates
// ratings immediately after each ranked game. Players' deviations grow based on time
// since their last game, without rounding to whole rating periods.

export interface Glicko2Rating
{
    rating: number;
    deviation: number;
    volatility: number;
}

export interface TimedGlicko2Rating extends Glicko2Rating
{
    createdAt: Date;
}

const scale = 173.7178;
const tau = 0.75;
const ratingPeriodsPerDay = 0.21436; // value used by Lichess, RD grows from 60 to 110 in a year given vol 0.06
const millisecondsPerDay = 24 * 60 * 60 * 1000;
const minDeviation = 45;
const maxDeviation = 350;
const maxVolatility = 0.1;

const clampDeviation = (deviation: number): number =>
    Math.max(minDeviation, Math.min(maxDeviation, deviation));

export const liveDeviation = (rating: TimedGlicko2Rating, at: Date): number => {
    const periods = Math.max(0, at.getTime() - rating.createdAt.getTime()) / millisecondsPerDay * ratingPeriodsPerDay;
    const volatility = Math.min(maxVolatility, rating.volatility);
    return clampDeviation(Math.hypot(clampDeviation(rating.deviation), scale * volatility * Math.sqrt(periods)));
};

const g = (phi: number): number => 1 / Math.sqrt(1 + 3 * (phi / Math.PI) ** 2);

const expectedScore = (ratingDifference: number, weight: number): number =>
    1 / (1 + Math.exp(-weight * ratingDifference / scale));

export const expectedGlicko2Score = (player: TimedGlicko2Rating, opponent: TimedGlicko2Rating, at: Date): number =>
    expectedScore(player.rating - opponent.rating, g(liveDeviation(opponent, at) / scale));

export const predictGlicko2WinProbability = (player: TimedGlicko2Rating, opponent: TimedGlicko2Rating, at: Date): number => {
    const deviation = Math.hypot(liveDeviation(player, at), liveDeviation(opponent, at));
    return expectedScore(player.rating - opponent.rating, g(deviation / scale));
};

const updateVolatility = (sigma: number, phi: number, information: number, residual: number): number => {
    const a = 2 * Math.log(sigma);
    const f = (x: number): number => {
        const variance = Math.exp(x);
        const denominator = 1 + (phi ** 2 + variance) * information;
        return variance * (residual ** 2 - information * denominator) / (2 * denominator ** 2)
            - (x - a) / tau ** 2;
    };

    let lower = a;
    let upper = a;

    while (f(lower) < 0) {
        lower -= tau;
    }

    while (f(upper) > 0) {
        upper += tau;
    }

    while (upper - lower > 1e-8) {
        const middle = (lower + upper) / 2;

        if (f(middle) > 0) {
            lower = middle;
        } else {
            upper = middle;
        }
    }

    return Math.min(maxVolatility, Math.exp((lower + upper) / 4));
};

const updatePlayer = (
    player: TimedGlicko2Rating,
    opponent: TimedGlicko2Rating,
    score: number,
    at: Date,
): Glicko2Rating => {
    const phi = liveDeviation(player, at) / scale;
    const weight = g(liveDeviation(opponent, at) / scale);
    const expected = expectedScore(player.rating - opponent.rating, weight);
    const information = weight ** 2 * expected * (1 - expected);
    const residual = weight * (score - expected);
    const volatility = updateVolatility(Math.min(maxVolatility, player.volatility), phi, information, residual);

    // phi already accounts for the time since the previous game
    const posteriorPhi = 1 / Math.sqrt(1 / phi ** 2 + information);

    return {
        rating: player.rating + scale * posteriorPhi ** 2 * residual,
        deviation: clampDeviation(scale * posteriorPhi),
        volatility,
    };
};

export const updateGlicko2Ratings = (
    first: TimedGlicko2Rating,
    second: TimedGlicko2Rating,
    score: number,
    at: Date,
): [Glicko2Rating, Glicko2Rating] => [
    updatePlayer(first, second, score, at),
    updatePlayer(second, first, 1 - score, at),
];
