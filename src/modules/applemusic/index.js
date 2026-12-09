// src/modules/applemusic/index.js

if (typeof LYPLUS_setBgConfig === 'function') {
    LYPLUS_setBgConfig({
        dynamicPlayerSelectors: [
            'article[data-testid="lyrics-fullscreen-modal"]'
        ],
        blurContainerParentSelector: 'body',
        mutationObserverRootSelector: 'body',
        artworkSelector: '.lyrics__artwork-container picture img, .lyrics__artwork-container picture source'
    });
}

let lyricsRendererInstance = null;
let portalObserver = null;
let backdropObserver = null;
let observedBackdropEl = null;
let currentSongInfo = {};
let lastKnownTime = 0;
let injectionInterval = null;
let activeSurface = null;

const uiConfig = {
    player: '#apple-music-player',
    patchParent: '#lyplus-patch-container',
    selectors: [
        '#lyplus-patch-container',
        '[data-testid="modal"]',
        '[data-testid="lyrics-fullscreen-modal"]',
        '[data-testid="lyrics-sidebar"]'
    ],
    buttonParent: '[data-testid="lyrics-fullscreen-modal"]',
    disableNativeTick: true,
    getCurrentTime: () => lastKnownTime,
    isPlaying: () => {
        const audio = document.querySelector('#apple-music-player') || document.querySelector('audio, video');
        return audio ? (!audio.paused && !audio.ended) : false;
    },
    seekTo: (time) => {
        window.postMessage({ type: 'LYPLUS_SEEK_TO', time: time }, '*');
    }
};

function isSidebarSurface() {
    return activeSurface === 'sidebar' || (
        !document.querySelector('article[data-testid="lyrics-fullscreen-modal"]') &&
        !!document.querySelector('[data-testid="lyrics-sidebar"]')
    );
}

function getEffectiveSettings(settings) {
    const base = settings || (typeof currentSettings !== 'undefined' ? currentSettings : {});
    if (isSidebarSurface()) {
        return { ...base, relaxScroll: true };
    }
    return base;
}

function applySurfaceScrollMode(invalidateLayout = false) {
    if (!lyricsRendererInstance) return;
    const forceSidebarRelax = isSidebarSurface();
    if (typeof currentSettings !== 'undefined') {
        lyricsRendererInstance.currentSettings = forceSidebarRelax
            ? { ...currentSettings, relaxScroll: true }
            : currentSettings;
    }
    if (lyricsRendererInstance.lyricsContainer) {
        lyricsRendererInstance.lyricsContainer.style.display = 'block';
        const shouldRelax = forceSidebarRelax || !!(typeof currentSettings !== 'undefined' && currentSettings.relaxScroll);
        lyricsRendererInstance.lyricsContainer.classList.toggle('relax-scroll', shouldRelax);
    }
    if (invalidateLayout) {
        lyricsRendererInstance._containerDisplayCache = undefined;
        lyricsRendererInstance._scrollPaddingTopCache = undefined;
        lyricsRendererInstance._springConfigCache = null;
    }
}

function refreshScrollBindingAndPosition() {
    if (!lyricsRendererInstance || !lyricsRendererInstance.lyricsContainer) return;

    lyricsRendererInstance.lyricsContainer.style.display = 'block';
    lyricsRendererInstance._containerDisplayCache = undefined;
    lyricsRendererInstance._scrollPaddingTopCache = undefined;
    lyricsRendererInstance._springConfigCache = null;

    lyricsRendererInstance.scrollEventHandlerAttached = false;
    lyricsRendererInstance._attachScrollListeners();
    lyricsRendererInstance._setupContainerObserver();

    if (lyricsRendererInstance.visibilityObserver) {
        lyricsRendererInstance.visibilityObserver.disconnect();
    }
    lyricsRendererInstance.visibilityObserver = lyricsRendererInstance._setupVisibilityTracking();

    if (lyricsRendererInstance.resizeObserver) {
        lyricsRendererInstance.resizeObserver.disconnect();
    }
    lyricsRendererInstance._setupResizeObserver();

    requestAnimationFrame(() => {
        if (!lyricsRendererInstance || !lyricsRendererInstance.lyricsContainer) return;
        lyricsRendererInstance._containerDisplayCache = undefined;
        lyricsRendererInstance._scrollPaddingTopCache = undefined;
        const activeLine =
            lyricsRendererInstance.currentPrimaryActiveLine ||
            lyricsRendererInstance.cachedLyricsLines?.[0];
        if (activeLine) {
            lyricsRendererInstance._updatePositionClassesAndScroll(activeLine, true, 0);
            lyricsRendererInstance._scrollToActiveLine(activeLine, true, true, 0);
        }
    });
}

