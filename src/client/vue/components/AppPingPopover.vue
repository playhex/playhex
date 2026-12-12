<script setup lang="ts">
/**
 * Player popover opened by clicking a ping in chat, see usePingPopover().
 */
import type { PingPopover } from '../composables/usePingPopover.js';
import AppPlayerPopover from './AppPlayerPopover.vue';

defineProps<{
    pingPopover: null | PingPopover;
}>();

defineEmits<{
    close: [];
}>();
</script>

<template>
    <Teleport to="body">
        <AppPlayerPopover
            v-if="pingPopover"
            :key="pingPopover.player.publicId"
            :player="pingPopover.player"
            :trigger="pingPopover.trigger"
            :onlineStatus="null"
            @close="$emit('close')"
        />
    </Teleport>
</template>
