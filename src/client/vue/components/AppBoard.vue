<script setup lang="ts">
import { playerGender } from '../../../shared/app/playerPronouns.js';
import { computed, onMounted, onUnmounted, ref, Ref, PropType, toRefs } from 'vue';
import { storeToRefs } from 'pinia';
import { IconCheck, IconChevronBarLeft, IconChevronBarRight, IconChevronLeft, IconChevronRight, IconCrosshair, IconHandicap, IconScissors, IconTrophyFill, IconX } from '../icons.js';
import AppChrono from './AppChrono.vue';
import AppPseudo from './AppPseudo.vue';
import AppPlayerAvatar from './AppPlayerAvatar.vue';
import { Player } from '../../../shared/app/models/index.js';
import TimeControlType from '../../../shared/time-control/TimeControlType.js';
import { GameTimeData } from '../../../shared/time-control/TimeControl.js';
import useCurrentGameStore from '../../stores/currentGameStore.js';
import { useGameViewOrientation } from '../composables/useGameViewOrientation.js';
import { vReplayHold } from '../directives/vReplayHold.js';
import { errorToString } from '../../../shared/app/utils.js';
import { isEditDistanceProtocolActive, maxEditDistance, protocolActorPublicId } from '../../../shared/app/editDistanceProtocol.js';
import useAuthStore from '../../stores/authStore.js';
import { pseudoString } from '../../../shared/app/pseudoUtils.js';

const pixiApp = ref<HTMLElement>();

const props = defineProps({
    players: {
        type: Array as PropType<(null | Player)[]>,
        required: true,
    },
    timeControlOptions: {
        type: Object as PropType<TimeControlType>,
        required: false,
        default: null,
    },
    timeControlValues: {
        type: Object as PropType<null | GameTimeData>,
        required: false,
        default: null,
    },

    /**
     * Show only players names, not linked to PlayHex profiles.
     * Used for external games.
     */
    plainNames: {
        type: Boolean,
        default: false,
    },
});

const {
    players,
    timeControlOptions,
    timeControlValues,
    plainNames,
} = toRefs(props);

const {
    engineGame,
    gameView,
    game,
    conditionalMovesEditor,
    gameUIMode,
    shouldDisplayAnswerUndoMove,
    shouldDisplayAnswerCancel,
    handicapStatus,
    localPlayerIndex,
} = storeToRefs(useCurrentGameStore());

const {
    stopConditionalMoves,
    enableSimulationMode,
    disableSimulationMode,
    answerUndo,
    sendPass,
    answerCancel,
    chooseEditDistance,
    chooseEditDistanceProposer,
    undoEditDistanceStone,
    lockEditDistancePosition,
    chooseEditDistanceColor,
} = useCurrentGameStore();

const { loggedInPlayer } = storeToRefs(useAuthStore());

const editDistanceInput = ref(0);

/*
 * Takeback request from opponent
 */

/**
 * Pseudo of the player who asked for a takeback, to show it in the takeback request bar.
 */
const undoRequestGender = computed(() => playerGender(game.value?.undoRequest == null ? null : players.value[game.value.undoRequest]));

const undoRequestPseudo = computed<string>(() => {
    const undoRequest = game.value?.undoRequest;

    if (undoRequest === null || undoRequest === undefined) {
        return '';
    }

    const player = players.value[undoRequest];

    return player ? pseudoString(player, 'pseudo') : '';
});

/**
 * Message explaining what is happening while handicap is being set up.
 */