function injectDOMScript() {
    if (!pBrowser?.runtime?.getURL) {
        console.warn('APPLE MUSIC: runtime.getURL unavailable, skipping DOM script inject');
        return;
    }
    if (!document.documentElement?.hasAttribute('data-lyplus-optimizer-main-injected')) {
        document.documentElement?.setAttribute('data-lyplus-optimizer-main-injected', 'true');
        const optimizerScript = document.createElement('script');
        optimizerScript.src = pBrowser.runtime.getURL('src/modules/applemusic/appleUIOptimizer.js');
        optimizerScript.onload = function () {
            this.remove();
        };
        (document.head || document.documentElement).appendChild(optimizerScript);
    }

    const script = document.createElement('script');
    script.src = pBrowser.runtime.getURL('src/inject/applemusic/songTracker.js');
    script.onload = function () {
        this.remove();
    };
    (document.head || document.documentElement).appendChild(script);

    const parser = document.createElement('script');
    parser.src = pBrowser.runtime.getURL('src/lib/parser.js');
    parser.type = 'module';
    parser.onload = function () {
        this.remove();
    };
    (document.head || document.documentElement).appendChild(parser);
}

injectPlatformCSS = function () {
    if (!document.querySelector('link[data-lyrics-plus-platform-style]')) {
        const linkElement = document.createElement('link');
        linkElement.rel = 'stylesheet';
        linkElement.type = 'text/css';
        const browserAPI = typeof browser !== 'undefined' ? browser : (typeof chrome !== 'undefined' ? chrome : null);
        if (browserAPI?.runtime?.getURL) {
            linkElement.href = browserAPI.runtime.getURL('src/modules/applemusic/style.css');
            linkElement.setAttribute('data-lyrics-plus-platform-style', 'true');
            document.head.appendChild(linkElement);
        }
    }
};

const LyricsPlusAPI = {
    displayLyrics: (lyrics, songInfo, displayMode, settings, ...rest) => {
        const effectiveSettings = getEffectiveSettings(settings);
        const res = lyricsRendererInstance?.displayLyrics(lyrics, songInfo, displayMode, effectiveSettings, ...rest);
        applySurfaceScrollMode(true);
        refreshScrollBindingAndPosition();
        return res;
    },
    displaySongNotFound: (...args) => lyricsRendererInstance?.displaySongNotFound(...args),
    displaySongError: (...args) => lyricsRendererInstance?.displaySongError(...args),
    cleanupLyrics: () => lyricsRendererInstance?.cleanupLyrics(),
    updateDisplayMode: (lyrics, displayMode, settings) => {
        const effectiveSettings = getEffectiveSettings(settings);
        const res = lyricsRendererInstance?.updateDisplayMode(lyrics, displayMode, effectiveSettings);
        applySurfaceScrollMode(true);
        refreshScrollBindingAndPosition();
        return res;
    },
    updateCurrentTick: (currentTime, ...args) => {
        if (lyricsRendererInstance) {
            if (lyricsRendererInstance._containerDisplayCache !== 'block' && lyricsRendererInstance.lyricsContainer?.isConnected) {
                lyricsRendererInstance._containerDisplayCache = undefined;
            }
            if (!lyricsRendererInstance._scrollPaddingTopCache) {
                lyricsRendererInstance._scrollPaddingTopCache = undefined;
            }
        }
        return lyricsRendererInstance?.updateCurrentTick(currentTime, ...args);
    },
    setPlaybackState: (...args) => lyricsRendererInstance?.setPlaybackState(...args),
    setTranslationLoading: (...args) => lyricsRendererInstance?.setTranslationLoading(...args),
    showToast: (...args) => lyricsRendererInstance?.showToast(...args),
    setUserOffset: (...args) => lyricsRendererInstance?.setUserOffset(...args),
    setAvailableProviders: (...args) => lyricsRendererInstance?.setAvailableProviders(...args)
};

