<script setup lang="ts">
import { computed, ref } from 'vue';
import { storeToRefs } from 'pinia';
import { format } from 'date-fns';
import Player from '../../../shared/app/models/Player.js';
import { playerThemeIds, type PlayerThemeId } from '../../../shared/app/playerThemes.js';
import { apiUpdateDonorSettings } from '../../apiClient.js';
import { donorStreakMonths, donorTotalMonths } from '../../services/donorDuration.js';
import useAuthStore from '../../stores/authStore.js';
import AppPlayerCard from './AppPlayerCard.vue';
import AppLiberapayLink from './AppLiberapayLink.vue';

const { loggedInPlayer } = storeToRefs(useAuthStore());
const isDonor = computed(() => !!loggedInPlayer.value?.isDonorSince);
const saving = ref(false);
const error = ref(false);

const streakMonths = computed(() => loggedInPlayer.value ? donorStreakMonths(loggedInPlayer.value) : null);
const totalMonths = computed(() => loggedInPlayer.value ? donorTotalMonths(loggedInPlayer.value) : 0);
const hasDonated = computed(() => !!loggedInPlayer.value?.isDonorSince || !!loggedInPlayer.value?.alreadyDonatedMonths);

const previewPlayer = (playerTheme: null | PlayerThemeId): Player =>
    Object.assign(new Player(), loggedInPlayer.value ?? {}, {
        playerTheme,
        // Non-donors see the line as it would be on their first month
        isDonorSince: loggedInPlayer.value?.isDonorSince ?? new Date(),
    });

const save = async (settings: Pick<Player, 'playerTheme' | 'showDonorSince'>): Promise<void> => {
    const player = loggedInPlayer.value;

    if (!player || !hasDonated.value || saving.value) {
        return;
    }

    saving.value = true;
    error.value = false;

    try {
        Object.assign(player, await apiUpdateDonorSettings(player.publicId, settings));
    } catch {
        error.value = true;
    } finally {
        saving.value = false;
    }
};

const selectedTheme = computed(() => isDonor.value ? loggedInPlayer.value?.playerTheme ?? null : null);
const themeOptions: (null | PlayerThemeId)[] = [null, ...playerThemeIds];
</script>

<template>
    <div>
        <div class="mb-4">
            <template v-if="isDonor">
                <p class="lead">{{ $t('donor_status.active') }}</p>
                <ul v-if="loggedInPlayer?.isDonorSince">
                    <li>{{ $t('donor_status.since', { date: format(loggedInPlayer.isDonorSince, 'd MMMM y') }) }}</li>
                    <li v-if="null !== streakMonths">{{ $t('donor_status.streak', { count: streakMonths }) }}</li>
                    <li v-if="loggedInPlayer.alreadyDonatedMonths">{{ $t('donor_status.total', { count: totalMonths }) }}</li>
                </ul>
                <AppLiberapayLink class="btn-lg">{{ $t('donor_status.manage') }}</AppLiberapayLink>
            </template>

            <template v-else-if="hasDonated">
                <p class="lead">{{ $t('donor_status.past') }}</p>
                <ul>
                    <li>{{ $t('donor_status.total', { count: totalMonths }) }}</li>
                </ul>
                <AppLiberapayLink class="btn-lg">{{ $t('donor_status.donate_again') }}</AppLiberapayLink>
                <p class="small text-body-secondary mt-2 mb-0">
                    <i18next :translation="$t('donor_status.manual_note')">
                        <template #discord><a href="https://discord.gg/59SJ9KwvVq" target="_blank" rel="noopener">Discord</a></template>
                    </i18next>
                </p>
            </template>

            <template v-else>
                <p class="lead">{{ $t('donor_status.never') }}</p>
                <AppLiberapayLink class="btn-lg">{{ $t('donor_status.donate') }}</AppLiberapayLink>
                <p class="small text-body-secondary mt-2 mb-0">
                    <i18next :translation="$t('donor_status.manual_note')">
                        <template #discord><a href="https://discord.gg/59SJ9KwvVq" target="_blank" rel="noopener">Discord</a></template>
                    </i18next>
                </p>
            </template>
        </div>

        <div class="form-check mb-3" :class="{ locked: !hasDonated }">
            <input
                id="show-donor-since"
                type="checkbox"
                class="form-check-input"
                :checked="loggedInPlayer?.showDonorSince !== false"
                :disabled="!hasDonated || saving"
                @change="save({ showDonorSince: ($event.target as HTMLInputElement).checked })"
            >
            <label class="form-check-label lead" for="show-donor-since">{{ $t('player_theme.show_donor_since') }}</label>
        </div>

        <p v-if="error" class="text-danger" role="alert">{{ $t('player_theme.save_error') }}</p>

        <div :class="{ locked: !isDonor }">
            <h4>{{ $t('player_theme.title') }}</h4>
            <p>{{ $t('player_theme.explain') }}</p>

            <div class="theme-grid" role="radiogroup" :aria-label="$t('player_theme.title')">
                <button
                    v-for="theme in themeOptions"
                    :key="theme ?? 'none'"
                    type="button"
                    role="radio"
                    class="theme-option"
                    :class="{ selected: selectedTheme === theme }"
                    :aria-checked="selectedTheme === theme"
                    :disabled="!isDonor || saving"
                    @click="save({ playerTheme: theme })"
                >
                    <span class="theme-name">{{ theme ? $t('player_theme.themes.' + theme) : $t('player_theme.none') }}</span>
                    <span class="theme-preview">
                        <AppPlayerCard :player="previewPlayer(theme)" preview />
                    </span>
                    <span class="theme-description small text-body-secondary">{{ $t('player_theme.descriptions.' + (theme ?? 'none')) }}</span>
                </button>
            </div>
        </div>
    </div>
</template>

<style lang="stylus" scoped>
.locked
    opacity 0.5

.theme-grid
    display grid
    grid-template-columns repeat(auto-fill, minmax(18rem, 1fr))
    gap 1rem

.theme-option
    display flex
    flex-direction column
    align-items stretch
    gap 0.75rem
    padding 1rem
    border 2px solid var(--bs-border-color)
    border-radius 0.5rem
    background var(--bs-tertiary-bg)
    color inherit
    text-align left

    &:not(:disabled)
        cursor pointer

        &:hover
            border-color var(--bs-primary-border-subtle)

    &:disabled
        opacity 1

    &.selected
        border-color var(--bs-primary)
        box-shadow unquote('0 0 0 0.2rem rgba(var(--bs-primary-rgb), 0.25)')

.theme-name
    font-weight bold

.theme-description
    margin-top auto

.theme-preview
    display flex
    justify-content center
    pointer-events none

</style>
