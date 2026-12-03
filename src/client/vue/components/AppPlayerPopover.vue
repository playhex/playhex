<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef, watch } from 'vue';
import { onClickOutside, onKeyStroke } from '@vueuse/core';
import { useRoute } from 'vue-router';
import { createPopper } from '@popperjs/core';
import Player from '../../../shared/app/models/Player.js';
import { PlayerOnlineStatus } from '../../../shared/app/Types.js';
import { getPlayer } from '../../apiClient.js';
import AppPlayerCard from './AppPlayerCard.vue';

const props = defineProps<{
    player: Player;
    trigger: HTMLButtonElement;
    onlineStatus: PlayerOnlineStatus | null;
}>();

const emit = defineEmits<{
    close: [];
}>();

const popover = useTemplateRef<HTMLElement>('popover');
const fetchedPlayer = ref<Player | null>(null);
const player = computed(() => fetchedPlayer.value ?? props.player);
const route = useRoute();

onClickOutside(popover, () => emit('close'), { ignore: [props.trigger] });
onKeyStroke('Escape', event => {
    event.preventDefault();
    props.trigger.focus();
    emit('close');
});
watch(() => route.fullPath, () => emit('close'));

watch(popover, (element, _, onCleanup) => {
    if (!element) {
        return;
    }

    const popper = createPopper(props.trigger, element, {
        placement: 'bottom-start',
        strategy: 'fixed',
        modifiers: [
            { name: 'offset', options: { offset: [0, 8] } },
            { name: 'preventOverflow', options: { padding: 8 } },
        ],
    });

    // Refresh the position when the full player data or avatar changes its size.
    const observer = new ResizeObserver(() => { void popper.update(); });
    observer.observe(element);
    onCleanup(() => {
        observer.disconnect();
        popper.destroy();
    });
}, { flush: 'post' });

onMounted(async () => {
    popover.value?.querySelector<HTMLElement>('a')?.focus({ preventScroll: true });

    // Chat messages and rating lists can contain only a partial player.
    if (props.player.createdAt && props.player.avatarPath !== undefined && props.player.currentRating !== undefined) {
        return;
    }

    if (!props.player.publicId || !props.player.slug) {
        return;
    }

    try {
        fetchedPlayer.value = await getPlayer(props.player.publicId);
    } catch {
        // Keep the available information if the player cannot be loaded (e.g. offline).
    }
});
</script>

<template>
    <div
        ref="popover"
        class="player-popover"
        role="dialog"
        :aria-label="player.pseudo"
        @click.stop
    >
        <AppPlayerCard :player="player" :onlineStatus="onlineStatus" @close="emit('close')" />
    </div>
</template>

<style lang="stylus" scoped>
.player-popover
    z-index 1100
    width max-content
    max-width calc(100vw - 16px)
</style>
