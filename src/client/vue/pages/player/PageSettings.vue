<script lang="ts" setup>
import { playerGender } from '../../../../shared/app/playerPronouns.js';
import { IconDiscord, IconBrightnessHighFill, IconMoonStarsFill, IconCircleHalf, IconPcDisplayHorizontal, IconPhone, IconLightningChargeFill, IconAlarmFill, IconCalendar, IconAlphabet, IconDot, IconCheck, IconX, IconExclamationTriangleFill, IconMuteOn, IconMuteOff, IconHeartFill } from '../../icons.js';
import usePlayerLocalSettingsStore from '../../../stores/playerLocalSettingsStore.js';
import { storeToRefs } from 'pinia';
import usePlayerSettingsStore from '../../../stores/playerSettingsStore.js';
import useNotificationStore from '../../../stores/notificationStore.js';
import useAuthStore from '../../../stores/authStore.js';
import { apiDeleteAccountEmail, apiGetAccount, apiGetOAuthConnectedApplications, apiGetPlayerAiWorkerKeys, apiPostPushTest, apiRevokeOAuthConnectedApplication, apiSetAccountEmail, apiUnlinkDiscord, apiUpdatePlayerCountryFlag } from '../../../apiClient.js';
import type { AccountInfo } from '../../../../shared/app/AccountInfo.js';
import { AppValidationError } from '../../../../shared/app/ValidationError.js';
import { useRoute } from 'vue-router';
import { oauthScopeI18nKey, withoutImpliedScopes, type OAuthConnectedApplication } from '../../../../shared/app/oauth.js';
import { watch, Ref, ref, computed, onMounted, onBeforeUnmount, onUnmounted, nextTick } from 'vue';
import { injectHead, useSeoMeta } from '@unhead/vue';
import { InputValidation, toInputClass } from '../../../vue/formUtils.js';
import { authChangePassword } from '../../../apiClient.js';
import { availableLocales, getQuickLocales, setLocale, getPlayerMissingLocale, autoLocale } from '../../../../shared/app/i18n/index.js';
import { allShadingPatterns } from '@playhex/shading-patterns';
import i18n, { t } from 'i18next';
import { MoveSettings, PlayerAiWorkerKey } from '../../../../shared/app/models/index.js';
import { simulateTargetPseudoClassHandler } from '../../../services/simulateTargetPseudoClassHandler.js';
import AppRhombus from '../../components/AppRhombus.vue';
import { DomainHttpError } from '../../../../shared/app/DomainHttpError.js';
import { GameView, playhexTheme } from '@playhex/pixi-board';
import { boardThemes } from '../../../services/board-themes/index.js';
import { CUSTOM_BOARD_THEME_ID, customBoardThemeTemplate, getPlayerBoardTheme, parseCustomBoardTheme, THEMING_DOC_URL } from '../../../services/customBoardTheme.js';
import { intlFormat } from 'date-fns';
import { PlayerSettingsFacade } from '../../../services/board-view-facades/PlayerSettingsFacade.js';
import AppPlayerModerationActionList from '../../components/AppPlayerModerationActionList.vue';
import AppFlagSelector from '../../components/AppFlagSelector.vue';
import copy from 'copy-to-clipboard';
import useServerDateStore from '../../../stores/serverDateStore.js';
import useSocketStore from '../../../stores/socketStore.js';
import AppPlayerPronounsSelect from '../../components/AppPlayerPronounsSelect.vue';
import AppDonorSettings from '../../components/AppDonorSettings.vue';

const head = injectHead();

const updateSeoMeta = () => useSeoMeta({
    robots: 'noindex',
    title: () => t('player_settings.title'),
}, { head });

updateSeoMeta();
i18n.on('languageChanged', () => updateSeoMeta());

const playerSettingsStore = usePlayerSettingsStore();

const { loggedInPlayer } = storeToRefs(useAuthStore());
const { localSettings } = storeToRefs(usePlayerLocalSettingsStore());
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

/*
 * Board orientation
 * https://www.hexwiki.net/index.php/Conventions
 */
const landscapeOrientations = [
    { value: 0, labelTransKey: 'board_orientation.flat' },
    { value: 11, labelTransKey: 'board_orientation.diamond' },
    { value: 10, labelTransKey: 'board_orientation.flat_2' },
];
const portraitOrientations = [
    { value: 1, labelTransKey: 'board_orientation.flat' },
    { value: 9, labelTransKey: 'board_orientation.flat_2' },
    { value: 2, labelTransKey: 'board_orientation.diamond' },
];

const oldPassword = ref('');
const newPassword = ref('');
const newPasswordConfirmed = ref('');
const oldPasswordValidation: Ref<InputValidation> = ref(null);
const confirmPasswordValidation: Ref<InputValidation> = ref(null);
const changePasswordError: Ref<null | string> = ref(null);
const changePasswordSuccess: Ref<boolean> = ref(false);

const submitPasswordChange = async () => {
    oldPasswordValidation.value = null;
    confirmPasswordValidation.value = null;
    changePasswordError.value = null;
    changePasswordSuccess.value = false;

    if (newPasswordConfirmed.value !== newPassword.value) {
        confirmPasswordValidation.value = {
            ok: false,
            reason: 'Passwords do not match',
        };
        return;
    }

    try {
        await authChangePassword(oldPassword.value, newPassword.value);
        changePasswordSuccess.value = true;
        oldPassword.value = '';
        newPassword.value = '';
        newPasswordConfirmed.value = '';

        // Account created from Discord had no password
        if (accountInfo.value && !accountInfo.value.hasPassword) {
            accountInfo.value.hasPassword = true;
        }
    } catch (e) {
        if (!(e instanceof DomainHttpError)) {
            throw e;
        }

        switch (e.type) {
            case 'invalid_password':
                oldPasswordValidation.value = { ok: false, reason: e.type };
                break;

            default:
                changePasswordError.value = e.type;
        }
    }
};

/*
 * Private account data: login, email, Discord, pseudo change.
 * Only for registered players.
 */
const accountInfo = ref<null | AccountInfo>(null);

const loadAccountInfo = async (): Promise<void> => {
    if (!loggedInPlayer.value || loggedInPlayer.value.isGuest) {
        accountInfo.value = null;
        return;
    }

    accountInfo.value = await apiGetAccount();
};

watch(() => loggedInPlayer.value?.publicId, () => void loadAccountInfo(), { immediate: true });

const formatDate = (date: Date): string => intlFormat(
    date,
    { year: 'numeric', month: 'long', day: 'numeric' },
    { locale: autoLocale() },
);

const formatDays = (until: Date): number => Math.ceil((until.getTime() - Date.now()) / 86400000);

/*
 * Pseudo change
 */
const newPseudo = ref('');
const newPseudoValidation: Ref<InputValidation> = ref(null);
const changePseudoSuccess = ref(false);