function resolveArtworkUrlFromDOM() {
    if (currentSongInfo?.artwork) return currentSongInfo.artwork;

    const sourceEl = document.querySelector(
        'article[data-testid="lyrics-fullscreen-modal"] .lyrics__artwork-container picture source[srcset], ' +
        'article[data-testid="lyrics-fullscreen-modal"] .lyrics__artwork-radiosity picture source[srcset]'
    );
    if (sourceEl) {
        const srcset = sourceEl.getAttribute('srcset') || '';
        const candidates = srcset.split(',').map(s => s.trim().split(/\s+/)[0]).filter(Boolean);
        if (candidates.length > 0) {
            return candidates[candidates.length - 1];
        }
    }

    const imgEl = document.querySelector('article[data-testid="lyrics-fullscreen-modal"] .lyrics__artwork-container img');
    if (imgEl && imgEl.src && !imgEl.src.endsWith('/1x1.gif')) {
        return imgEl.src;
    }

    return null;
}

function neutralizeAppleDefaultCanvas(root = document) {
    const nativeCanvases = root.querySelectorAll(
        '[data-testid="now-playing-backdrop"] canvas:not(#lyplus-webgl-canvas), ' +
        '.dt-lyrics__platter canvas:not(#lyplus-webgl-canvas), ' +
        'article[data-testid="lyrics-fullscreen-modal"] canvas:not(#lyplus-webgl-canvas)'
    );

    nativeCanvases.forEach((canvas) => {
        if (canvas.width !== 1) canvas.width = 1;
        if (canvas.height !== 1) canvas.height = 1;

        if (!canvas.hasAttribute('data-lyplus-throttled')) {
            canvas.setAttribute('data-lyplus-throttled', 'true');
            canvas.style.setProperty('width', '1px', 'important');
            canvas.style.setProperty('height', '1px', 'important');
            canvas.style.setProperty('opacity', '0', 'important');
            canvas.style.setProperty('visibility', 'hidden', 'important');
            canvas.style.setProperty('pointer-events', 'none', 'important');
        }
    });

    window.postMessage({ type: 'LYPLUS_THROTTLE_APPLE_CANVAS' }, '*');
}

function parkYouLyBlurContainer() {
    if (backdropObserver) {
        backdropObserver.disconnect();
        backdropObserver = null;
    }
    observedBackdropEl = null;

    // Stop the WebGL animation loop when the fullscreen modal is closed
    try {
        if (typeof globalAnimationId !== 'undefined' && globalAnimationId) {
            cancelAnimationFrame(globalAnimationId);
            globalAnimationId = null;
        }
    } catch (_) {}

    const blurContainer = document.querySelector('.lyplus-blur-container');
    if (blurContainer && blurContainer.parentElement !== document.body && document.body) {
        document.body.prepend(blurContainer);
    }
}

