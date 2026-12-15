import { defineStore, storeToRefs } from 'pinia';
import Game from '../../shared/app/models/Game.js';
import { AnimatorFacade, GameView, PlayingGameFacade, SimulatePlayingGameFacade } from '@playhex/pixi-board';
import { ConditionalMovesFacade } from '@playhex/pixi-board/conditional-moves';
import { ConditionalMovesEditor, type ConditionalMovesState, createConditionalMovesState } from '@playhex/conditional-moves';
import { addMove, cancelGame, canExplore, canPlayerUndo, cloneGame, endGame, getPlayer, getPlayerIndex, getPlayers, handleTimeControlUpdate, hasPlayer, isBotGame, isChallengeTargetOf, isPlayerTurn, shouldShowConditionalMoves, toEngineGameData, updateGame } from '../../shared/app/gameUtils.js';
import useAuthStore from './authStore.js';
import useSocketStore from './socketStore.js';
import { computed, onBeforeUnmount, ref, shallowRef, watch, watchEffect } from 'vue';
import EngineGame from '../../shared/game-engine/EngineGame.js';
import usePlayerSettingsStore from './playerSettingsStore.js';
import Rooms from '../../shared/app/Rooms.js';
import { useRouter } from 'vue-router';
import Player from '../../shared/app/models/Player.js';
import { MoveSettings } from '../../shared/app/models/PlayerSettings.js';
import { timeControlToCadencyName } from '../../shared/app/timeControlUtils.js';
import { apiGetConditionalMoves, apiPatchConditionalMoves, apiPostAnswerCancel, apiPostAnswerUndo, apiPostAskCancel, apiPostAskUndo, apiPostCancel, apiPostResign, apiGetGameChatSeen, apiPutGameChatSeen } from '../apiClient.js';
import { HexMove, isSpecialHexMove, Move } from '@playhex/move-notation';
import { useChatInputStore } from './chatInputStore.js';
import usePlayerLocalSettingsStore from './playerLocalSettingsStore.js';
import { playAudio } from '../../shared/app/audioPlayer.js';
import Premove from '../../shared/app/models/Premove.js';
import { canPassAgain } from '../../shared/app/passUtils.js';
import { checkHandicapMove, getHandicapStatus, getPresetDemerHandicap, HandicapStatus, isForcedHandicapPass, isGameInCancelWindow } from '../../shared/app/handicap.js';
import { isEditDistanceProtocolActive, type EditDistanceColor, type EditDistanceProtocolState } from '../../shared/app/editDistanceProtocol.js';
import { PlayerSettingsFacade } from '../services/board-view-facades/PlayerSettingsFacade.js';
import { bindEngineGameMoves } from '../services/board-view-facades/bindEngineGameMoves.js';
import { RichChat } from '../../shared/app/rich-chat.js';
import type { ChatMessageVisibility } from '../../shared/app/chatMessageVisibility.js';
import { hasChatMessage, insertChatMessage } from '../../shared/app/chatUtils.js';
import type { WebsocketActionError } from '../../shared/app/Types.js';
import ChatMessage from '../../shared/app/models/ChatMessage.js';
import { GameTimeData } from '../../shared/time-control/TimeControl.js';
import useServerDateStore from './serverDateStore.js';
import { notifier } from '../services/notifications/notifier.js';
import { timeValueToMilliseconds } from '../../shared/time-control/TimeValue.js';
import { defineOverlay } from '@overlastic/vue';
import GameFinishedOverlay from '../vue/components/overlay/GameFinishedOverlay.vue';
import type ExternalGame from '../../shared/app/models/ExternalGame.js';
import { externalGameToGame } from '../../shared/app/externalGameUtils.js';
import useGameChatSubscriptionsStore from './gameChatSubscriptionsStore.js';
import { useChatSeen } from '../vue/composables/useChatSeen.js';

/**
 * Current remote game I am focused on.
 *
 * Store is shared between many parts of the UI that interact with conditional moves:
 * - game sidebar
 * - bottom game menu
 *
 * When switching to another game, game is unloaded and new game is loaded.
 * Reloading a game is best way to keep it synchronised and not miss updates.
 */