const submitPseudoChange = async (): Promise<void> => {
    newPseudoValidation.value = null;
    changePseudoSuccess.value = false;

    if (!confirm(t('change_pseudo.confirm', { pseudo: newPseudo.value.trim() }))) {
        return;
    }

    try {
        await useAuthStore().changePseudo(newPseudo.value);

        newPseudo.value = '';
        changePseudoSuccess.value = true;
    } catch (e) {
        if (!(e instanceof DomainHttpError)) {
            throw e;
        }

        newPseudoValidation.value = { ok: false, reason: e.type };
    }

    await loadAccountInfo();
};

/*
 * Recovery email
 */
const email = ref('');
const emailSaved = ref(false);
const emailError = ref<null | string>(null);

// Only when saved email changes, to not erase an email being typed when account info is reloaded
watch(() => accountInfo.value?.email, savedEmail => {
    email.value = savedEmail ?? '';
});

const submitEmail = async (): Promise<void> => {
    emailSaved.value = false;
    emailError.value = null;

    try {
        if (email.value.trim() === '') {
            await apiDeleteAccountEmail();
        } else {
            await apiSetAccountEmail(email.value.trim());
        }

        emailSaved.value = true;
    } catch (e) {
        if (!(e instanceof AppValidationError)) {
            throw e;
        }

        emailError.value = 'recovery_email.invalid';
    }
};

/*
 * Discord
 */
const route = useRoute();
const discordLoginEnabled = DISCORD_LOGIN_ENABLED;

/**
 * Error when coming back from Discord, i.e "discord_already_linked"
 */
const discordError = ref<null | string>(typeof route.query.discord_error === 'string' ? route.query.discord_error : null);

const unlinkDiscord = async (): Promise<void> => {
    discordError.value = null;

    if (!confirm(t('discord_account.unlink_confirm'))) {
        return;
    }

    try {
        await apiUnlinkDiscord();
    } catch (e) {
        if (!(e instanceof DomainHttpError)) {
            throw e;
        }

        discordError.value = e.type;
    }

    await loadAccountInfo();
};

/*
 * Board preview
 */
const gameView = new GameView(14);
const shadingPatternPreview = ref<HTMLElement>();

new PlayerSettingsFacade(gameView);

onMounted(async () => {
    if (!shadingPatternPreview.value) {
        throw new Error('Missing element with ref="shadingPatternPreview"');
    }

    await gameView.mount(shadingPatternPreview.value);
});

/*
 * Board theme preview
 */
const boardThemeGameView = new GameView(7);
const boardThemePreview = ref<HTMLElement>();

boardThemeGameView.setStone('c3', 0);
boardThemeGameView.setStone('e4', 1);
boardThemeGameView.setStone('d4', 0);
boardThemeGameView.setStone('d5', 1);

new PlayerSettingsFacade(boardThemeGameView);

onMounted(async () => {
    if (!boardThemePreview.value) {
        throw new Error('Missing element with ref="boardThemePreview"');
    }

    await boardThemeGameView.mount(boardThemePreview.value);
});

onUnmounted(() => {
    boardThemeGameView.destroy();
});

/*
 * Board theme selector.
 * Null board theme means default theme, so select default theme option.
 */
const selectedBoardTheme = computed({
    get: () => playerSettings.value?.boardTheme ?? playhexTheme.metadata.id,
    set: (boardTheme: string) => {
        if (playerSettings.value) {
            playerSettings.value.boardTheme = boardTheme;
        }
    },
});

/*
 * Custom board theme: json edited in a textarea,
 * saved in player settings only when valid,
 * and debounced to not save on every keystroke.
 */
const customThemeJson = ref('');
const customThemeError = ref<null | string>(null);

/**
 * Last valid json typed, waiting to be saved.
 */
let pendingCustomTheme: null | { json: string, timeout: ReturnType<typeof setTimeout> } = null;

/**
 * Last json saved from textarea,
 * to not replace textarea content with it while player keeps typing.
 */
let savedCustomThemeJson: null | string = null;

watch(
    () => playerSettings.value?.customBoardTheme,
    customBoardTheme => {
        if (customBoardTheme === undefined || customBoardTheme === customThemeJson.value) {
            return;
        }

        // Saved from textarea, player may have kept typing since
        if (customBoardTheme !== null && customBoardTheme === savedCustomThemeJson) {
            return;
        }

        customThemeJson.value = customBoardTheme ?? customBoardThemeTemplate;
        customThemeError.value = null;
    },
    { immediate: true },
);

const saveCustomTheme = (): void => {
    if (pendingCustomTheme === null) {
        return;
    }

    clearTimeout(pendingCustomTheme.timeout);

    if (playerSettings.value) {
        savedCustomThemeJson = pendingCustomTheme.json;
        playerSettings.value.customBoardTheme = pendingCustomTheme.json;
    }

    pendingCustomTheme = null;
};

// Save custom theme when leaving page before debounce delay
onBeforeUnmount(() => {
    if (pendingCustomTheme === null) {
        return;
    }

    saveCustomTheme();
    void playerSettingsStore.updatePlayerSettings();
});

// Save template when selecting custom theme for the first time, so that preview shows it
watch(
    () => playerSettings.value?.boardTheme,
    boardTheme => {
        if (boardTheme === CUSTOM_BOARD_THEME_ID && playerSettings.value && playerSettings.value.customBoardTheme === null) {
            playerSettings.value.customBoardTheme = customBoardThemeTemplate;
        }
    },
);

const onCustomThemeInput = (): void => {
    const result = parseCustomBoardTheme(customThemeJson.value);

    if (result instanceof Error) {
        customThemeError.value = result.message;
        return;
    }

    customThemeError.value = null;

    if (pendingCustomTheme !== null) {
        clearTimeout(pendingCustomTheme.timeout);
    }

    pendingCustomTheme = {
        json: customThemeJson.value,
        timeout: setTimeout(saveCustomTheme, 800),
    };
};

const selectedThemeMetadata = computed(() => getPlayerBoardTheme(playerSettings.value?.boardTheme, playerSettings.value?.customBoardTheme).metadata);

const formatThemeReleaseDate = (releaseDate: string): string => intlFormat(
    new Date(releaseDate),
    {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        // date-only strings like "2026-09-28" are parsed as UTC midnight, keep same day for all timezones
        timeZone: /^\d{4}-\d{2}-\d{2}$/.test(releaseDate) ? 'UTC' : undefined,
    },
    { locale: autoLocale() },
);

/*
 * Panels
 */
type Panel = 'interface' | 'donor' | 'account' | 'security' | 'game' | 'board' | 'notifications' | 'ai_workers' | 'connected_applications' | 'technical_info';

/*
 * AI worker keys, only a few players have one: panel is hidden if player has none.
 */
const aiWorkerKeys = ref<PlayerAiWorkerKey[]>([]);