function overrideAppleCanvasWithYouLy() {
    const lyricsArticle = document.querySelector('article[data-testid="lyrics-fullscreen-modal"]');
    if (!lyricsArticle || !lyricsArticle.isConnected) return;

    neutralizeAppleDefaultCanvas(lyricsArticle);

    const backdrop = lyricsArticle.querySelector('[data-testid="now-playing-backdrop"], .dt-lyrics__platter') || lyricsArticle;

    if (observedBackdropEl !== lyricsArticle) {
        if (backdropObserver) backdropObserver.disconnect();
        observedBackdropEl = lyricsArticle;

        backdropObserver = new MutationObserver((mutations) => {
            if (!lyricsArticle.isConnected) {
                parkYouLyBlurContainer();
                return;
            }

            let needsThrottle = false;
            for (const mutation of mutations) {
                if (mutation.type === 'attributes') {
                    const target = mutation.target;
                    if (
                        target.tagName === 'CANVAS' &&
                        target.id !== 'lyplus-webgl-canvas' &&
                        (target.width !== 1 || target.height !== 1)
                    ) {
                        needsThrottle = true;
                    }
                } else if (mutation.type === 'childList') {
                    for (const node of mutation.addedNodes) {
                        if (node.nodeType !== 1) continue;
                        if (
                            (node.tagName === 'CANVAS' && node.id !== 'lyplus-webgl-canvas') ||
                            node.querySelector?.('canvas:not(#lyplus-webgl-canvas)')
                        ) {
                            needsThrottle = true;
                        }
                    }
                }
            }

            if (needsThrottle) {
                neutralizeAppleDefaultCanvas(lyricsArticle);
            }

            if (backdrop.isConnected && !backdrop.querySelector('.lyplus-blur-container')) {
                mountYouLyBlurContainer(backdrop);
            }
        });

        backdropObserver.observe(lyricsArticle, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['width', 'height']
        });

        const closeBtn = lyricsArticle.querySelector('[data-testid="lyrics-fullscreen-modal-close-button"]');
        if (closeBtn && !closeBtn.hasAttribute('data-lyplus-close-hooked')) {
            closeBtn.setAttribute('data-lyplus-close-hooked', 'true');
            closeBtn.addEventListener('click', () => {
                parkYouLyBlurContainer();
            }, { passive: true });
        }
    }

    mountYouLyBlurContainer(backdrop);
}

function mountYouLyBlurContainer(backdrop) {
    if (!backdrop || !backdrop.isConnected) return;

    if (typeof LYPLUS_setupBlurEffect === 'function') {
        let blurContainer = document.querySelector('.lyplus-blur-container');
        if (!blurContainer || !document.getElementById('lyplus-webgl-canvas')) {
            blurContainer = LYPLUS_setupBlurEffect();
        }
        if (blurContainer && !backdrop.contains(blurContainer)) {
            backdrop.prepend(blurContainer);
        }
    }

    const artworkUrl = resolveArtworkUrlFromDOM();
    if (artworkUrl) {
        if (typeof LYPLUS_requestProcessNewArtwork === 'function') {
            LYPLUS_requestProcessNewArtwork(artworkUrl);
        } else {
            window.postMessage({
                type: 'LYPLUS_updateFullScreenAnimatedBg',
                artworkUrl
            }, '*');
        }
    }
}

function disableNativeSidebarLyrics(sidebarEl) {
    if (!sidebarEl) return;
    const ampLyrics = sidebarEl.querySelector('amp-lyrics');
    if (ampLyrics && !ampLyrics.hasAttribute('data-lyplus-disabled')) {
        ampLyrics.setAttribute('data-lyplus-disabled', 'true');
        ampLyrics.setAttribute('static-lyrics', 'true');
        ampLyrics.removeAttribute('visible');
        ampLyrics.removeAttribute('catalog-id');
        ampLyrics.style.setProperty('display', 'none', 'important');
        if (ampLyrics.shadowRoot) {
            ampLyrics.shadowRoot.innerHTML = '';
        }
    }
}

