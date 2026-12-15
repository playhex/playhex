import { RouteLocationNormalizedLoadedGeneric, RouteRecordRaw, createRouter, createWebHistory } from 'vue-router';
import { notifyActivity } from '../services/playerActivity.js';
import { OnlinePlayerPage } from '../../shared/app/OnlinePlayerPage.js';
import { apiGetShortLinkTarget } from '../apiClient.js';
import { isValidShortLinkTarget, SHORT_LINK_PATH_PREFIX } from '../../shared/app/short-links/shortLinks.js';

const routes: RouteRecordRaw[] = [
    {
        name: 'home',
        path: '/',
        component: () => import('./pages/PageLobby.vue'),
    },
    {
        path: '/',
        component: () => import('./ReloadOnRouteChange.vue'),
        children: [
            {
                name: 'online-game',
                path: '/games/:gameId',
                component: () => import('./pages/PagePlayRemote.vue'),
                meta: {
                    displayFooter: false,
                },
            },
            {
                name: 'external-game',
                path: '/external-games/:externalGameId',
                component: () => import('./pages/PageExternalGame.vue'),
                meta: {
                    displayFooter: false,
                },
            },
            {
                name: 'player-retrospectives',
                path: '/@:slug([^/]{1,32})/retro',
                component: () => import('./retrospective/pages/PagePlayerRetrospectives.vue'),
            },
            {
                name: 'player-retrospective',
                path: '/@:slug([^/]{1,32})/retro/:year(\\d{4})/:shareCode([A-Za-z0-9]{5})',
                component: () => import('./retrospective/pages/PagePlayerRetrospective.vue'),
            },
            {
                name: 'player',
                path: '/@:slug(.{1,32})', // Regex to avoid matching players public ids
                component: () => import('./pages/player/PagePlayer.vue'),
            },
        ],
    },
    {
        path: '/tournaments',
        component: () => import('./ReloadOnRouteChange.vue'), // When clicking on tournament icon in header, trigger tournament reload if we are on another tournament page
        children: [
            {
                name: 'tournaments',
                path: '',
                component: () => import('./tournaments/pages/PageTournaments.vue'),
            },
            {
                name: 'tournaments-create',
                path: 'create',
                component: () => import('./tournaments/pages/PageCreateTournament.vue'),
            },
            {
                name: 'tournament',
                path: ':slug',
                component: () => import('./tournaments/pages/PageTournament.vue'),
            },
            {
                name: 'tournament-manage',
                path: ':slug/edit',
                component: () => import('./tournaments/pages/PageManageTournament.vue'),
            },
        ],
    },
    {
        path: '/king-of-the-hill',
        component: () => import('./ReloadOnRouteChange.vue'),
        children: [
            {
                path: '',
                redirect: { name: 'ladder', params: { slug: 'main' } },
            },
            {
                name: 'ladder',
                path: ':slug',
                component: () => import('./ladder/pages/PageLadder.vue'),
            },
            {
                name: 'ladder-rules',
                path: ':slug/rules',
                component: () => import('./ladder/pages/PageLadderRules.vue'),
            },
        ],
    },
    {
        path: '/tournament-series',
        component: () => import('./ReloadOnRouteChange.vue'),
        children: [
            {
                name: 'tournament-series',
                path: '',
                component: () => import('./tournaments/pages/PageTournamentSeriesList.vue'),
            },
            {
                name: 'tournament-series-create',
                path: 'create',
                component: () => import('./tournaments/pages/PageCreateTournamentSeries.vue'),
            },
            {
                name: 'tournament-series-show',
                path: ':slug',
                component: () => import('./tournaments/pages/PageTournamentSeries.vue'),
            },
            {
                name: 'tournament-series-edit',
                path: ':slug/edit',
                component: () => import('./tournaments/pages/PageEditTournamentSeries.vue'),
            },
        ],
    },
    {
        name: 'hexplorer-live',
        path: '/hexplorer/live/:publicId',
        component: () => import('./hexplorer/pages/PageHexplorerLive.vue'),
        props: true,
        meta: {
            displayFooter: false,
        },
    },
    {
        name: 'hexplorer',
        path: '/hexplorer/:publicId?',
        component: () => import('./hexplorer/pages/PageHexplorer.vue'),
        meta: {
            displayFooter: false,
        },
    },
    {
        path: '/puzzles',
        component: () => import('./ReloadOnRouteChange.vue'), // When going to next puzzle, reload puzzle page
        children: [
            {
                name: 'puzzles',
                path: '',
                component: () => import('./puzzles/pages/PagePuzzles.vue'),
            },
            {
                name: 'puzzles-mine',
                path: 'my-puzzles',
                component: () => import('./puzzles/pages/PageMyPuzzles.vue'),
            },
            {
                name: 'puzzle-create',
                path: 'new',
                component: () => import('./puzzles/pages/PagePuzzleEditor.vue'),
                meta: {
                    displayFooter: false,
                },
            },
            {
                // No collections index page, they are listed on puzzles page
                path: 'collections',
                redirect: { name: 'puzzles' },
            },
            {
                name: 'puzzle-collection-create',
                path: 'collections/new',
                component: () => import('./puzzles/pages/PagePuzzleCollectionEditor.vue'),
            },
            {
                name: 'puzzle-collection-edit',
                path: 'collections/:publicId/edit',
                component: () => import('./puzzles/pages/PagePuzzleCollectionEditor.vue'),
            },
            {
                name: 'puzzle-collection',
                path: 'collections/:publicId',
                component: () => import('./puzzles/pages/PagePuzzleCollection.vue'),
            },
            {
                name: 'puzzle-edit',
                path: ':publicId/edit',
                component: () => import('./puzzles/pages/PagePuzzleEditor.vue'),
                meta: {
                    displayFooter: false,
                },
            },
            {
                name: 'puzzle',
                path: ':publicId',
                component: () => import('./puzzles/pages/PagePuzzle.vue'),
                meta: {
                    displayFooter: false,
                },
            },
        ],
    },
    {
        name: 'videos',
        path: '/videos',
        component: () => import('./videos/pages/PageVideos.vue'),
    },
    {
        name: 'hex-experiments',
        path: '/hex-experiments',
        component: () => import('./pages/PageHexExperiments.vue'),
    },
    {
        name: 'video-submit',
        path: '/videos/submit',
        component: () => import('./videos/pages/PageVideoSubmit.vue'),
    },
    {
        name: 'katahex',
        path: '/katahex',
        component: () => import('./pages/PageKatahex.vue'),
    },
    {
        name: 'online-players',
        path: '/online-players',
        component: () => import('./pages/PageOnlinePlayers.vue'),
    },
    {
        name: 'games-archive',
        path: '/games-archive',
        component: () => import('./pages/PageGamesArchive.vue'),
    },
    {
        name: 'external-games-archive',
        path: '/external-games-archive',
        component: () => import('./pages/PageExternalGamesArchive.vue'),
    },
    {
        name: 'swap-maps',
        path: '/swap-maps',
        component: () => import('./pages/PageSwapMaps.vue'),
    },
    {
        name: 'statistics',
        path: '/statistics',
        component: () => import('./pages/PageStatistics.vue'),
    },
    {
        name: 'playing-games',
        path: '/playing-games/:mode(live|correspondence|bot)?',
        component: () => import('./pages/PagePlayingGames.vue'),
    },
    {
        name: 'login',
        path: '/login',
        component: () => import('./pages/player/PageLogin.vue'),
    },
    {
        name: 'signup',
        path: '/signup',
        component: () => import('./pages/player/PageSignup.vue'),
    },
    {
        name: 'settings',
        path: '/settings',
        component: () => import('./pages/player/PageSettings.vue'),
    },
    {
        // Player authorizes a third-party application, see src/server/oauth/
        name: 'oauth-interaction',
        path: '/oauth/interaction/:uid',
        component: () => import('./pages/oauth/PageOAuthInteraction.vue'),
    },
    {
        path: '/',
        component: () => import('./pages/content/LayoutContent.vue'),
        children: [
            {
                name: 'license',
                path: 'about/license',
                component: () => import('./pages/content/PageLicense.vue'),
            },
            {
                name: 'links',
                path: 'resources/hex-links',
                component: () => import('./pages/content/PageHexLinks.vue'),
            },
            {
                name: 'rating-simulator',
                path: 'rating-simulator',
                component: () => import('./pages/content/PageRatingSimulator.vue'),
            },
            {
                name: 'contribute',
                path: 'contribute',
                component: () => import('./pages/content/PageContribute.vue'),
            },
            {
                name: 'contributors',
                path: 'contributors',
                component: () => import('./pages/content/PageContributors.vue'),
            },
            {
                name: 'spawn-worker',
                path: 'spawn-worker',
                component: () => import('./pages/content/PageSpawnWorker.vue'),
            },
            {
                name: 'analysis-details',
                path: 'hex-game-analysis',
                component: () => import('./pages/content/PageAnalysisDetails.vue'),
            },
            {
                name: 'export-games-data',
                path: 'export-games-data',
                component: () => import('./pages/content/PageExportGamesData.vue'),
            },
            {
                name: 'privacy',
                path: 'privacy',
                component: () => import('./pages/content/PagePrivacyPolicy.vue'),
            },
            {
                name: 'changelog',
                path: 'changelog',
                component: () => import('./pages/content/PageChangelog.vue'),
                meta: {
                    noContentContainer: true,
                },
            },
        ],
    },
    {
        path: '/guide',
        component: () => import('./pages/guide/LayoutGuide.vue'),
        children: [
            {
                name: 'guide',
                path: '',
                component: () => import('./pages/guide/PageIndex.vue'),
            },
            {
                name: 'guide-ai-analysis',
                path: 'ai-analysis',
                component: () => import('./pages/guide/PageAIAnalysis.vue'),
            },
            {
                name: 'guide-conditional-moves',
                path: 'conditional-moves',
                component: () => import('./pages/guide/PageConditionalMoves.vue'),
            },
            {
                name: 'guide-edit-distance-protocol',
                path: 'edit-distance-protocol',
                component: () => import('./pages/guide/PageEditDistanceProtocol.vue'),
            },
            {
                name: 'guide-moderation',
                path: 'moderation',
                component: () => import('./pages/guide/PageModeration.vue'),
            },
            {
                name: 'guide-engine-use',
                path: 'engine-use',
                component: () => import('./pages/guide/PageEngineUse.vue'),
            },
        ],
    },
    {
        path: '/tutorial',
        component: () => import('./pages/tutorial/LayoutTutorial.vue'),
        children: [
            {
                // Redirects to the step to continue
                name: 'tutorial',
                path: '',
                component: () => import('./pages/tutorial/PageTutorialIndex.vue'),
            },
            {
                name: 'tutorial-rules',
                path: 'rules',
                component: () => import('./pages/tutorial/steps/StepRules.vue'),
            },
            {
                name: 'tutorial-swap',
                path: 'swap',
                component: () => import('./pages/tutorial/steps/StepSwap.vue'),
            },
            ...([1, 4, 7, 10] as const).map(level => ({
                name: `tutorial-davies-${level}`,
                path: `davies-${level}`,
                component: () => import('./pages/tutorial/steps/StepBot.vue'),
                props: { level },
            })),
            {
                name: 'tutorial-bridge',
                path: 'bridge',
                component: () => import('./pages/tutorial/steps/StepBridge.vue'),
            },
            {
                name: 'tutorial-block',
                path: 'block',
                component: () => import('./pages/tutorial/steps/StepBlock.vue'),
            },
            {
                name: 'tutorial-ziggurat',
                path: 'ziggurat',
                component: () => import('./pages/tutorial/steps/StepZiggurat.vue'),
            },
            {
                name: 'tutorial-next',
                path: 'next',
                component: () => import('./pages/tutorial/steps/StepNext.vue'),
            },
        ],
    },
    {
        name: 'offline-lobby',
        path: '/offline-lobby',
        component: () => import('./offline-lobby/pages/PageOfflineLobby.vue'),
    },
    {
        name: 'play-local-1v1',
        path: '/play-local',
        component: () => import('./offline-lobby/pages/PagePlayLocal1v1.vue'),
        meta: {
            displayFooter: false,
        },
    },
    {
        name: 'local-game-review',
        path: '/play-local/review/:mode/:index',
        component: () => import('./offline-lobby/pages/PageLocalGameReview.vue'),
        meta: {
            displayFooter: false,
        },
    },
    {
        name: 'play-vs-offline-ai',
        path: '/play-vs-ai',
        component: () => import('./offline-lobby/pages/PagePlayOffline.vue'),
        meta: {
            displayFooter: false,
        },
    },
    {
        name: 'cijm',
        path: '/tournoi-hex-paris-2025',
        component: () => import('./pages/content/PageCijm.vue'),
    },
    {
        name: 'cijm2026',
        path: '/tournoi-hex-paris-2026',
        component: () => import('./pages/content/PageCijm2026.vue'),
    },
    {
        name: 'rescue',
        path: '/rescue',
        component: () => import('./pages/PageRescue.vue'),
    },
    {
        name: 'short-link',
        path: `${SHORT_LINK_PATH_PREFIX}:slug`,
        component: () => import('./pages/PageNotFound.vue'),
        beforeEnter: async to => {
            const target = await apiGetShortLinkTarget(String(to.params.slug));

            // Stays on this route, displaying not found, if link does not exist
            if (target === null || !isValidShortLinkTarget(target)) {
                return true;
            }

            return target;
        },
    },
    {
        name: 'test',
        path: '/test',
        component: () => import('./pages/PageTest.vue'),
    },
    {
        name: 'not-found',
        path: '/:pathMatch(.*)',
        component: () => import('./pages/PageNotFound.vue'),
    },
];