const handicapMessage = computed<null | { key: string, params: Record<string, string | number> }>(() => {
    const status = handicapStatus.value;

    if (status === null) {
        return null;
    }

    const pseudo = (playerIndex: number): string => {
        const player = players.value[playerIndex];

        return player ? pseudoString(player, 'pseudo') : '';
    };

    const me = localPlayerIndex.value;

    switch (status.type) {
        case 'first_stone': {
            const params = { player: pseudo(0), beneficiary: pseudo(status.followUpPlayerIndex), count: status.followUpStones, swappedCount: status.followUpStones + 1 };
            const suffix = me === 0 ? '_you' : '';

            if (status.followUpPlayerIndex === 1) {
                return { key: 'handicap.setup.first_stone_for_blue' + (me === 0 ? '_you' : me === 1 ? '_beneficiary' : ''), params };
            }

            if (!status.swappable) {
                return { key: 'handicap.setup.no_swap' + suffix, params: { ...params, count: status.followUpStones + 1 } };
            }

            return { key: 'handicap.setup.first_stone_then' + suffix, params };
        }

        case 'swap_decision':
            return {
                key: 'handicap.setup.swap_decision' + (me === 1 ? '_you' : me === 0 ? '_beneficiary' : ''),
                params: { player: pseudo(1), beneficiary: pseudo(status.beneficiaryIndex), count: status.stones, swappedCount: status.stones + 1 },
            };

        case 'stones':
        case 'forced_pass': {
            const beneficiaryIndex = status.type === 'stones' ? status.playerIndex : 1 - status.playerIndex;

            return {
                key: 'handicap.setup.stones' + (status.type === 'stones' && status.afterSwap ? '_after_swap' : '') + (me === beneficiaryIndex ? '_you' : ''),
                params: { player: pseudo(beneficiaryIndex), count: status.stones },
            };
        }
    }

    return null;
});

/**
 * Other bars have priority: same order as in template.
 */
const shouldDisplayHandicapBar = computed<boolean>(() => {
    return handicapMessage.value !== null
        && gameUIMode.value === 'play'
        && !shouldDisplayAnswerCancel.value
        && !shouldDisplayAnswerUndoMove.value
    ;
});

const shouldDisplayRefuseSwap = computed<boolean>(() => {
    return handicapStatus.value?.type === 'swap_decision' && localPlayerIndex.value === 1;
});

const editDistanceBanner = computed(() => {
    const protocol = game.value?.openingProtocol;

    const seats = players.value.filter((player): player is Player => player !== null);

    if (!game.value || !protocol || !isEditDistanceProtocolActive(protocol) || seats.length < 2) {
        return null;
    }

    const actorPublicId = protocolActorPublicId(protocol, seats.map(player => player.publicId));
    const actor = seats.find(player => player.publicId === actorPublicId) ?? null;
    const other = seats.find(player => player.publicId !== loggedInPlayer.value?.publicId) ?? null;
    const remaining = protocol.editDistance === null ? 0 : protocol.editDistance - protocol.setupMoves.length;

    return {
        protocol,
        actorName: actor ? pseudoString(actor, 'pseudo') : '',
        otherName: other ? pseudoString(other, 'pseudo') : '',
        mine: loggedInPlayer.value?.publicId === actorPublicId,
        remaining,
        max: maxEditDistance(game.value.boardsize),
    };
});

const shouldDisplayEditDistanceBar = computed<boolean>(() => {
    return editDistanceBanner.value !== null
        && gameUIMode.value === 'play'
        && !shouldDisplayAnswerCancel.value
        && !shouldDisplayAnswerUndoMove.value
    ;
});

/**
 * Pseudo of the player who proposed to cancel the game, to show it in the cancel request bar.
 */
const cancelRequestPseudo = computed<string>(() => {
    const cancelRequest = game.value?.cancelRequest;

    if (cancelRequest === null || cancelRequest === undefined) {
        return '';
    }

    const player = players.value[cancelRequest];

    return player ? pseudoString(player, 'pseudo') : '';
});

const cancelRequestGender = computed(() => playerGender(game.value?.cancelRequest == null ? null : players.value[game.value.cancelRequest]));

/*
 * Add pixi view
 */

/**
 * Error thrown while mounting board, displayed instead of an empty board.
 */
const mountError = ref<null | string>(null);

/**
 * Board still not mounted after a while,
 * displayed to not leave player with an empty board.
 */
const mountTooLong = ref(false);

let mountTooLongTimeout: null | ReturnType<typeof setTimeout> = null;

