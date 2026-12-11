/*
 * Workarounds for GPUs or browsers on which pixi does not render correctly.
 */

/**
 * Runs compute() on first call only, then returns the same result.
 */
const once = <T>(compute: () => T): () => T => {
    let done = false;
    let result: T;

    return () => {
        if (!done) {
            result = compute();
            done = true;
        }

        return result;
    };
};

/*
 * GPU name
 */

/**
 * Unmasked GPU renderer, i.e "Adreno (TM) 506", or null if not available.
 */
export const getGpuRenderer = once((): null | string => {
    try {
        const gl = document.createElement('canvas').getContext('webgl');

        if (gl === null) {
            return null;
        }

        const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');

        // Firefox deprecated the extension, but returns unmasked renderer with gl.RENDERER
        const renderer = debugInfo
            ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)
            : gl.getParameter(gl.RENDERER)
        ;

        gl.getExtension('WEBGL_lose_context')?.loseContext();

        return String(renderer);
    } catch (e) {
        // eslint-disable-next-line no-console
        console.warn('Could not detect GPU renderer', e);

        return null;
    }
});

/*
 * Antialiasing
 */

/**
 * GPUs on which antialiasing makes the GPU freeze/crash when resizing canvas.
 * I.e Fairphone 3 (Adreno 506): go on /play-local, go fullscreen
 * and switch from mode tabletop to mode normal.
 */
const ANTIALIAS_BLACKLIST: RegExp[] = [
    /Adreno \(TM\) 506\b/i,
    /Adreno 506\b/i,
];

export const isAntialiasSupported = (): boolean => {
    const renderer = getGpuRenderer();

    if (renderer === null) {
        return true;
    }

    return !ANTIALIAS_BLACKLIST.some(pattern => pattern.test(renderer));
};

/*
 * Renderer: webgl, webgpu or canvas
 */

export type ForcedRenderer = 'webgl' | 'webgpu' | 'canvas';

/**
 * Renderer forced by player from rescue page, null to let pixi choose.
 */
let forcedRenderer: null | ForcedRenderer = null;

export const setForcedRenderer = (renderer: null | ForcedRenderer): void => {
    forcedRenderer = renderer;
};

/**
 * Whether a canvas is displayed empty even if we draw on it. WebGPU still works there.
 * I.e Chrome on Linux with #enable-vulkan flag.
 */
export const isGpuCanvasBlank = once((): boolean => {
    try {
        const ctx = document.createElement('canvas').getContext('2d');

        if (ctx === null) {
            return false;
        }

        // Draw a red pixel, then read it back
        ctx.fillStyle = '#f00';
        ctx.fillRect(0, 0, 1, 1);

        const alpha = ctx.getImageData(0, 0, 1, 1).data[3];

        return alpha === 0;
    } catch (e) {
        // eslint-disable-next-line no-console
        console.warn('Could not check if GPU canvas is blank', e);

        return false;
    }
});

export type PreferredRenderer = {
    /**
     * Renderer pixi tries first, then falls back to others if not supported.
     * undefined to let pixi choose.
     */
    renderer?: ForcedRenderer;

    /**
     * Why this renderer, displayed on rescue page.
     */
    reason: string;
};

export const getPreferredRenderer = (): PreferredRenderer => {
    if (forcedRenderer !== null) {
        return { renderer: forcedRenderer, reason: 'forced' };
    }

    if (isGpuCanvasBlank()) {
        return { renderer: 'webgpu', reason: 'GPU canvas blank, WebGPU first' };
    }

    return { reason: 'default' };
};
