<script setup lang="ts">
import { playerGender } from '../../../shared/app/playerPronouns.js';
import { PropType, computed, nextTick, onMounted, onUnmounted, ref, shallowRef, toRefs, watch, watchEffect } from 'vue';
import { IconAlphabet, IconChatDots, IconMeditation, IconMailbox, IconMailboxFlag, IconMuteOff, IconMuteOn, IconSendFill, IconArrowBarRight, IconShareFill, IconCheck, IconDownload, IconInfoCircle, IconGear, IconTrophyFill, IconPeopleFill, IconInfoLg, IconHouse, IconLightningChargeFill, IconAlarmFill, IconCalendar, IconSignpostSplit, Icon123, IconCrown } from '../icons.js';
import { storeToRefs } from 'pinia';
import useAuthStore from '../../stores/authStore.js';
import usePlayerLocalSettingsStore from '../../stores/playerLocalSettingsStore.js';
import AppPseudo from './AppPseudo.vue';
import AppPingPopover from './AppPingPopover.vue';
import AppPingAutocomplete from './AppPingAutocomplete.vue';
import { usePingPopover } from '../composables/usePingPopover.js';
import AppChatNewMessagesLine from './AppChatNewMessagesLine.vue';
import { ChatMessage, Game, Player } from '../../../shared/app/models/index.js';
import AppGameAnalyze from './AppGameAnalyze.vue';
import AppGameRulesSummary from './AppGameRulesSummary.vue';
import AppTimeControlLabel from './AppTimeControlLabel.vue';
import { canPlayerChatInGame, blockEnterOnMobile, formatMessagePostedHour } from '../../../shared/app/chatUtils.js';
import { type ChatMessageVisibility, chatMessageVisibilities, isChatMessageVisibleToEveryone } from '../../../shared/app/chatMessageVisibility.js';
import { onClickOutside } from '@vueuse/core';
import { DurationUnit, format, formatDistanceToNow, formatDuration, formatRelative, intervalToDuration, intlFormat, isSameDay, isToday, isYesterday } from 'date-fns';
import { timeControlToCadencyName } from '../../../shared/app/timeControlUtils.js';
import useAnalyzeStore from '../../stores/analyzeStore.js';
import useServerDateStore from '../../stores/serverDateStore.js';
import { downloadString } from '../../services/fileDownload.js';
import { shareUrl } from '../../services/shareUrl.js';
import { useShareLink } from '../composables/useShareLink.js';
import { pseudoString } from '../../../shared/app/pseudoUtils.js';
import { gameToSGF } from '../../../shared/app/gameToSGF.js';
import { autoLocale } from '../../../shared/app/i18n/index.js';
import AppGameAnalyzeSummary from './AppGameAnalyzeSummary.vue';
import { guessDemerHandicapFromGame } from '../../../shared/app/demerHandicap.js';
import usePlayerSettingsStore from '../../stores/playerSettingsStore.js';
import AppRhombus from './AppRhombus.vue';
import AppRatingChange from './AppRatingChange.vue';
import AppHexWorldExplore from './AppHexWorldExplore.vue';
import { canCreatePuzzleFromGame, canExportGame, getPlayerIndex, getPlayers, getRating, getStrictLoserPlayer, getStrictWinnerPlayer, shouldShowConditionalMoves } from '../../../shared/app/gameUtils.js';
import AppConditionalMoves from './AppConditionalMoves.vue';
import AppSpectatorCount from './AppSpectatorCount.vue';
import { MoveSettings } from '../../../shared/app/models/PlayerSettings.js';
import { tournamentMatchKey } from '../../../shared/app/tournamentUtils.js';
import { useChatInputStore } from '../../stores/chatInputStore.js';
import { GameView } from '@playhex/pixi-board';
import { useCoordsMarks, renderMessageWithCoords } from '../composables/useCoordsMarks.js';
import useCurrentGameStore from '../../stores/currentGameStore.js';
import { useGameViewOrientation } from '../composables/useGameViewOrientation.js';
import { useStickToBottom } from '../composables/useStickToBottom.js';
import { apiGetPlayersCheatFlags, apiGetPlayerIsCurrentlyChatRestricted } from '../../apiClient.js';
import useGameChatSubscriptionsStore from '../../stores/gameChatSubscriptionsStore.js';
import AppHexplorerLink from '../hexplorer/components/AppHexplorerLink.vue';

const props = defineProps({
    game: {
        type: Object as PropType<Game>,
        required: true,
    },
    gameView: {
        type: GameView,
        required: true,
    },
});

const { game, gameView } = toRefs(props);

const {
    engineGame,
    gameUIMode,
    conditionalMovesEditor,
    conditionalMovesState,
    playingGameFacade,
    playerSettingsFacade,
    richChat,
    firstUnseenChatMessage,
    chatInputFocused,
    simulationMainCursor,
} = storeToRefs(useCurrentGameStore());

const {
    sendChatMessage,
    enableSimulationMode,
    startConditionalMoves,
    stopConditionalMoves,
} = useCurrentGameStore();

const emits = defineEmits([
    'close',
]);

const { loggedInPlayer } = storeToRefs(useAuthStore());
const { localSettings } = storeToRefs(usePlayerLocalSettingsStore());

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const rtf = new (Intl as any).RelativeTimeFormat(autoLocale(), { numeric: 'auto' });

/**
 * @returns Localized "today", "yesterday", or "February 9"
 */
const formatChatDateHeader = (date: Date): string => {
    if (isToday(date)) {
        return rtf.format(0, 'day');
    }

    if (isYesterday(date)) {
        return rtf.format(-1, 'day');
    }

    return intlFormat(date, { day: 'numeric', month: 'long' }, { locale: autoLocale() });
};
const formatDateInfo = (date: null | Date): string => date === null ? '-' : intlFormat(date, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }, { locale: autoLocale() });
const formatGameDuration = (game: Game): string => {
    const { startedAt, endedAt } = game;

    if (!startedAt) {
        return '-';
    }

    const duration = intervalToDuration({
        start: startedAt,
        end: endedAt ?? useServerDateStore().newDate(),
    });

    const units: DurationUnit[] = ['years', 'months', 'weeks', 'days', 'hours', 'minutes', 'seconds'];
    let topUnit = units.findIndex(unit => duration[unit]);

    return formatDuration(duration, { format: units.slice(topUnit, topUnit + 2) });
};

const playerColor = (player: Player): string => {
    const index = getPlayerIndex(game.value, player);

    if (index === 0) {
        return 'text-danger';
    }

    if (index === 1) {
        return 'text-primary';
    }

    return '';
};

