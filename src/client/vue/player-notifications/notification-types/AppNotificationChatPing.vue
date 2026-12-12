<script setup lang="ts">
import { computed } from 'vue';
import { formatDistanceToNowStrict } from 'date-fns';
import { PlayerNotification } from '../../../../shared/app/models/index.js';
import { channelRouteFromName } from '../../../../shared/app/channelUtils.js';
import { playerGender } from '../../../../shared/app/playerPronouns.js';
import useAuthStore from '../../../stores/authStore.js';

const props = defineProps({
    playerNotification: {
        type: PlayerNotification<'chatPing'>,
        required: true,
    },
});

const context = computed(() => playerGender(useAuthStore().loggedInPlayer));

const channelRoute = computed(() => {
    const { channel } = props.playerNotification.parameters;

    return channel ? channelRouteFromName(channel) : null;
});
</script>

<template>
    <p>
        {{ $t('notification.chat_ping', { player: playerNotification.parameters.player, context }) }}

        <template v-if="playerNotification.parameters.channel">
            <router-link v-if="channelRoute" :to="channelRoute">#{{ playerNotification.parameters.channel }}</router-link>
            <span v-else>#{{ playerNotification.parameters.channel }}</span>
        </template>

        <span class="ms-2">
            <small class="fst-italic text-body">{{ playerNotification.parameters.text }}</small>
        </span>

        <small class="float-end text-secondary">{{ formatDistanceToNowStrict(playerNotification.createdAt, {
            addSuffix: true,
        }) }}</small>
    </p>
</template>