const querySelectorSilent = (selector: string) => {
    try {
        return document.querySelector(selector);
    } catch (e) {
        // Ignore error when hash is "invalid", because of e.g a dot, example:
        // Document.querySelector: '#match-1.6' is not a valid selector
        return;
    }
};

const router = createRouter({
    history: createWebHistory(),
    routes,
    scrollBehavior: async (to, from, savedPosition) => {
        // In case of browser go back, scroll to last position
        if (savedPosition) {
            return {
                ...savedPosition,
                behavior: 'instant',
            };
        }

        // Scroll to element targeted by hash in url
        // ex: "/url#settings" will scroll to element with id = "settings"
        // Check element exists before to prevent a warning
        if (to.hash && querySelectorSilent(to.hash)) {
            await new Promise(r => setTimeout(r, 100));

            return {
                el: to.hash,
            };
        }

        // Else, always scroll to top when changing page
        return {
            top: 0,
            behavior: 'instant',
        };
    },
});

// Update player current page if needed (for now, just tells which game page we are watching)
router.afterEach((to, from, failure) => {
    if (failure) {
        return;
    }

    notifyActivity(getPlayerCurrentPage(to));
});

const getPlayerCurrentPage = (route: RouteLocationNormalizedLoadedGeneric): OnlinePlayerPage => {
    if (route.name === 'online-game') {
        const { gameId } = route.params;

        if (typeof gameId === 'string') {
            return { page: 'game', gameId };
        }
    }

    return null;
};

export default router;
