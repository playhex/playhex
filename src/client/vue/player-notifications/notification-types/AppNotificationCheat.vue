<script setup lang="ts">
import { computed } from 'vue';
import i18next, { t } from 'i18next';
import { formatDistanceToNowStrict } from 'date-fns';
import { PlayerNotification } from '../../../../shared/app/models/index.js';
import { playerGender } from '../../../../shared/app/playerPronouns.js';
import useAuthStore from '../../../stores/authStore.js';
import { IconExclamationTriangleFill } from '../../icons.js';

const props = defineProps({
    playerNotification: {
        type: PlayerNotification,
        required: true,
    },
});

const text = computed((): string => {
    const { type, parameters } = props.playerNotification;
    const context = playerGender(useAuthStore().loggedInPlayer);

    if (type === 'opponentCheatDetected') {
        return t('anti_cheat.notification.opponent_cheat_detected', { ...(parameters as PlayerNotification<'opponentCheatDetected'>['parameters']), context });
    }

    const { reason, restrictedUntil } = parameters as PlayerNotification<'cheatDetected'>['parameters'];

    return restrictedUntil === null
        ? t('anti_cheat.notification.cheat_detected', { reason, context })
        : t('anti_cheat.notification.cheat_detected_restricted', { reason, date: new Date(restrictedUntil).toLocaleDateString(i18next.resolvedLanguage, { dateStyle: 'long' }), context })
    ;
});
</script>

<template>
    <p class="text-danger">
        <IconExclamationTriangleFill />

        {{ text }}

        <small class="float-end text-secondary">{{ formatDistanceToNowStrict(playerNotification.createdAt, {
            addSuffix: true,
        }) }}</small>
    </p>
</template>
