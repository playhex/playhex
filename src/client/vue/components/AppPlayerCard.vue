<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { storeToRefs } from 'pinia';
import { useTranslation } from 'i18next-vue';
import { format, formatDistanceToNowStrict } from 'date-fns';
import Player from '../../../shared/app/models/Player.js';
import GameOptions from '../../../shared/app/models/GameOptions.js';
import { PlayerOnlineStatus } from '../../../shared/app/Types.js';
import useAuthStore from '../../stores/authStore.js';
import { formatDonorStreak } from '../../services/donorDuration.js';
import { allowRankedBotGames, useCreateGameOverlay } from '../composables/useCreateGameOverlay.js';
import { IconHeartFill, IconPeople, IconTrophy } from '../icons.js';
import AppOnlineStatus from './AppOnlineStatus.vue';
import AppPlayerAvatar from './AppPlayerAvatar.vue';
import AppPlayerRating from './AppPlayerRating.vue';

const props = withDefaults(defineProps<{
    player: Player;
    onlineStatus?: PlayerOnlineStatus | null;

    /**
     * Static card for theme previews: no links, no challenge buttons.
     */
    preview?: boolean;
}>(), {
    onlineStatus: null,
    preview: false,
});

const emit = defineEmits<{
    close: [];
}>();

const { loggedInPlayer } = storeToRefs(useAuthStore());
const {
    create1v1RankedAndJoinGame,
    create1v1FriendlyAndJoinGame,
    create1vAIRankedAndJoinGame,
    create1vAIFriendlyAndJoinGame,
} = useCreateGameOverlay();

const { t } = useTranslation();
const donorDuration = computed(() => formatDonorStreak(props.player, t));

const challenge = (mode: 'ranked' | 'friendly'): void => {
    const opponent = props.player;
    const gameOptions = new GameOptions();
    gameOptions.opponentPublicId = opponent.publicId;

    emit('close');

    if (opponent.isBot) {
        const createGame = mode === 'ranked' ? create1vAIRankedAndJoinGame : create1vAIFriendlyAndJoinGame;
        void createGame(gameOptions);
    } else if (mode === 'ranked') {
        void create1v1RankedAndJoinGame(gameOptions, opponent);
    } else {
        void create1v1FriendlyAndJoinGame(gameOptions, opponent);
    }
};
</script>

<template>
    <div
        class="player-card card shadow p-2 text-body"
        :class="player.playerTheme ? `player-theme-${player.playerTheme}` : null"
    >
        <div class="player-card-main d-flex align-items-center gap-2">
            <AppPlayerAvatar :player="player" thumbnail class="player-card-avatar" />
            <div class="player-card-identity">
                <div class="d-flex align-items-center">
                    <AppOnlineStatus v-if="!preview" :player="player" :status="onlineStatus" />
                    <RouterLink
                        v-if="player.slug && !preview"
                        :to="{ name: 'player', params: { slug: player.slug } }"
                        class="fw-bold text-body text-decoration-none player-card-pseudo"
                        @click="emit('close')"
                    >
                        <img v-if="player.isDonorSince && player.showDonorSince !== false" src="/images/glacier-badge.svg" alt="" class="donor-badge" />
                        <span v-if="player.isGuest" class="fst-italic">{{ $t('guest') }}&nbsp;</span>{{ player.pseudo }}
                    </RouterLink>
                    <strong v-else class="player-card-pseudo"><img v-if="player.isDonorSince && player.showDonorSince !== false" src="/images/glacier-badge.svg" alt="" class="donor-badge" />{{ player.pseudo }}</strong>
                </div>
                <div class="player-card-meta d-flex align-items-center gap-2">
                    <span v-if="player.countryFlag">{{ player.countryFlag }}</span>
                    <AppPlayerRating :player="player" />
                </div>
                <p v-if="!player.isBot && player.pronouns" class="player-card-meta small text-body-secondary mb-0">
                    {{ $t('pronouns.' + player.pronouns) }}
                </p>
            </div>
        </div>

        <p v-if="!player.isBot && player.createdAt" class="player-card-meta small text-body-secondary mt-2 mb-0" :title="format(player.createdAt, 'PPP')">
            {{ $t('player_popover.on_playhex_since', { duration: formatDistanceToNowStrict(player.createdAt) }) }}
        </p>

        <div v-if="!preview && player.publicId !== loggedInPlayer?.publicId" class="player-card-actions d-flex gap-1 mt-2">
            <button v-if="!player.isBot || allowRankedBotGames" type="button" class="btn btn-sm btn-warning" @click="challenge('ranked')">
                <IconTrophy /> {{ $t('challenge_ranked') }}
            </button>
            <button type="button" class="btn btn-sm btn-success" @click="challenge('friendly')">
                <IconPeople /> {{ $t('challenge_friendly') }}
            </button>
        </div>

        <p v-if="donorDuration" class="player-card-footer small mt-2 mb-0">
            <IconHeartFill class="player-card-donor-icon" />
            {{ donorDuration }}
        </p>
    </div>
</template>

<style lang="stylus" scoped>
.player-card
    width max-content
    max-width 100%
    font-size 1rem

.player-card-avatar
    width 5rem
    height 4.33rem

.player-card-identity
    min-width 0

.player-card-pseudo
    overflow-wrap anywhere

.donor-badge
    height 1em
    margin-right 0.2em
    vertical-align -0.1em

.player-card-footer
    border-top 1px solid var(--bs-border-color-translucent)
    padding-top 0.4rem
    color var(--bs-secondary-color)

.player-card-donor-icon
    color #e0457b
</style>
