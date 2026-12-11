/**
 * GPUs on which antialiasing makes the GPU freeze/crash when resizing canvas.
 * I.e Fairphone 3 (Adreno 506): go on /play-local, go fullscreen
 * and switch from mode tabletop to mode normal.
 */
const ANTIALIAS_BLACKLIST: RegExp[] = [
    /Adreno \(TM\) 506\b/i,
    /Adreno 506\b/i,
];

let gpuRenderer: null | string | undefined = undefined;

/**
 * Returns unmasked GPU renderer string, i.e "Adreno (TM) 506",
 * or null if not available.
 * Cached, creates a throwaway WebGL context only once.
 */
export const getGpuRenderer = (): null | string => {
    if (gpuRenderer !== undefined) {
        return gpuRenderer;
    }

    gpuRenderer = null;

    try {
        const gl = document.createElement('canvas').getContext('webgl');

        if (gl === null) {
            return gpuRenderer;
        }

        const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');

        // Firefox deprecated the extension, but returns unmasked renderer with gl.RENDERER
        gpuRenderer = String(gl.getParameter(debugInfo
            ? debugInfo.UNMASKED_RENDERER_WEBGL
            : gl.RENDERER,
        ));

        gl.getExtension('WEBGL_lose_context')?.loseContext();
    } catch (e) {
        // eslint-disable-next-line no-console
        console.warn('Could not detect GPU renderer', e);
    }

    return gpuRenderer;
};

export const isAntialiasSupported = (): boolean => {
    const renderer = getGpuRenderer();

    if (renderer === null) {
        return true;
    }

    return !ANTIALIAS_BLACKLIST.some(pattern => pattern.test(renderer));
};

export type ForcedRenderer = 'webgl' | 'webgpu' | 'canvas';

/**
 * Renderer to try first, null for pixi default. Falls back to others if not supported.
 * Set before mounting GameViews, i.e from rescue page when board does not render.
 */
let forcedRenderer: null | ForcedRenderer = null;

export const setForcedRenderer = (renderer: null | ForcedRenderer): void => {
    forcedRenderer = renderer;
};

export const getForcedRenderer = (): null | ForcedRenderer => forcedRenderer;

/**
 * GPUs on which Chrome does not display WebGL nor canvas 2D, but WebGPU works.
 * I.e Radeon 890M on Linux Wayland, Chrome 159.
 */
const WEBGPU_PREFERRED: RegExp[] = [
    /radeonsi strix/i,
];

/**
 * Renderer to try first: forced one, else webgpu on known broken GPUs, else pixi default.
 */
export const getPreferredRenderer = (): undefined | ForcedRenderer => {
    if (forcedRenderer !== null) {
        return forcedRenderer;
    }

    const renderer = getGpuRenderer();

    if (renderer !== null && WEBGPU_PREFERRED.some(pattern => pattern.test(renderer))) {
        return 'webgpu';
    }

    return undefined;
};
