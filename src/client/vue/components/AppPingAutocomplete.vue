<script lang="ts">
/**
 * Suggests players to ping when typing "@Alca" in a chat input.
 * Must be placed in the .input-group of the input, list is shown above.
 */
import { Player } from '../../../shared/app/models/index.js';
import { pseudoSlug } from '../../../shared/app/pseudoUtils.js';
import { getSearchPlayers } from '../../apiClient.js';

const SEARCH_CACHE_TTL = 10 * 60 * 1000;

/**
 * Search results by slug, shared by all chats, kept SEARCH_CACHE_TTL.
 * Also caches pending requests to not search twice the same nickname while typing.
 */
const searchCache = new Map<string, { results: Promise<Player[]>, cachedAt: number }>();

/**
 * Searched by slug, like pings are resolved: "@foo_b" finds "Foo Bar".
 */
const searchPingablePlayers = (slugLike: string): Promise<Player[]> => {
    const cached = searchCache.get(slugLike);

    if (cached && Date.now() - cached.cachedAt < SEARCH_CACHE_TTL) {
        return cached.results;
    }

    // One more in case I am in results
    const results = getSearchPlayers({ slugLike, isGuest: false, isBot: false, limit: 4 });

    searchCache.set(slugLike, { results, cachedAt: Date.now() });

    // Retry later on error
    results.catch(() => searchCache.delete(slugLike));

    return results;
};
</script>

<script setup lang="ts">
import { nextTick, onUnmounted, ref, watch } from 'vue';
import { pingText, typedPing } from '../../../shared/app/chatUtils.js';
import useAuthStore from '../../stores/authStore.js';

const props = defineProps<{
    input: undefined | HTMLInputElement;
}>();

const model = defineModel<string>({ required: true });

const authStore = useAuthStore();
const players = ref<Player[]>([]);
const selectedIndex = ref(0);

/** Position of "@" of the ping being typed, null if not typing a ping */
let pingStart: null | number = null;
let lastSearch = 0;

const close = (): void => {
    players.value = [];
    pingStart = null;
    ++lastSearch;
};

const update = (): void => {
    const input = props.input;

    if (!input || input.selectionStart === null || input.selectionStart !== input.selectionEnd) {
        close();
        return;
    }

    const ping = typedPing(input.value.slice(0, input.selectionStart));
    const slugLike = ping ? pseudoSlug(ping.nickname) : '';

    if (!ping || slugLike === '') {
        close();
        return;
    }

    pingStart = ping.start;

    const search = ++lastSearch;

    void (async () => {
        try {
            const results = await searchPingablePlayers(slugLike);

            // Ignore responses of previous keystrokes
            if (search !== lastSearch) {
                return;
            }

            players.value = results
                .filter(player => player.publicId !== authStore.loggedInPlayer?.publicId)
                .slice(0, 3)
            ;
            selectedIndex.value = 0;
        } catch {
            // Just no suggestions
        }
    })();
};

const complete = async (player: Player): Promise<void> => {
    const input = props.input;

    if (!input || pingStart === null || input.selectionStart === null) {
        return;
    }

    const before = input.value.slice(0, pingStart) + pingText(player.pseudo) + ' ';

    model.value = before + input.value.slice(input.selectionStart);
    close();

    await nextTick();

    input.focus();
    input.setSelectionRange(before.length, before.length);
};

const onKeydown = (e: KeyboardEvent): void => {
    if (players.value.length === 0) {
        return;
    }

    switch (e.key) {
        case 'ArrowDown':
            selectedIndex.value = (selectedIndex.value + 1) % players.value.length;
            break;

        case 'ArrowUp':
            selectedIndex.value = (selectedIndex.value + players.value.length - 1) % players.value.length;
            break;

        case 'Enter':
        case 'Tab':
            void complete(players.value[selectedIndex.value]);
            break;

        case 'Escape':
            close();
            break;

        default:
            return;
    }

    // Prevent sending message on Enter, moving caret on arrows...
    e.preventDefault();
    e.stopImmediatePropagation();
};

const onKeyup = (e: KeyboardEvent): void => {
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
        update();
    }
};

// Capture, so that Enter is handled before chat input own keydown listeners
watch(() => props.input, (input, _, onCleanup) => {
    if (!input) {
        return;
    }

    input.addEventListener('input', update);
    input.addEventListener('click', update);
    input.addEventListener('keyup', onKeyup);
    input.addEventListener('keydown', onKeydown, true);
    input.addEventListener('blur', close);

    onCleanup(() => {
        input.removeEventListener('input', update);
        input.removeEventListener('click', update);
        input.removeEventListener('keyup', onKeyup);
        input.removeEventListener('keydown', onKeydown, true);
        input.removeEventListener('blur', close);
    });
}, { immediate: true });

onUnmounted(close);
</script>

<template>
    <!-- dropdown-menu: also excluded from .input-group borders rules -->
    <ul v-if="players.length > 0" class="dropdown-menu show bottom-100 start-0 mb-1" role="listbox">
        <li v-for="(player, index) in players" :key="player.publicId">
            <button
                type="button"
                class="dropdown-item"
                :class="{ active: index === selectedIndex }"
                role="option"
                :aria-selected="index === selectedIndex"
                tabindex="-1"
                @mousedown.prevent="complete(player)"
            >@{{ player.pseudo }}</button>
        </li>
    </ul>
</template>
