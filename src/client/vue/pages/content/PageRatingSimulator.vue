<script setup lang="ts">
import { computed, reactive } from 'vue';
import { useSeoMeta } from '@unhead/vue';
import { type Glicko2Rating, type TimedGlicko2Rating, expectedGlicko2Score, predictGlicko2WinProbability, updateGlicko2Ratings } from '../../../../shared/app/glicko2.js';
import AppNumberDiff from '../../components/AppNumberDiff.vue';

useSeoMeta({
    title: 'Rating simulator',
});

interface SimulatorPlayer extends Glicko2Rating
{
    daysInactive: number;
}

const initialPlayer = (): SimulatorPlayer => ({
    rating: 1500,
    deviation: 150,
    volatility: 0.06,
    daysInactive: 0,
});

const playerA = reactive(initialPlayer());
const playerB = reactive(initialPlayer());

const gameEnd = new Date(0);
const toTimedRating = (player: SimulatorPlayer): TimedGlicko2Rating => ({
    ...player,
    createdAt: new Date(-player.daysInactive * 86400000),
});

const validPlayer = (player: SimulatorPlayer): boolean =>
    Number.isFinite(player.rating)
    && Number.isFinite(player.deviation) && player.deviation > 0
    && Number.isFinite(player.volatility) && player.volatility > 0
    && Number.isFinite(player.daysInactive) && player.daysInactive >= 0
    && Number.isFinite(toTimedRating(player).createdAt.getTime());

const valid = computed(() => validPlayer(playerA) && validPlayer(playerB));
const predictions = computed(() => {
    if (!valid.value) {
        return null;
    }

    const first = toTimedRating(playerA);
    const second = toTimedRating(playerB);

    return {
        winProbabilityA: predictGlicko2WinProbability(first, second, gameEnd),
        expectedScoreA: expectedGlicko2Score(first, second, gameEnd),
        expectedScoreB: expectedGlicko2Score(second, first, gameEnd),
    };
});

const simulate = (score: number) => {
    if (!valid.value) {
        return null;
    }

    const [first, second] = updateGlicko2Ratings(toTimedRating(playerA), toTimedRating(playerB), score, gameEnd);
    return { playerA: first, playerB: second };
};

const afterWin = computed(() => simulate(1));
const afterLose = computed(() => simulate(0));

const round = (n: number, precision = 8): number => Math.round(n * (10 ** precision)) / (10 ** precision);

const reset = () => {
    Object.assign(playerA, initialPlayer());
    Object.assign(playerB, initialPlayer());
};

const calculate = () => {
    if (afterWin.value === null) {
        return;
    }

    const { playerA: first, playerB: second } = afterWin.value;
    Object.assign(playerA, first, { daysInactive: 0 });
    Object.assign(playerB, second, { daysInactive: 0 });
};
</script>