const chatInput = useChatInputStore().getChatInput(game.value.publicId);
const chatMessageVisibility = useChatInputStore().getChatMessageVisibility(game.value.publicId);
const frozenMoveNumber = useChatInputStore().getFrozenMoveNumber(game.value.publicId);
const attachToMove = useChatInputStore().getAttachToMove(game.value.publicId);

/*
 * Attach malkovich and private messages to the move they are about:
 * the move shown in simulation mode, or else the last move when I started typing,
 * so that the message is not shown under opponent move played while I was typing.
 */
watch(chatInput, (input, oldInput) => {
    if (input === '') {
        frozenMoveNumber.value = null;
        attachToMove.value = true;
        return;
    }

    if (oldInput === '') {
        frozenMoveNumber.value = game.value.moveTimestamps.length;
    }
}, { flush: 'sync' });

const targetMoveNumber = computed((): null | number => {
    if (chatMessageVisibility.value === 'public') {
        return null;
    }

    const moveNumber = simulationMainCursor.value ?? frozenMoveNumber.value;

    return moveNumber !== null && moveNumber > 0
        ? moveNumber
        : null
    ;
});

/**
 * Show toggle only when message would not be placed under the last move anyway.
 */
const showAttachToMoveToggle = computed((): boolean => targetMoveNumber.value !== null
    && targetMoveNumber.value !== game.value.moveTimestamps.length,
);

/**
 * Last message I sent attached to an earlier move, to scroll to it.
 */
const lastAttachedMessage = shallowRef<null | ChatMessage>(null);

const toggleAttachToMove = (): void => {
    attachToMove.value = !attachToMove.value;
    chatInputElement.value?.focus();
};

/*
 * Chat message visibility menu.
 * Handled here instead of with bootstrap dropdown,
 * to always close when clicking outside (i.e on the board canvas) or choosing.
 */
const visibilityMenuOpen = ref(false);
const visibilityToggleElement = ref<HTMLElement>();
const visibilityMenuElement = ref<HTMLElement>();

onClickOutside(visibilityMenuElement, () => visibilityMenuOpen.value = false, { ignore: [visibilityToggleElement] });

const closeVisibilityMenu = (): void => {
    visibilityMenuOpen.value = false;
    visibilityToggleElement.value?.focus();
};

const chooseChatMessageVisibility = (visibility: ChatMessageVisibility): void => {
    chatMessageVisibility.value = visibility;
    visibilityMenuOpen.value = false;
    chatInputElement.value?.focus();
};

const chatInputPlaceholderKey = computed((): string => chatMessageVisibility.value === 'public'
    ? 'chat_message_placeholder'
    : `chat_message_placeholder_${chatMessageVisibility.value}`,
);
const chatMessagesElement = ref<HTMLElement>();
const chatInputElement = ref<HTMLInputElement>();

const { contentChanged: chatContentChanged } = useStickToBottom(chatMessagesElement);

// New message: only scroll if already at bottom, so reading old messages isn't interrupted.
watch(game.value.chatMessages, () => chatContentChanged());

/*
 * Chat mute, on this device only: sound and unread messages badge
 * while I am on the game page.
 */
const playerLocalSettingsStore = usePlayerLocalSettingsStore();

const chatMuted = computed(() => playerLocalSettingsStore.isGameChatMuted(game.value.publicId));

const toggleChatMute = () => playerLocalSettingsStore.toggleGameChatMute(game.value.publicId);

/*
 * Chat notifications subscription, server side: be notified of new messages while I am away.
 *
 * By default, players of the game are subscribed, and observers are not.
 * Posting a message also subscribes me. Both can be overridden from the bar above the chat.
 */
const gameChatSubscriptionsStore = useGameChatSubscriptionsStore();

const chatNotificationsEnabled = computed(() => gameChatSubscriptionsStore.isChatNotificationEnabled(game.value));

const toggleChatNotifications = () => {
    gameChatSubscriptionsStore.toggleChatNotification(game.value)
        // eslint-disable-next-line no-console
        .catch(e => console.error('Could not update chat notifications subscription', e))
    ;
};

const sendChat = async () => {
    if (chatInput.value === '') {
        return;
    }

    const message = chatInput.value;
    const frozen = frozenMoveNumber.value;
    const attach = attachToMove.value;
    // Always send move, even if it is the last one: opponent may play while sending.
    // Server ignores it if no move has been played since.
    const moveNumber = attach ? targetMoveNumber.value : null;
    const scrollToMessage = showAttachToMoveToggle.value && attach;
    chatInput.value = '';
    let chatMessagePublicId: null | string;

    try {
        chatMessagePublicId = await sendChatMessage(message, chatMessageVisibility.value, moveNumber);
    } catch (e) {
        chatInput.value = message;
        frozenMoveNumber.value = frozen;
        attachToMove.value = attach;
        return;
    }

    // Message is inserted above, under its move, so it would not be seen: scroll to it.
    // Message is already received here, server broadcasts it before answering.
    if (scrollToMessage) {
        lastAttachedMessage.value = game.value.chatMessages.find(chatMessage => chatMessage.publicId === chatMessagePublicId) ?? null;

        await nextTick();
        chatMessagesElement.value?.querySelector('.chat-message-attached-last')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
};

// Focus/Keep focus when pasting coords into chat
watch(chatInput, () => {
    if (!chatInputElement.value) {
        return;
    }

    chatInputElement.value.focus();
});

const { coordsClick } = useCoordsMarks(gameView);
const { mySlug, pingPopover, pingClick, pingKeydown, closePingPopover } = usePingPopover();

const chatClick = (e: MouseEvent): void => {
    pingClick(e);
    coordsClick(e);
};

/**
 * Whether to display the "new" line above this message.
 */
const isFirstUnseenChatMessage = (message: unknown): boolean => isChatMessage(message)
    && message.publicId === firstUnseenChatMessage.value?.publicId
;


/**
 * Used to know whether object is a ChatMessage or a ChatHeader.
 *
 * Using instanceof won't work in cypress tests because mock ChatMessage has not same class as application ChatMessage.
 * Using class name won't work in production mode because names are minified.
 */
const isChatMessage = (object: unknown): object is ChatMessage => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return undefined === (object as any).type;
};

/*
 * SGF download
 */
const downloadSGF = (): void => {
    if (!loggedInPlayer.value || !game.value) {
        return;
    }

    if (!canExportGame(game.value, loggedInPlayer.value)) {
        return;
    }

    let filename = 'playhex-' + (game.value.startedAt ?? game.value.createdAt).toISOString().substring(0, 10) + '-';

    filename += getPlayers(game.value).map(player => pseudoString(player, 'slug')).join('-vs-');
    filename += '.sgf';

    downloadString(gameToSGF(game.value), filename, 'application/x-go-sgf');
};

const ctrlSListener = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        downloadSGF();
    }
};

