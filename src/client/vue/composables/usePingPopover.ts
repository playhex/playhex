import { computed, shallowRef } from 'vue';
import Player from '../../../shared/app/models/Player.js';
import { getPlayerBySlug } from '../../apiClient.js';
import useAuthStore from '../../stores/authStore.js';

export type PingPopover = { player: Player, trigger: HTMLElement };

/**
 * Open player popover when clicking on a ping ("@Alcalyn") rendered by makePingsInteractive().
 * Returned handlers should be used on click and keydown events of the messages container.
 * mySlug should be passed to makePingsInteractive() to highlight pings to me.
 */
export const usePingPopover = () => {
    const authStore = useAuthStore();

    // Guests cannot be pinged
    const mySlug = computed((): null | string => {
        const player = authStore.loggedInPlayer;

        return player && !player.isGuest ? player.slug : null;
    });

    const pingPopover = shallowRef<null | PingPopover>(null);

    const openPing = async (target: HTMLElement): Promise<void> => {
        if (pingPopover.value?.trigger === target) {
            pingPopover.value = null;
            return;
        }

        const { slug } = target.dataset;

        if (!slug) {
            return;
        }

        try {
            pingPopover.value = { player: await getPlayerBySlug(slug), trigger: target };
        } catch {
            // No player with this nickname
        }
    };

    const getPingTarget = (e: Event): null | HTMLElement => {
        const { target } = e;

        return target instanceof HTMLElement && target.classList.contains('chat-ping') ? target : null;
    };

    const pingClick = (e: MouseEvent): void => {
        const target = getPingTarget(e);

        if (target === null) {
            return;
        }

        void openPing(target);
    };

    const pingKeydown = (e: KeyboardEvent): void => {
        const target = getPingTarget(e);

        if (target === null || (e.key !== 'Enter' && e.key !== ' ')) {
            return;
        }

        e.preventDefault();
        void openPing(target);
    };

    const closePingPopover = (): void => {
        pingPopover.value = null;
    };

    return { mySlug, pingPopover, pingClick, pingKeydown, closePingPopover };
};