watch(loggedInPlayer, async player => {
    try {
        aiWorkerKeys.value = player && !player.isGuest
            ? await apiGetPlayerAiWorkerKeys()
            : [];
    } catch (e) {
        aiWorkerKeys.value = [];

        // eslint-disable-next-line no-console
        console.error('Could not load AI worker keys', e);
    }
}, { immediate: true });

/*
 * Third-party applications player authorized through OAuth: panel is hidden if player has none.
 */
const connectedApplications = ref<OAuthConnectedApplication[]>([]);

watch(loggedInPlayer, async player => {
    try {
        connectedApplications.value = player
            ? await apiGetOAuthConnectedApplications()
            : [];
    } catch (e) {
        connectedApplications.value = [];

        // eslint-disable-next-line no-console
        console.error('Could not load connected applications', e);
    }
}, { immediate: true });

const revokeConnectedApplication = async (application: OAuthConnectedApplication): Promise<void> => {
    if (!confirm(t('oauth.revoke_confirm', { name: application.name }))) {
        return;
    }

    await apiRevokeOAuthConnectedApplication(application.clientId);

    connectedApplications.value = connectedApplications.value.filter(a => a.clientId !== application.clientId);

    if (connectedApplications.value.length === 0 && currentPanel.value === 'connected_applications') {
        currentPanel.value = 'interface';
    }
};

const isDonor = computed(() => !!loggedInPlayer.value?.isDonorSince);

const panels = computed((): Panel[] => [
    'interface',
    'account',
    ...(loggedInPlayer.value && !loggedInPlayer.value.isGuest ? ['security' as const] : []),
    'game',
    'board',
    'notifications',
    ...(aiWorkerKeys.value.length > 0 ? ['ai_workers' as const] : []),
    ...(connectedApplications.value.length > 0 ? ['connected_applications' as const] : []),
    'technical_info',
    'donor',
]);

/*
 * Command to run an AI worker, with selected key and engine.
 */
const aiWorkerEngines = ['katahex', 'mohex', 'davies'];
const enabledAiWorkerKeys = computed(() => aiWorkerKeys.value.filter(aiWorkerKey => aiWorkerKey.enabled));
const selectedAiWorkerKey = ref<null | PlayerAiWorkerKey>(null);
const selectedAiWorkerEngine = ref('katahex');
const aiWorkerCommandCopied = ref(false);

watch(enabledAiWorkerKeys, keys => {
    selectedAiWorkerKey.value = keys[0] ?? null;
}, { immediate: true });

const aiWorkerCommand = computed((): string => {
    if (typeof window === 'undefined') {
        return '';
    }

    const engine = selectedAiWorkerEngine.value;
    const { origin, hostname } = window.location;

    return [
        'docker run -d --restart unless-stopped',
        `--name hex-worker-${engine}`,

        // Worker in docker must use host network to reach a hex server running on localhost
        ...(['localhost', '127.0.0.1'].includes(hostname) ? ['--network host'] : []),

        `-e HEX_URL=${origin}`,
        `-e AI_WORKER_KEY=${selectedAiWorkerKey.value?.key ?? '<key>'}`,
        `playhex/worker-${engine}`,
    ].join(' ');
});

const copyAiWorkerCommand = async (): Promise<void> => {
    aiWorkerCommandCopied.value = await copy(aiWorkerCommand.value);
};

watch(aiWorkerCommand, () => aiWorkerCommandCopied.value = false);

/**
 * In which panel a given section (i.e url hash) is displayed.
 */
const sectionPanels: { [sectionId: string]: Panel } = {
    'language': 'interface',
    'theme': 'interface',
    'audio': 'interface',
    'donor': 'donor',
    'pseudo': 'account',
    'discord': 'account',
    'country-flag': 'account',
    'moderation': 'account',
    'change-password': 'security',
    'recovery-email': 'security',
    'move-settings': 'game',
    'board': 'board',
    'board-theme': 'board',
    'board-orientation': 'board',
    'shading-pattern': 'board',
    'push-notifications': 'notifications',
    'ai-worker-keys': 'ai_workers',
    'connected-applications': 'connected_applications',
    'technical-info': 'technical_info',
};

const currentPanel = ref<Panel>('interface');

/*
 * Open panel containing the section targeted by url hash,
 * then highlight this section.
 *
 * Highlighting uses a workaround for :target css selector,
 * to highlight relevant section if i.e "#board-orientation" is in url hash.
 */
const openPanelFromHash = async () => {
    const sectionId = decodeURIComponent(window?.location?.hash ?? '').substring(1);
    const panel = sectionPanels[sectionId];

    if (panel) {
        currentPanel.value = panel;

        // Wait for section to be rendered in newly opened panel before highlighting and scrolling to it
        await nextTick();

        document.getElementById(sectionId)?.scrollIntoView();
    }

    simulateTargetPseudoClassHandler();
};

onMounted(() => {
    void openPanelFromHash();
    window.addEventListener('hashchange', openPanelFromHash);
});

onUnmounted(() => {
    window.removeEventListener('hashchange', openPanelFromHash);
});

/*
 * Technical info
 */
const { pingTime, medianShift } = storeToRefs(useServerDateStore());

const socketStore = useSocketStore();
const { connected: socketConnected } = storeToRefs(socketStore);
const { socket } = socketStore;

/**
 * "websocket" or "polling". Not reactive in socket.io, so updated on connect and transport upgrade.
 */
const socketTransport = ref<null | string>(null);

const updateSocketTransport = () => {
    socketTransport.value = socket.io.engine?.transport.name ?? null;
};

/**
 * Engine is recreated on each reconnection, so listen to upgrade on the current one.
 */
const listenSocketTransport = () => {
    updateSocketTransport();
    socket.io.engine?.on('upgrade', updateSocketTransport);
};

onMounted(() => {
    listenSocketTransport();
    socket.on('connect', listenSocketTransport);
});

onUnmounted(() => {
    socket.off('connect', listenSocketTransport);
    socket.io.engine?.off('upgrade', updateSocketTransport);
});

const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const browserLanguage = typeof navigator === 'undefined' ? null : navigator.language;

/*
 * Custom message for player when his locale is not yet translated
 */
const playerMissingLocale = getPlayerMissingLocale();

/**
 * For "fr", will show: 'French ("français")'
 */
const getLocaleName = (locale: string): string => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const languageNamesLocale = new (Intl as any).DisplayNames([locale], { type: 'language' });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const languageNamesEn = new (Intl as any).DisplayNames(['en'], { type: 'language' });

    return `${languageNamesEn.of(locale)} ("${languageNamesLocale.of(locale)}")`;
};

/*
 * Country flag
 */
const updateCountryFlag = async (flag: string | null) => {
    if (!loggedInPlayer.value) {
        return;
    }

    await apiUpdatePlayerCountryFlag(loggedInPlayer.value.publicId, flag);

    loggedInPlayer.value.countryFlag = flag;
};