onMounted(() => document.addEventListener('keydown', ctrlSListener));
onUnmounted(() => document.removeEventListener('keydown', ctrlSListener));

/*
 * Share game link to send to a friend.
 * Useful on PWA when url bar is not displayed.
 */
const href = shareUrl(window.location.href);
const { copiedResult, shareLink } = useShareLink(href);

const renderMessage = (str: string): string => renderMessageWithCoords(str, game.value.boardsize, { mySlug: mySlug.value });

/*
 * Game analyze
 */
const analyzeStore = useAnalyzeStore();
const gameId = game.value.publicId;
const gameAnalyze = analyzeStore.getAnalyze(gameId);
const analyzeSummarized = ref(false);

/**
 * While analyze is processing, moves are analyzed progressively.
 */
const analyzedMovesCount = computed((): number => gameAnalyze.value?.analyze?.filter(move => move !== null).length ?? 0);

const shouldShowAnalyzeBlock = (): boolean => {
    if (!game.value) {
        return false;
    }

    return game.value.state === 'ended'
        && game.value.moves.length >= 2
    ;
};

if (game.value.state === 'ended') {
    analyzeStore.loadAnalyze(gameId);
}

const doAnalyzeGame = () => {
    analyzeStore.loadAnalyze(gameId, true);
};

/*
 * Tabs
 */
type Tab = 'main' | 'conditional_moves' | 'info' | 'settings';

const currentTab = ref<Tab>('main');

const tabActiveClass = (tab: Tab): string => currentTab.value === tab ? 'active text-body' : ' bg-body-tertiary';
const isTab = (...tabs: Tab[]): boolean => tabs.includes(currentTab.value);

/*
 * Handicap
 */
const handicap = ref<'N/S' | number>();

watchEffect(() => {
    handicap.value = guessDemerHandicapFromGame(game.value);
});

/*
 * Settings
 */
const playerSettingsStore = usePlayerSettingsStore();
const { playerSettings } = storeToRefs(playerSettingsStore);

// Auto save when any setting changed
watch(
    playerSettings,
    (settings, oldSettings) => {
        // Do nothing if no settings, or on initial settings load
        if (settings === null || oldSettings === null) {
            return;
        }

        void playerSettingsStore.updatePlayerSettings();
    },
    { deep: true },
);

const orientation = useGameViewOrientation(gameView);

/*
 * Chat restriction status for game players
 */
const chatRestrictedPlayers = ref<Set<string>>(new Set());

void (async () => {
    const players = getPlayers(game.value);
    const results = await Promise.all(
        players.map(async player => ({
            publicId: player.publicId,
            restricted: await apiGetPlayerIsCurrentlyChatRestricted(player.publicId),
        })),
    );

    chatRestrictedPlayers.value = new Set(
        results.filter(r => r.restricted).map(r => r.publicId),
    );
})();

/*
 * Players currently flagged as cheater, loaded once.
 * Not shown if already announced in chat.
 */
const cheaterPlayers = ref<Set<string>>(new Set());

void (async () => {
    const publicIds = getPlayers(game.value).filter(player => !player.isBot).map(player => player.publicId);

    cheaterPlayers.value = new Set(Object.keys(await apiGetPlayersCheatFlags(publicIds)));
})();

const flaggedPlayersNotice = computed(() => game.value.chatMessages.some(chatMessage => chatMessage.contentTranslationKey?.startsWith('anti_cheat.cheat_chat_message'))
    ? []
    : getPlayers(game.value).filter(player => cheaterPlayers.value.has(player.publicId)),
);

const isChatInputEnabled = computed<boolean>(() => {
    if (!loggedInPlayer.value) {
        return false;
    }

    if (chatRestrictedPlayers.value.has(loggedInPlayer.value.publicId)) {
        return false;
    }

    return canPlayerChatInGame(loggedInPlayer.value, game.value) === true;
});

const getMoveSettingsHelpKey = (moveSettings: MoveSettings): string => {
    return [
        'premove.description',
        'confirm_move.send_immediately_description',
        'confirm_move.description',
    ][moveSettings];
};

/*
 * Conditional moves
 */

// enable or disable conditional moves when entering in the sidebar tab or leaving it
watch(currentTab, () => {
    if (currentTab.value === 'conditional_moves') {
        if (gameUIMode.value !== 'conditional_moves') {
            startConditionalMoves();
        }
    } else {
        if (gameUIMode.value === 'conditional_moves') {
            // quit conditional moves only if no unsaved changes
            if (conditionalMovesState.value && !conditionalMovesState.value.hasChanges) {
                stopConditionalMoves();
            }
        }
    }
});

// open conditional moves tab when start conditional moves mode (click on icon in bottom menu)
watch(gameUIMode, () => {
    if (gameUIMode.value === 'conditional_moves') {
        currentTab.value = 'conditional_moves';
    }
});
</script>

