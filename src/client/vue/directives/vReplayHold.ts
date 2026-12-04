import type { SimulatePlayingGameFacade } from '@playhex/pixi-board';
import type { ObjectDirective } from 'vue';

const disposers = new WeakMap<HTMLElement, () => void>();

export const vReplayHold: ObjectDirective<HTMLElement, () => SimulatePlayingGameFacade> = {
    mounted(controls, { value: simulation }) {
        const { defaultView: window } = controls.ownerDocument;
        const listeners = new AbortController();
        const { signal } = listeners;
        let pointerId: number | null = null;
        let timer: ReturnType<typeof setTimeout> | undefined;

        const stepButton = (event: MouseEvent): HTMLButtonElement | null => event.target instanceof Element
            ? event.target.closest<HTMLButtonElement>('button[data-replay-step]')
            : null
        ;

        const step = (button: HTMLButtonElement): boolean => {
            const facade = simulation();
            const cursor = () => facade.getMainCursor() + facade.getSimulationCursor();
            const before = cursor();

            if (button.dataset.replayStep === 'rewind') {
                facade.rewind();
            } else {
                facade.forward();
            }

            return cursor() !== before;
        };

        const stop = (): void => {
            pointerId = null;
            clearTimeout(timer);
        };

        const endPointer = (event: PointerEvent): void => {
            if (event.pointerId === pointerId) {
                stop();
            }
        };

        controls.addEventListener('pointerdown', event => {
            const button = stepButton(event);

            if (!button || !event.isPrimary || event.button !== 0 || pointerId !== null) {
                return;
            }

            pointerId = event.pointerId;
            try {
                button.setPointerCapture(event.pointerId);
            } catch {
                // Window listeners handle release when capture is unavailable.
            }

            const repeat = (count: number) => {
                if (step(button)) {
                    timer = setTimeout(() => repeat(count + 1), 400 / count ** (2 / 3));
                } else {
                    stop();
                }
            };
            repeat(1);
        }, { signal });

        controls.addEventListener('click', event => {
            const button = stepButton(event);

            if (!button || event.detail === 0) {
                stop();
            }

            // Pointer clicks already stepped on press.
            if (button && event.detail === 0) {
                step(button);
            }
        }, { signal });

        controls.addEventListener('lostpointercapture', endPointer, { signal });
        for (const event of ['contextmenu', 'selectstart']) {
            controls.addEventListener(event, event => event.preventDefault(), { capture: true, signal });
        }
        window?.addEventListener('pointerup', endPointer, { capture: true, signal });
        window?.addEventListener('pointercancel', endPointer, { capture: true, signal });
        window?.addEventListener('blur', stop, { signal });

        disposers.set(controls, () => {
            stop();
            listeners.abort();
        });
    },
    beforeUnmount(controls) {
        disposers.get(controls)?.();
        disposers.delete(controls);
    },
};