function mountLyricsIntoTarget(targetEl, surfaceType) {
    const surfaceChanged = activeSurface !== surfaceType;
    activeSurface = surfaceType;

    uiConfig.buttonParent = surfaceType === 'modal'
        ? '[data-testid="lyrics-fullscreen-modal"]'
        : '[data-testid="lyrics-sidebar"]';

    let patchWrapper = document.getElementById('lyplus-patch-container');
    if (!patchWrapper) {
        patchWrapper = document.createElement('div');
        patchWrapper.id = 'lyplus-patch-container';
    }

    const wrapperMoved = patchWrapper.parentElement !== targetEl;
    if (wrapperMoved) {
        targetEl.appendChild(patchWrapper);
    }

    const buttonsWrapper = document.getElementById('lyrics-plus-buttons-wrapper');
    if (buttonsWrapper && buttonsWrapper.parentElement !== targetEl) {
        targetEl.appendChild(buttonsWrapper);
    }

    const isInitialInstance = !lyricsRendererInstance;
    if (isInitialInstance) {
        lyricsRendererInstance = new LyricsPlusRenderer(uiConfig);
    }
    lyricsRendererInstance.uiConfig.patchParent = '#lyplus-patch-container';
    lyricsRendererInstance.uiConfig.buttonParent = uiConfig.buttonParent;

    const existingContainer = document.getElementById('lyrics-plus-container');
    const containerInWrapper = existingContainer && patchWrapper.contains(existingContainer);

    if (!containerInWrapper && lyricsRendererInstance.lyricsContainer) {
        patchWrapper.appendChild(lyricsRendererInstance.lyricsContainer);
    }

    if (surfaceChanged || wrapperMoved) {
        applySurfaceScrollMode(true);
        const hasRenderedLines = !!(lyricsRendererInstance.cachedLyricsLines && lyricsRendererInstance.cachedLyricsLines.length > 0);
        if (hasRenderedLines) {
            lyricsRendererInstance.restore();
        }
        refreshScrollBindingAndPosition();
    }

    const hasAnyContainer = existingContainer || lyricsRendererInstance.lyricsContainer;
    const needsFetch =
        !hasAnyContainer &&
        currentSongInfo?.title &&
        currentSongInfo?.artist &&
        typeof fetchAndDisplayLyrics === 'function';

    if (needsFetch) {
        applySurfaceScrollMode(true);
        fetchAndDisplayLyrics(currentSongInfo, false);
    }

    if (surfaceType === 'modal') {
        injectShowHideButton();
        disableNativeLyrics();
    }
}

function tryInject() {
    const lyricsArticle = document.querySelector('article[data-testid="lyrics-fullscreen-modal"]');
    const lyricsSidebar = document.querySelector('[data-testid="lyrics-sidebar"]');

    if (lyricsArticle && lyricsArticle.isConnected) {
        document.body?.classList.add('lyplus-fullscreen-modal-open', 'has-modal');
        document.body?.classList.remove('lyplus-sidebar-open');
        document.querySelector('[data-testid="side-panel"]')?.classList.remove('has-lyrics-sidebar');
        overrideAppleCanvasWithYouLy();
        mountLyricsIntoTarget(lyricsArticle, 'modal');
    } else if (lyricsSidebar && lyricsSidebar.isConnected) {
        document.body?.classList.remove('lyplus-fullscreen-modal-open', 'has-modal');
        document.body?.classList.add('lyplus-sidebar-open');
        document.querySelector('[data-testid="side-panel"]')?.classList.add('has-lyrics-sidebar');
        parkYouLyBlurContainer();
        disableNativeSidebarLyrics(lyricsSidebar);
        mountLyricsIntoTarget(lyricsSidebar, 'sidebar');
    } else {
        document.body?.classList.remove('lyplus-fullscreen-modal-open', 'lyplus-sidebar-open', 'has-modal');
        document.querySelector('[data-testid="side-panel"]')?.classList.remove('has-lyrics-sidebar');
        activeSurface = null;
        parkYouLyBlurContainer();
    }
}

function startInjectionWatcher() {
    if (injectionInterval) clearInterval(injectionInterval);

    injectionInterval = setInterval(() => {
        if (document.hidden) return;
        const modalExists = document.querySelector('article[data-testid="lyrics-fullscreen-modal"]');
        const sidebarExists = document.querySelector('[data-testid="lyrics-sidebar"]');

        if (modalExists || sidebarExists) {
            tryInject();
        } else if (activeSurface !== null) {
            activeSurface = null;
            parkYouLyBlurContainer();
        }
    }, 1500);
}