onMounted(() => {
    if (!pixiApp.value) {
        throw new Error('No element with ref="pixiApp"');
    }

    if (!gameView.value) {
        throw new Error('no game view');
    }

    mountTooLongTimeout = setTimeout(() => mountTooLong.value = true, 10000);

    gameView.value.mount(pixiApp.value)
        .then(() => mountTooLong.value = false)
        .catch((e: unknown) => {
            // eslint-disable-next-line no-console
            console.error('Could not display board', e);
            mountError.value = errorToString(e);
        })
        .finally(() => {
            if (mountTooLongTimeout !== null) {
                clearTimeout(mountTooLongTimeout);
            }
        })
    ;
});

onUnmounted(() => {
    if (mountTooLongTimeout !== null) {
        clearTimeout(mountTooLongTimeout);
    }

    gameView.value?.destroy();
});

const orientation = useGameViewOrientation(gameView);

/*
 * Simulation mode
 */

const btnRewindBack = ref<HTMLElement>();
const btnRewindForward = ref<HTMLElement>();

const blinkButton = (button: Ref<HTMLElement | undefined>) => {
    button.value?.classList.add('active');
    setTimeout(() => button.value?.classList.remove('active'), 80);
};

const rewindZero = () => enableSimulationMode().rewindToFirstMove();
const backward = () => enableSimulationMode().rewind(1);
const forward = () => enableSimulationMode().forward(1);
const rewindCurrent = () => enableSimulationMode().resetSimulationAndRewind();
const rewindClose = () => disableSimulationMode();

const onKeyPress = (eventKey: string, callback: () => void): () => void => {
    const cb = (event: KeyboardEvent) => {
        // Ignore when in another mode,
        // to prevent switching to simulation mode when I was in conditional moves mode
        if (gameUIMode.value !== 'play' && gameUIMode.value !== 'simulation') {
            return;
        }

        // Ignore when I am writing in an input or textarea
        // to prevent indesirable trigger
        if ((event.target as HTMLElement | null)?.nodeName === 'INPUT') {
            return;
        }

        if (event.key === eventKey) {
            callback();
        }
    };

    window.addEventListener('keydown', cb);

    return () => {
        window.removeEventListener('keydown', cb);
    };
};

const unlisten: (() => void)[] = [
    onKeyPress('ArrowLeft', () => {
        backward();
        blinkButton(btnRewindBack);
    }),

    onKeyPress('ArrowRight', () => {
        forward();
        blinkButton(btnRewindForward);
    }),
];

onUnmounted(() => {
    for (const cb of unlisten) {
        cb();
    }
});
</script>