/*
 * Push notification
 */
const {
    permission,
    subscribed,
} = storeToRefs(useNotificationStore());

const {
    isNotificationSupported,
    requestPermission,
} = useNotificationStore();
</script>

<template>
    <div class="container">
        <h2 class="mt-3 mb-4">{{ $t('player_settings.title') }}</h2>

        <div class="row">
            <nav class="col-lg-3 mb-3">
                <div class="list-group">
                    <button
                        v-for="panel in panels"
                        :key="panel"
                        type="button"
                        class="list-group-item list-group-item-action"
                        :class="{
                            active: currentPanel === panel,
                            'list-group-item-donor': 'donor' === panel && isDonor,
                            'list-group-item-liberapay': 'donor' === panel && !isDonor,
                        }"
                        @click="currentPanel = panel"
                    >
                        <template v-if="'donor' === panel && isDonor"><IconHeartFill /> {{ $t('player_settings.panel.donating') }}</template>
                        <template v-else>{{ $t(`player_settings.panel.${panel}`) }}</template>
                    </button>
                </div>
            </nav>

            <!-- Panels are shown with v-show and not v-if to prevent unmounting board preview, which cannot be remounted -->
            <div class="col-lg-9">

                <!-- Interface -->
                <div v-show="'interface' === currentPanel">
                    <section id="language">
                        <h3>{{ $t('language') }}</h3>

                        <div class="row">
                            <div class="col-sm-8 col-md-6">

                                <!-- Quick selector -->
                                <!-- should probably be moved in future player menu -->
                                <small>Quick selector:</small>
                                {{ ' ' }}
                                <button
                                    class="btn btn-sm btn-link ps-0"
                                    v-for="locale of getQuickLocales()"
                                    :key="locale"
                                    @click="setLocale(locale)"
                                >{{ availableLocales[locale].label.split('(')[0].trim() }}</button>

                                <select class="form-select" @change="e => e.target && setLocale((e.target as HTMLSelectElement).value)">
                                    <option
                                        v-for="({ label }, locale) in availableLocales"
                                        :key="locale"
                                        :value="locale"
                                        :selected="locale === i18n.language"
                                    >{{ label }}</option>
                                </select>
                            </div>
                        </div>

                        <p v-if="null === playerMissingLocale" class="mt-1">
                            <small>
                                <i18next :translation="$t('add_your_language')">
                                    <template #link>
                                        <a href="https://hosted.weblate.org/engage/playhex/" target="_blank">{{ $t('add_your_language_link') }}</a>
                                    </template>
                                </i18next>
                            </small>
                        </p>

                        <p v-else>
                            <small>
                                Sorry, <strong>{{ getLocaleName(playerMissingLocale) }}</strong> translation doesn't exist yet.
                                <a href="https://hosted.weblate.org/engage/playhex/" target="_blank">Add it with Weblate</a>!
                            </small>
                        </p>
                    </section>

                    <section id="theme">
                        <h3>{{ $t('background_theme.title') }}</h3>

                        <div class="btn-group" role="group" aria-label="Dark or light theme switcher">
                            <input type="radio" class="btn-check" v-model="localSettings.selectedTheme" value="light" id="btn-theme-light" autocomplete="off">
                            <label class="btn btn-outline-primary" for="btn-theme-light"><IconBrightnessHighFill /> {{ $t('background_theme.light') }}</label>

                            <input type="radio" class="btn-check" v-model="localSettings.selectedTheme" value="dark" id="btn-theme-dark" autocomplete="off">
                            <label class="btn btn-outline-primary" for="btn-theme-dark"><IconMoonStarsFill /> {{ $t('background_theme.dark') }}</label>

                            <input type="radio" class="btn-check" v-model="localSettings.selectedTheme" value="auto" id="btn-theme-auto" autocomplete="off">
                            <label class="btn btn-outline-primary" for="btn-theme-auto"><IconCircleHalf /> {{ $t('auto') }}</label>
                        </div>
                    </section>

                    <section id="audio">
                        <h3>{{ $t('player_settings.audio') }}</h3>

                        <div class="btn-group" role="group" aria-label="Mute audio switcher">
                            <input type="radio" class="btn-check" v-model="localSettings.muteAudio" :value="true" id="btn-mute-on" autocomplete="off">
                            <label class="btn btn-outline-primary" for="btn-mute-on">
                                <IconMuteOn /> {{ $t('muted.on') }}
                            </label>

                            <input type="radio" class="btn-check" v-model="localSettings.muteAudio" :value="false" id="btn-mute-off" autocomplete="off">
                            <label class="btn btn-outline-primary" for="btn-mute-off">
                                <IconMuteOff /> {{ $t('muted.off') }}
                            </label>
                        </div>
                    </section>
                </div>

                <!-- Donor -->
                <div v-show="'donor' === currentPanel">
                    <section id="donor">
                        <h3 v-if="isDonor"><IconHeartFill class="donor-heart" /> {{ $t('player_settings.panel.donating') }}</h3>
                        <h3 v-else>{{ $t('player_settings.panel.donor') }}</h3>
                        <AppDonorSettings />
                    </section>
                </div>

                <!-- Account -->
                <div v-show="'account' === currentPanel">
                    <section v-if="loggedInPlayer && !loggedInPlayer.isGuest" id="pronouns">
                        <h3><label for="player-pronouns">{{ $t('pronouns.title') }}</label></h3>
                        <p id="pronouns-help">{{ $t('pronouns.explain') }}</p>
                        <AppPlayerPronounsSelect :player="loggedInPlayer" id="player-pronouns" aria-describedby="pronouns-help" />
                    </section>

                    <section id="country-flag" v-if="loggedInPlayer && !loggedInPlayer.isGuest">
                        <h3>{{ $t('country_flag.title') }}</h3>

                        <p>{{ $t('country_flag.explain') }}</p>

                        <AppFlagSelector
                            :modelValue="loggedInPlayer.countryFlag ?? null"
                            @update:modelValue="updateCountryFlag"
                        />
                    </section>

                    <section id="pseudo" v-if="loggedInPlayer && !loggedInPlayer.isGuest && accountInfo">
                        <form @submit.prevent="submitPseudoChange">
                            <h3>{{ $t('change_pseudo.title') }}</h3>

                            <div class="mb-3 row">
                                <label class="col-sm-4 col-md-3 col-form-label" for="change-pseudo-new">{{ $t('change_pseudo.new_pseudo') }}</label>
                                <div class="col-sm-8 col-md-6">
                                    <input
                                        v-model="newPseudo"
                                        required
                                        maxlength="32"
                                        class="form-control"
                                        :class="toInputClass(newPseudoValidation)"
                                        :placeholder="loggedInPlayer.pseudo"
                                        :disabled="accountInfo.pseudoChange.nextAllowedAt !== null"
                                        id="change-pseudo-new"
                                    >
                                    <div v-if="newPseudoValidation?.reason" class="invalid-feedback">
                                        {{ $t(newPseudoValidation.reason) }}
                                    </div>
                                </div>
                            </div>

                            <ul class="small text-body-secondary">
                                <li v-if="accountInfo.pseudoChange.nextAllowedAt === null">{{ $t('change_pseudo.remaining', { count: accountInfo.pseudoChange.remaining }) }}</li>
                                <li v-else class="text-warning">{{ $t('change_pseudo.next_allowed_at', { date: formatDate(accountInfo.pseudoChange.nextAllowedAt) }) }}</li>
                                <li>{{ $t('change_pseudo.old_pseudo_released') }}</li>
                                <li v-if="accountInfo.pseudoChange.formerPseudoIfRenamedNow">
                                    <i18next :translation="$t('change_pseudo.former_pseudo_note', { count: formatDays(accountInfo.pseudoChange.formerPseudoIfRenamedNow.until) })">
                                        <template #pseudo><strong>{{ accountInfo.pseudoChange.formerPseudoIfRenamedNow.pseudo }}</strong></template>
                                    </i18next>
                                </li>
                            </ul>

                            <p v-if="changePseudoSuccess" class="text-success">{{ $t('change_pseudo.success') }}</p>
                            <button type="submit" class="btn btn-outline-primary" :disabled="accountInfo.pseudoChange.nextAllowedAt !== null">{{ $t('change_pseudo.submit') }}</button>
                        </form>
                    </section>

                    <section id="discord" v-if="loggedInPlayer && !loggedInPlayer.isGuest && accountInfo && (discordLoginEnabled || accountInfo.discord)">
                        <h3><IconDiscord /> {{ $t('discord_account.title') }}</h3>

                        <p class="small text-body-secondary">{{ $t('discord_account.private') }}</p>

                        <template v-if="accountInfo.discord">
                            <p>
                                <i18next :translation="$t('discord_account.linked_to')">
                                    <template #username><strong>{{ accountInfo.discord.username }}</strong></template>
                                </i18next>
                            </p>
                            <button type="button" class="btn btn-outline-danger" :disabled="!accountInfo.hasPassword" @click="unlinkDiscord">{{ $t('discord_account.unlink') }}</button>
                            <p v-if="!accountInfo.hasPassword" class="small text-body-secondary mt-2">
                                {{ $t('discord_account.set_password_to_unlink') }}
                                <a href="#change-password">{{ $t('set_password') }}</a>
                            </p>
                        </template>

                        <template v-else>
                            <p>{{ $t('discord_account.explain') }}</p>
                            <a href="/auth/discord?intent=link" class="btn btn-outline-primary"><IconDiscord /> {{ $t('discord_account.link') }}</a>
                        </template>

                        <p v-if="discordError" class="text-danger mt-2">{{ $t(discordError) }}</p>
                    </section>

                    <section id="moderation">
                        <h3>{{ $t('player_settings.moderation') }}</h3>

                        <AppPlayerModerationActionList />
                    </section>
                </div>

                <!-- Security -->
                <div v-show="'security' === currentPanel">
                    <section id="change-password" v-if="loggedInPlayer && !loggedInPlayer.isGuest && accountInfo">
                        <form @submit.prevent="submitPasswordChange">
                            <h3 v-if="accountInfo.hasPassword">{{ $t('change_password') }}</h3>
                            <template v-else>
                                <h3>{{ $t('set_password') }}</h3>
                                <p>{{ $t('set_password_explain', { login: accountInfo.login }) }}</p>
                            </template>
                            <div v-if="accountInfo.hasPassword" class="mb-3 row">
                                <label class="col-sm-4 col-md-3 col-form-label" for="change-password-old">{{ $t('old_password') }}</label>
                                <div class="col-sm-8 col-md-6">
                                    <input v-model="oldPassword" required type="password" class="form-control" :class="toInputClass(oldPasswordValidation)" id="change-password-old">
                                    <div v-if="oldPasswordValidation?.reason" class="invalid-feedback">
                                        {{ $t(oldPasswordValidation.reason) }}
                                    </div>
                                </div>
                            </div>
                            <div class="mb-3 row">
                                <label class="col-sm-4 col-md-3 col-form-label" for="change-password-new">{{ $t('new_password') }}</label>
                                <div class="col-sm-8 col-md-6">
                                    <input v-model="newPassword" required type="password" class="form-control" id="change-password-new">
                                </div>
                            </div>
                            <div class="mb-3 row">
                                <label class="col-sm-4 col-md-3 col-form-label" for="change-password-new-confirm">{{ $t('confirm_new_password') }}</label>
                                <div class="col-sm-8 col-md-6">
                                    <input v-model="newPasswordConfirmed" required type="password" class="form-control" :class="toInputClass(confirmPasswordValidation)" id="change-password-new-confirm">
                                    <div v-if="confirmPasswordValidation?.reason" class="invalid-feedback">
                                        {{ $t(confirmPasswordValidation.reason) }}
                                    </div>
                                </div>
                            </div>
                            <p v-if="changePasswordError" class="text-danger">{{ $t(changePasswordError) }}</p>
                            <p v-if="changePasswordSuccess" class="text-success">{{ $t('password_changed_success') }}</p>
                            <button type="submit" class="btn btn-outline-primary">{{ $t('update_password') }}</button>
                        </form>
                    </section>

                    <section id="recovery-email" v-if="loggedInPlayer && !loggedInPlayer.isGuest && accountInfo">
                        <form @submit.prevent="submitEmail">
                            <h3>{{ $t('recovery_email.title') }}</h3>

                            <p>{{ $t('recovery_email.explain') }}</p>

                            <div class="mb-3 row">
                                <label class="col-sm-4 col-md-3 col-form-label" for="recovery-email-input">{{ $t('recovery_email.email') }}</label>
                                <div class="col-sm-8 col-md-6">
                                    <input v-model="email" type="email" maxlength="254" autocomplete="email" class="form-control" id="recovery-email-input">
                                </div>
                            </div>

                            <p class="small text-body-secondary">{{ $t('recovery_email.private') }}</p>

                            <p v-if="emailError" class="text-danger">{{ $t(emailError) }}</p>
                            <p v-if="emailSaved" class="text-success">{{ $t('saved') }}</p>
                            <button type="submit" class="btn btn-outline-primary">{{ $t('save') }}</button>
                        </form>
                    </section>
                </div>

                <!-- Game -->
                <div v-show="'game' === currentPanel">
                    <section id="move-settings">
                        <h3>{{ $t('move_settings.title') }}</h3>

                        <template v-if="playerSettings">
                            <div class="mb-3 row">
                                <label for="move-settings-blitz" class="col-md-3 col-form-label"><IconLightningChargeFill /> {{ $t('time_cadency.blitz') }}</label>
                                <div class="col-md-9">
                                    <div class="btn-group" role="group">
                                        <input v-model="playerSettings.moveSettingsBlitz" :value="MoveSettings.PREMOVE" type="radio" class="btn-check" id="move-settings-blitz-1" autocomplete="off">
                                        <label class="btn btn-outline-primary" for="move-settings-blitz-1">{{ $t('premove.title') }}</label>

                                        <input v-model="playerSettings.moveSettingsBlitz" :value="MoveSettings.SEND_IMMEDIATELY" type="radio" class="btn-check" id="move-settings-blitz-2" autocomplete="off">
                                        <label class="btn btn-outline-primary" for="move-settings-blitz-2">{{ $t('confirm_move.send_immediately') }}</label>

                                        <input v-model="playerSettings.moveSettingsBlitz" :value="MoveSettings.MUST_CONFIRM" type="radio" class="btn-check" id="move-settings-blitz-3" autocomplete="off">
                                        <label class="btn btn-outline-primary" for="move-settings-blitz-3">{{ $t('confirm_move.ask_confirmation') }}</label>
                                    </div>
                                </div>
                            </div>
                            <div class="mb-3 row">
                                <label for="move-settings-normal" class="col-md-3 col-form-label"><IconAlarmFill /> {{ $t('time_cadency.normal') }}</label>
                                <div class="col-md-9">
                                    <div class="btn-group" role="group">
                                        <input v-model="playerSettings.moveSettingsNormal" :value="MoveSettings.PREMOVE" type="radio" class="btn-check" id="move-settings-normal-1" autocomplete="off">
                                        <label class="btn btn-outline-primary" for="move-settings-normal-1">{{ $t('premove.title') }}</label>

                                        <input v-model="playerSettings.moveSettingsNormal" :value="MoveSettings.SEND_IMMEDIATELY" type="radio" class="btn-check" id="move-settings-normal-2" autocomplete="off">
                                        <label class="btn btn-outline-primary" for="move-settings-normal-2">{{ $t('confirm_move.send_immediately') }}</label>

                                        <input v-model="playerSettings.moveSettingsNormal" :value="MoveSettings.MUST_CONFIRM" type="radio" class="btn-check" id="move-settings-normal-3" autocomplete="off">
                                        <label class="btn btn-outline-primary" for="move-settings-normal-3">{{ $t('confirm_move.ask_confirmation') }}</label>
                                    </div>
                                </div>
                            </div>
                            <div class="mb-3 row">
                                <label for="move-settings-correspondace" class="col-md-3 col-form-label"><IconCalendar /> {{ $t('time_cadency.correspondence') }}</label>
                                <div class="col-md-9">
                                    <div class="btn-group" role="group">
                                        <input v-model="playerSettings.moveSettingsCorrespondence" :value="MoveSettings.PREMOVE" type="radio" class="btn-check" id="move-settings-correspondence-1" autocomplete="off">
                                        <label class="btn btn-outline-primary" for="move-settings-correspondence-1">{{ $t('premove.title') }}</label>

                                        <input v-model="playerSettings.moveSettingsCorrespondence" :value="MoveSettings.SEND_IMMEDIATELY" type="radio" class="btn-check" id="move-settings-correspondence-2" autocomplete="off">
                                        <label class="btn btn-outline-primary" for="move-settings-correspondence-2">{{ $t('confirm_move.send_immediately') }}</label>

                                        <input v-model="playerSettings.moveSettingsCorrespondence" :value="MoveSettings.MUST_CONFIRM" type="radio" class="btn-check" id="move-settings-correspondence-3" autocomplete="off">
                                        <label class="btn btn-outline-primary" for="move-settings-correspondence-3">{{ $t('confirm_move.ask_confirmation') }}</label>
                                    </div>
                                </div>
                            </div>
                        </template>

                        <dl class="row move-settings-help">
                            <dt class="col-md-3">{{ $t('premove.title') }}</dt>
                            <dd class="col-md-9">{{ $t('premove.description') }}</dd>

                            <dt class="col-md-3">{{ $t('confirm_move.send_immediately') }}</dt>
                            <dd class="col-md-9">{{ $t('confirm_move.send_immediately_description') }}</dd>

                            <dt class="col-md-3">{{ $t('confirm_move.ask_confirmation') }}</dt>
                            <dd class="col-md-9">{{ $t('confirm_move.description') }}</dd>
                        </dl>
                    </section>
                </div>

                <!-- Board -->
                <div v-show="'board' === currentPanel">
                    <section id="board">
                        <h3>{{ $t('game.board') }}</h3>

                        <template v-if="playerSettings">
                            <div class="form-check form-switch my-3">
                                <input class="form-check-input" type="checkbox" v-model="playerSettings.showCoords" role="switch" id="show-coords-checkbox">
                                <label class="form-check-label" for="show-coords-checkbox"><IconAlphabet /> {{ $t('show_coords_by_default') }}</label>
                            </div>

                            <div class="form-check form-switch my-3">
                                <input class="form-check-input" type="checkbox" v-model="playerSettings.show44dots" role="switch" id="show-board-dots">
                                <label class="form-check-label" for="show-board-dots"><IconDot /> {{ $t('show_44_dots') }}</label>
                            </div>
                        </template>
                    </section>

                    <section id="board-theme">
                        <h3>{{ $t('board_theme.title') }}</h3>

                        <div class="row" v-if="playerSettings">
                            <div class="col-md-8">
                                <select class="form-select" v-model="selectedBoardTheme">
                                    <option
                                        v-for="theme in boardThemes"
                                        :key="theme.metadata.id"
                                        :value="theme.metadata.id"
                                    >{{ theme.metadata.name }}</option>
                                    <option :value="CUSTOM_BOARD_THEME_ID">{{ $t('board_theme.custom') }}</option>
                                </select>

                                <p v-if="selectedThemeMetadata.description" class="mt-2 mb-1">{{ selectedThemeMetadata.description }}</p>
                                <p v-if="selectedThemeMetadata.author" class="mb-0 small text-body-secondary">{{ $t('board_theme.author', { author: selectedThemeMetadata.author }) }}</p>
                                <p v-if="selectedThemeMetadata.releaseDate" class="mb-0 small text-body-secondary">{{ $t('board_theme.release_date', { date: formatThemeReleaseDate(selectedThemeMetadata.releaseDate) }) }}</p>
                            </div>
                        </div>

                        <div class="row mt-3" v-if="playerSettings?.boardTheme === CUSTOM_BOARD_THEME_ID">
                            <div class="col-md-8">
                                <p class="form-text">
                                    <i18next :translation="$t('board_theme.custom_help')">
                                        <template #link>
                                            <a :href="THEMING_DOC_URL" target="_blank">THEMING.md</a>
                                        </template>
                                    </i18next>
                                </p>
                                <label for="custom-board-theme" class="form-label">{{ $t('board_theme.custom_json') }}</label>
                                <textarea
                                    class="form-control font-monospace"
                                    :class="{ 'is-invalid': customThemeError !== null }"
                                    v-model="customThemeJson"
                                    @input="onCustomThemeInput"
                                    maxlength="20000"
                                    id="custom-board-theme"
                                    rows="12"
                                    spellcheck="false"
                                ></textarea>
                                <div v-if="customThemeError !== null" class="invalid-feedback font-monospace">{{ customThemeError }}</div>
                            </div>
                        </div>

                        <h4>{{ $t('preview') }}</h4>

                        <div ref="boardThemePreview" class="board-container">
                        </div>
                    </section>

                    <section id="board-orientation">
                        <h3>{{ $t('board_orientation.title') }}</h3>

                        <p>{{ $t('board_orientation.description') }}</p>

                        <template v-if="playerSettings">
                            <div class="mb-3 row">
                                <label class="col-sm-4 col-md-3 col-form-label"><IconPcDisplayHorizontal /> {{ $t('landscape') }}</label>
                                <div class="col-sm-8 col-md-9">
                                    <div class="btn-group" role="group">
                                        <template v-for="orientation in landscapeOrientations" :key="orientation.value">
                                            <input type="radio" class="btn-check" v-model="playerSettings.orientationLandscape" :value="orientation.value" :id="'landscape-radio-' + orientation.value" autocomplete="off">
                                            <label class="btn" :for="'landscape-radio-' + orientation.value">
                                                <AppRhombus :orientation="orientation.value" />
                                                <br>
                                                {{ $t(orientation.labelTransKey) }}
                                            </label>
                                        </template>
                                    </div>
                                </div>
                            </div>

                            <div class="mb-3 row">
                                <label class="col-sm-4 col-md-3 col-form-label"><IconPhone /> {{ $t('portrait') }}</label>
                                <div class="col-sm-8 col-md-9">
                                    <div class="btn-group" role="group">
                                        <template v-for="orientation in portraitOrientations" :key="orientation.value">
                                            <input type="radio" class="btn-check" v-model="playerSettings.orientationPortrait" :value="orientation.value" :id="'portrait-radio-' + orientation.value" autocomplete="off">
                                            <label class="btn" :for="'portrait-radio-' + orientation.value">
                                                <AppRhombus :orientation="orientation.value" />
                                                <br>
                                                {{ $t(orientation.labelTransKey) }}
                                            </label>
                                        </template>
                                    </div>
                                </div>
                            </div>
                        </template>
                    </section>

                    <section id="shading-pattern">
                        <h3>{{ $t('shading_patterns.title') }}</h3>

                        <template v-if="playerSettings">
                            <div class="row">
                                <div class="col-md-8">
                                    <select class="form-select" v-model="playerSettings.boardShadingPattern">
                                        <option
                                            v-for="shadingPattern in allShadingPatterns"
                                            :key="shadingPattern ?? 'null'"
                                            :value="shadingPattern"
                                        >{{ $t(`shading_patterns.types.${shadingPattern ?? 'null'}`) }}</option>
                                    </select>
                                </div>
                            </div>

                            <div class="row" v-if="'custom' === (playerSettings.boardShadingPattern ?? 'null')">
                                <div class="col-md-8">
                                    <!-- eslint-disable-next-line vue/no-v-html translated content comes from translation files, that should be reviewed -->
                                    <div class="form-text mb-3" v-html="t('shading_patterns.help_custom')"></div>
                                    <label for="shading-pattern-option" class="form-label">{{ $t(`shading_patterns.custom_expression`) }}</label>
                                    <textarea
                                        class="form-control font-monospace"
                                        v-model="playerSettings.boardShadingPatternOption"
                                        maxlength="255"
                                        id="shading-pattern-option"
                                        rows="3"
                                    ></textarea>
                                </div>
                            </div>

                            <div class="row mt-3">
                                <div class="col-6 col-md-4">
                                    <label for="shading-pattern-visibility" class="form-label">{{ $t(`shading_patterns.visibility`) }}</label>
                                    <input
                                        type="range"
                                        v-model.number="playerSettings.boardShadingPatternIntensity"
                                        min="0"
                                        max="1"
                                        step="0.1"
                                        class="form-range"
                                        id="shading-pattern-visibility"
                                    >
                                </div>
                            </div>
                        </template>

                        <h4>{{ $t('preview') }}</h4>

                        <div ref="shadingPatternPreview" class="board-container">
                        </div>
                    </section>
                </div>

                <!-- Notifications -->
                <div v-show="'notifications' === currentPanel">
                    <section id="push-notifications">
                        <h3>{{ $t('player_settings.panel.notifications') }}</h3>

                        <p v-if="!isNotificationSupported"><IconExclamationTriangleFill class="text-warning" /> It seems that this browser does not support notifications.</p>

                        <!-- Notification browser permission -->
                        <p v-if="permission === 'default'" class="mb-0"><IconX class="text-danger" /> Notifications not yet granted.</p>
                        <p v-if="permission === 'granted'" class="mb-0"><IconCheck class="text-success" /> Notifications granted</p>
                        <p v-if="permission === 'denied'" class="mb-0"><IconX class="text-danger" /> Notifications denied. You need to allow them in your browser.</p>

                        <p class="text-secondary">To receive notifications, you need to grant permission on this device. If denied, you first need to cancel your deny, then grant.</p>

                        <button
                            v-if="'default' === permission"
                            class="btn btn-success mb-4"
                            @click="requestPermission"
                        >Allow notifications</button>

                        <!-- Push subscription -->
                        <p v-if="subscribed" class="mb-0"><IconCheck class="text-success" /> Subscribed to push notifications.</p>
                        <p v-else class="mb-0"><IconX class="text-danger" /> Not subscribed to push notifications.</p>

                        <p class="text-secondary">Once notifications are granted, this device will automatically subscribe to offline notifications, to receive notifications while you are not on PlayHex.</p>

                        <button
                            class="btn btn-sm btn-info"
                            :disabled="!subscribed"
                            @click="apiPostPushTest"
                        >Test push notification</button>
                    </section>
                </div>

                <!-- AI workers -->
                <div v-show="'ai_workers' === currentPanel">
                    <section id="ai-worker-keys">
                        <h3>{{ $t('player_settings.panel.ai_workers') }}</h3>

                        <p>{{ $t('ai_worker_keys.description') }}</p>

                        <div v-for="aiWorkerKey in aiWorkerKeys" :key="aiWorkerKey.id" class="card mb-3">
                            <div class="card-body">
                                <h4 class="card-title mt-0">
                                    {{ aiWorkerKey.name }}
                                    <span v-if="!aiWorkerKey.enabled" class="badge text-bg-danger">{{ $t('ai_worker_keys.revoked') }}</span>
                                </h4>

                                <input
                                    v-if="aiWorkerKey.enabled"
                                    type="text"
                                    class="form-control font-monospace mb-2"
                                    :value="aiWorkerKey.key"
                                    readonly
                                    @focus="($event.target as HTMLInputElement).select()"
                                >

                                <p class="text-secondary small mb-0">
                                    {{ $t('ai_worker_keys.last_seen') }}
                                    {{ aiWorkerKey.lastSeenAt ? new Date(aiWorkerKey.lastSeenAt).toLocaleString() : '-' }}
                                </p>
                            </div>
                        </div>

                        <template v-if="enabledAiWorkerKeys.length > 0">
                            <h4>{{ $t('ai_worker_keys.run_worker') }}</h4>

                            <div class="row g-2 mb-2">
                                <div class="col-sm-6">
                                    <label for="ai-worker-key" class="form-label">{{ $t('ai_worker_keys.key') }}</label>
                                    <select id="ai-worker-key" v-model="selectedAiWorkerKey" class="form-select">
                                        <option v-for="aiWorkerKey in enabledAiWorkerKeys" :key="aiWorkerKey.id" :value="aiWorkerKey">{{ aiWorkerKey.name }}</option>
                                    </select>
                                </div>
                                <div class="col-sm-6">
                                    <label for="ai-worker-engine" class="form-label">{{ $t('ai_worker_keys.engine') }}</label>
                                    <select id="ai-worker-engine" v-model="selectedAiWorkerEngine" class="form-select">
                                        <option v-for="engine in aiWorkerEngines" :key="engine" :value="engine">{{ engine }}</option>
                                    </select>
                                </div>
                            </div>

                            <pre class="bg-body-tertiary p-2 mb-2 text-wrap"><code>{{ aiWorkerCommand }}</code></pre>

                            <button type="button" class="btn btn-sm btn-primary" @click="copyAiWorkerCommand">{{ $t('ai_worker_keys.copy_command') }}</button>
                            <span v-if="aiWorkerCommandCopied" class="text-success ms-2"><IconCheck /> {{ $t('copied!') }}</span>

                            <p class="text-secondary small mt-2 mb-0">
                                <router-link :to="{ name: 'spawn-worker' }">{{ $t('ai_worker_keys.manage_worker') }}</router-link>
                            </p>
                        </template>
                    </section>
                </div>

                <!-- Connected applications (OAuth) -->
                <div v-show="'connected_applications' === currentPanel">
                    <section id="connected-applications">
                        <h3>{{ $t('player_settings.panel.connected_applications') }}</h3>

                        <p>{{ $t('oauth.connected_applications_description') }}</p>

                        <div v-for="application in connectedApplications" :key="application.clientId" class="card mb-3">
                            <div class="card-body d-flex gap-3 align-items-start">
                                <img :src="application.logoUri" :alt="application.name" class="oauth-logo rounded">

                                <div class="flex-grow-1">
                                    <h4 class="card-title mt-0 mb-1">{{ application.name }}</h4>
                                    <p class="text-secondary small mb-1">
                                        {{ $t('oauth.by_author', { author: application.author }) }}
                                        <template v-if="application.websiteUri">
                                            ·
                                            <a :href="application.websiteUri" target="_blank" rel="noopener noreferrer nofollow">{{ application.websiteUri }}</a>
                                        </template>
                                    </p>
                                    <p class="small mb-1">
                                        <span v-for="scope in withoutImpliedScopes(application.scopes).filter(s => s !== 'openid')" :key="scope" class="badge text-bg-secondary me-1">{{ $t(`oauth.scope.${oauthScopeI18nKey(scope)}.title`, { context: playerGender(loggedInPlayer) }) }}</span>
                                    </p>
                                    <p class="text-secondary small mb-0">{{ $t('oauth.authorized_at', { date: application.authorizedAt.toLocaleDateString(autoLocale()) }) }}</p>
                                </div>

                                <button type="button" class="btn btn-sm btn-outline-danger" @click="revokeConnectedApplication(application)">{{ $t('oauth.revoke') }}</button>
                            </div>
                        </div>
                    </section>
                </div>

                <!-- Technical info -->
                <div v-show="'technical_info' === currentPanel">
                    <section id="technical-info">
                        <h3>{{ $t('player_settings.panel.technical_info') }}</h3>

                        <p>{{ $t('technical_info.description') }}</p>

                        <dl class="technical-info">
                            <dt>{{ $t('technical_info.public_id') }}</dt>
                            <dd>
                                <code>{{ loggedInPlayer?.publicId ?? '…' }}</code>
                                <small class="d-block text-body-secondary">{{ $t('technical_info.public_id_help') }}</small>
                            </dd>

                            <dt>{{ $t('technical_info.ping') }}</dt>
                            <dd>
                                {{ null === pingTime ? '…' : `${pingTime} ms` }}
                                <small class="d-block text-body-secondary">{{ $t('technical_info.ping_help') }}</small>
                            </dd>

                            <dt>{{ $t('technical_info.time_shift') }}</dt>
                            <dd>
                                {{ medianShift }} ms
                                <small class="d-block text-body-secondary">{{ $t('technical_info.time_shift_help') }}</small>
                            </dd>

                            <dt>{{ $t('technical_info.connection') }}</dt>
                            <dd>
                                <span v-if="socketConnected" class="text-success">{{ $t('technical_info.connected') }}</span>
                                <span v-else class="text-danger">{{ $t('technical_info.disconnected') }}</span>
                                <template v-if="socketConnected && socketTransport"> ({{ socketTransport }})</template>
                                <small class="d-block text-body-secondary">{{ $t('technical_info.connection_help') }}</small>
                            </dd>

                            <dt>{{ $t('technical_info.time_zone') }}</dt>
                            <dd>
                                {{ timeZone }}
                                <small class="d-block text-body-secondary">{{ $t('technical_info.time_zone_help') }}</small>
                            </dd>

                            <dt>{{ $t('technical_info.language') }}</dt>
                            <dd>
                                {{ i18n.language }}<template v-if="browserLanguage"> / {{ browserLanguage }}</template>
                                <small class="d-block text-body-secondary">{{ $t('technical_info.language_help') }}</small>
                            </dd>
                        </dl>
                    </section>
                </div>

            </div>
        </div>
    </div>
</template>

<style lang="stylus" scoped>
.donor-heart
    color #e0457b

h3
    margin 0 0 0.5em 0

h4
    margin 1em 0 0.5em 0
    font-size 1.1rem

.oauth-logo
    width 48px
    height 48px
    object-fit contain

.board-container
    width 400px
    max-width 100%
    height 300px

@css {
    :target, .pseudo-target {
        background-color: rgba(var(--bs-warning-rgb), 0.08);
    }
}

section
    padding 1em

    &:last-child
        margin-bottom 3em

.technical-info dd
    margin-bottom 1em

.move-settings-help
    font-size 0.9em
    margin-top 2.5em
</style>