function injectShowHideButton(retryCount = 0) {
    if (document.getElementById('lyrics-plus-show-hide-btn')) return;

    const lyricsArticle = document.querySelector('article[data-testid="lyrics-fullscreen-modal"]');
    if (!lyricsArticle) return;

    const buttonsWrapper = document.getElementById('lyrics-plus-buttons-wrapper');

    if (!buttonsWrapper) {
        if (retryCount > 60) {
            return;
        }

        setTimeout(() => injectShowHideButton(retryCount + 1), 500);
        return;
    }

    const btn = document.createElement('button');
    btn.id = 'lyrics-plus-show-hide-btn';
    btn.className = 'lyrics-plus-button active';
    btn.title = 'Show/Hide Lyrics';
    btn.innerHTML = `
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="19" viewBox="0 0 138 130" fill="none">
            <path d="M38.4375 129.312C34.0625 129.312 31.625 126.188 31.625 121.375V105.125H28.625C10 105.125 0 94.875 0 76.5V28.625C0 10.25 10 0 28.625 0H109.125C127.75 0 137.75 10.3125 137.75 28.625V76.5C137.75 94.8125 127.75 105.125 109.125 105.125H69L47.4375 124.312C43.625 127.688 41.5 129.312 38.4375 129.312ZM41 117.875L61 98C63.375 95.5625 65.125 95.0625 68.625 95.0625H109.125C121.688 95.0625 127.688 88.625 127.688 76.4375V28.625C127.688 16.4375 121.688 10.0625 109.125 10.0625H28.625C16 10.0625 10.0625 16.4375 10.0625 28.625V76.4375C10.0625 88.625 16 95.0625 28.625 95.0625H36.3125C39.6875 95.0625 41 96.375 41 99.75V117.875ZM39.75 46.125C39.75 38.9375 45.25 33.875 52.5 33.875C60.3125 33.875 65.625 40.125 65.625 48.3125C65.625 63.625 53.375 70.875 47.25 70.875C45.5625 70.875 44.3125 69.625 44.3125 68.125C44.3125 66.6875 44.9375 65.625 47.1875 65.0625C51.125 64.0625 55.75 60.875 57.9375 55.9375H57.4375C55.875 57.875 53.375 58.3125 50.875 58.3125C44.0625 58.3125 39.75 52.9375 39.75 46.125ZM72.25 46.125C72.25 38.9375 77.75 33.875 85 33.875C92.8125 33.875 98.125 40.125 98.125 48.3125C98.125 63.625 85.875 70.875 79.75 70.875C78.0625 70.875 76.8125 69.625 76.8125 68.125C76.8125 66.6875 77.4375 65.625 79.6875 65.0625C83.625 64.0625 88.25 60.875 90.4375 55.9375H89.9375C88.375 57.875 85.875 58.3125 83.375 58.3125C76.5625 58.3125 72.25 52.9375 72.25 46.125Z" fill="currentColor" />
        </svg>
    `;

    btn.addEventListener('click', () => {
        const container = document.querySelector(uiConfig.patchParent);
        if (container) {
            container.classList.toggle('lyrics-hidden');
            btn.classList.toggle('active');
            buttonsWrapper.classList.toggle('has-inactive-show-hide', !btn.classList.contains('active'));
            const hasVisiblePatch = !container.classList.contains('lyrics-hidden');
            document.querySelectorAll('.lyrics__container').forEach(el => {
                el.classList.toggle('has-lyplus', hasVisiblePatch);
            });
        }
    });

    buttonsWrapper.classList.toggle('has-inactive-show-hide', !btn.classList.contains('active'));
    buttonsWrapper.prepend(btn);
}

