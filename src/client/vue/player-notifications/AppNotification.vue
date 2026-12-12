<script setup lang="ts">
import { PlayerNotification } from '../../../shared/app/models/index.js';
import AppNotificationCheat from './notification-types/AppNotificationCheat.vue';
import AppNotificationChatMessage from './notification-types/AppNotificationChatMessage.vue';
import AppNotificationChatPing from './notification-types/AppNotificationChatPing.vue';
import AppNotificationCustom from './notification-types/AppNotificationCustom.vue';
import AppNotificationFallback from './notification-types/AppNotificationFallback.vue';
import AppNotificationGameCanceled from './notification-types/AppNotificationGameCanceled.vue';
import AppNotificationGameChallenge from './notification-types/AppNotificationGameChallenge.vue';
import AppNotificationGameEnded from './notification-types/AppNotificationGameEnded.vue';
import AppNotificationLadder from './notification-types/AppNotificationLadder.vue';
import AppNotificationMyOpponentHasBeenModerated from './notification-types/AppNotificationMyOpponentHasBeenModerated.vue';

defineProps({
    playerNotification: {
        type: PlayerNotification,
        required: true,
    },
});
</script>

<template>
    <AppNotificationChatMessage
        v-if="playerNotification.type === 'chatMessage'"
        :playerNotification="(playerNotification as PlayerNotification<'chatMessage'>)"
    />
    <AppNotificationChatPing
        v-else-if="playerNotification.type === 'chatPing'"
        :playerNotification="(playerNotification as PlayerNotification<'chatPing'>)"
    />
    <AppNotificationGameEnded
        v-else-if="playerNotification.type === 'gameEnded'"
        :playerNotification="(playerNotification as PlayerNotification<'gameEnded'>)"
    />
    <AppNotificationGameCanceled
        v-else-if="playerNotification.type === 'gameCanceled'"
        :playerNotification="(playerNotification as PlayerNotification<'gameCanceled'>)"
    />
    <AppNotificationGameChallenge
        v-else-if="playerNotification.type === 'gameChallenge'"
        :playerNotification="(playerNotification as PlayerNotification<'gameChallenge'>)"
    />
    <AppNotificationMyOpponentHasBeenModerated
        v-else-if="playerNotification.type === 'myOpponentHasBeenModerated'"
        :playerNotification="(playerNotification as PlayerNotification<'myOpponentHasBeenModerated'>)"
    />
    <AppNotificationLadder
        v-else-if="playerNotification.type.startsWith('ladder')"
        :playerNotification
    />
    <AppNotificationCheat
        v-else-if="playerNotification.type === 'cheatDetected' || playerNotification.type === 'opponentCheatDetected'"
        :playerNotification
    />
    <AppNotificationCustom
        v-else-if="playerNotification.type === 'custom'"
        :playerNotification="(playerNotification as PlayerNotification<'custom'>)"
    />
    <AppNotificationFallback
        v-else
        :playerNotification
    />
</template>