<template>
    <div class="app-board" :class="{ 'has-rewind-controls': gameUIMode !== 'play' || shouldDisplayAnswerCancel || shouldDisplayAnswerUndoMove || shouldDisplayHandicapBar || shouldDisplayEditDistanceBar, 'has-handicap-bar': shouldDisplayHandicapBar, 'has-edit-distance-bar': shouldDisplayEditDistanceBar }">
        <div class="board-container" ref="pixiApp"></div>

        <div v-if="mountError || mountTooLong" class="board-mount-error">
            <p class="text-danger">{{ mountError ? $t('board_mount_error.error') : $t('board_mount_error.too_long') }}</p>
            <p v-if="mountError"><code>{{ mountError }}</code></p>
            <p>
                <i18next :translation="$t('board_mount_error.go_to_rescue')">
                    <template #link>
                        <router-link :to="{ name: 'rescue' }">/rescue</router-link>
                    </template>
                </i18next>
            </p>
        </div>

        <div v-if="engineGame" :class="['game-info-overlay', `orientation-${orientation}`]">
            <div class="player player-a">
                <p v-if="players">
                    <span v-if="shouldDisplayEditDistanceBar" class="nickname text-danger">{{ $t('edit_distance.red') }}</span>
                    <span v-else-if="players[0] && plainNames" class="nickname text-danger">{{ players[0].pseudo }}</span>
                    <template v-else-if="players[0]">
                        <AppPlayerAvatar :player="players[0]" thumbnail onlineStatus class="board-avatar me-1" />
                        <AppPseudo
                            flag
                            rating
                            :player="players[0]"
                            classes="text-danger"
                            class="nickname"
                        />
                    </template>
                    <span v-else class="fst-italic">{{ $t('waiting') }}</span>
                    <span v-if="engineGame.getWinner() === 0">&nbsp;<IconTrophyFill class="text-warning" /></span>
                </p>
                <AppChrono
                    v-if="timeControlOptions && timeControlValues && !shouldDisplayEditDistanceBar"
                    :timeControlOptions="timeControlOptions"
                    :playerTimeData="timeControlValues.players[0]"
                    class="my-1"
                />
            </div>
            <div class="player player-b">
                <p v-if="players">
                    <span v-if="engineGame.getWinner() === 1"><IconTrophyFill class="text-warning" />&nbsp;</span>
                    <span v-if="shouldDisplayEditDistanceBar" class="nickname text-primary">{{ $t('edit_distance.blue') }}</span>
                    <span v-else-if="players[1] && plainNames" class="nickname text-primary">{{ players[1].pseudo }}</span>
                    <template v-else-if="players[1]">
                        <AppPlayerAvatar :player="players[1]" thumbnail onlineStatus class="board-avatar me-1" />
                        <AppPseudo
                            flag
                            rating
                            alignItems="right"
                            :player="players[1]"
                            classes="text-primary"
                            class="nickname"
                        />
                    </template>
                    <span v-else class="fst-italic">{{ $t('waiting') }}</span>
                </p>
                <AppChrono
                    v-if="timeControlOptions && timeControlValues && !shouldDisplayEditDistanceBar"
                    :timeControlOptions="timeControlOptions"
                    :playerTimeData="timeControlValues.players[1]"
                    class="my-1"
                />
            </div>
        </div>
        <p v-else>{{ $t('initializing_game') }}</p>

        <div v-if="gameUIMode === 'simulation'" v-replay-hold="enableSimulationMode" class="rewind-controls replay-controls">
            <!-- backward initial -->
            <button type="button" @click="rewindZero()" class="btn btn-outline-primary">
                <IconChevronBarLeft />
            </button>

            <!-- backward -->
            <button type="button" data-replay-step="rewind" class="btn btn-outline-primary flex-grow-1" ref="btnRewindBack">
                <IconChevronLeft />
            </button>

            <!-- forward -->
            <button type="button" data-replay-step="forward" class="btn btn-outline-primary flex-grow-1" ref="btnRewindForward">
                <IconChevronRight />
            </button>

            <!-- forward max -->
            <button type="button" @click="rewindCurrent()" class="btn btn-outline-primary">
                <IconChevronBarRight />
            </button>

            <!-- Close rewind -->
            <button type="button" @click="rewindClose()" class="btn btn-outline-danger">
                <IconX />
            </button>
        </div>

        <div class="rewind-controls" v-else-if="conditionalMovesEditor && gameUIMode === 'conditional_moves'">

            <!-- Back to original position -->
            <button type="button" @click="conditionalMovesEditor.startNewLine()" class="btn btn-outline-primary">
                <IconCrosshair />
            </button>

            <!-- backward -->
            <button type="button" @click="conditionalMovesEditor.back()" class="btn btn-outline-primary">
                <IconChevronLeft />
            </button>

            <!-- Cut move -->
            <button type="button" @click="conditionalMovesEditor.cutMove()" class="btn btn-outline-danger" :disabled="0 === conditionalMovesEditor.getSelectedLine().length">
                <IconScissors />
            </button>

            <!-- Save -->
            <button type="button" @click="conditionalMovesEditor.submitConditionalMoves()" class="btn" :class="conditionalMovesEditor.getHasChanges() ? 'btn-success' : 'btn-outline-success'">
                <IconCheck /> {{ $t('save') }}
            </button>

            <!-- Close conditional moves edition -->
            <button type="button" @click="stopConditionalMoves()" class="btn btn-outline-warning">
                <IconX />
            </button>
        </div>

        <!-- Opponent proposed to cancel the game: accept or reject it -->
        <div class="rewind-controls takeback-request" v-else-if="shouldDisplayAnswerCancel">
            <p class="takeback-request-text">{{ $t('cancel_request.player_wants_to_cancel', { player: cancelRequestPseudo, context: cancelRequestGender }) }}</p>

            <!-- Accept cancel -->
            <button type="button" @click="answerCancel(true)" class="btn btn-success">
                <IconCheck />
                <span class="btn-label d-none d-lg-inline">{{ ' ' + $t('cancel_request.accept') }}</span>
            </button>

            <!-- Reject cancel -->
            <button type="button" @click="answerCancel(false)" class="btn btn-danger">
                <IconX />
                <span class="btn-label d-none d-lg-inline">{{ ' ' + $t('cancel_request.reject') }}</span>
            </button>
        </div>

        <!-- Opponent asked for a takeback: accept or reject it -->
        <div class="rewind-controls takeback-request" v-else-if="shouldDisplayAnswerUndoMove">
            <p class="takeback-request-text">{{ $t('undo.player_wants_to_takeback', { player: undoRequestPseudo, context: undoRequestGender }) }}</p>

            <!-- Accept takeback -->
            <button type="button" @click="answerUndo(true)" class="btn btn-success">
                <IconCheck />
                <span class="btn-label d-none d-lg-inline">{{ ' ' + $t('undo.accept') }}</span>
            </button>

            <!-- Reject takeback -->
            <button type="button" @click="answerUndo(false)" class="btn btn-danger">
                <IconX />
                <span class="btn-label d-none d-lg-inline">{{ ' ' + $t('undo.reject') }}</span>
            </button>
        </div>

        <!-- Handicap is being set up: explain what is happening -->
        <div class="rewind-controls takeback-request handicap-bar" v-else-if="shouldDisplayHandicapBar && null !== handicapMessage">
            <p class="handicap-text py-2 px-3 mb-1 rounded fw-bold text-bg-warning"><IconHandicap /> {{ $t(handicapMessage.key, handicapMessage.params) }}</p>

            <button type="button" v-if="shouldDisplayRefuseSwap" @click="sendPass()" class="btn btn-warning mb-1">
                {{ $t('handicap.setup.refuse_swap') }}
            </button>
        </div>

        <div class="rewind-controls takeback-request handicap-bar edit-distance-bar" v-else-if="shouldDisplayEditDistanceBar && editDistanceBanner">
            <p class="handicap-text py-2 px-3 mb-1 rounded fw-bold text-bg-warning">
                <template v-if="editDistanceBanner.protocol.phase === 'distance'">
                    {{ editDistanceBanner.mine
                        ? $t('edit_distance.distance_you', { max: editDistanceBanner.max })
                        : $t('edit_distance.distance', { player: editDistanceBanner.actorName, max: editDistanceBanner.max }) }}
                </template>
                <template v-else-if="editDistanceBanner.protocol.phase === 'proposer'">
                    {{ editDistanceBanner.mine
                        ? $t('edit_distance.proposer_you')
                        : $t('edit_distance.proposer', { player: editDistanceBanner.actorName }) }}
                </template>
                <template v-else-if="editDistanceBanner.protocol.phase === 'position'">
                    {{ editDistanceBanner.mine
                        ? $t('edit_distance.position_you', { remaining: editDistanceBanner.remaining })
                        : $t('edit_distance.position', { player: editDistanceBanner.actorName, remaining: editDistanceBanner.remaining }) }}
                </template>
                <template v-else>
                    {{ editDistanceBanner.mine
                        ? $t('edit_distance.color_you')
                        : $t('edit_distance.color', { player: editDistanceBanner.actorName }) }}
                </template>
            </p>

            <template v-if="editDistanceBanner.mine && editDistanceBanner.protocol.phase === 'distance'">
                <input
                    v-model.number="editDistanceInput"
                    type="number"
                    class="form-control form-control-sm edit-distance-input"
                    min="0"
                    :max="editDistanceBanner.max"
                    step="1"
                    :aria-label="$t('edit_distance.distance_label')"
                >
                <button type="button" class="btn btn-warning mb-1" @click="chooseEditDistance(editDistanceInput)">
                    {{ $t('edit_distance.set') }}
                </button>
            </template>

            <template v-if="editDistanceBanner.mine && editDistanceBanner.protocol.phase === 'proposer'">
                <button type="button" class="btn btn-warning mb-1" @click="chooseEditDistanceProposer(true)">
                    {{ $t('edit_distance.i_propose') }}
                </button>
                <button type="button" class="btn btn-outline-warning mb-1" @click="chooseEditDistanceProposer(false)">
                    {{ $t('edit_distance.they_propose', { player: editDistanceBanner.otherName }) }}
                </button>
            </template>

            <template v-if="editDistanceBanner.mine && editDistanceBanner.protocol.phase === 'position'">
                <button
                    type="button"
                    class="btn btn-outline-warning mb-1"
                    :disabled="editDistanceBanner.protocol.setupMoves.length === 0"
                    @click="undoEditDistanceStone()"
                >
                    {{ $t('edit_distance.undo') }}
                </button>
                <button type="button" class="btn btn-warning mb-1" @click="lockEditDistancePosition()">
                    {{ $t('edit_distance.lock') }}
                </button>
            </template>

            <template v-if="editDistanceBanner.mine && editDistanceBanner.protocol.phase === 'color'">
                <button type="button" class="btn btn-danger mb-1" @click="chooseEditDistanceColor('red')">
                    {{ $t('edit_distance.play_red') }}
                </button>
                <button type="button" class="btn btn-primary mb-1" @click="chooseEditDistanceColor('blue')">
                    {{ $t('edit_distance.play_blue') }}
                </button>
            </template>

            <router-link class="btn btn-link btn-sm mb-1" :to="{ name: 'guide-edit-distance-protocol' }" target="_blank">
                {{ $t('edit_distance.learn_more') }}
            </router-link>
        </div>
    </div>
