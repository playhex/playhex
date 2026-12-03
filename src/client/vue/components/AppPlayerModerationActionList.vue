<script setup lang="ts">
import { format, isFuture } from 'date-fns';
import { computed, ref, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { PlayerModerationAction } from '../../../shared/app/models/index.js';
import { apiGetMyPlayerCheats, apiGetPlayerModerationActions } from '../../apiClient.js';
import type { OwnPlayerCheat } from '../../../shared/app/cheatUtils.js';
import useAuthStore from '../../stores/authStore.js';
import { pseudoStringOptional } from '../../../shared/app/pseudoUtils.js';
import { IconCheck } from '../icons.js';

const { loggedInPlayer } = storeToRefs(useAuthStore());
const moderationActions = ref<null | PlayerModerationAction[]>(null);
const playerCheats = ref<OwnPlayerCheat[]>([]);

watch(loggedInPlayer, async player => {
    if (!player) {
        moderationActions.value = null;
        playerCheats.value = [];
        return;
    }

    [moderationActions.value, playerCheats.value] = await Promise.all([
        apiGetPlayerModerationActions(true),
        apiGetMyPlayerCheats(),
    ]);
}, { immediate: true });

/**
 * Whether this action still restricts something: chat, or posting any content.
 */
const isActive = (action: PlayerModerationAction): boolean =>
    (!!action.chatBlockedUntil && isFuture(action.chatBlockedUntil))
    || (!!action.anyContentBlockedUntil && isFuture(action.anyContentBlockedUntil))
;

const activeModerationActions = computed(() => {
    if (moderationActions.value === null) {
        return [];
    }

    return moderationActions.value.filter(isActive);
});

const pastModerationActions = computed(() => {
    if (moderationActions.value === null) {
        return [];
    }

    return moderationActions.value.filter(a => !isActive(a));
});
</script>

<template>
    <template v-if="loggedInPlayer && moderationActions !== null">
        <p
            v-if="moderationActions.length === 0 && playerCheats.length === 0"
            class="text-success"
        ><IconCheck /> No moderation actions on your account.</p>

        <template v-else>
            <template v-if="playerCheats.length > 0">
                <h5>Flagged for cheating</h5>

                <ul class="list-group mb-3">
                    <li
                        v-for="(playerCheat, index) in playerCheats"
                        :key="index"
                        class="list-group-item"
                        :class="{ 'list-group-item-danger': isFuture(playerCheat.endsAt) }"
                    >
                        <div class="d-flex justify-content-between align-items-baseline">
                            <strong v-if="isFuture(playerCheat.endsAt)">
                                Flagged for cheating until {{ format(playerCheat.endsAt, 'PPP') }}<template v-if="playerCheat.restricted">: you cannot play ranked games, tournaments and King of the Hill</template>
                            </strong>
                            <strong v-else class="text-secondary">Flagged for cheating, ended {{ format(playerCheat.endsAt, 'PPP') }}</strong>
                            <small class="text-secondary">{{ format(playerCheat.createdAt, 'PPP') }}</small>
                        </div>
                        <div class="mt-1">
                            <span class="text-secondary">Reason:</span> {{ playerCheat.reason }}
                        </div>
                        <div v-if="playerCheat.gamePublicId" class="mt-1">
                            <span class="text-secondary">Game:</span>
                            <router-link :to="{ name: 'online-game', params: { gameId: playerCheat.gamePublicId } }">{{ playerCheat.gamePublicId.slice(0, 8) }}</router-link>
                        </div>
                    </li>
                </ul>
            </template>

            <template v-if="activeModerationActions.length > 0">
                <h5>Active restrictions</h5>

                <ul class="list-group mb-3">
                    <li
                        v-for="action in activeModerationActions"
                        :key="action.publicId"
                        class="list-group-item list-group-item-warning"
                    >
                        <div class="d-flex justify-content-between align-items-baseline">
                            <div>
                                <strong v-if="action.chatBlockedUntil && isFuture(action.chatBlockedUntil)" class="d-block">Chat restricted until {{ format(action.chatBlockedUntil, 'PPP') }}</strong>
                                <strong v-if="action.anyContentBlockedUntil && isFuture(action.anyContentBlockedUntil)" class="d-block">Posting content restricted until {{ format(action.anyContentBlockedUntil, 'PPP') }}</strong>
                            </div>
                            <small class="text-secondary">{{ format(action.createdAt, 'PPP') }}</small>
                        </div>
                        <div v-if="action.reason" class="mt-1">
                            <span class="text-secondary">Reason:</span> {{ $t(action.reason) }}
                        </div>
                        <div v-if="action.reasonDetails" class="mt-1">
                            <span class="text-secondary">Details:</span> {{ action.reasonDetails }}
                        </div>
                        <template v-if="action.relatedChatMessages?.length > 0">
                            <div class="mt-2 text-secondary"><small>Related messages:</small></div>
                            <ul class="mt-1">
                                <li
                                    v-for="message in action.relatedChatMessages"
                                    :key="message.publicId"
                                    class="px-0 py-1"
                                >
                                    <small class="text-secondary me-2">{{ format(message.createdAt, 'PPp') }}</small>
                                    <strong>{{ pseudoStringOptional(message.player) }}</strong>: {{ message.content }}
                                </li>
                            </ul>
                        </template>
                    </li>
                </ul>
            </template>

            <template v-if="pastModerationActions.length > 0">
                <h5>Past actions</h5>

                <div class="accordion mb-3" id="past-moderation-accordion">
                    <div
                        v-for="action in pastModerationActions"
                        :key="action.publicId"
                        class="accordion-item"
                    >
                        <h2 class="accordion-header">
                            <button
                                class="accordion-button collapsed py-2"
                                type="button"
                                data-bs-toggle="collapse"
                                :data-bs-target="'#past-action-' + action.publicId"
                                aria-expanded="false"
                                :aria-controls="'past-action-' + action.publicId"
                            >
                                <span class="me-auto">{{ action.chatBlockedUntil ? 'Chat restriction' : (action.anyContentBlockedUntil ? 'Content restriction' : 'Warning') }}</span>
                                <small class="text-secondary me-3">{{ format(action.createdAt, 'PPP') }}</small>
                            </button>
                        </h2>
                        <div
                            :id="'past-action-' + action.publicId"
                            class="accordion-collapse collapse"
                            data-bs-parent="#past-moderation-accordion"
                        >
                            <div class="accordion-body py-2">
                                <div v-if="action.reason">
                                    <span class="text-secondary">Reason:</span> {{ $t(action.reason) }}
                                </div>
                                <div v-if="action.reasonDetails" class="mt-1">
                                    <span class="text-secondary">Details:</span> {{ action.reasonDetails }}
                                </div>
                                <template v-if="action.relatedChatMessages?.length > 0">
                                    <div class="mt-2 text-secondary"><small>Related messages:</small></div>
                                    <ul class="mt-1">
                                        <li
                                            v-for="message in action.relatedChatMessages"
                                            :key="message.publicId"
                                            class="px-0 py-1"
                                        >
                                            <small class="text-secondary me-2">{{ format(message.createdAt, 'PPp') }}</small>
                                            <strong>{{ pseudoStringOptional(message.player) }}</strong>: {{ message.content }}
                                        </li>
                                    </ul>
                                </template>
                                <p v-if="!action.reason && !action.reasonDetails && !action.relatedChatMessages?.length" class="text-secondary mb-0">No details.</p>
                            </div>
                        </div>
                    </div>
                </div>
            </template>
        </template>
    </template>

    <p v-else class="text-secondary">Loading…</p>
</template>