<template>
    <div class="sidebar-blocks">

        <!--
            Tabs
        -->
        <nav class="nav nav-game-sidebar nav-pills nav-fill">
            <a class="nav-link" :class="tabActiveClass('main')" @click.prevent="currentTab = 'main'" href="#"><IconHouse /> <span class="d-none d-md-inline">{{ $t('game.title') }}</span></a>

            <a class="nav-link" v-if="loggedInPlayer && shouldShowConditionalMoves(game, loggedInPlayer)" :class="tabActiveClass('conditional_moves')" @click.prevent="currentTab = 'conditional_moves'" href="#">
                <IconSignpostSplit />
                {{ ' ' }}
                <span class="d-none d-md-inline">
                    {{ $t('conditional_moves.title_short') }}
                </span>
                <span v-if="conditionalMovesEditor?.getHasChanges()">*</span>
                <span v-if="null !== conditionalMovesEditor && conditionalMovesEditor.getConditionalMoves().tree.length > 0"> ({{ conditionalMovesEditor.getConditionalMoves().tree.length }})</span>
            </a>

            <a class="nav-link" :class="tabActiveClass('info')" @click.prevent="currentTab = 'info'" href="#"><IconInfoLg /> <span class="d-none d-md-inline">{{ $t('game.info') }}</span></a>
            <a class="nav-link" :class="tabActiveClass('settings')" @click.prevent="currentTab = 'settings'" href="#"><IconGear /></a>
        </nav>

        <!--
            Game title
        -->
        <div class="sidebar-block block-game-title" v-if="isTab('main', 'info')">
            <div class="container-fluid">
                <h3 v-if="game.state === 'created'">{{ $t('waiting_for_an_opponent') }}</h3>
                <h3 v-if="game.state === 'canceled'">{{ $t('game_has_been_canceled') }}</h3>
                <h3 v-if="game.state === 'playing'">{{ $t('game.playing') }}</h3>
                <h3 v-if="game.state === 'ended'">
                    <i18next :translation="$t('player_wins_by.default')">
                        <template #player>
                            <AppPseudo :player="getStrictWinnerPlayer(game)" :classes="playerColor(getStrictWinnerPlayer(game))" />
                        </template>
                    </i18next>
                    <AppRatingChange v-if="game.ranked" :ratingChange="getRating(game, getStrictWinnerPlayer(game))?.ratingChange ?? 0" class="smaller ms-2" />
                </h3>
                <p v-if="game.state === 'ended'" class="mb-0">
                    <i18next :translation="$t('player_loses_reason.' + (game.outcome ?? 'default'), { context: playerGender(getStrictLoserPlayer(game)) })">
                        <template #player>
                            <AppPseudo :player="getStrictLoserPlayer(game)" :classes="playerColor(getStrictLoserPlayer(game))" />
                        </template>
                    </i18next>
                    <AppRatingChange v-if="game.ranked" :ratingChange="getRating(game, getStrictLoserPlayer(game))?.ratingChange ?? 0" class="ms-2" />
                </p>
            </div>
        </div>

        <!--
            Game date
        -->
        <div class="sidebar-block block-game-date text-secondary" v-if="isTab('main')">
            <div class="container-fluid">

                <!-- created -->
                <template v-if="'created' === game.state">
                    <p v-if="null !== game.host">
                        <i18next :translation="$t('game_created_by_player_time_ago')">
                            <template #player>
                                <AppPseudo onlineStatus :player="game.host!" />
                            </template>
                            <template #timeAgo>
                                {{ formatDistanceToNow(game.createdAt, { addSuffix: true }) }}
                            </template>
                        </i18next>
                    </p>
                    <p v-else>
                        <i18next :translation="$t('game_created_by_system_time_ago')">
                            <template #timeAgo>
                                {{ formatDistanceToNow(game.createdAt, { addSuffix: true }) }}
                            </template>
                        </i18next>
                    </p>
                </template>

                <!-- canceled -->
                <template v-if="'canceled' === game.state">
                    <p v-if="null !== game.host">
                        <i18next :translation="$t('game_was_created_by_player_time_ago')">
                            <template #player>
                                <AppPseudo onlineStatus :player="game.host!" />
                            </template>
                            <template #timeAgo>
                                {{ formatDistanceToNow(game.createdAt, { addSuffix: true }) }}
                            </template>
                        </i18next>
                    </p>
                    <p v-else>
                        <i18next :translation="$t('game_created_by_system_time_ago')">
                            <template #timeAgo>
                                {{ formatDistanceToNow(game.createdAt, { addSuffix: true }) }}
                            </template>
                        </i18next>
                    </p>
                </template>

                <!-- playing -->
                <template v-if="'playing' === game.state">
                    <p>
                        <small>{{ $t('2dots', { s: $t('game.started') }) }} {{ format(game.startedAt!, 'd MMMM yyyy p') }}</small>
                        <br>
                        <small>
                            {{ $t('2dots', { s: $t('last_move') }) }}
                            <template v-if="game.lastMoveAt">{{ formatRelative(game.lastMoveAt!, useServerDateStore().newDate()) }}</template>
                            <template v-else>-</template>
                        </small>
                    </p>
                </template>

                <!-- ended -->
                <template v-if="game.state === 'ended'">
                    <p>
                        <small v-if="game.startedAt && game.endedAt">

                            <!-- Game played is same day, show short form: "Played date/hour -> hour" -->
                            <template v-if="isSameDay(game.startedAt!, game.endedAt!)">
                                {{ format(game.startedAt!, 'd MMMM yyyy p') }}
                                →
                                {{ format(game.endedAt!, 'p') }}
                            </template>

                            <!-- Game played on multiple days, show dates, no times, and no need to repeat year -->
                            <template v-else>
                                {{ format(game.startedAt!, 'd MMMM') }}
                                →
                                {{ format(game.endedAt!, 'd MMMM yyyy') }}
                            </template>
                        </small>

                        <!-- Fallback to naive form if missing a date, should not be used -->
                        <template v-else>
                            <small>{{ $t('2dots', { s: $t('game.started') }) }} {{ format(game.startedAt!, 'd MMMM yyyy p') }}</small>
                            <br>
                            <small>{{ $t('2dots', { s: $t('game.finished') }) }} {{ format(game.endedAt!, 'd MMMM p') }}</small>
                        </template>
                    </p>
                </template>
            </div>
        </div>

        <!--
            Share game, download SGF
        -->
        <div class="sidebar-block block-game-snippets pt-2" v-if="isTab('info')">
            <div class="container-fluid">

                <!-- HexWorld link -->
                <AppHexWorldExplore
                    v-if="engineGame"
                    :game
                    :engineGame
                    :orientation
                    class="btn btn-sm btn-outline-primary me-2 mb-2"
                />

                <!-- Hexplorer -->
                <AppHexplorerLink
                    v-if="engineGame"
                    :game
                    :orientation
                    class="btn btn-sm btn-outline-primary me-2 mb-2"
                />

                <!-- Create puzzle from this game -->
                <router-link
                    v-if="canCreatePuzzleFromGame(game)"
                    :to="{ name: 'puzzle-create', query: { game: game.publicId } }"
                    class="btn btn-sm btn-outline-primary me-2 mb-2"
                >{{ $t('puzzles.create_from_game') }}</router-link>

                <button
                    v-if="playingGameFacade"
                    @click="playingGameFacade.toggleMoveNumbers()"
                    type="button"
                    class="btn btn-sm btn-outline-primary me-2 mb-2"
                ><Icon123 /> {{ $t('moves') }}</button>

                <!-- Download SGF -->
                <button
                    v-if="loggedInPlayer && canExportGame(game, loggedInPlayer)"
                    type="button"
                    class="btn btn-sm btn-outline-primary me-2 mb-2"
                    @click="downloadSGF();"
                ><IconDownload /> SGF</button>

                <!-- Share -->
                <a
                    :href="href"
                    class="btn btn-sm btn-outline-primary me-2 mb-2"
                    @click.prevent="shareLink()"
                    :aria-label="$t('share_game')"
                    :title="$t('share_game')"
                ><IconShareFill /></a>
                <small v-if="true === copiedResult" class="text-success me-2"><IconCheck /> {{ $t('copied!') }}</small>
                <small v-else-if="false === copiedResult" class="text-warning me-2"> {{ $t('not_copied') }}</small>
            </div>
        </div>

        <!--
            Game ranked/friendly, and custom options
            Link to tournament if this game is from a tournament
        -->
        <div class="sidebar-block block-game-options" v-if="isTab('main', 'info')">
            <router-link
                v-for="tournamentMatch in game.tournamentMatch?.tournament ? [game.tournamentMatch!] : []"
                :to="{ name: 'tournament', params: { slug: tournamentMatch.tournament.slug }, hash: '#match-' + tournamentMatchKey(tournamentMatch) }"
                class="btn btn-warning btn-block btn-tournament"
            >
                <IconTrophyFill class="icon" />
                {{ tournamentMatch.tournament.title }}
                <small>
                    -
                    {{ $t(`match_title.${tournamentMatch.label ?? 'default'}`, {
                        round: tournamentMatch.round,
                        number: tournamentMatch.number,
                    }) }}
                </small>
            </router-link>

            <router-link
                v-if="game.ladderChallenge"
                to="/king-of-the-hill"
                class="btn btn-warning btn-block btn-tournament"
            >
                <IconCrown class="icon" />
                {{ $t('ladder.ladder_game') }}
            </router-link>

            <div class="container-fluid">
                <p v-if="game.ranked" class="text-warning">
                    <IconTrophyFill /> {{ $t('ranked') }}
                </p>
                <p v-else>
                    <span class="text-success"><IconPeopleFill /> {{ $t('friendly') }}</span>
                    <small class="ms-2"><AppGameRulesSummary :showIcon="false" :gameOptions="game" :host="game.host" /></small>
                </p>
            </div>
        </div>

        <!--
            Game info
        -->
        <div class="sidebar-block block-game-info overflow-y-auto pt-2" v-if="isTab('info')">
            <div class="container-fluid">
                <dl class="row">
                    <dt class="col-md-5">{{ $t('game.host') }}</dt>
                    <dd class="col-md-7">
                        <AppPseudo v-if="game.host" :player="game.host!" :classes="playerColor(game.host!)" />
                        <i v-else>System</i>
                    </dd>

                    <dt class="col-md-5">{{ $t('game.time_control') }}</dt>
                    <dd class="col-md-7"><AppTimeControlLabel :timeControlBoardsize="game" /></dd>

                    <dt class="col-md-5">{{ $t('game.board_size') }}</dt>
                    <dd class="col-md-7">{{ game.boardsize }}</dd>

                    <dt class="col-md-5">{{ $t('game.created') }}</dt>
                    <dd class="col-md-7">{{ formatDateInfo(game.createdAt) }}</dd>

                    <dt class="col-md-5">{{ $t('game.started') }}</dt>
                    <dd class="col-md-7">{{ formatDateInfo(game.startedAt ?? null) }}</dd>

                    <dt class="col-md-5">{{ $t('last_move') }}</dt>
                    <dd class="col-md-7">{{ formatDateInfo(game.lastMoveAt ?? null) }}</dd>

                    <dt class="col-md-5">{{ $t('game.finished') }}</dt>
                    <dd class="col-md-7">{{ formatDateInfo(game.endedAt ?? null) }}</dd>

                    <dt class="col-md-5">{{ $t('game.duration') }}</dt>
                    <dd class="col-md-7">{{ formatGameDuration(game) }}</dd>

                    <dt class="col-md-5">{{ $t('moves') }}</dt>
                    <dd class="col-md-7">{{ game.moves.length ?? 0 }}</dd>

                    <dt class="col-md-5">{{ $t('handicap.title') }}</dt>
                    <dd class="col-md-7" v-if="(0 === handicap)">{{ $t('handicap.none') }}</dd>
                    <dd class="col-md-7" v-else-if="('number' === typeof handicap)">{{ $t('handicap.handicap_for_player', { n: Math.abs(handicap), player: handicap > 0 ? $t('game.red') : $t('game.blue') }) }}</dd>
                    <dd class="col-md-7" v-else-if="handicap === 'N/S'">{{ $t('handicap.none') }} ({{ $t('game_rules.no_swap') }})</dd>
                    <dd class="col-md-7" v-else>-</dd>

                    <dt class="col-md-5">{{ $t('allow_exploration') }}</dt>
                    <dd class="col-md-7" v-if="game.explorationAllowed">{{ $t('yes') }}</dd>
                    <dd class="col-md-7" v-else>{{ $t('no') }}</dd>
                </dl>
            </div>
        </div>

        <!--
            Settings
        -->
        <div class="sidebar-block block-settings overflow-y-auto" v-if="isTab('settings')">
            <div class="container-fluid">

                <div class="mb-2" v-if="playerSettings">
                    <template v-if="'blitz' === timeControlToCadencyName(game)">
                        <label for="move-settings-radio" class="col-form-label">{{ $t('move_settings.title') }} <small>(<IconLightningChargeFill /> {{ $t('time_cadency.blitz') }})</small></label>
                        <div class="btn-group" id="move-settings-radio" role="group" aria-describedby="move-settings-help">
                            <input v-model="playerSettings.moveSettingsBlitz" :value="MoveSettings.PREMOVE" type="radio" class="btn-check" id="move-settings-1" autocomplete="off">
                            <label class="btn btn-outline-primary" for="move-settings-1">{{ $t('premove.title') }}</label>

                            <input v-model="playerSettings.moveSettingsBlitz" :value="MoveSettings.SEND_IMMEDIATELY" type="radio" class="btn-check" id="move-settings-2" autocomplete="off">
                            <label class="btn btn-outline-primary" for="move-settings-2">{{ $t('confirm_move.send_immediately') }}</label>

                            <input v-model="playerSettings.moveSettingsBlitz" :value="MoveSettings.MUST_CONFIRM" type="radio" class="btn-check" id="move-settings-3" autocomplete="off">
                            <label class="btn btn-outline-primary" for="move-settings-3">{{ $t('confirm_move.ask_confirmation') }}</label>
                        </div>
                        <div class="form-text" id="move-settings-help">{{ $t(getMoveSettingsHelpKey(playerSettings.moveSettingsBlitz)) }}</div>
                    </template>
                    <template v-if="'normal' === timeControlToCadencyName(game)">
                        <label for="move-settings-radio" class="col-form-label">{{ $t('move_settings.title') }} <small>(<IconAlarmFill /> {{ $t('time_cadency.normal') }})</small></label>
                        <div class="btn-group" id="move-settings-radio" role="group" aria-describedby="move-settings-help">
                            <input v-model="playerSettings.moveSettingsNormal" :value="MoveSettings.PREMOVE" type="radio" class="btn-check" id="move-settings-1" autocomplete="off">
                            <label class="btn btn-outline-primary" for="move-settings-1">{{ $t('premove.title') }}</label>

                            <input v-model="playerSettings.moveSettingsNormal" :value="MoveSettings.SEND_IMMEDIATELY" type="radio" class="btn-check" id="move-settings-2" autocomplete="off">
                            <label class="btn btn-outline-primary" for="move-settings-2">{{ $t('confirm_move.send_immediately') }}</label>

                            <input v-model="playerSettings.moveSettingsNormal" :value="MoveSettings.MUST_CONFIRM" type="radio" class="btn-check" id="move-settings-3" autocomplete="off">
                            <label class="btn btn-outline-primary" for="move-settings-3">{{ $t('confirm_move.ask_confirmation') }}</label>
                        </div>
                        <div class="form-text" id="move-settings-help">{{ $t(getMoveSettingsHelpKey(playerSettings.moveSettingsNormal)) }}</div>
                    </template>
                    <template v-if="'correspondence' === timeControlToCadencyName(game)">
                        <label for="move-settings-radio" class="col-form-label">{{ $t('move_settings.title') }} <small>(<IconCalendar /> {{ $t('time_cadency.correspondence') }})</small></label>
                        <div class="btn-group" id="move-settings-radio" role="group" aria-describedby="move-settings-help">
                            <input v-model="playerSettings.moveSettingsCorrespondence" :value="MoveSettings.PREMOVE" type="radio" class="btn-check" id="move-settings-1" autocomplete="off">
                            <label class="btn btn-outline-primary" for="move-settings-1">{{ $t('premove.title') }}</label>

                            <input v-model="playerSettings.moveSettingsCorrespondence" :value="MoveSettings.SEND_IMMEDIATELY" type="radio" class="btn-check" id="move-settings-2" autocomplete="off">
                            <label class="btn btn-outline-primary" for="move-settings-2">{{ $t('confirm_move.send_immediately') }}</label>

                            <input v-model="playerSettings.moveSettingsCorrespondence" :value="MoveSettings.MUST_CONFIRM" type="radio" class="btn-check" id="move-settings-3" autocomplete="off">
                            <label class="btn btn-outline-primary" for="move-settings-3">{{ $t('confirm_move.ask_confirmation') }}</label>
                        </div>
                        <div class="form-text" id="move-settings-help">{{ $t(getMoveSettingsHelpKey(playerSettings.moveSettingsCorrespondence)) }}</div>
                    </template>
                </div>

                <h4>{{ $t('game.board') }}</h4>

                <!-- Toggle coords -->
                <button
                    type="button"
                    class="btn btn-outline-primary me-2 mb-2"
                    @click.prevent="gameView.toggleDisplayCoords()"
                    :aria-label="$t('toggle_coords')"
                    :title="$t('toggle_coords')"
                ><IconAlphabet /> {{ $t('toggle_coords_short') }}</button>

                <div class="row mt-2" v-if="playerSettingsFacade && playerSettings">
                    <div class="col-12" v-if="playerSettingsFacade.getCurrentOrientationMode() === 'landscape'">
                        <div class="btn-group" role="group">
                            <template v-for="orientation in [0, 11, 10]" :key="orientation">
                                <input type="radio" class="btn-check" v-model="playerSettings.orientationLandscape" :value="orientation" :id="'landscape-radio-' + orientation" autocomplete="off">
                                <label class="btn" :for="'landscape-radio-' + orientation">
                                    <AppRhombus :orientation />
                                </label>
                            </template>
                        </div>
                    </div>
                    <div class="col-12" v-if="playerSettingsFacade.getCurrentOrientationMode() === 'portrait'">
                        <div class="btn-group" role="group">
                            <template v-for="orientation in [1, 9, 2]" :key="orientation">
                                <input type="radio" class="btn-check" v-model="playerSettings.orientationPortrait" :value="orientation" :id="'landscape-radio-' + orientation" autocomplete="off">
                                <label class="btn" :for="'landscape-radio-' + orientation">
                                    <AppRhombus :orientation />
                                </label>
                            </template>
                        </div>
                    </div>
                </div>

                <!-- force board orientation -->
                <div class="form-text mt-4">{{ $t('force_board_orientation_mode') }}</div>
                <div class="btn-group btn-group-sm" role="group" aria-label="Change board orientation">
                    <input type="radio" class="btn-check" v-model="localSettings.forcedBoardOrientation" :value="null" id="btn-orientation-auto" autocomplete="off">
                    <label class="btn btn-outline-primary" for="btn-orientation-auto">{{ $t('auto') }}</label>

                    <input type="radio" class="btn-check" v-model="localSettings.forcedBoardOrientation" value="landscape" id="btn-orientation-landscape" autocomplete="off">
                    <label class="btn btn-outline-primary" for="btn-orientation-landscape">{{ $t('landscape') }}</label>

                    <input type="radio" class="btn-check" v-model="localSettings.forcedBoardOrientation" value="portrait" id="btn-orientation-portrait" autocomplete="off">
                    <label class="btn btn-outline-primary" for="btn-orientation-portrait">{{ $t('portrait') }}</label>
                </div>

                <p class="mt-4">
                    <router-link class="btn btn-outline-primary" :to="{ name: 'settings' }"><IconGear /> {{ $t('player_settings.title') }}</router-link>
                </p>
            </div>
        </div>

        <!--
            Game analyze
        -->
        <div class="sidebar-block block-analyze" v-if="isTab('main') && shouldShowAnalyzeBlock()">
            <div class="container-fluid">

                <!-- Request analyze -->
                <div v-if="null === gameAnalyze" class="text-center">
                    <button class="btn btn-sm btn-primary my-2" @click="doAnalyzeGame()">{{ $t('game_analysis.request_analysis') }}</button>
                </div>

                <!-- Waiting results -->
                <p v-else-if="null === gameAnalyze.endedAt && null === gameAnalyze.analyze" class="text-center analyze-min-height d-flex flex-column justify-content-center">
                    <span>{{ $t('game_analysis.requested') }}</span>
                    <small class="text-body-secondary">{{ formatDistanceToNow(gameAnalyze.startedAt, { addSuffix: true }) }}</small>
                </p>

                <!-- Errored, try again -->
                <p v-else-if="null === gameAnalyze.analyze" class="text-center text-warning analyze-min-height">
                    {{ $t('game_analysis.errored') }}
                    <button class="btn btn-sm btn-primary my-2" @click="doAnalyzeGame()">{{ $t('try_again') }}</button>
                </p>

                <!-- Done or in progress, analyze graph -->
                <template v-else-if="null !== gameAnalyze.analyze">
                    <div v-if="!analyzeSummarized || null === gameAnalyze.endedAt" class="analyze-min-height">
                        <!-- How it works link -->
                        <small>
                            {{ $t('game_analysis.game_analysis') }}
                            <router-link
                                :to="{ name: 'analysis-details' }"
                                class="text-decoration-none"
                                :title="$t('game_analysis.how_it_works')"
                                :aria-label="$t('game_analysis.how_it_works')"
                            ><IconInfoCircle /></router-link>
                            <a v-if="null !== gameAnalyze.endedAt" href="#" class="ps-2" @click.prevent="analyzeSummarized = true">Collapse</a>
                            <span v-else class="ps-2 text-body-secondary">{{ $t('game_analysis.in_progress', { done: analyzedMovesCount, total: gameAnalyze.analyze.length }) }}</span>
                        </small>

                        <!-- Anayze graph -->
                        <AppGameAnalyze :analyze="gameAnalyze.analyze" :gamePublicId="gameId" :deepAnalyzeEnabled="null !== gameAnalyze.endedAt" />
                    </div>

                    <div v-else>
                        <!-- Anayze graph, collapsed -->
                        <AppGameAnalyzeSummary :analyze="gameAnalyze.analyze" @click="analyzeSummarized = false" class="pointer-clickable" />
                    </div>
                </template>

            </div>
        </div>

        <!--
            Conditional moves
        -->
        <div class="sidebar-block overflow-y-auto block-conditional-moves" v-if="isTab('conditional_moves')">
            <div class="container-fluid">
                <h3>{{ $t('conditional_moves.title') }}</h3>

                <AppConditionalMoves v-if="conditionalMovesEditor && conditionalMovesState" />
            </div>
        </div>


        <!--
            Game chat
        -->
        <div class="sidebar-block block-fill-rest">
            <template v-if="isTab('main')">
                <div class="chat-notifications-bar">
                    <h3 class="chat-title">{{ $t('chat') }}</h3>

                    <button
                        type="button"
                        class="btn btn-link btn-sm text-secondary p-0"
                        @click="toggleChatMute()"
                    >
                        <IconMuteOn v-if="chatMuted" />
                        <IconMuteOff v-else />
                        <small>{{ chatMuted ? $t('exit_focus') : $t('let_focus') }}</small>
                    </button>

                    <button
                        v-if="loggedInPlayer"
                        type="button"
                        class="btn btn-link btn-sm text-secondary p-0"
                        @click="toggleChatNotifications()"
                    >
                        <IconMailboxFlag v-if="chatNotificationsEnabled" />
                        <IconMailbox v-else />
                        <small>{{ chatNotificationsEnabled ? $t('discussion_followed') : $t('discussion_not_followed') }}</small>
                    </button>
                </div>

                <div v-if="chatMuted" class="chat-focus">
                    <IconMeditation />
                    <button
                        type="button"
                        class="btn btn-link btn-sm text-secondary p-0"
                        @click="toggleChatMute()"
                    ><small>{{ $t('exit_focus') }}</small></button>
                </div>

                <div v-else class="chat-messages" ref="chatMessagesElement" @click="chatClick" @keydown="pingKeydown">
                    <div class="container-fluid">
                        <template v-for="message, key in richChat?.getRichChatMessages()" :key>
                            <AppChatNewMessagesLine v-if="isFirstUnseenChatMessage(message)" />
                            <div
                                class="chat-message"
                                :class="isChatMessage(message) ? { 'chat-message-attached-last': message === lastAttachedMessage } : `chat-header chat-header-${message.type}`"
                            >
                                <template v-if="isChatMessage(message)">
                                    <small class="time text-secondary">{{ formatMessagePostedHour(message.createdAt) }}</small>
                                    <span>&nbsp;</span>
                                    <span class="player" v-if="message.player"><AppPseudo :player="message.player" :classes="playerColor(message.player)" /></span>
                                    <span v-if="message.player">&nbsp;</span>

                                    <span class="content text-body-secondary fst-italic text-center" v-if="message.contentTranslationKey">{{ $t(message.contentTranslationKey, message.translationParameters ?? {}) }}</span>
                                    <!-- eslint-disable-next-line vue/no-v-html message.content is sanitized for XSS, see renderMessage() -->
                                    <span class="content" :class="[`chat-message-${message.visibility ?? 'public'}`, { 'fst-italic': !isChatMessageVisibleToEveryone(message, game) }]" v-else v-html="renderMessage(message.content)"></span>
                                </template>

                                <template v-else-if="message.type === 'move'">
                                    <span class="line"></span>
                                    <button class="btn btn-link btn-sm header-move text-secondary p-0" @click="enableSimulationMode().goToMainPosition(message.moveNumber)">{{ $t('move_number', { n: message.moveNumber }) }}</button>
                                    <span class="line"></span>
                                </template>
                                <template v-else-if="message.type === 'game_started' || message.type === 'game_ended' || message.type === 'game_canceled'">
                                    <span class="line"></span>
                                    <small class="text-secondary">{{ $t(`chat_header.${message.type}`) }}</small>
                                    <span class="line"></span>
                                </template>
                                <template v-else-if="message.type === 'date'">
                                    <small class="header-date text-secondary mt-1">{{ formatChatDateHeader(message.date) }}</small>
                                </template>
                            </div>
                        </template>
                        <p v-if="!richChat?.getRichChatMessages().length" class="chat-empty"><IconChatDots /></p>
                    </div>
                </div>

                <form class="chat-input">
                    <div
                        v-for="player in getPlayers(game).filter(p => chatRestrictedPlayers.has(p.publicId))"
                        :key="player.publicId"
                        class="chat-restriction-notice"
                    >
                        <i18next :translation="$t('player_chat_restricted')">
                            <template #player>
                                <AppPseudo :player :classes="playerColor(player)" />
                            </template>
                        </i18next>
                    </div>
                    <div
                        v-for="player in flaggedPlayersNotice"
                        :key="'cheat-' + player.publicId"
                        class="chat-restriction-notice"
                    >
                        <i18next :translation="$t('anti_cheat.player_flagged')">
                            <template #player>
                                <AppPseudo :player :classes="playerColor(player)" />
                            </template>
                        </i18next>
                    </div>

                    <div class="input-group">
                        <button
                            v-if="showAttachToMoveToggle"
                            type="button"
                            class="btn bg-body-secondary chat-attach-to-move"
                            :class="[attachToMove ? `chat-message-${chatMessageVisibility}` : 'text-secondary opacity-50']"
                            :aria-pressed="attachToMove"
                            :title="$t('chat_attach_to_move_toggle', { n: targetMoveNumber })"
                            @click="toggleAttachToMove()"
                        >↳ {{ $t('move_number', { n: targetMoveNumber }) }}</button>
                        <AppPingAutocomplete v-model="chatInput" :input="chatInputElement" />
                        <input
                            v-model="chatInput"
                            @keydown="blockEnterOnMobile"
                            @focus="chatInputFocused = true"
                            @blur="chatInputFocused = false"
                            ref="chatInputElement"
                            class="form-control bg-body-tertiary"
                            aria-describedby="message-submit"
                            :class="`chat-message-${chatMessageVisibility}`"
                            :placeholder="isChatInputEnabled ? $t(chatInputPlaceholderKey) : ''"
                            maxlength="1000"
                            :disabled="!isChatInputEnabled"
                        />
                        <div class="chat-message-visibility-wrapper">
                            <button
                                ref="visibilityToggleElement"
                                type="button"
                                class="btn bg-body-secondary dropdown-toggle chat-message-visibility"
                                :class="`chat-message-${chatMessageVisibility}`"
                                aria-haspopup="menu"
                                :aria-expanded="visibilityMenuOpen"
                                :aria-label="`${$t('chat_message_visibility')}: ${$t(`chat_message_visibility_${chatMessageVisibility}`)}`"
                                :title="$t(`chat_message_visibility_${chatMessageVisibility}`)"
                                :disabled="!isChatInputEnabled"
                                @click="visibilityMenuOpen = !visibilityMenuOpen"
                                @keydown.esc="visibilityMenuOpen = false"
                            ></button>
                            <ul
                                v-if="visibilityMenuOpen"
                                ref="visibilityMenuElement"
                                class="dropdown-menu show chat-message-visibility-menu"
                                role="menu"
                                :aria-label="$t('chat_message_visibility')"
                                @keydown.esc="closeVisibilityMenu()"
                            >
                                <li v-for="visibility in chatMessageVisibilities" :key="visibility" role="none">
                                    <button
                                        type="button"
                                        role="menuitemradio"
                                        class="dropdown-item"
                                        :class="`chat-message-${visibility}`"
                                        :aria-checked="chatMessageVisibility === visibility"
                                        @click="chooseChatMessageVisibility(visibility)"
                                    >
                                        <IconCheck class="visibility-check" :class="{ invisible: chatMessageVisibility !== visibility }" aria-hidden="true" />
                                        {{ $t(`chat_message_visibility_${visibility}`) }}
                                    </button>
                                </li>
                            </ul>
                        </div>
                        <AppSpectatorCount />
                        <button
                            class="btn chat-message-submit"
                            :class="isChatInputEnabled ? 'btn-success' : 'btn-secondary'"
                            type="submit"
                            id="message-submit"
                            :disabled="!isChatInputEnabled"
                            @click="(e: PointerEvent) => { e.preventDefault(); sendChat() }"
                        ><IconSendFill /> <span class="d-none d-md-inline">{{ $t('send_chat_message') }}</span></button>
                    </div>
                    <div class="form-text text-warning" v-if="chatInput.length > 980">{{ chatInput.length }} / {{ $t('n_characters', { count: 1000 }) }}</div>
                </form>
            </template>
        </div>

        <!--
            Close game sidebar
        -->
        <div class="sidebar-block block-close bg-dark-subtle">
            <button type="button" class="btn btn-link text-body" aria-label="Close" @click="emits('close')">{{ $t('close') }} <IconArrowBarRight /></button>
        </div>

        <AppPingPopover :pingPopover @close="closePingPopover" />
    </div>