</template>

<style scoped lang="stylus">
.app-board
    position relative
    width 100%
    height 100%
    transition height 0.15s ease-out

.board-container
    display flex
    justify-content center
    width 100%
    height 100%

.board-mount-error
    position absolute
    top 50%
    left 50%
    transform translate(-50%, -50%)
    width 90%
    max-width 30em
    text-align center

.player
    display flex
    flex-direction column
    position absolute
    height auto
    max-width 32%
    padding 0.75rem // To align with bootstrap navbar/container
    background-color unquote('rgba(var(--bs-body-bg-rgb), 0.5)')

    p
        margin 0

        &:has(.board-avatar)
            display flex
            align-items center

    .nickname
        font-weight 500

        @media (min-width 992px)
            font-size 1.2em

.board-avatar
    width 2rem
    height 1.732rem // width * cos(30)

// Default, top left, top right
.player-a
    left 0
    top 0

.player-b
    text-align right
    right 0
    top 0

// Put left player to bottom
.orientation-0,
.orientation-1,
.orientation-6,
.orientation-7
    .player-a
        flex-direction column-reverse
        top auto
        bottom 0

// Put right player to bottom
.orientation-3,
.orientation-4,
.orientation-9,
.orientation-10
    .player-b
        flex-direction column-reverse
        top auto
        bottom 0

.app-board.has-rewind-controls
    height calc(100% - 3rem)

    .rewind-controls
        display flex
        justify-content center
        align-items center
        gap 0.25em
        padding 0 0.25em

        button
            max-width 6em

    .takeback-request
        button
            max-width none
            white-space nowrap

    .takeback-request-text
        margin 0
        overflow hidden
        text-overflow ellipsis
        white-space nowrap

    // Stick to bottom of the available space to stay close to game menu buttons
    .handicap-bar
        height 4rem
        align-items flex-end

    // Can be long, and must be fully readable on small screens
    .handicap-text
        max-height calc(4rem - 0.25rem) // 0.25rem = mb-1
        overflow hidden
        font-size 0.9em
        line-height 1.2

// Message has more padding, and can be on two lines
.app-board.has-handicap-bar
    height calc(100% - 4rem)

.app-board.has-edit-distance-bar
    height calc(100% - 6.5rem)

    .edit-distance-bar
        height 6.5rem
        flex-wrap wrap
        align-items flex-end

    .edit-distance-input
        width 5em
        margin-bottom 0.25rem
</style>