<template>
    <h1>Rating simulator</h1>

    <p>Continuous Glicko-2: deviation increases with time since the last rating update, not with the number of games played.</p>

    <p>Player A</p>

    <div class="row g-2">
        <div class="col-sm">
            <div class="form-floating mb-3">
                <input
                    type="number"
                    v-model.number="playerA.rating"
                    step="any"
                    class="form-control"
                    id="playerARating"
                />
                <label for="playerARating">Rating</label>
            </div>
        </div>
        <div class="col-sm">
            <div class="form-floating mb-3">
                <input
                    type="number"
                    v-model.number="playerA.deviation"
                    step="any"
                    class="form-control"
                    id="playerARd"
                />
                <label for="playerARd">Deviation</label>
            </div>
        </div>
        <div class="col-sm">
            <div class="form-floating mb-3">
                <input
                    type="number"
                    v-model.number="playerA.volatility"
                    step="any"
                    class="form-control"
                    id="playerAVolatility"
                />
                <label for="playerAVolatility">Volatility</label>
            </div>
        </div>
        <div class="col-sm">
            <div class="form-floating mb-3">
                <input
                    type="number"
                    v-model.number="playerA.daysInactive"
                    step="any"
                    min="0"
                    class="form-control"
                    id="playerADaysInactive"
                />
                <label for="playerADaysInactive">Days inactive</label>
            </div>
        </div>
    </div>

    <p>Player B</p>

    <div class="row g-2">
        <div class="col-sm">
            <div class="form-floating mb-3">
                <input
                    type="number"
                    v-model.number="playerB.rating"
                    step="any"
                    class="form-control"
                    id="playerBRating"
                />
                <label for="playerBRating">Rating</label>
            </div>
        </div>
        <div class="col-sm">
            <div class="form-floating mb-3">
                <input
                    type="number"
                    v-model.number="playerB.deviation"
                    step="any"
                    class="form-control"
                    id="playerBRd"
                />
                <label for="playerBRd">Deviation</label>
            </div>
        </div>
        <div class="col-sm">
            <div class="form-floating mb-3">
                <input
                    type="number"
                    v-model.number="playerB.volatility"
                    step="any"
                    class="form-control"
                    id="playerBVolatility"
                />
                <label for="playerBVolatility">Volatility</label>
            </div>
        </div>
        <div class="col-sm">
            <div class="form-floating mb-3">
                <input
                    type="number"
                    v-model.number="playerB.daysInactive"
                    step="any"
                    min="0"
                    class="form-control"
                    id="playerBDaysInactive"
                />
                <label for="playerBDaysInactive">Days inactive</label>
            </div>
        </div>
    </div>

    <template v-if="afterWin && afterLose && predictions">
        <p class="m-0">Estimated Player A win probability: {{ round(predictions.winProbabilityA * 100, 1) }}%</p>
        <div class="row">
            <div class="col-6 col-md-5 col-xl-4">
                <div class="progress-stacked mb-3">
                    <div class="progress" role="progressbar" aria-label="Player A win probability" :aria-valuenow="predictions.winProbabilityA * 100" aria-valuemin="0" aria-valuemax="100" :style="{ width: (predictions.winProbabilityA * 100) + '%' }">
                        <div class="progress-bar bg-success">A</div>
                    </div>
                    <div class="progress" role="progressbar" aria-label="Player B win probability" :aria-valuenow="(1 - predictions.winProbabilityA) * 100" aria-valuemin="0" aria-valuemax="100" :style="{ width: ((1 - predictions.winProbabilityA) * 100) + '%' }">
                        <div class="progress-bar bg-danger">B</div>
                    </div>
                </div>
            </div>
        </div>

        <p class="mb-1">Expected scores: Player A ({{ round(predictions.expectedScoreA * 100, 1) }}%) &mdash; Player B ({{ round(predictions.expectedScoreB * 100, 1) }}%)</p>
        <div class="row">
            <div class="col-6 col-md-5 col-xl-4">
                <div class="progress mb-1" role="progressbar" aria-label="Player A expected score" :aria-valuenow="predictions.expectedScoreA * 100" aria-valuemin="0" aria-valuemax="100">
                    <div class="progress-bar bg-success" :style="{ width: (predictions.expectedScoreA * 100) + '%' }">A</div>
                </div>
                <div class="progress mb-3" role="progressbar" aria-label="Player B expected score" :aria-valuenow="predictions.expectedScoreB * 100" aria-valuemin="0" aria-valuemax="100">
                    <div class="progress-bar bg-danger" :style="{ width: (predictions.expectedScoreB * 100) + '%' }">B</div>
                </div>
            </div>
        </div>
        <p class="text-body-secondary small">Win probabilities use both players' deviations. Each rating update uses only the opponent's deviation to calculate its expected score, so the two expected scores need not add up to 100%.</p>

        <div class="row">
            <div class="col">
                <div class="card">
                    <div class="card-body">
                        <p class="lead">If player A wins</p>
                        <table class="table table-borderless">
                            <tbody>
                                <tr class="lead">
                                    <td>Rating</td>
                                    <td>Player A <AppNumberDiff :n="afterWin.playerA.rating - playerA.rating" /></td>
                                    <td>Player B <AppNumberDiff :n="afterWin.playerB.rating - playerB.rating" /></td>
                                </tr>
                                <tr>
                                    <td>Deviation</td>
                                    <td><AppNumberDiff :n="afterWin.playerA.deviation - playerA.deviation" :precision="2" :colors="false" /></td>
                                    <td><AppNumberDiff :n="afterWin.playerB.deviation - playerB.deviation" :precision="2" :colors="false" /></td>
                                </tr>
                                <tr>
                                    <td>Volatility</td>
                                    <td><AppNumberDiff :n="afterWin.playerA.volatility - playerA.volatility" :precision="8" :colors="false" /></td>
                                    <td><AppNumberDiff :n="afterWin.playerB.volatility - playerB.volatility" :precision="8" :colors="false" /></td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
            <div class="col">
                <div class="card">
                    <div class="card-body">
                        <p class="lead">If player A loses</p>
                        <table class="table table-borderless">
                            <tbody>
                                <tr class="lead">
                                    <td>Rating</td>
                                    <td>Player A <AppNumberDiff :n="afterLose.playerA.rating - playerA.rating" /></td>
                                    <td>Player B <AppNumberDiff :n="afterLose.playerB.rating - playerB.rating" /></td>
                                </tr>
                                <tr>
                                    <td>Deviation</td>
                                    <td><AppNumberDiff :n="afterLose.playerA.deviation - playerA.deviation" :precision="2" :colors="false" /></td>
                                    <td><AppNumberDiff :n="afterLose.playerB.deviation - playerB.deviation" :precision="2" :colors="false" /></td>
                                </tr>
                                <tr>
                                    <td>Volatility</td>
                                    <td><AppNumberDiff :n="afterLose.playerA.volatility - playerA.volatility" :precision="8" :colors="false" /></td>
                                    <td><AppNumberDiff :n="afterLose.playerB.volatility - playerB.volatility" :precision="8" :colors="false" /></td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </div>
    </template>
    <p v-else>Enter valid ratings, deviations, volatilities and inactivity durations.</p>

    <button @click="reset" class="btn btn-warning mt-3 me-3">Reset</button>
    <button :disabled="!valid" @click="calculate" class="btn btn-success mt-3 me-3">Player A wins</button>
</template>