</template>

<style lang="stylus" scoped>
/*
 * Game sidebar.
 *
 *  Must be on right, or hover the screen on mobile.
 *
 *  Chat block must fill the rest of the vertical space,
 *  and scroll text if necessary.
 */
.sidebar-blocks
    position absolute
    width 100%
    height 100%
    display flex
    flex-direction column

    .block-fill-rest
        flex 1 1 auto
        display flex
        flex-direction column
        min-height 0

    .chat-notifications-bar
        flex 0 0 auto
        display flex
        align-items center
        justify-content flex-end
        gap 1em
        padding 0.15em 0.75em
        border-bottom 1px solid unquote('rgba(var(--bs-secondary-rgb), 0.25)')

        .chat-title
            flex 1 1 auto
            margin 0
            font-size 1rem

        svg
            margin-inline-end 0.25em

    .chat-focus
        flex 1 1 auto
        display flex
        flex-direction column
        align-items center
        justify-content center
        gap 0.5em

        svg
            width 9em
            height 9em
            opacity 0.12

    .chat-empty
        text-align center
        opacity 0.06
        margin-top 1.5em

        svg
            width 6em
            height 6em

    .chat-messages
        font-size 0.9em
        overflow-y auto
        min-height 0

        .time
            font-family monospace
            margin-inline-end 0.5em

        .player
            margin-inline-end 0.5em

        .content
            overflow-wrap break-word
            hyphens auto

        .chat-message:last-child
            margin-bottom 1.5em

    .chat-restriction-notice
        font-size 0.85em
        padding 0.25em 0.75em
        color var(--bs-warning-text-emphasis)
        background-color var(--bs-warning-bg-subtle)

    .chat-input
        flex 0 1 auto
        margin-top auto

        .chat-attach-to-move
            white-space nowrap

        input, button
            border-radius 0
            border-width 0

        .chat-message-submit
            min-width 4em

        .chat-message-visibility-wrapper
            position relative
            display flex

        .chat-message-visibility
            min-width 3em

        // Open above chat input, aligned right of the toggle
        .chat-message-visibility-menu
            position absolute
            bottom 100%
            right 0
            top auto

    .visibility-check
        margin-right 0.25em