const useCurrentGameStore = defineStore('currentGameStore', () => {

    const { loggedInPlayer } = storeToRefs(useAuthStore());
    const { playerSettings } = storeToRefs(usePlayerSettingsStore());
    const { localSettings } = storeToRefs(usePlayerLocalSettingsStore());
    const router = useRouter();
    const socketStore = useSocketStore();
    const { socket } = socketStore;

    const currentGamePublicId = ref<null | string>(null);

    /**
     * Whether current game is an external game (played outside PlayHex), not a PlayHex game.
     */
    const isExternalGame = ref(false);

    const game = ref<null | Game>(null);
    const spectators = ref<Player[]>([]);

    const engineGame = shallowRef<null | EngineGame>(null);
    const gameView = shallowRef<GameView | null>(null);
    const playingGameFacade = shallowRef<null | PlayingGameFacade>(null);
    const playerSettingsFacade = shallowRef<null | PlayerSettingsFacade>(null);
    const simulatePlayingGameFacade = shallowRef<null | SimulatePlayingGameFacade>(null);
    let animatorFacade: null | AnimatorFacade = null;

    /**
     * Whether we are in simulation or conditional moves mode.
     */
    const gameUIMode = computed<'play' | 'simulation' | 'conditional_moves'>(() => {
        if (simulatePlayingGameFacade.value) {
            return 'simulation';
        }

        if (conditionalMovesFacade.value) {
            return 'conditional_moves';
        }

        return 'play';
    });

    const disableCurrentUIMode = () => {
        disableSimulationMode();
        stopConditionalMoves();
    };

    /**
     * Whether there is a move in buffer (when move confirmation is enabled).
     * We should call this callback to send the move when we click "Confirm move".
     */
    const confirmMove = ref<null | (() => Promise<void>)>(null);

    const removeConfirmMove = () => {
        playingGameFacade.value?.removePreviewedMove();
        confirmMove.value = null;
    };

    /**
     * Load a game, listen updates.
     * Should be called sychronously inside a component so watcher is automatically stopped
     * when component in unmount.
     */
    const useGame = (gamePublicId: string) => {
        currentGamePublicId.value = gamePublicId;

        const unlisten = listenSocketMessages(gamePublicId, gameInitialData => {
            game.value = cloneGame(gameInitialData);
            engineGame.value = EngineGame.fromData(toEngineGameData(game.value));
            gameView.value = new GameView(game.value.boardsize);
            playerSettingsFacade.value = new PlayerSettingsFacade(gameView.value);
            playingGameFacade.value = new PlayingGameFacade(
                gameView.value,
                engineGame.value.getAllowSwap(),
                engineGame.value.getMovesHistory().map(moveTimestamped => moveTimestamped.move),
            );

            listenHexClick();
            listenHexSecondaryClick();
            listenModel(playingGameFacade.value, engineGame.value);

            initWinOverlay(engineGame.value, gameView.value, game.value);
        });

        watchEffect(() => {
            if (socketStore.connected) {
                void socketStore.joinRoom(Rooms.game(gamePublicId));
            }
        });

        onBeforeUnmount(() => {
            disposeWinOverlay?.();
            disableCurrentUIMode();
            socketStore.leaveRoom(Rooms.game(gamePublicId));
            unlisten();

            unloadConditionalMoves();
            removeConfirmMove();
            simulatePlayingGameFacade.value?.destroy();
            simulatePlayingGameFacade.value = null;
            playerSettingsFacade.value?.destroy();
            playerSettingsFacade.value = null;
            playingGameFacade.value?.destroy();
            playingGameFacade.value = null;
            gameView.value?.destroy();
            gameView.value = null;
            engineGame.value = null;
            game.value = null;
            currentGamePublicId.value = null;
            spectators.value = [];
        });
    };

    /**
     * Load an external game (played outside PlayHex), read only:
     * no socket game room, players are only names.
     * Allows replaying, simulating, analyzing it like a PlayHex ended game.
     * Should be called sychronously inside a component, like useGame().
     */
    const useExternalGame = (externalGame: ExternalGame) => {
        currentGamePublicId.value = externalGame.publicId;
        isExternalGame.value = true;

        const loadedGame = externalGameToGame(externalGame);

        game.value = loadedGame;
        engineGame.value = EngineGame.fromData(toEngineGameData(loadedGame));
        gameView.value = new GameView(loadedGame.boardsize);
        playerSettingsFacade.value = new PlayerSettingsFacade(gameView.value);
        playingGameFacade.value = new PlayingGameFacade(
            gameView.value,
            engineGame.value.getAllowSwap(),
            engineGame.value.getMovesHistory().map(moveTimestamped => moveTimestamped.move),
        );

        listenHexClick();
        listenModel(playingGameFacade.value, engineGame.value);

        onBeforeUnmount(() => {
            disableCurrentUIMode();
            removeConfirmMove();
            simulatePlayingGameFacade.value?.destroy();
            simulatePlayingGameFacade.value = null;
            playerSettingsFacade.value?.destroy();
            playerSettingsFacade.value = null;
            playingGameFacade.value?.destroy();
            playingGameFacade.value = null;
            gameView.value?.destroy();
            gameView.value = null;
            engineGame.value = null;
            game.value = null;
            currentGamePublicId.value = null;
            isExternalGame.value = false;
        });
    };

    const listenSocketMessages = (gamePublicId: string, onFirstUpdate: (gameInitialData: Game) => void) => {
        const unlisteners: (() => void)[] = [];

        const on: typeof socket.on = (name: Parameters<typeof socket.on>[0], listener: Parameters<typeof socket.on>[1]) => {
            unlisteners.push(() => socket.off(name, listener));

            return socket.on(name, listener);
        };

        on('gameUpdate', (publicId, gameData, myHiddenChatMessages = []) => {
            // ignore if not my game, or already initialized
            if (publicId !== gamePublicId || game.value !== null) {
                return;
            }

            // I received update but game seems not to exists.
            if (gameData === null) {
                void router.push({ name: 'home' });
                return;
            }

            for (const chatMessage of myHiddenChatMessages) {
                insertChatMessage(gameData.chatMessages, chatMessage);
            }

            onFirstUpdate(gameData);
        });

        on('gameStarted', (gameData) => {
            if (gamePublicId !== gameData.publicId || !game.value) {
                return;
            }

            updateGame(game.value, gameData);
        });

        on('openingProtocol', (publicId, protocol, playerPublicIds) => {
            if (publicId !== gamePublicId || !game.value) {
                return;
            }

            applyOpeningProtocol(protocol, playerPublicIds);
        });

        on('moved', (gameId, timestampedMove, moveIndex, byPlayerIndex) => {
            if (gameId !== gamePublicId || !game.value) {
                return;
            }

            addMove(game.value, timestampedMove, moveIndex, byPlayerIndex);

            // Do nothing if game not loaded
            if (!engineGame.value) {
                return;
            }

            // Ignore server move because already played locally
            if (moveIndex <= engineGame.value.getLastMoveIndex()) {
                return;
            }

            engineGame.value.move(timestampedMove.move, byPlayerIndex, timestampedMove.playedAt);

            if (!isForcedHandicapPass(getPresetDemerHandicap(game.value), game.value.moves, moveIndex)) {
                playSoundForMove(timestampedMove.move);
            }

            if (!isSpecialHexMove(timestampedMove.move)) {
                conditionalMovesEditor.value?.realMovePlayed(timestampedMove.move, byPlayerIndex);
            }
        });

        on('timeControlUpdate', (gameId, gameTimeData) => {
            if (gameId !== gamePublicId || !game.value) {
                return;
            }

            handleTimeControlUpdate(game.value, gameTimeData);

            notifyWhenLowTime(gameTimeData);
        });

        on('askUndo', (gameId, byPlayerIndex) => {
            if (gameId !== gamePublicId || !game.value) {
                return;
            }

            game.value.undoRequest = byPlayerIndex;

            const player = getPlayer(game.value, byPlayerIndex);

            if (!player) {
                throw new Error('No player at position ' + byPlayerIndex + ', cannot emit notification');
            }

            notifier.emit('takebackRequested', game.value, player);
        });

        on('answerUndo', (gameId, accept) => {
            if (gameId !== gamePublicId || !game.value) {
                return;
            }

            if (accept && engineGame.value) {
                if (game.value.undoRequest === null) {
                    throw new Error('undo answered but no undo request');
                }

                engineGame.value.playerUndo(game.value.undoRequest as 0 | 1);
            }

            const { undoRequest } = game.value;

            game.value.undoRequest = null;

            if (engineGame.value) {
                game.value.currentPlayerIndex = engineGame.value.getCurrentPlayerIndex();
                game.value.moves = engineGame.value.getMovesHistory().map(move => move.move);
                game.value.moveTimestamps = engineGame.value.getMovesHistory().map(move => move.playedAt);
            }

            if (undoRequest === null) {
                throw new Error('There was no undo request, cannot emit notification');
            }

            const takebackPlayer = getPlayer(game.value, undoRequest);

            if (!takebackPlayer) {
                throw new Error('No player at position ' + undoRequest + ', cannot emit notification');
            }

            notifier.emit('takebackAnswered', game.value, accept, takebackPlayer);
        });

        on('cancelUndo', (gameId) => {
            if (gameId !== gamePublicId || !game.value) {
                return;
            }

            game.value.undoRequest = null;
        });

        on('askCancel', (gameId, byPlayerIndex) => {
            if (gameId !== gamePublicId || !game.value) {
                return;
            }

            game.value.cancelRequest = byPlayerIndex;

            const player = getPlayer(game.value, byPlayerIndex);

            if (!player) {
                throw new Error('No player at position ' + byPlayerIndex + ', cannot emit notification');
            }

            notifier.emit('cancelRequested', game.value, player);
        });

        on('answerCancel', (gameId, accept) => {
            if (gameId !== gamePublicId || !game.value) {
                return;
            }

            const { cancelRequest } = game.value;

            game.value.cancelRequest = null;

            if (cancelRequest === null) {
                throw new Error('There was no cancel request, cannot emit notification');
            }

            const playerAsking = getPlayer(game.value, cancelRequest);

            if (!playerAsking) {
                throw new Error('No player at position ' + cancelRequest + ', cannot emit notification');
            }

            notifier.emit('cancelRequestAnswered', game.value, accept, playerAsking);
        });

        on('cancelRequestExpired', (gameId) => {
            if (gameId !== gamePublicId || !game.value) {
                return;
            }

            game.value.cancelRequest = null;
        });

        on('ended', (gameId, winner, outcome, { date }) => {
            if (gameId !== gamePublicId || !game.value) {
                return;
            }

            endGame(game.value, winner, outcome, date);

            // Do nothing if game not loaded
            if (engineGame.value === null) {
                return;
            }

            // If game is not already ended locally by server response anticipation
            if (engineGame.value.isEnded()) {
                return;
            }

            engineGame.value.declareWinner(winner, outcome, date);
        });

        on('gameCanceled', (gameId, { date }) => {
            if (gameId !== gamePublicId || !game.value) {
                return;
            }

            cancelGame(game.value, date);

            // Do nothing if game not loaded
            if (engineGame.value === null) {
                return;
            }

            // If game is not already ended locally by server response anticipation
            if (engineGame.value.isEnded()) {
                return;
            }

            engineGame.value.cancel(date);
        });

        on('rematchAvailable', (gameId, rematch) => {
            if (gameId !== gamePublicId || !game.value) {
                return;
            }

            game.value.rematch = rematch;

            notifier.emit('rematchOffer', game.value);
        });

        on('ratingsUpdated', (gameId, ratings) => {
            if (gameId !== gamePublicId || !game.value) {
                return;
            }

            // Add rating change of this game
            game.value.ratings = ratings;

            // Update player current rating to update view
            ratings.forEach(rating => {
                if (!game.value) {
                    return;
                }

                const player = game.value
                    .gameToPlayers
                    .find(gameToPlayer => gameToPlayer.player.publicId === rating.player.publicId)
                    ?.player
                ;

                if (!player) {
                    return;
                }

                player.currentRating = rating;
            });
        });

        on('chat', (gameId: string, chatMessage: ChatMessage) => {
            if (gameId !== gamePublicId || !game.value) {
                return;
            }

            // Already received, i.e my own revealed malkovich message
            if (hasChatMessage(game.value.chatMessages, chatMessage)) {
                return;
            }

            if (insertChatMessage(game.value.chatMessages, chatMessage) && chatMessage.moveNumber === null) {
                richChat.value?.postChatMessage(chatMessage);
            } else {
                // Older message, i.e revealed malkovich, or attached to an earlier move: rebuild rich chat to show it at its place
                richChat.value = new RichChat(game.value);
            }

            /*
             * myGamesStore already emits this event for games I play in,
             * so only emit it here for games I only watch,
             * otherwise sound and browser notification would be played twice.
             */
            if (loggedInPlayer.value === null || !hasPlayer(game.value, loggedInPlayer.value)) {
                notifier.emit('chatMessage', game.value, chatMessage);
            }
        });

        on('spectatorUpdate', (gameId: string, players: Player[]) => {
            if (gameId !== gamePublicId) {
                return;
            }

            spectators.value = players;
        });

        on('spectatorJoined', (gameId: string, player: Player) => {
            if (gameId !== gamePublicId) {
                return;
            }

            if (!spectators.value.some(s => s.publicId === player.publicId)) {
                spectators.value = [...spectators.value, player];
            }
        });

        on('spectatorLeft', (gameId: string, player: Player) => {
            if (gameId !== gamePublicId) {
                return;
            }

            spectators.value = spectators.value.filter(s => s.publicId !== player.publicId);
        });

        return () => {
            for (const unlisten of unlisteners) {
                unlisten();
            }
        };
    };

    const listenModel = (playingGameFacade: PlayingGameFacade, engineGame: EngineGame): void => {
        highlightSidesFromGame();

        bindEngineGameMoves(playingGameFacade, engineGame, highlightSidesFromGame);

        engineGame.on('ended', () => highlightSidesFromGame());
        engineGame.on('canceled', () => highlightSidesFromGame());
    };

    const listenHexClick = () => {
        if (gameView.value === null) {
            throw new Error('no game view');
        }

        gameView.value.on('hexClicked', async (move: HexMove) => {
            if (!game.value || !engineGame.value) {
                throw new Error('hex clicked but game is null');
            }

            if (isEditDistanceProtocolActive(game.value.openingProtocol)) {
                if (game.value.openingProtocol?.phase === 'position'
                    && game.value.openingProtocol.proposerPublicId === loggedInPlayer.value?.publicId
                    && !isSpecialHexMove(move)
                ) {
                    await placeEditDistanceStone(move);
                }

                return;
            }

            move = engineGame.value.moveOrSwapPieces(move);

            try {
                /*
                 * Simulation
                 */
                if (simulatePlayingGameFacade.value) {
                    if (!loggedInPlayer.value) {
                        return;
                    }

                    if (canExplore(game.value, loggedInPlayer.value)) {
                        simulatePlayingGameFacade.value.addSimulationMoveOrForward(move);
                    }

                    return;
                }

                // Watchers cannot do next actions
                if (localPlayerIndex.value === null) {
                    return;
                }

                // Next actions only available when game is playing
                if (game.value.state !== 'playing') {
                    return;
                }

                /*
                 * Conditional moves
                 */
                if (conditionalMovesFacade.value) {
                    if (isSpecialHexMove(move)) {
                        throw new Error('Conditional moves do not support swap or pass');
                    }

                    conditionalMovesFacade.value.clickCell(move);
                    return;
                }

                /*
                 * Premove
                 */
                if (MoveSettings.PREMOVE === moveSettings.value && !isMyTurn.value) {
                    if (engineGame.value.isEnded() || handicapStatus.value !== null) {
                        return;
                    }

                    // cancel premove when click on it
                    if (move === playingGameFacade.value?.getPreviewedMove()) {
                        await cancelPremove();
                        playingGameFacade.value?.removePreviewedMove();

                        return;
                    }

                    if (isSpecialHexMove(move)) {
                        throw new Error('Unexpected swap-pieces or pass move here');
                    }

                    if (engineGame.value.getBoard().isEmpty(move)) {
                        // set or replace premove
                        sendPremove(move).catch(reason => {
                            playingGameFacade.value?.removePreviewedMove();
                            throw reason;
                        });
                        playingGameFacade.value?.setPreviewedMove(move, localPlayerIndex.value);
                    } else if (playingGameFacade.value?.hasPreviewedMove()) {
                        // cancel premove when click on occupied cell
                        await cancelPremove();
                        playingGameFacade.value?.removePreviewedMove();
                    }

                    return;
                }

                engineGame.value.checkMove(move, localPlayerIndex.value);

                const engineMoves = engineGame.value.getMovesHistory().map(({ move }) => move);

                if (checkHandicapMove(getPresetDemerHandicap(game.value), engineMoves, move) !== true) {
                    return;
                }

                // Send move if move preview is not enabled
                if (!shouldDisplayConfirmMove.value) {
                    engineGame.value.move(move, localPlayerIndex.value);
                    await sendMove(move);
                    return;
                }

                // Cancel move preview if I click on it
                const previewedMove = playingGameFacade.value?.getPreviewedMove();

                if (previewedMove === move) {
                    removeConfirmMove();
                    return;
                }

                // Buffer move sending: will be sent later, when click on "Confirm move"
                confirmMove.value = async () => {
                    if (localPlayerIndex.value === null || !engineGame.value) {
                        throw new Error('game or localPlayerIndex is now null');
                    }

                    removeConfirmMove();
                    engineGame.value.move(move, localPlayerIndex.value);

                    await sendMove(move);
                };

                playingGameFacade.value?.setPreviewedMove(move, localPlayerIndex.value);
            } catch (e) {
                // noop
            }
        });
    };

    /**
     * Ctrl+hex click to paste coords in chat
     * (long press on mobile)
     */
    const listenHexSecondaryClick = () => {
        if (!gameView.value) {
            throw new Error('no game view');
        }

        gameView.value.on('hexClickedSecondary', move => {
            pasteCoordsInChat(move);
        });
    };

    const highlightSidesFromGame = (): void => {
        if (!engineGame.value || !gameView.value) {
            return;
        }

        if (engineGame.value.isCanceled()) {
            gameView.value.highlightSides(true, true);
            return;
        }

        if (engineGame.value.isEnded()) {
            gameView.value.highlightSideForPlayer(engineGame.value.getStrictWinner());
            return;
        }

        gameView.value.highlightSideForPlayer(engineGame.value.getCurrentPlayerIndex());
    };

    /**
     * Returns 0 if currently logged in player is red on this game, or 1 if blue.
     * Returns null if player is a watcher.
     */
    const localPlayerIndex = computed<null | 0 | 1>(() => {
        if (loggedInPlayer.value === null || !game.value) {
            return null;
        }

        const playerIndex = getPlayerIndex(game.value, loggedInPlayer.value);

        if (playerIndex === -1) {
            return null;
        }

        return playerIndex as 0 | 1;
    });

    const players = computed<Player[]>(() => {
        if (game.value === null) {
            return [];
        }

        return getPlayers(game.value);
    });

    /**
     * What must happen next for handicap to be in place.
     * Null if game has no handicap, or handicap is in place.
     */
    const handicapStatus = computed<null | HandicapStatus>(() => {
        if (game.value === null || game.value.state !== 'playing') {
            return null;
        }

        return getHandicapStatus(getPresetDemerHandicap(game.value), game.value.moves);
    });

    const isMyTurn = computed(() => {
        if (game.value === null) {
            return false;
        }

        if (isEditDistanceProtocolActive(game.value.openingProtocol)) {
            return false;
        }

        return isPlayerTurn(game.value, loggedInPlayer.value);
    });

    /**
     * Returns current MoveSettings for this player settings and this game time control cadency.
     * MoveSettings is whether we should submit move immediately or ask confirm.
     */
    const moveSettings = computed<null | MoveSettings>(() => {
        if (game.value === null || playerSettings.value === null) {
            return null;
        }

        return {
            blitz: playerSettings.value.moveSettingsBlitz,
            normal: playerSettings.value.moveSettingsNormal,
            correspondence: playerSettings.value.moveSettingsCorrespondence,
        }[timeControlToCadencyName(game.value)];
    });

    // Remove premove or move confirmation when changing player settings
    watch(moveSettings, async (_, oldSettings) => {
        if (oldSettings === MoveSettings.MUST_CONFIRM) {
            removeConfirmMove();
        }

        if (oldSettings === MoveSettings.PREMOVE) {
            if (playingGameFacade.value?.hasPreviewedMove()) {
                await cancelPremove();
                removeConfirmMove();
            }
        }
    });

    /**
     * Whether we should show the "Confirm move" button.
     * The button then should be disabled or enabled depending
     * on whether there is a pre-selected move to submit or not.
     */
    const shouldDisplayConfirmMove = computed<boolean>(() => {
        if (game.value === null) {
            return false;
        }

        // I am watcher
        if (localPlayerIndex.value === null) {
            return false;
        }

        // Game has ended. Still display button when game is not yet started to make sure it works
        if (game.value.state === 'ended') {
            return false;
        }

        return moveSettings.value === MoveSettings.MUST_CONFIRM;
    });

    /*
     * Play move
     */

    const playSoundForMove = (move: HexMove): void => {
        if (localSettings.value.muteAudio) return;
        playAudio(move === 'pass'
            ? '/sounds/lisp/Check.ogg'
            : '/sounds/lisp/Move.ogg',
        );
    };

    /**
     * Keep the local board on the setup stones when one is taken back.
     * New stones arrive through the normal "moved" event, which is sent first.
     */
    const applyOpeningProtocol = (protocol: null | EditDistanceProtocolState, playerPublicIds: null | [string, string]): void => {
        if (!game.value) {
            return;
        }

        game.value.openingProtocol = protocol;

        if (playerPublicIds) {
            const byId = new Map(game.value.gameToPlayers.map(row => [row.player.publicId, row]));

            game.value.gameToPlayers = playerPublicIds.map((publicId, order) => {
                const row = byId.get(publicId);

                if (!row) {
                    throw new Error('Missing player ' + publicId + ' when assigning colors');
                }

                row.order = order;

                return row;
            });
        }

        const engine = engineGame.value;

        if (!protocol || protocol.phase === 'done' || !engine) {
            return;
        }

        while (engine.getMovesHistory().length > protocol.setupMoves.length) {
            const history = engine.getMovesHistory().map(entry => entry.move);
            const stillMatches = protocol.setupMoves.every((setupMove, index) => history[index] === setupMove);

            if (!stillMatches) {
                break;
            }

            engine.undoMove();
        }

        game.value.moves = engine.getMovesHistory().map(entry => entry.move);
        game.value.moveTimestamps = engine.getMovesHistory().map(entry => entry.playedAt);
        game.value.currentPlayerIndex = engine.getCurrentPlayerIndex();
    };

    const sendProtocolAction = async (
        event: 'editDistanceChoose' | 'editDistanceChooseProposer' | 'editDistancePlace' | 'editDistanceUndo' | 'editDistanceLock' | 'editDistanceChooseColor',
        ...args: [number] | [boolean] | [HexMove] | [EditDistanceColor] | []
    ): Promise<true | string> => {
        if (!game.value) {
            throw new Error('no game');
        }

        const gameId = game.value.publicId;

        return await new Promise(resolve => {
            const answer = (result: true | string) => resolve(result);

            switch (event) {
                case 'editDistanceChoose':
                    socket.emit(event, gameId, args[0] as number, answer);
                    break;
                case 'editDistanceChooseProposer':
                    socket.emit(event, gameId, args[0] as boolean, answer);
                    break;
                case 'editDistancePlace':
                    socket.emit(event, gameId, args[0] as HexMove, answer);
                    break;
                case 'editDistanceUndo':
                case 'editDistanceLock':
                    socket.emit(event, gameId, answer);
                    break;
                case 'editDistanceChooseColor':
                    socket.emit(event, gameId, args[0] as EditDistanceColor, answer);
                    break;
            }
        });
    };

    const chooseEditDistance = (distance: number): Promise<true | string> => sendProtocolAction('editDistanceChoose', distance);

    const chooseEditDistanceProposer = (proposeMyself: boolean): Promise<true | string> => sendProtocolAction('editDistanceChooseProposer', proposeMyself);

    const placeEditDistanceStone = (move: HexMove): Promise<true | string> => sendProtocolAction('editDistancePlace', move);

    const undoEditDistanceStone = (): Promise<true | string> => sendProtocolAction('editDistanceUndo');

    const lockEditDistancePosition = (): Promise<true | string> => sendProtocolAction('editDistanceLock');

    const chooseEditDistanceColor = (color: EditDistanceColor): Promise<true | string> => sendProtocolAction('editDistanceChooseColor', color);

    const sendMove = async (move: HexMove): Promise<void> => {
        return await new Promise((resolve, reject) => {
            if (!game.value) {
                throw new Error('no game');
            }

            socket.emit('move', game.value.publicId, move, answer => {
                if (answer === true) {
                    resolve();
                    return;
                }

                reject(new Error(answer));
            });

            playSoundForMove(move);
        });
    };

    /*
     * Pass
     */

    const sendPass = async () => {
        if (localPlayerIndex.value === null || !engineGame.value) {
            return;
        }

        engineGame.value.move('pass', localPlayerIndex.value);
        await sendMove('pass');
    };

    const shouldShowPass = computed((): boolean => {
        if (!game.value) {
            return false;
        }

        return game.value.state === 'playing'
            && localPlayerIndex.value !== null
        ;
    });

    const shouldEnablePass = computed((): boolean => {
        if (!game.value || !engineGame.value) {
            return false;
        }

        return game.value.state === 'playing'
            && isMyTurn.value
            && handicapStatus.value === null
            && canPassAgain(engineGame.value)
        ;
    });

    /*
     * Resign
     */

    const canResign = computed((): boolean => {
        if (localPlayerIndex.value === null || !game.value) {
            return false;
        }

        return game.value.state === 'playing';
    });

    const sendResign = async (): Promise<string | true> => {
        if (!game.value) {
            throw new Error('no game');
        }

        return await apiPostResign(game.value.publicId);
    };

    /*
     * Premove
     */

    const sendPremove = async (move: HexMove): Promise<void> => {
        if (!engineGame.value) {
            throw new Error('Cannot premove next move, needs game to know which is next move index');
        }

        const premove = new Premove();

        premove.move = move;
        premove.moveIndex = engineGame.value.getLastMoveIndex() + 2;

        return await new Promise((resolve, reject) => {
            if (!game.value) {
                throw new Error('no game');
            }

            socket.emit('premove', game.value.publicId, premove, answer => {
                if (answer === true) {
                    resolve();
                    return;
                }

                reject(new Error(answer));
            });
        });
    };

    const cancelPremove = async (): Promise<void> => {
        return await new Promise((resolve, reject) => {
            if (!game.value) {
                throw new Error('no game');
            }

            socket.emit('cancelPremove', game.value.publicId, answer => {
                if (answer === true) {
                    resolve();
                    return;
                }

                reject(new Error(answer));
            });
        });
    };

    /*
     * Undo move
     */

    /**
     * Whether the "Takeback button" should be displayed in the menu,
     * disabled or not.
     */
    const shouldDisplayUndoMove = computed<boolean>(() => {
        if (game.value === null || playerSettings.value === null) {
            return false;
        }

        // I am watcher
        if (localPlayerIndex.value === null) {
            return false;
        }

        if (game.value.state !== 'playing') {
            return false;
        }

        // Show a disabled button if I sent an undo request,
        // but hide it if opponent sent an undo request.
        if (game.value.undoRequest === (1 - localPlayerIndex.value)) {
            return false;
        }

        return true;
    });

    /**
     * Prevents sending a second takeback request while the first one is still pending,
     * i.e on double click. Against a bot, takeback is accepted instantly,
     * so a double click would undo twice.
     */
    const askUndoPending = ref(false);

    /**
     * Whether we should enable the button because cannot undo now
     */
    const shouldEnableUndoMove = computed<boolean>(() => {
        if (!game.value || localPlayerIndex.value === null || !engineGame.value) {
            return false;
        }

        if (askUndoPending.value) {
            return false;
        }

        return game.value.undoRequest !== localPlayerIndex.value
            && canPlayerUndo(game.value, localPlayerIndex.value)
        ;
    });

    /**
     * Whether we should display "Accept" or "Reject" opponent takeback request.
     */
    const shouldDisplayAnswerUndoMove = computed<boolean>(() => {
        if (!game.value || localPlayerIndex.value === null) {
            return false;
        }

        if (game.value.state !== 'playing') {
            return false;
        }

        return game.value.undoRequest === 1 - localPlayerIndex.value;
    });

    const askUndo = async () => {
        if (!game.value || askUndoPending.value) {
            return;
        }

        askUndoPending.value = true;

        try {
            return await apiPostAskUndo(game.value.publicId);
        } finally {
            askUndoPending.value = false;
        }
    };

    const answerUndo = async (accept: boolean) => {
        if (!game.value) {
            return;
        }

        return await apiPostAnswerUndo(game.value.publicId, accept);
    };

    /*
     * Chat
     */

    /**
     * Chat messages, but with more information
     * to improve readability, like date when day change,
     * clickable move when message is posted...
     */
    const richChat = ref<null | RichChat>(null);

    /**
     * Until when I have seen this game chat, stored server side.
     */
    const {
        firstUnseenMessage: firstUnseenChatMessage,
        unseenCount,
        inputFocused: chatInputFocused,
    } = useChatSeen({
        messages: () => game.value?.chatMessages ?? [],
        chatKey: () => isExternalGame.value ? null : game.value?.publicId ?? null,
        fetchSeenAt: apiGetGameChatSeen,
        putSeenAt: apiPutGameChatSeen,
    });

    /**
     * Number of unread messages, for the badge.
     * Do not show the unread messages badge on a chat muted on this device.
     */
    const unreadMessages = computed((): number => {
        if (!game.value || usePlayerLocalSettingsStore().isGameChatMuted(game.value.publicId)) {
            return 0;
        }

        return unseenCount.value;
    });

    watch(game, () => {
        richChat.value = game.value
            ? new RichChat(game.value)
            : null
        ;
    });

    /**
     * @param moveNumber Move the message is about, only for malkovich and private messages.
     *                   Server ignores it if it is the last played move.
     *
     * @returns Posted chat message publicId, or null if not answered by server (older server version)
     */
    const sendChatMessage = async (content: string, visibility: ChatMessageVisibility = 'public', moveNumber: null | number = null): Promise<null | string> => {
        return await new Promise((resolve, reject) => {
            if (!game.value) {
                throw new Error('no game');
            }

            const answer = (error?: WebsocketActionError, chatMessagePublicId?: string): void => {
                if (error) {
                    useSocketStore().handleMessageError(error, 'could not post message, server error');
                    reject(new Error(error.reason));
                    return;
                }

                // Posting in a game chat subscribes me to it, server side, except for private messages
                if (visibility !== 'private') {
                    useGameChatSubscriptionsStore().markSubscribedAfterPost(game.value!);
                }

                resolve(chatMessagePublicId ?? null);
            };

            // Public is the default, do not send it
            if (visibility === 'public') {
                socket.emit('sendChat', game.value.publicId, content, answer);
            } else if (moveNumber !== null) {
                socket.emit('sendChat', game.value.publicId, content, visibility, moveNumber, answer);
            } else {
                socket.emit('sendChat', game.value.publicId, content, visibility, answer);
            }
        });
    };

    /**
     * Just paste coords in chat.
     * Will be transformed to clickable coords later.
     */
    const pasteCoordsInChat = (move: Move) => {
        if (!game.value) {
            throw new Error('Cannot past coords in chat, no game');
        }

        useChatInputStore().appendToChatInput(game.value.publicId, move);
    };

    /*
     * Cancel
     */

    const canCancel = computed((): boolean => {
        if (localPlayerIndex.value === null || game.value === null) {
            return false;
        }

        return game.value.state !== 'canceled'
            && game.value.state !== 'ended'
            && isGameInCancelWindow(getPresetDemerHandicap(game.value), game.value.moves)
        ;
    });

    /**
     * Whether I'm the target of a nominative challenge I have not joined yet,
     * and can decline it.
     */
    const canDeclineChallenge = computed((): boolean => {
        if (game.value === null) {
            return false;
        }

        return isChallengeTargetOf(game.value, loggedInPlayer.value);
    });

    const sendCancel = async (): Promise<string | true> => {
        if (!game.value) {
            throw new Error('unexpected no game');
        }

        return await apiPostCancel(game.value.publicId);
    };

    /**
     * Whether the "Propose to cancel" button should be displayed, disabled or not.
     * When less than 2 moves, player can cancel directly instead.
     */
    const shouldDisplayAskCancel = computed<boolean>(() => {
        if (game.value === null || localPlayerIndex.value === null) {
            return false;
        }

        if (game.value.state !== 'playing' || game.value.ladderChallenge) {
            return false;
        }

        if (isBotGame(game.value)) {
            return false;
        }

        if (isGameInCancelWindow(getPresetDemerHandicap(game.value), game.value.moves)) {
            return false;
        }

        // Hide if opponent sent a cancel request: answer bar is shown instead
        return game.value.cancelRequest !== 1 - localPlayerIndex.value;
    });

    /**
     * Disabled while my own cancel request is pending.
     */
    const shouldEnableAskCancel = computed<boolean>(() => {
        if (game.value === null || localPlayerIndex.value === null) {
            return false;
        }

        return game.value.cancelRequest !== localPlayerIndex.value;
    });

    /**
     * Whether we should display "Accept" or "Reject" opponent cancel request.
     */
    const shouldDisplayAnswerCancel = computed<boolean>(() => {
        if (!game.value || localPlayerIndex.value === null) {
            return false;
        }

        if (game.value.state !== 'playing') {
            return false;
        }

        return game.value.cancelRequest === 1 - localPlayerIndex.value;
    });

    const askCancel = async (): Promise<string | true> => {
        if (!game.value) {
            throw new Error('unexpected no game');
        }

        return await apiPostAskCancel(game.value.publicId);
    };

    const answerCancel = async (accept: boolean): Promise<string | true> => {
        if (!game.value) {
            throw new Error('unexpected no game');
        }

        return await apiPostAnswerCancel(game.value.publicId, accept);
    };

    /*
     * Rematch
     */
    const canRematch = computed<boolean>(() => {
        if (localPlayerIndex.value === null) {
            return false;
        }

        if (!game.value) {
            return false;
        }

        return (game.value.state === 'ended'
            || game.value.state === 'canceled')
            && game.value.rematch == null;
    });

    /*
     * Simulation
     */
    const enableSimulationMode = (): SimulatePlayingGameFacade => {
        if (gameUIMode.value === 'simulation' && simulatePlayingGameFacade.value) {
            return simulatePlayingGameFacade.value;
        }

        disableCurrentUIMode();

        if (!playingGameFacade.value) {
            throw new Error('Cannot enable simulation mode, no playingGameFacade');
        }

        if (gameUIMode.value !== 'play') {
            throw new Error('Cannot enable simulation mode, disable other mode first');
        }

        removeConfirmMove();
        simulatePlayingGameFacade.value = new SimulatePlayingGameFacade(playingGameFacade.value);

        animatorFacade?.hideAnimatePathMarks();

        return simulatePlayingGameFacade.value;
    };

    /**
     * Main line position shown in simulation mode, or null if not in simulation mode.
     * Reactive, unlike simulatePlayingGameFacade.getMainCursor().
     */
    const simulationMainCursor = ref<null | number>(null);

    const onSimulationMainCursorChanged = (index: number): void => {
        simulationMainCursor.value = index;
    };

    watch(simulatePlayingGameFacade, (facade, oldFacade) => {
        oldFacade?.off('mainCursorChanged', onSimulationMainCursorChanged);
        facade?.on('mainCursorChanged', onSimulationMainCursorChanged);
        simulationMainCursor.value = facade?.getMainCursor() ?? null;
    });

    const disableSimulationMode = (): void => {
        if (!simulatePlayingGameFacade.value) {
            return;
        }

        simulatePlayingGameFacade.value.destroy();
        simulatePlayingGameFacade.value = null;

        animatorFacade?.showAnimatePathMarks();
    };

    /**
     * Win overlay and animation
     */
    let disposeWinOverlay: null | (() => void) = null;

    const initWinOverlay = (engineGame: EngineGame, gameView: GameView, game: Game) => {
        if (disposeWinOverlay) {
            disposeWinOverlay();
            disposeWinOverlay = null;
        }

        let disposed = false;

        const endedCallback = async () => {
            if (disposed) {
                return;
            }

            const winningPath = engineGame.getBoard().getShortestWinningPath();

            if (winningPath) {
                animatorFacade = new AnimatorFacade(gameView);
                await animatorFacade.animatePath(winningPath);

                if (disposed) {
                    return;
                }
            }

            await defineOverlay(GameFinishedOverlay)({
                engineGame,
                players: game.gameToPlayers
                    .map(gameToPlayer => gameToPlayer.player)
                ,
            });
        };

        engineGame.on('ended', endedCallback);
        engineGame.on('canceled', endedCallback);

        disposeWinOverlay = () => {
            disposed = true;
            engineGame.off('ended', endedCallback);
            engineGame.off('canceled', endedCallback);
            animatorFacade = null;
        };
    };

    /*
     * Conditional moves
     */

    /**
     * Defined as soon as there is a player, and he is playing this game.
     * Needed even when not in conditional moves mode
     * because we want to show for example whether there are currently active conditional moves.
     */
    const conditionalMovesState = ref<null | ConditionalMovesState>(null);

    /**
     * Initialized when state is loaded.
     * Only a set of methods around this state.
     */
    const conditionalMovesEditor = shallowRef<null | ConditionalMovesEditor>(null);

    /**
     * Defined only when in conditional moves mode, detroyed when we leave it.
     * Updates view when editor does actions.
     * Used to know whether we are in conditional moves mode too.
     */
    const conditionalMovesFacade = shallowRef<null | ConditionalMovesFacade>(null);

    /**
     * When leaving game and this store is resetting,
     * destroy conditional moves.
     */
    const unloadConditionalMoves = () => {
        conditionalMovesFacade.value?.destroy();
        conditionalMovesFacade.value = null;
        conditionalMovesEditor.value = null;
        conditionalMovesState.value = null;
    };

    watch([loggedInPlayer, localPlayerIndex], async () => {
        if (!game.value || !loggedInPlayer.value || localPlayerIndex.value === null) {
            stopConditionalMoves();
            conditionalMovesEditor.value = null;
            conditionalMovesState.value = null;
            return;
        }

        if (!shouldShowConditionalMoves(game.value, loggedInPlayer.value)) {
            return;
        }

        const conditionalMoves = await apiGetConditionalMoves(game.value.publicId);

        conditionalMovesState.value = createConditionalMovesState(
            localPlayerIndex.value,
            {
                tree: conditionalMoves.tree,
                unplayedLines: conditionalMoves.unplayedLines,
            },
        );

        conditionalMovesEditor.value = new ConditionalMovesEditor(conditionalMovesState.value);

        conditionalMovesEditor.value.on('conditionalMovesSubmitted', async conditionalMoves => {
            if (!game.value) {
                throw new Error('Cannot patch conditional moves, no game');
            }

            await apiPatchConditionalMoves(game.value.publicId, conditionalMoves);
        });
    });

    const startConditionalMoves = (): ConditionalMovesFacade => {
        if (conditionalMovesFacade.value) {
            return conditionalMovesFacade.value;
        }

        disableCurrentUIMode();

        if (gameUIMode.value !== 'play') {
            throw new Error('Cannot enable conditional moves mode, disable other mode first');
        }

        if (!playingGameFacade.value) {
            throw new Error('Cannot enable conditional moves edition, no playingGameFacade');
        }

        if (!conditionalMovesEditor.value) {
            throw new Error('Cannot enable conditional moves edition, no editor');
        }

        removeConfirmMove();
        conditionalMovesFacade.value = new ConditionalMovesFacade(playingGameFacade.value, conditionalMovesEditor.value);

        return conditionalMovesFacade.value;
    };

    const stopConditionalMoves = () => {
        if (!conditionalMovesFacade.value) {
            return;
        }

        conditionalMovesFacade.value.destroy();
        conditionalMovesFacade.value = null;
    };

    /*
     * Low time notification
     */
    let lowTimeNotificationThread: null | NodeJS.Timeout = null;

    const resetLowTimeNotificationThread = (): void => {
        if (lowTimeNotificationThread !== null) {
            clearTimeout(lowTimeNotificationThread);
            lowTimeNotificationThread = null;
        }
    };

    const notifyWhenLowTime = (gameTimeData: GameTimeData): void => {
        resetLowTimeNotificationThread();

        const { players, currentPlayer } = gameTimeData;
        const { totalRemainingTime } = players[currentPlayer];

        if (!(totalRemainingTime instanceof Date)) {
            return;
        }

        const serverDate = useServerDateStore().newDate();

        lowTimeNotificationThread = setTimeout(() => {
            if (!game.value) {
                return;
            }

            notifier.emit('gameTimeControlWarning', game.value);
        }, timeValueToMilliseconds(totalRemainingTime, serverDate) - 10000);
    };


    return {
        game,
        engineGame,
        gameView,
        gameUIMode,
        playingGameFacade,
        playerSettingsFacade,

        players,
        localPlayerIndex,
        isMyTurn,
        handicapStatus,
        moveSettings,
        shouldDisplayConfirmMove,
        confirmMove,
        shouldDisplayUndoMove,
        shouldEnableUndoMove,
        shouldDisplayAnswerUndoMove,
        shouldShowPass,
        shouldEnablePass,
        canResign,
        richChat,
        unreadMessages,
        firstUnseenChatMessage,
        chatInputFocused,
        canCancel,
        canDeclineChallenge,
        canRematch,
        spectators,
        conditionalMovesEditor,
        conditionalMovesState,
        simulatePlayingGameFacade,
        simulationMainCursor,

        useGame,
        useExternalGame,

        askUndo,
        answerUndo,
        sendMove,
        chooseEditDistance,
        chooseEditDistanceProposer,
        undoEditDistanceStone,
        lockEditDistancePosition,
        chooseEditDistanceColor,
        sendPremove,
        cancelPremove,
        sendPass,
        sendResign,
        sendCancel,
        shouldDisplayAskCancel,
        shouldEnableAskCancel,
        shouldDisplayAnswerCancel,
        askCancel,
        answerCancel,
        enableSimulationMode,
        disableSimulationMode,
        startConditionalMoves,
        stopConditionalMoves,
        sendChatMessage,
    };
});

export default useCurrentGameStore;