function disableNativeLyrics() {
    const lyricsArticle = document.querySelector('article.lyrics__container[data-testid="lyrics-fullscreen-modal"]');
    const lyricsToggleBtn = document.querySelector('article.lyrics__container[data-testid="lyrics-fullscreen-modal"] .toggle-button.toggle-button--lyrics.lyrics-button');

    if (lyricsArticle && lyricsToggleBtn && !lyricsToggleBtn.hasAttribute('data-lyplus-toggled')) {
        lyricsToggleBtn.setAttribute('data-lyplus-toggled', 'true');
        const isNativeLyricsVisible = !lyricsArticle.classList.contains('is-lyrics-off');

        if (isNativeLyricsVisible) {
            lyricsToggleBtn.click();
        }
    }
}

function setupObservers() {
    const portal = document.body;
    if (portal) {
        portalObserver = new MutationObserver((mutations) => {
            let shouldCheck = false;

            for (const mutation of mutations) {
                if (mutation.type !== 'childList') continue;

                for (const node of mutation.addedNodes) {
                    if (node.nodeType === 1) {
                        if (
                            node.matches?.('[data-testid="modal"], article[data-testid="lyrics-fullscreen-modal"], [data-testid="side-panel"], [data-testid="lyrics-sidebar"]') ||
                            node.querySelector?.('article[data-testid="lyrics-fullscreen-modal"], [data-testid="lyrics-sidebar"]')
                        ) {
                            shouldCheck = true;
                        }
                    }
                }
                for (const node of mutation.removedNodes) {
                    if (node.nodeType === 1) {
                        if (
                            node.matches?.('[data-testid="modal"], article[data-testid="lyrics-fullscreen-modal"], [data-testid="side-panel"], [data-testid="lyrics-sidebar"]') ||
                            node.querySelector?.('article[data-testid="lyrics-fullscreen-modal"], [data-testid="lyrics-sidebar"]')
                        ) {
                            shouldCheck = true;
                        }
                    }
                }
            }

            if (shouldCheck) {
                tryInject();
                if (
                    !document.querySelector('article[data-testid="lyrics-fullscreen-modal"]') &&
                    !document.querySelector('[data-testid="lyrics-sidebar"]')
                ) {
                    activeSurface = null;
                    parkYouLyBlurContainer();
                }
            }
        });
        portalObserver.observe(portal, { childList: true, subtree: true });
    } else {
        setTimeout(setupObservers, 1000);
    }

    document.addEventListener('click', (e) => {
        if (!e.isTrusted) return;
        if (e.target?.closest?.('[data-testid="lyrics-button"], [data-testid="lyrics-fullscreen-button"], .toggle-button--lyrics')) {
            setTimeout(tryInject, 100);
        }
    }, { passive: true });

    startInjectionWatcher();
}

function initialize() {
    console.log('LyricsPlus: Apple Music Module Initialized');
    window.injectPlatformCSS();
    setupObservers();
    tryInject();
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initialize);
} else {
    initialize();
}

window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data) {
        return;
    }

    if (event.data.type === 'LYPLUS_TIME_UPDATE' && typeof event.data.currentTime === 'number') {
        lastKnownTime = event.data.currentTime;
        LyricsPlusAPI.updateCurrentTick(event.data.currentTime);
    }

    if (event.data.type === 'LYPLUS_PLAYBACK_STATE' && typeof event.data.isPlaying === 'boolean') {
        LyricsPlusAPI.setPlaybackState(event.data.isPlaying);
    }

    if (event.data.type === 'LYPLUS_SONG_CHANGED') {
        currentSongInfo = event.data.songInfo;
        lastKnownTime = 0;
        if (document.querySelector('article[data-testid="lyrics-fullscreen-modal"]')) {
            const artworkUrl = currentSongInfo?.artwork || resolveArtworkUrlFromDOM();
            if (artworkUrl) {
                if (typeof LYPLUS_requestProcessNewArtwork === 'function') {
                    LYPLUS_requestProcessNewArtwork(artworkUrl);
                } else {
                    window.postMessage({
                        type: 'LYPLUS_updateFullScreenAnimatedBg',
                        artworkUrl
                    }, '*');
                }
            }
        }
    }
});