// Vivid colors, distinct from each other and from default text, in both themes
.chat-message-private
    color #0b5ed7 !important

.chat-message-malkovich
    color #c2410c !important

[data-bs-theme=dark]
    .chat-message-private
        color #74b0ff !important

    .chat-message-malkovich
        color #ff922b !important

.nav-game-sidebar
    .nav-link
        border-radius 0

        &.active
            background-color transparent

.sidebar-block
    h3
        margin-top 0.75rem

.block-game-title
    h3
        margin-bottom 0

    .smaller
        font-size 0.75em

.block-game-date
    p
        margin 0

.block-game-options
    p
        margin 0.25em 0

.block-analyze .analyze-min-height
    min-height 9em
    margin 0

.block-settings
    margin-top 1em

    h4
        margin-top 1em

.block-close
    position relative
    z-index 3 // Fix "Send" button over Close button, because of bootstrap z-index 2
    height 3em
    min-height 3em

    button
        position absolute
        top 0
        left 0
        width 100%
        height 100%
        padding 0
        text-decoration none

        > *
            margin-inline-start 1em

.chat-messages
    .chat-header-move, .chat-header-game_started, .chat-header-game_ended, .chat-header-game_canceled
        text-align center
        display flex
        gap 1em

        .line
            border 0 solid unquote('rgba(var(--bs-secondary-rgb), 0.25)')
            border-top-width 1px
            flex-grow 1
            display block
            height 1px
            align-self center

.pointer-clickable
    cursor pointer

@media (max-height: 600px)
    .block-game-date
        display none

.btn-tournament
    width 100%
    border-radius 0
    background-color #ffc10780
    border none
    margin 0.5em 0
    position relative
    overflow hidden
    text-align left

    .icon
        opacity 0.15
        font-size 2.5em
        position absolute
        left 0.25em
        top 0
</style>
