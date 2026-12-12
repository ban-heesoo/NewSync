// ytmusic/index.js

if (typeof LYPLUS_setBgConfig === 'function') {
    LYPLUS_setBgConfig({
        dynamicPlayerSelectors: ['#layout'],
        blurContainerParentSelector: '#layout',
        mutationObserverRootSelector: '#layout',
        artworkSelector: '.image.ytmusic-player-bar, img.ytmusicTrackInfoThumbnail, .ytmusicTrackInfoThumbnail'
    });
}

// This script is the bridge between the generic renderer and the YouTube Music UI

// 1. Platform-specific implementations
const uiConfig = {
    player: 'video',
    patchParent: '#lyplus-patch-container',
    selectors: [
        '#lyplus-patch-container.is-visible',
        '#lyplus-patch-container',
        'ytmusic-tab-renderer.is-visible',
        'ytmusic-tab-renderer',
        'ytmusic-app-layout[is-mweb-modernization-enabled] ytmusic-tab-renderer.is-visible',
        'ytmusic-player-page:not([is-video-truncation-fix-enabled])[player-fullscreened] ytmusic-tab-renderer.is-visible'
    ],
    buttonParent: 'ytmusic-app-layout',
    disableNativeTick: true,
    isPlaying: () => {
        const video = document.querySelector('video');
        return video ? (!video.paused && !video.ended) : false;
    },
    seekTo: (time) => {
        window.postMessage({ type: 'LYPLUS_SEEK_TO', time: time }, '*');
    }
};
let lyricsRendererInstance = null;

function patchTabRenderer() {
    const tabRenderer = document.querySelector('#tab-renderer');

    if (tabRenderer) {
        let patchWrapper = document.getElementById('lyplus-patch-container');

        if (!patchWrapper) {
            console.log('LyricsPlus: Creating wrapper container...');
            patchWrapper = document.createElement('div');
            patchWrapper.id = 'lyplus-patch-container';
            if (window.__lyplusLyricsVisible) {
                patchWrapper.classList.add('is-visible');
            }
            tabRenderer.appendChild(patchWrapper);
        }

        if (!document.getElementById('lyrics-plus-container')) {
            console.log('LyricsPlus: Lyrics container missing, checking for reuse...');

            if (!lyricsRendererInstance) {
                lyricsRendererInstance = new LyricsPlusRenderer(uiConfig);
            }
            window.lyricsRendererInstance = lyricsRendererInstance;
            if (window.__lyplusLyricsVisible) {
                document.getElementById('lyrics-plus-container')?.classList.add('is-visible');
            }
        } else if (lyricsRendererInstance) {
            window.lyricsRendererInstance = lyricsRendererInstance;
        }
    }
}

function getLyricsRendererInstance() {
    patchTabRenderer();
    if (lyricsRendererInstance) {
        window.lyricsRendererInstance = lyricsRendererInstance;
    }
    return lyricsRendererInstance;
}

// Create the global API for other modules to use
const LyricsPlusAPI = {
    displayLyrics: (...args) => lyricsRendererInstance?.displayLyrics(...args),
    displaySongNotFound: (...args) => lyricsRendererInstance?.displaySongNotFound(...args),
    displaySongError: (...args) => lyricsRendererInstance?.displaySongError(...args),
    cleanupLyrics: () => lyricsRendererInstance?.cleanupLyrics(),
    updateDisplayMode: (...args) => lyricsRendererInstance?.updateDisplayMode(...args),
    updateCurrentTick: (...args) => lyricsRendererInstance?.updateCurrentTick(...args),
    setPlaybackState: (...args) => lyricsRendererInstance?.setPlaybackState(...args),
    setTranslationLoading: (...args) => lyricsRendererInstance?.setTranslationLoading(...args),
    showToast: (...args) => lyricsRendererInstance?.showToast(...args),
    setUserOffset: (...args) => lyricsRendererInstance?.setUserOffset(...args),
    setAvailableProviders: (...args) => lyricsRendererInstance?.setAvailableProviders(...args)
};

function injectPlatformCSS() {
    if (document.querySelector('link[data-lyrics-plus-platform-style]')) return;
    const linkElement = document.createElement('link');
    linkElement.rel = 'stylesheet';
    linkElement.type = 'text/css';
    if (!pBrowser?.runtime?.getURL) {
        console.warn('YTMusic: runtime.getURL unavailable, skipping CSS inject');
        return;
    }
    linkElement.href = pBrowser.runtime.getURL('src/modules/ytmusic/style.css');
    linkElement.setAttribute('data-lyrics-plus-platform-style', 'true');
    document.head.appendChild(linkElement);
}

// Function to inject the DOM script
function injectDOMScript() {
    if (!pBrowser?.runtime?.getURL) {
        console.warn('YTMusic: runtime.getURL unavailable, skipping DOM script inject');
        return;
    }
    const script = document.createElement('script');
    script.src = pBrowser.runtime.getURL('src/inject/ytmusic/songTracker.js');
    script.onload = function () {
        this.remove();
    };
    (document.head || document.documentElement).appendChild(script);

    patchTabRenderer();
}

// --- NewSync Fullscreen Song Info ---
function isFullscreenSongMode() {
    const playerPage = document.querySelector('ytmusic-player-page');
    return !!playerPage &&
        playerPage.hasAttribute('player-fullscreened') &&
        !playerPage.hasAttribute('video-mode');
}

function removeSongInfoDisplay() {
    const renderer = lyricsRendererInstance || window.lyricsRendererInstance;
    if (renderer && typeof renderer._removeSongInfoDisplay === 'function') {
        renderer._removeSongInfoDisplay();
        return;
    }

    document.querySelectorAll('.lyrics-song-info').forEach(songInfo => songInfo.remove());
}

function addSongInfoFromDOM() {
    const renderer = getLyricsRendererInstance();
    if (renderer && typeof renderer._addSongInfoFromDOM === 'function') {
        renderer._addSongInfoFromDOM();
    }
}

let lastSongTitle = '';
let lastSongArtist = '';
const TITLE_SEL = '.title.style-scope.ytmusic-player-bar, .ytmusicTrackInfoTitle';
const BYLINE_SEL = '.byline.style-scope.ytmusic-player-bar, .ytmusicTrackInfoByline';

function getCurrentSongInfo() {
    const titleElement = document.querySelector(TITLE_SEL);
    const byline = document.querySelector(BYLINE_SEL);

    if (titleElement && byline) {
        return {
            title: titleElement.textContent.trim(),
            artist: byline.textContent.trim()
        };
    }
    return null;
}

function refreshSongInfoIfNeeded(force = false) {
    if (!isFullscreenSongMode()) {
        lastSongTitle = '';
        lastSongArtist = '';
        removeSongInfoDisplay();
        return;
    }

    const currentSong = getCurrentSongInfo();
    const existingSongInfo = document.querySelector('.lyrics-song-info');
    const songChanged = currentSong &&
        (currentSong.title !== lastSongTitle || currentSong.artist !== lastSongArtist);

    if (currentSong && songChanged) {
        lastSongTitle = currentSong.title;
        lastSongArtist = currentSong.artist;
    }

    if (force || !existingSongInfo || songChanged) {
        addSongInfoFromDOM();
    }
}

function setupSongInfoObserver() {
    const playerPage = document.querySelector('ytmusic-player-page');
    if (!playerPage) {
        setTimeout(setupSongInfoObserver, 500);
        return;
    }

    const immediateObserver = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
            if (
                mutation.type === 'attributes' &&
                (mutation.attributeName === 'player-fullscreened' ||
                    mutation.attributeName === 'video-mode')
            ) {
                refreshSongInfoIfNeeded(true);
            }
        }
    });

    immediateObserver.observe(playerPage, {
        attributes: true,
        attributeFilter: ['player-fullscreened', 'video-mode']
    });
}

setupSongInfoObserver();

const globalSongInfoObserver = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
        if (
            mutation.type === 'attributes' &&
            (mutation.attributeName === 'player-fullscreened' ||
                mutation.attributeName === 'video-mode')
        ) {
            refreshSongInfoIfNeeded(true);
        }
    }
});

function setupGlobalSongInfoObserver() {
    if (!document.body) {
        setTimeout(setupGlobalSongInfoObserver, 100);
        return;
    }

    globalSongInfoObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['player-fullscreened', 'video-mode']
    });
}

setupGlobalSongInfoObserver();

let fullscreenSongInfoInterval = null;
function startFullscreenSongInfoCheck() {
    if (fullscreenSongInfoInterval) return;

    fullscreenSongInfoInterval = setInterval(() => {
        refreshSongInfoIfNeeded(false);
    }, 100);
}

setTimeout(startFullscreenSongInfoCheck, 2000);

window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data) {
        return;
    }

    if (event.data.type === 'LYPLUS_TIME_UPDATE' && typeof event.data.currentTime === 'number') {
        LyricsPlusAPI.updateCurrentTick(event.data.currentTime);
    }

    if (event.data.type === 'LYPLUS_SONG_CHANGED' && event.data.songInfo?.duration) {
        refreshSongInfoIfNeeded(true);
        if (window.AnimatedArtManager && typeof window.AnimatedArtManager.handleSongChange === 'function') {
            window.AnimatedArtManager.handleSongChange(event.data.songInfo);
        }
    }
});

// --- Fullscreen Cursor Auto-Hide ---
const CURSOR_IDLE_DELAY = 2000;
const FULLSCREEN_SELECTOR = [
    'ytmusic-app-layout[player-fullscreened]',
    'ytmusic-app-layout[player-ui-state="FULLSCREEN"]',
    'ytmusic-player-page[player-fullscreened]',
    '#layout[player-ui-state="FULLSCREEN"]'
].join(',');

let isFullscreen = false;
let cursorHidden = false;
let idleTimer = 0;
let lastActivity = 0;
let activityAbort = null;
let fsCheckQueued = false;

function computeFullscreen() {
    return !!(
        document.fullscreenElement ||
        document.webkitFullscreenElement ||
        document.querySelector(FULLSCREEN_SELECTOR)
    );
}

function setCursorHidden(hidden) {
    if (cursorHidden === hidden) return;
    cursorHidden = hidden;
    document.documentElement.classList.toggle('lyplus-hide-cursor', hidden);
    document.body?.classList.toggle('lyplus-hide-cursor', hidden);
}

function checkIdle() {
    idleTimer = 0;
    const remaining = CURSOR_IDLE_DELAY - (performance.now() - lastActivity);
    if (remaining > 16) {
        idleTimer = setTimeout(checkIdle, remaining);
        return;
    }
    if (isFullscreen) setCursorHidden(true);
}

function onActivity() {
    lastActivity = performance.now();
    if (cursorHidden) setCursorHidden(false);
    if (!idleTimer) idleTimer = setTimeout(checkIdle, CURSOR_IDLE_DELAY);
}

function applyFullscreenState() {
    fsCheckQueued = false;
    const next = computeFullscreen();
    if (next === isFullscreen) return;
    isFullscreen = next;

    if (next) {
        activityAbort = new AbortController();
        const opts = { passive: true, signal: activityAbort.signal };
        window.addEventListener('pointermove', onActivity, opts);
        window.addEventListener('pointerdown', onActivity, opts);
        window.addEventListener('keydown', onActivity, opts);
        window.addEventListener('wheel', onActivity, opts);
        window.addEventListener('blur', () => setCursorHidden(false), opts);
        onActivity();
    } else {
        activityAbort?.abort();
        activityAbort = null;
        clearTimeout(idleTimer);
        idleTimer = 0;
        setCursorHidden(false);
    }
}

function queueFullscreenCheck() {
    if (fsCheckQueued) return;
    fsCheckQueued = true;
    requestAnimationFrame(applyFullscreenState);
}

function initFullscreenCursorManager() {
    document.addEventListener('fullscreenchange', queueFullscreenCheck, { passive: true });
    document.addEventListener('webkitfullscreenchange', queueFullscreenCheck, { passive: true });

    new MutationObserver(queueFullscreenCheck).observe(document.documentElement, {
        attributes: true,
        subtree: true,
        attributeFilter: ['player-fullscreened', 'player-ui-state']
    });

    applyFullscreenState();
}

initFullscreenCursorManager();

function initPlayerBarEmDashSeparator() {
    const replaceBullets = (root) => {
        if (!root) return;
        const spans = root.querySelectorAll('span[dir="auto"].style-scope.yt-formatted-string');
        for (const span of spans) {
            if (span.textContent.trim() === '•') {
                span.textContent = ' — ';
            }
        }
    };

    const attach = () => {
        const byline = document.querySelector('ytmusic-player-bar .byline, ytmusic-player-bar .subtitle');
        if (!byline) {
            setTimeout(attach, 500);
            return;
        }
        replaceBullets(byline);
        new MutationObserver(() => replaceBullets(byline)).observe(byline, {
            childList: true,
            subtree: true,
            characterData: true
        });
    };

    attach();
}

initPlayerBarEmDashSeparator();

// ============================================================================
// FULLSCREEN CORNER GLASS PILLS (Top-Left: Exit + Mini Player | Bottom-Right: Lyrics + Queue)
// ============================================================================
function initFullscreenCornerPills() {
    if (document.getElementById('ns-fs-pill-tl')) return;

    const SVG_CLOSE = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>`;
    const SVG_MINI = `<svg viewBox="0 0 24 24" width="22" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><rect x="11" y="11" width="7" height="6" rx="1.5" fill="currentColor" stroke="none"/></svg>`;
    const SVG_LYRICS = `<svg viewBox="0 0 138 130" width="20" height="19" fill="none"><path d="M38.4375 129.312C34.0625 129.312 31.625 126.188 31.625 121.375V105.125H28.625C10 105.125 0 94.875 0 76.5V28.625C0 10.25 10 0 28.625 0H109.125C127.75 0 137.75 10.3125 137.75 28.625V76.5C137.75 94.8125 127.75 105.125 109.125 105.125H69L47.4375 124.312C43.625 127.688 41.5 129.312 38.4375 129.312ZM41 117.875L61 98C63.375 95.5625 65.125 95.0625 68.625 95.0625H109.125C121.688 95.0625 127.688 88.625 127.688 76.4375V28.625C127.688 16.4375 121.688 10.0625 109.125 10.0625H28.625C16 10.0625 10.0625 16.4375 10.0625 28.625V76.4375C10.0625 88.625 16 95.0625 28.625 95.0625H36.3125C39.6875 95.0625 41 96.375 41 99.75V117.875ZM39.75 46.125C39.75 38.9375 45.25 33.875 52.5 33.875C60.3125 33.875 65.625 40.125 65.625 48.3125C65.625 63.625 53.375 70.875 47.25 70.875C45.5625 70.875 44.3125 69.625 44.3125 68.125C44.3125 66.6875 44.9375 65.625 47.1875 65.0625C51.125 64.0625 55.75 60.875 57.9375 55.9375H57.4375C55.875 57.875 53.375 58.3125 50.875 58.3125C44.0625 58.3125 39.75 52.9375 39.75 46.125ZM72.25 46.125C72.25 38.9375 77.75 33.875 85 33.875C92.8125 33.875 98.125 40.125 98.125 48.3125C98.125 63.625 85.875 70.875 79.75 70.875C78.0625 70.875 76.8125 69.625 76.8125 68.125C76.8125 66.6875 77.4375 65.625 79.6875 65.0625C83.625 64.0625 88.25 60.875 90.4375 55.9375H89.9375C88.375 57.875 85.875 58.3125 83.375 58.3125C76.5625 58.3125 72.25 52.9375 72.25 46.125Z" fill="currentColor"/></svg>`;
    const SVG_QUEUE = `<svg viewBox="0 0 126 92" width="20" height="15" fill="none"><path d="M7.875 15.6875C3.5 15.6875 0 12.1875 0 7.875C0 3.5 3.5 0 7.875 0C12.25 0 15.75 3.5 15.75 7.875C15.75 12.1875 12.25 15.6875 7.875 15.6875ZM35.5 12.875C32.625 12.875 30.4375 10.6875 30.4375 7.875C30.4375 5 32.625 2.8125 35.5 2.8125H120.875C123.688 2.8125 125.938 5 125.938 7.875C125.938 10.6875 123.688 12.875 120.875 12.875H35.5ZM7.875 53.5C3.5 53.5 0 50 0 45.625C0 41.25 3.5 37.75 7.875 37.75C12.25 37.75 15.75 41.25 15.75 45.625C15.75 50 12.25 53.5 7.875 53.5ZM35.5 50.6875C32.625 50.6875 30.4375 48.4375 30.4375 45.625C30.4375 42.8125 32.625 40.625 35.5 40.625H120.875C123.688 40.625 125.938 42.8125 125.938 45.625C125.938 48.4375 123.688 50.6875 120.875 50.6875H35.5ZM7.875 91.3125C3.5 91.3125 0 87.75 0 83.4375C0 79.0625 3.5 75.5625 7.875 75.5625C12.25 75.5625 15.75 79.0625 15.75 83.4375C15.75 87.75 12.25 91.3125 7.875 91.3125ZM35.5 88.4375C32.625 88.4375 30.4375 86.25 30.4375 83.4375C30.4375 80.5625 32.625 78.375 35.5 78.375H120.875C123.688 78.375 125.938 80.5625 125.938 83.4375C125.938 86.25 123.688 88.4375 120.875 88.4375H35.5Z" fill="currentColor"/></svg>`;
    const SVG_LIKE = `<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M7.06988 18.8232C7.47034 19.1215 7.95786 19.0298 8.49621 18.642L11.9992 16.1223L15.5027 18.642C16.0415 19.0293 16.529 19.1215 16.93 18.8232C17.3215 18.5328 17.4034 18.0486 17.1888 17.4446L15.8048 13.414L19.3379 10.9307C19.8763 10.5591 20.1116 10.1252 19.9497 9.66003C19.7911 9.20266 19.3464 8.9795 18.689 8.98734L14.3592 9.01961L13.0416 4.9604C12.8392 4.34165 12.4957 4 11.9992 4C11.5079 4 11.1639 4.34165 10.9583 4.9604L9.64066 9.02007L5.30661 8.98734C4.65297 8.9795 4.21157 9.20266 4.05016 9.65588C3.88781 10.1252 4.12686 10.5591 4.66191 10.9307L8.19457 13.414L6.81106 17.4446C6.59647 18.0486 6.67788 18.5328 7.06988 18.8232ZM8.67832 16.6627C8.66797 16.6489 8.66515 16.6392 8.67503 16.606L9.88678 13.3748C10.0458 12.9281 10.0261 12.7261 9.58796 12.4435L6.67176 10.5245C6.64682 10.5061 6.63647 10.4918 6.64165 10.4775C6.64635 10.4637 6.66141 10.4595 6.69482 10.4595L10.2054 10.5803C10.6901 10.5923 10.8825 10.4826 11.0129 10.0201L11.9658 6.71198C11.9752 6.67925 11.9846 6.66818 11.9992 6.66818C12.0138 6.66818 12.0232 6.67925 12.0336 6.71198L12.987 10.0201C13.1173 10.4826 13.3131 10.5923 13.802 10.5803L17.3088 10.4595C17.3422 10.4595 17.3573 10.4637 17.362 10.478C17.3667 10.4918 17.3568 10.5019 17.3318 10.5245L14.4114 12.4472C13.9775 12.7303 13.9535 12.9281 14.1159 13.3748L15.3248 16.606C15.3342 16.6392 15.3319 16.6493 15.3215 16.6627C15.3112 16.6761 15.2966 16.6627 15.2721 16.6475L12.5084 14.5197C12.1192 14.2209 11.8844 14.2209 11.491 14.5197L8.7315 16.6475C8.70703 16.6627 8.69244 16.6761 8.67832 16.6627Z"/></svg>`;
    const SVG_LIKE_FILLED = `<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M12 24C18.5648 24 24 18.5528 24 12C24 5.4352 18.5528 0 11.988 0C5.4352 0 0 5.4352 0 12C0 18.5528 5.4472 24 12 24ZM8.5176 18.2704C7.8116 18.8116 7.0588 18.2588 7.3412 17.4236L8.706 13.3176L5.1884 10.8116C4.5296 10.3296 4.7528 9.3884 5.6472 9.4L9.9648 9.4352L11.2824 5.306C11.5412 4.494 12.4584 4.494 12.7176 5.306L14.0352 9.4352L18.3528 9.4C19.2588 9.388 19.4588 10.3412 18.8116 10.8L15.294 13.3176L16.6704 17.4236C16.9412 18.2588 16.2 18.8116 15.4824 18.2704L12 15.7296L8.5176 18.2704Z"/></svg>`;
    const SVG_MORE = `<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M8.121 11.55C8.121 10.68 7.434 10 6.557 10C5.695 10 5 10.695 5 11.55C5 12.398 5.695 13.1 6.557 13.1C7.412 13.1 8.121 12.398 8.121 11.55ZM13.558 11.55C13.558 10.68 12.878 10 12.016 10C11.8125 10 11.6109 10.0401 11.4228 10.118C11.2348 10.1959 11.0639 10.3101 10.92 10.454C10.7761 10.5979 10.6619 10.7688 10.584 10.9568C10.5061 11.1449 10.466 11.3465 10.466 11.55C10.466 12.398 11.161 13.1 12.016 13.1C12.864 13.1 13.558 12.398 13.558 11.55ZM19.032 11.55C19.032 10.68 18.345 10 17.475 10C16.605 10 15.911 10.695 15.911 11.55C15.911 12.398 16.605 13.1 17.475 13.1C18.323 13.1 19.032 12.398 19.032 11.55Z"/></svg>`;
    const SVG_SHUFFLE = `<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M16.767 18.792C16.9461 18.7869 17.1184 18.7225 17.257 18.609L19.837 16.435C20.153 16.169 20.153 15.754 19.837 15.48L17.257 13.297C17.1184 13.1835 16.9461 13.1191 16.767 13.114C16.352 13.114 16.094 13.372 16.094 13.787V15.032H14.932C14.193 15.032 13.737 14.799 13.214 14.185L11.687 12.384L13.214 10.574C13.754 9.944 14.16 9.727 14.891 9.727H16.094V11.006C16.094 11.413 16.352 11.67 16.767 11.67C16.9451 11.6681 17.1176 11.6069 17.257 11.496L19.837 9.321C20.153 9.055 20.153 8.631 19.837 8.366L17.257 6.183C17.1204 6.06602 16.9468 6.00119 16.767 6C16.352 6 16.094 6.258 16.094 6.665V8.051H14.882C13.654 8.051 12.89 8.391 12.019 9.437L10.607 11.105L9.138 9.354C8.333 8.408 7.569 8.051 6.391 8.051H4.896C4.366 8.051 4 8.399 4 8.889C4 9.379 4.365 9.727 4.896 9.727H6.333C7.03 9.727 7.495 9.952 8.018 10.574L9.537 12.375L8.017 14.185C7.487 14.808 7.063 15.032 6.374 15.032H4.896C4.366 15.032 4 15.38 4 15.87C4 16.36 4.365 16.708 4.896 16.708H6.432C7.611 16.708 8.333 16.352 9.138 15.405L10.616 13.654L12.06 15.372C12.882 16.352 13.687 16.708 14.882 16.708H16.094V18.12C16.094 18.535 16.352 18.792 16.767 18.792Z"/></svg>`;
    const SVG_REPEAT = `<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M5.855 12.624C5.96792 12.6249 6.0799 12.6035 6.1845 12.561C6.28909 12.5184 6.38424 12.4556 6.46446 12.3761C6.54468 12.2967 6.60838 12.2021 6.65189 12.0979C6.6954 11.9937 6.71787 11.8819 6.718 11.769V11.321C6.718 10.317 7.424 9.644 8.503 9.644H13.508V11.006C13.508 11.413 13.766 11.67 14.181 11.67C14.3611 11.6702 14.5352 11.6052 14.671 11.487L17.252 9.321C17.568 9.055 17.568 8.631 17.252 8.366L14.671 6.183C14.5352 6.06478 14.3611 5.99977 14.181 6C13.766 6 13.509 6.258 13.509 6.665V7.959H8.628C6.411 7.959 5 9.213 5 11.172V11.769C5 12.243 5.382 12.624 5.855 12.624ZM10.719 18.576C11.126 18.576 11.383 18.319 11.383 17.912V16.609H16.264C18.489 16.609 19.892 15.355 19.892 13.396V12.799C19.892 12.5722 19.8019 12.3548 19.6416 12.1944C19.4812 12.0341 19.2638 11.944 19.037 11.944C18.8102 11.944 18.5928 12.0341 18.4324 12.1944C18.2721 12.3548 18.182 12.5722 18.182 12.799V13.247C18.182 14.251 17.468 14.924 16.389 14.924H11.383V13.571C11.383 13.164 11.126 12.907 10.719 12.907C10.5366 12.9065 10.3601 12.9711 10.221 13.089L7.648 15.264C7.324 15.521 7.333 15.944 7.648 16.21L10.221 18.402C10.3628 18.5142 10.5382 18.5754 10.719 18.576Z"/></svg>`;
    const SVG_REPEAT_ONE = `<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M19.061 10.714C19.534 10.714 19.808 10.457 19.808 9.943V6.904C19.808 6.364 19.451 6 18.92 6C18.48 6 18.222 6.14 17.882 6.398L17.044 7.054C16.844 7.204 16.778 7.353 16.778 7.527C16.778 7.784 16.968 7.992 17.276 7.992C17.409 7.992 17.516 7.95 17.625 7.867L18.239 7.353H18.297V9.943C18.297 10.457 18.571 10.714 19.061 10.714ZM5.854 12.674C5.96759 12.6771 6.08064 12.6572 6.18629 12.6154C6.29195 12.5735 6.38803 12.5107 6.4687 12.4307C6.54938 12.3507 6.61298 12.2551 6.65566 12.1498C6.69834 12.0445 6.71921 11.9316 6.717 11.818V11.37C6.717 10.366 7.423 9.693 8.502 9.693H11.905V11.055C11.905 11.462 12.163 11.719 12.578 11.719C12.7581 11.7192 12.9322 11.6542 13.068 11.536L15.649 9.37C15.965 9.104 15.965 8.68 15.649 8.415L13.069 6.232C12.9332 6.11378 12.7591 6.04877 12.579 6.049C12.164 6.049 11.906 6.307 11.906 6.714V8.008H8.628C6.411 8.008 5 9.262 5 11.221V11.818C5 12.308 5.374 12.673 5.855 12.673L5.854 12.674ZM10.718 18.625C11.125 18.625 11.382 18.368 11.382 17.961V16.658H16.263C18.488 16.658 19.891 15.404 19.891 13.445V12.848C19.8933 12.7351 19.8728 12.6229 19.8306 12.5181C19.7885 12.4133 19.7256 12.3181 19.6457 12.2383C19.5659 12.1584 19.4707 12.0955 19.3659 12.0534C19.2611 12.0112 19.1489 11.9907 19.036 11.993C18.9229 11.99 18.8104 12.01 18.7053 12.0519C18.6002 12.0938 18.5047 12.1567 18.4247 12.2367C18.3447 12.3167 18.2818 12.4122 18.2399 12.5173C18.198 12.6224 18.178 12.7349 18.181 12.848V13.296C18.181 14.3 17.467 14.973 16.388 14.973H11.382V13.62C11.382 13.213 11.125 12.956 10.718 12.956C10.5356 12.9555 10.3591 13.0201 10.22 13.138L7.647 15.313C7.323 15.57 7.332 15.993 7.647 16.259L10.22 18.451C10.3618 18.5631 10.5372 18.6244 10.718 18.625Z"/></svg>`;
    const SVG_PREV = `<svg viewBox="0 0 36 24" width="34" height="22" fill="currentColor"><path d="M16.6 4.4c1.1-.7 2.4.1 2.4 1.4v12.4c0 1.3-1.3 2.1-2.4 1.4L4.8 13.4c-1-.6-1-2.2 0-2.8L16.6 4.4zm15 0c1.1-.7 2.4.1 2.4 1.4v12.4c0 1.3-1.3 2.1-2.4 1.4L19.8 13.4c-1-.6-1-2.2 0-2.8L31.6 4.4z"/></svg>`;
    const SVG_NEXT = `<svg viewBox="0 0 36 24" width="34" height="22" fill="currentColor"><path d="M19.4 4.4c-1.1-.7-2.4.1-2.4 1.4v12.4c0 1.3 1.3 2.1 2.4 1.4l11.8-6.2c1-.6 1-2.2 0-2.8L19.4 4.4zm-15 0C3.3 3.7 2 4.5 2 5.8v12.4c0 1.3 1.3 2.1 2.4 1.4l11.8-6.2c1-.6 1-2.2 0-2.8L4.4 4.4z"/></svg>`;
    const SVG_PAUSE = `<svg viewBox="0 0 36 36" width="34" height="34" fill="currentColor"><rect x="6" y="4" width="9" height="28" rx="3"/><rect x="21" y="4" width="9" height="28" rx="3"/></svg>`;
    const SVG_PLAY = `<svg viewBox="0 0 36 36" width="34" height="34" fill="currentColor"><path d="M9.5 5.2c0-1.9 2.1-3.1 3.7-2.1l18.3 11.8c1.5 1 1.5 3.2 0 4.2L13.2 30.9c-1.6 1-3.7-.2-3.7-2.1V5.2z"/></svg>`;
    const SVG_VOL_HIGH = `<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M9.91518 18.9157C10.445 18.9157 10.8268 18.5261 10.8268 18.004V5.57617C10.8268 5.05413 10.445 4.62558 9.89958 4.62558C9.5178 4.62558 9.26066 4.78921 8.84771 5.17878L5.39598 8.42793C5.34144 8.47467 5.27911 8.49805 5.20119 8.49805H2.87146C1.77283 8.49805 1.18066 9.09801 1.18066 10.2746V13.29C1.18066 14.4587 1.77283 15.0587 2.87146 15.0587H5.20119C5.27911 15.0587 5.34144 15.0821 5.39598 15.1288L8.84771 18.4091C9.2217 18.7598 9.53339 18.9157 9.91518 18.9157ZM14.1853 15.1837C14.4502 15.3707 14.832 15.3161 15.058 15.0045C15.6657 14.1863 16.0319 12.9864 16.0319 11.7631C16.0319 10.5398 15.6657 9.3477 15.058 8.52177C14.832 8.2101 14.458 8.15556 14.1853 8.33476C13.8503 8.56852 13.8035 8.96589 14.0529 9.30095C14.5048 9.90871 14.7775 10.8359 14.7775 11.7631C14.7775 12.6903 14.4892 13.6175 14.0451 14.2331C13.8113 14.5681 13.8503 14.9499 14.1853 15.1837ZM17.2941 17.2874C17.5979 17.49 17.9719 17.4121 18.1901 17.1004C19.2186 15.6668 19.8186 13.7578 19.8186 11.763C19.8186 9.76058 19.2342 7.84392 18.1901 6.41779C17.9641 6.11391 17.5979 6.036 17.2941 6.23859C16.9979 6.44117 16.9511 6.82295 17.1849 7.15802C18.0342 8.4047 18.5641 10.0409 18.5641 11.763C18.5641 13.4851 18.042 15.1369 17.1849 16.368C16.959 16.7031 16.9979 17.0848 17.2941 17.2874ZM20.4339 19.4144C20.7223 19.6092 21.1041 19.5313 21.3301 19.2118C22.7715 17.1782 23.5897 14.5446 23.5897 11.7628C23.5897 8.98109 22.7481 6.35534 21.3301 4.31384C21.1042 3.98658 20.7223 3.90865 20.4339 4.11126C20.1379 4.32163 20.0912 4.70342 20.3171 5.03069C21.5715 6.87734 22.3507 9.24606 22.3507 11.7627C22.3507 14.2794 21.6028 16.6872 20.3171 18.4947C20.0912 18.8219 20.1379 19.204 20.4339 19.4144Z"/></svg>`;
    const SVG_VOL_MUTE = `<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M9.91518 18.9157C10.445 18.9157 10.8268 18.5261 10.8268 18.004V5.57617C10.8268 5.05413 10.445 4.62558 9.89958 4.62558C9.5178 4.62558 9.26066 4.78921 8.84771 5.17878L5.39598 8.42793C5.34144 8.47467 5.27911 8.49805 5.20119 8.49805H2.87146C1.77283 8.49805 1.18066 9.09801 1.18066 10.2746V13.29C1.18066 14.4587 1.77283 15.0587 2.87146 15.0587H5.20119C5.27911 15.0587 5.34144 15.0821 5.39598 15.1288L8.84771 18.4091C9.2217 18.7598 9.53339 18.9157 9.91518 18.9157Z"/></svg>`;

    // Top-left glass pill: Exit Fullscreen + Mini Lyric Player
    const pillTL = document.createElement('div');
    pillTL.id = 'ns-fs-pill-tl';
    pillTL.className = 'ns-fs-pill ns-fs-pill-tl';
    pillTL.innerHTML = `
        <button type="button" class="ns-fs-btn" data-action="exit-fs" title="Keluar dari Fullscreen" aria-label="Keluar dari Fullscreen">${SVG_CLOSE}</button>
        <button type="button" class="ns-fs-btn" data-action="mini-player" title="Mini Lyric Player" aria-label="Mini Lyric Player">${SVG_MINI}</button>
    `;

    // Bottom-right glass pill: Lyrics + Queue with circular selected indicator
    const pillBR = document.createElement('div');
    pillBR.id = 'ns-fs-pill-br';
    pillBR.className = 'ns-fs-pill ns-fs-pill-br';
    pillBR.setAttribute('data-selected', 'lyrics');
    pillBR.innerHTML = `
        <span class="ns-fs-pill-indicator" aria-hidden="true"></span>
        <button type="button" class="ns-fs-btn is-selected" data-action="lyrics" title="Lirik" aria-label="Lirik" aria-pressed="true">${SVG_LYRICS}</button>
        <button type="button" class="ns-fs-btn" data-action="queue" title="Antrean (Up Next)" aria-label="Antrean" aria-pressed="false">${SVG_QUEUE}</button>
    `;

    // Album-art actions (Like + More) aligned below album art right edge (Figma 19:5 & 19:6)
    const artActions = document.createElement('div');
    artActions.id = 'ns-fs-art-actions';
    artActions.className = 'ns-fs-art-actions';
    artActions.innerHTML = `
        <button type="button" class="ns-fs-circle-btn" data-action="like" title="Suka" aria-label="Suka" aria-pressed="false">${SVG_LIKE}</button>
        <button type="button" class="ns-fs-circle-btn" data-action="more" title="Opsi lainnya" aria-label="Opsi lainnya">${SVG_MORE}</button>
    `;

    // Fullscreen playback controls below album art & song info (Figma 23:2)
    const fsControls = document.createElement('div');
    fsControls.id = 'ns-fs-player-controls';
    fsControls.className = 'ns-fs-player-controls';
    fsControls.innerHTML = `
        <div class="ns-fs-progress-wrap" role="slider" aria-label="Progres lagu" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" tabindex="0">
            <div class="ns-fs-progress-track">
                <div class="ns-fs-progress-fill"></div>
            </div>
        </div>
        <div class="ns-fs-time-row">
            <span class="ns-fs-time-current">0:00</span>
            <span class="ns-fs-time-total">0:00</span>
        </div>
        <div class="ns-fs-transport-row">
            <button type="button" class="ns-fs-ctrl-btn ns-fs-ctrl-side" data-action="shuffle" title="Acak" aria-label="Acak">${SVG_SHUFFLE}</button>
            <div class="ns-fs-transport-center">
                <button type="button" class="ns-fs-ctrl-btn ns-fs-ctrl-skip" data-action="prev" title="Sebelumnya" aria-label="Sebelumnya">${SVG_PREV}</button>
                <button type="button" class="ns-fs-ctrl-btn ns-fs-ctrl-play" data-action="play-pause" title="Putar / Jeda" aria-label="Putar atau jeda">${SVG_PAUSE}</button>
                <button type="button" class="ns-fs-ctrl-btn ns-fs-ctrl-skip" data-action="next" title="Berikutnya" aria-label="Berikutnya">${SVG_NEXT}</button>
            </div>
            <button type="button" class="ns-fs-ctrl-btn ns-fs-ctrl-side" data-action="repeat" title="Ulangi" aria-label="Ulangi">${SVG_REPEAT}</button>
        </div>
    `;

    // Top-right glass pill: Volume slider + speaker icon (Figma 46:9)
    const pillTR = document.createElement('div');
    pillTR.id = 'ns-fs-pill-tr';
    pillTR.className = 'ns-fs-pill ns-fs-pill-tr';
    pillTR.innerHTML = `
        <div class="ns-fs-vol-slider" role="slider" aria-label="Volume" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100" tabindex="0">
            <div class="ns-fs-vol-track">
                <div class="ns-fs-vol-fill"></div>
            </div>
            <div class="ns-fs-vol-thumb"></div>
        </div>
        <button type="button" class="ns-fs-vol-btn" data-action="mute" title="Bisukan / Suarakan" aria-label="Volume">${SVG_VOL_HIGH}</button>
    `;

    document.body.appendChild(pillTL);
    document.body.appendChild(pillTR);
    document.body.appendChild(pillBR);
    document.body.appendChild(artActions);
    document.body.appendChild(fsControls);

    const getNativeLikeBtn = () => document.querySelector('ytmusic-player-bar ytmusic-like-button-renderer #button-shape-like button, ytmusic-player-bar ytmusic-like-button-renderer .like button');
    const getNativeMoreBtn = () => document.querySelector('ytmusic-player-bar ytmusic-menu-renderer #button-shape button, ytmusic-player-bar ytmusic-menu-renderer yt-icon-button button');

    const syncLikeState = () => {
        const nativeLike = getNativeLikeBtn();
        const isLiked = nativeLike?.getAttribute('aria-pressed') === 'true';
        const btnLike = artActions.querySelector('[data-action="like"]');
        if (btnLike) {
            btnLike.classList.toggle('is-liked', Boolean(isLiked));
            btnLike.setAttribute('aria-pressed', String(Boolean(isLiked)));
            const nextState = isLiked ? 'liked' : 'unliked';
            if (btnLike.dataset.iconState !== nextState) {
                btnLike.innerHTML = isLiked ? SVG_LIKE_FILLED : SVG_LIKE;
                btnLike.dataset.iconState = nextState;
            }
        }
    };

    const positionArtActions = () => {
        const artEl = document.querySelector('ytmusic-player-page #player, ytmusic-player-page #song-image, ytmusic-player');
        if (!artEl) return;
        const rect = artEl.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;

        // Keep search bar horizontally centered with the album art when player page is open
        const isPlayerOpen = Boolean(document.querySelector('ytmusic-app-layout[player-page-open]'));
        if (isPlayerOpen) {
            document.documentElement.style.setProperty('--ns-art-center-x', `${Math.round(rect.left + rect.width / 2)}px`);
        } else {
            document.documentElement.style.removeProperty('--ns-art-center-x');
        }

        // Vertically center Like & More with .lyrics-song-info right below album art
        const songInfoEl = document.querySelector('.lyrics-song-info');
        let targetTop = rect.bottom + 24;
        if (songInfoEl) {
            const sRect = songInfoEl.getBoundingClientRect();
            if (sRect.height > 0 && sRect.top >= rect.bottom - 10) {
                targetTop = (sRect.top + sRect.bottom) / 2 - 15;
            }
        }
        artActions.style.top = `${Math.round(targetTop)}px`;
        artActions.style.left = `${Math.round(rect.right)}px`;

        // Position fullscreen playback controls right below song info, matching album art width
        let controlsTop = rect.bottom + 94;
        if (songInfoEl) {
            const sRect = songInfoEl.getBoundingClientRect();
            if (sRect.height > 0 && sRect.bottom >= rect.bottom) {
                controlsTop = sRect.bottom + 18;
            }
        }
        fsControls.style.top = `${Math.round(controlsTop)}px`;
        fsControls.style.left = `${Math.round(rect.left)}px`;
        fsControls.style.width = `${Math.round(rect.width)}px`;
    };

    const formatFsTime = (sec) => {
        if (!Number.isFinite(sec) || sec < 0) return '0:00';
        const total = Math.floor(sec);
        const mins = Math.floor(total / 60);
        const secs = total % 60;
        return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
    };

    const progressWrap = fsControls.querySelector('.ns-fs-progress-wrap');
    const progressFill = fsControls.querySelector('.ns-fs-progress-fill');
    const timeCurrentEl = fsControls.querySelector('.ns-fs-time-current');
    const timeTotalEl = fsControls.querySelector('.ns-fs-time-total');
    const btnPlayPause = fsControls.querySelector('[data-action="play-pause"]');
    const btnShuffle = fsControls.querySelector('[data-action="shuffle"]');
    const btnRepeat = fsControls.querySelector('[data-action="repeat"]');

    const getMainMediaVideo = () =>
        document.querySelector('video.video-stream.html5-main-video')
        || document.querySelector('#movie_player video')
        || document.querySelector('ytmusic-player video');

    const volSliderEl = pillTR.querySelector('.ns-fs-vol-slider');
    const volFillEl = pillTR.querySelector('.ns-fs-vol-fill');
    const volThumbEl = pillTR.querySelector('.ns-fs-vol-thumb');
    const volMuteBtn = pillTR.querySelector('[data-action="mute"]');
    let isDraggingFsVol = false;

    const renderFsVolumeUI = (vol, muted) => {
        const effective = muted ? 0 : Math.min(1, Math.max(0, Number.isFinite(vol) ? vol : 1));
        const pct = Math.round(effective * 100);
        if (volFillEl) volFillEl.style.width = `${pct}%`;
        if (volThumbEl) volThumbEl.style.left = `calc(${pct}% - ${Math.round(effective * 28)}px)`;
        volSliderEl?.setAttribute('aria-valuenow', String(pct));
        if (volMuteBtn) {
            const iconKey = effective === 0 ? 'mute' : 'high';
            if (volMuteBtn.dataset.icon !== iconKey) {
                volMuteBtn.innerHTML = iconKey === 'mute' ? SVG_VOL_MUTE : SVG_VOL_HIGH;
                volMuteBtn.dataset.icon = iconKey;
            }
        }
    };

    const getNativeVolSlider = () => document.querySelector('ytmusic-player-bar #volume-slider');
    const getNativeVolMuteBtn = () => document.querySelector('ytmusic-player-bar .volume button, ytmusic-player-bar yt-icon-button.volume');

    const applyNativeVolume = (vol) => {
        const clamped = Math.min(1, Math.max(0, vol));
        const pct = Math.round(clamped * 100);
        const player = document.getElementById('movie_player');
        if (player && typeof player.setVolume === 'function') {
            if (pct === 0 && typeof player.mute === 'function') {
                player.mute();
            } else {
                if (typeof player.unMute === 'function') player.unMute();
                player.setVolume(pct);
            }
        }
        const nativeSlider = getNativeVolSlider();
        if (nativeSlider) {
            nativeSlider.value = pct;
            nativeSlider.setAttribute('value', String(pct));
            nativeSlider.setAttribute('aria-valuenow', String(pct));
            nativeSlider.dispatchEvent(new CustomEvent('immediate-value-changed', { detail: { value: pct }, bubbles: true, composed: true }));
            nativeSlider.dispatchEvent(new CustomEvent('value-change', { detail: { value: pct }, bubbles: true, composed: true }));
            nativeSlider.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
        }
        const video = getMainMediaVideo();
        if (video) {
            video.muted = pct === 0;
            video.volume = clamped;
        }
    };

    const setFsVolFromPointer = (clientX) => {
        if (!volSliderEl) return;
        const rect = volSliderEl.getBoundingClientRect();
        if (rect.width <= 0) return;
        const vol = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
        applyNativeVolume(vol);
        renderFsVolumeUI(vol, vol === 0);
    };

    volSliderEl?.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        isDraggingFsVol = true;
        pillTR.classList.add('is-dragging');
        volSliderEl.setPointerCapture?.(e.pointerId);
        setFsVolFromPointer(e.clientX);
    });
    volSliderEl?.addEventListener('pointermove', (e) => {
        if (!isDraggingFsVol) return;
        setFsVolFromPointer(e.clientX);
    });
    volSliderEl?.addEventListener('pointerup', (e) => {
        if (!isDraggingFsVol) return;
        isDraggingFsVol = false;
        pillTR.classList.remove('is-dragging');
        volSliderEl.releasePointerCapture?.(e.pointerId);
    });
    volMuteBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        const video = getMainMediaVideo();
        if (video) {
            video.muted = !video.muted;
            if (!video.muted && video.volume === 0) {
                video.volume = 0.5;
            }
            renderFsVolumeUI(video.volume, video.muted);
        }
    });

    let isScrubbingFs = false;
    const syncPlaybackControls = () => {
        if (!fsControls.classList.contains('is-visible')) return;
        const video = getMainMediaVideo();
        if (video && !isDraggingFsVol) {
            renderFsVolumeUI(video.volume, video.muted);
        }
        if (video && !isScrubbingFs) {
            const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
            const cur = Number.isFinite(video.currentTime) ? video.currentTime : 0;
            const pct = dur > 0 ? Math.min(100, Math.max(0, (cur / dur) * 100)) : 0;
            progressFill.style.width = `${pct.toFixed(2)}%`;
            progressWrap.setAttribute('aria-valuenow', String(Math.round(pct)));
            timeCurrentEl.textContent = formatFsTime(cur);
            timeTotalEl.textContent = formatFsTime(dur);

            const isPlaying = !video.paused && !video.ended;
            const playState = isPlaying ? 'playing' : 'paused';
            if (btnPlayPause.dataset.state !== playState) {
                btnPlayPause.innerHTML = isPlaying ? SVG_PAUSE : SVG_PLAY;
                btnPlayPause.dataset.state = playState;
            }
        }

        const nativeShuffle = document.querySelector('ytmusic-player-bar .shuffle button, ytmusic-player-bar yt-icon-button.shuffle');
        const shufflePressed = nativeShuffle?.getAttribute('aria-pressed') === 'true'
            || nativeShuffle?.closest('yt-icon-button')?.getAttribute('aria-pressed') === 'true';
        btnShuffle?.classList.toggle('is-active', Boolean(shufflePressed));

        const nativeRepeat = document.querySelector('ytmusic-player-bar .repeat button, ytmusic-player-bar yt-icon-button.repeat');
        const repeatLabel = (nativeRepeat?.getAttribute('aria-label') || nativeRepeat?.getAttribute('title') || '').toLowerCase();
        const isRepeatOne = repeatLabel.includes('one') || repeatLabel.includes('satu');
        const repeatActive = repeatLabel.includes('all') || isRepeatOne || repeatLabel.includes('semua')
            || nativeRepeat?.getAttribute('aria-pressed') === 'true';
        btnRepeat?.classList.toggle('is-active', Boolean(repeatActive));
        if (btnRepeat) {
            const repeatMode = isRepeatOne ? 'one' : 'normal';
            if (btnRepeat.dataset.repeatMode !== repeatMode) {
                btnRepeat.innerHTML = isRepeatOne ? SVG_REPEAT_ONE : SVG_REPEAT;
                btnRepeat.dataset.repeatMode = repeatMode;
            }
        }
    };

    const seekFromPointer = (clientX) => {
        const video = getMainMediaVideo();
        if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return;
        const rect = progressWrap.getBoundingClientRect();
        if (rect.width <= 0) return;
        const pct = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
        video.currentTime = pct * video.duration;
        progressFill.style.width = `${(pct * 100).toFixed(2)}%`;
        timeCurrentEl.textContent = formatFsTime(video.currentTime);
    };

    progressWrap.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        isScrubbingFs = true;
        fsControls.classList.add('is-scrubbing');
        progressWrap.setPointerCapture?.(e.pointerId);
        seekFromPointer(e.clientX);
    });
    progressWrap.addEventListener('pointermove', (e) => {
        if (!isScrubbingFs) return;
        seekFromPointer(e.clientX);
    });
    progressWrap.addEventListener('pointerup', (e) => {
        if (!isScrubbingFs) return;
        isScrubbingFs = false;
        fsControls.classList.remove('is-scrubbing');
        progressWrap.releasePointerCapture?.(e.pointerId);
    });

    fsControls.addEventListener('click', (e) => {
        const btn = e.target.closest('.ns-fs-ctrl-btn');
        if (!btn) return;
        e.stopPropagation();
        const action = btn.getAttribute('data-action');
        if (action === 'play-pause') {
            document.querySelector('ytmusic-player-bar #play-pause-button')?.click();
        } else if (action === 'prev') {
            document.querySelector('ytmusic-player-bar .previous-button')?.click();
        } else if (action === 'next') {
            document.querySelector('ytmusic-player-bar .next-button')?.click();
        } else if (action === 'shuffle') {
            document.querySelector('ytmusic-player-bar .shuffle button, ytmusic-player-bar yt-icon-button.shuffle')?.click();
        } else if (action === 'repeat') {
            document.querySelector('ytmusic-player-bar .repeat button, ytmusic-player-bar yt-icon-button.repeat')?.click();
        }
        setTimeout(syncPlaybackControls, 80);
    });

    setInterval(syncPlaybackControls, 250);

    const getOpenMenuDropdown = () => {
        const dropdowns = document.querySelectorAll('ytmusic-popup-container tp-yt-iron-dropdown, tp-yt-iron-dropdown');
        for (const dd of dropdowns) {
            const style = window.getComputedStyle(dd);
            if (style.display !== 'none' && dd.getAttribute('aria-hidden') !== 'true' && dd.querySelector('ytmusic-menu-popup-renderer')) {
                return dd;
            }
        }
        return null;
    };

    const resetDropdownAnchor = (dd) => {
        if (!dd || dd.dataset.nsAnchored !== 'true') return;
        dd.style.removeProperty('position');
        dd.style.removeProperty('left');
        dd.style.removeProperty('top');
        dd.style.removeProperty('right');
        dd.style.removeProperty('bottom');
        dd.style.removeProperty('z-index');
        delete dd.dataset.nsAnchored;
    };

    const anchorDropdownToMoreBtn = (moreBtn) => {
        const dd = getOpenMenuDropdown();
        if (!dd || !moreBtn) return;
        const btnRect = moreBtn.getBoundingClientRect();
        const ddRect = dd.getBoundingClientRect();
        const menuW = ddRect.width > 10 ? ddRect.width : 240;
        const menuH = ddRect.height > 10 ? ddRect.height : 360;
        const pad = 12;

        // Position right beside the More button (or slightly above/below clamped to viewport)
        let left = btnRect.right + 10;
        if (left + menuW > window.innerWidth - pad) {
            left = Math.max(pad, btnRect.left - menuW - 10);
        }
        let top = btnRect.bottom - menuH;
        if (top < pad) {
            top = Math.min(window.innerHeight - menuH - pad, Math.max(pad, btnRect.top));
        }

        dd.dataset.nsAnchored = 'true';
        dd.style.setProperty('position', 'fixed', 'important');
        dd.style.setProperty('left', `${Math.round(left)}px`, 'important');
        dd.style.setProperty('top', `${Math.round(top)}px`, 'important');
        dd.style.setProperty('right', 'auto', 'important');
        dd.style.setProperty('bottom', 'auto', 'important');
        dd.style.setProperty('z-index', '2147483647', 'important');

        if (!dd.dataset.nsCloseHooked) {
            dd.dataset.nsCloseHooked = 'true';
            dd.addEventListener('iron-overlay-closed', () => resetDropdownAnchor(dd));
        }
    };

    let moreWasOpenOnDown = false;
    artActions.addEventListener('pointerdown', (e) => {
        const btn = e.target.closest('[data-action="more"]');
        if (!btn) return;
        moreWasOpenOnDown = Boolean(getOpenMenuDropdown());
        if (moreWasOpenOnDown) {
            e.stopPropagation();
        }
    }, true);

    artActions.addEventListener('click', (e) => {
        const btn = e.target.closest('.ns-fs-circle-btn');
        if (!btn) return;
        e.stopPropagation();
        const action = btn.getAttribute('data-action');
        if (action === 'like') {
            getNativeLikeBtn()?.click();
            setTimeout(syncLikeState, 120);
        } else if (action === 'more') {
            const openDd = getOpenMenuDropdown();
            if (moreWasOpenOnDown || openDd) {
                moreWasOpenOnDown = false;
                if (openDd) {
                    if (typeof openDd.close === 'function') {
                        openDd.close();
                    } else {
                        openDd.style.display = 'none';
                        openDd.setAttribute('aria-hidden', 'true');
                    }
                    resetDropdownAnchor(openDd);
                }
                return;
            }
            getNativeMoreBtn()?.click();
            requestAnimationFrame(() => {
                anchorDropdownToMoreBtn(btn);
                setTimeout(() => anchorDropdownToMoreBtn(btn), 40);
                setTimeout(() => anchorDropdownToMoreBtn(btn), 140);
            });
        }
    });

    let panelHidden = false;
    const getTabs = () => Array.from(document.querySelectorAll('ytmusic-player-page tp-yt-paper-tab'));

    let fadeTimer = 0;
    const applyPanelHiddenState = (withFade = false) => {
        const applyClasses = () => {
            document.documentElement.classList.toggle('ns-fs-panel-hidden', panelHidden);
            document.body.classList.toggle('ns-fs-panel-hidden', panelHidden);
            requestAnimationFrame(() => {
                positionArtActions();
                setTimeout(positionArtActions, 80);
            });
        };

        clearTimeout(fadeTimer);
        if (withFade) {
            document.body.classList.add('ns-fs-fading');
            fadeTimer = setTimeout(() => {
                applyClasses();
                requestAnimationFrame(() => {
                    document.body.classList.remove('ns-fs-fading');
                });
            }, 150);
        } else {
            document.body.classList.remove('ns-fs-fading');
            applyClasses();
        }
    };

    const updateSelectedTab = () => {
        const tabs = getTabs();
        let selected = 'lyrics';
        if (panelHidden) {
            selected = 'none';
        } else if (tabs.length >= 2) {
            const isQueueSelected = tabs[0].hasAttribute('selected') || tabs[0].getAttribute('aria-selected') === 'true';
            if (isQueueSelected) selected = 'queue';
        }
        pillBR.setAttribute('data-selected', selected);
        document.body.classList.toggle('ns-fs-queue-mode', selected === 'queue');
        const btnLyrics = pillBR.querySelector('[data-action="lyrics"]');
        const btnQueue = pillBR.querySelector('[data-action="queue"]');
        btnLyrics?.classList.toggle('is-selected', selected === 'lyrics');
        btnLyrics?.setAttribute('aria-pressed', String(selected === 'lyrics'));
        btnQueue?.classList.toggle('is-selected', selected === 'queue');
        btnQueue?.setAttribute('aria-pressed', String(selected === 'queue'));
    };

    const exitFullscreenNow = () => {
        if (document.fullscreenElement && document.exitFullscreen) {
            document.exitFullscreen().catch(() => {});
            return;
        }
        const exitBtn = document.querySelector('ytmusic-player-bar .exit-fullscreen-button, ytmusic-player .exit-fullscreen-button, ytmusic-player-page .exit-fullscreen-button');
        if (exitBtn) exitBtn.click();
    };

    const openFloatingLyricsPiP = async () => {
        if (!('documentPictureInPicture' in window)) {
            const video = getMainMediaVideo();
            if (video && document.pictureInPictureEnabled && !document.pictureInPictureElement) {
                video.requestPictureInPicture().catch(() => {});
            }
            return;
        }

        if (window.documentPictureInPicture.window) {
            window.documentPictureInPicture.window.close();
            return;
        }

        let pipWin;
        try {
            pipWin = await window.documentPictureInPicture.requestWindow({
                width: 560,
                height: 235,
                preferInitialWindowPlacement: true,
            });
            try {
                const targetX = Math.max(0, (window.screen.availLeft || 0) + window.screen.availWidth - (pipWin.outerWidth || 560) - 20);
                const targetY = Math.max(0, (window.screen.availTop || 0) + window.screen.availHeight - (pipWin.outerHeight || 275) - 20);
                pipWin.moveTo(targetX, targetY);
            } catch (_) {}
        } catch (err) {
            console.warn('[NewSync] Document PiP failed:', err);
            return;
        }

        const doc = pipWin.document;
        doc.title = 'NewSync Mini Lyrics';

        const fontLink = doc.createElement('link');
        fontLink.rel = 'stylesheet';
        fontLink.href = 'https://fonts.cdnfonts.com/css/sf-pro-display';
        doc.head.appendChild(fontLink);

        const style = doc.createElement('style');
        style.textContent = `
            * { box-sizing: border-box; margin: 0; padding: 0; }
            html, body {
                width: 100%; height: 100%; overflow: hidden;
                background: #101014; color: #fff;
                font-family: "SF Pro Display", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
                user-select: none;
            }
            .ns-pip-bg {
                position: fixed; inset: -24px; z-index: 0;
                background-size: cover; background-position: center;
                filter: blur(32px) saturate(1.6) brightness(0.36);
                transition: background-image 0.5s ease;
                pointer-events: none;
            }
            .ns-pip-shell {
                position: relative; z-index: 1;
                display: flex; align-items: stretch; gap: 18px;
                width: 100%; height: 100%; padding: 14px 16px;
            }
            .ns-pip-left-col {
                flex: 0 0 auto;
                width: clamp(148px, 34vw, 176px);
                display: flex; flex-direction: column;
                justify-content: flex-start;
                min-width: 0;
            }
            .ns-pip-art-wrap {
                position: relative;
                width: 100%;
                aspect-ratio: 1;
                border-radius: 10px; overflow: hidden;
                background: rgba(255,255,255,0.08);
            }
            .ns-pip-art {
                width: 100%; height: 100%; object-fit: cover; display: block;
            }
            .ns-pip-art-overlay {
                position: absolute; inset: 0;
                display: flex; align-items: center; justify-content: center;
                background: rgba(0, 0, 0, 0.54);
                opacity: 0; transition: opacity 0.2s ease;
            }
            .ns-pip-art-wrap:hover .ns-pip-art-overlay {
                opacity: 1;
            }
            .ns-pip-controls-center {
                display: flex; align-items: center; justify-content: center; gap: 12px;
            }
            .ns-pip-controls-sub {
                position: absolute; left: 8px; right: 8px; bottom: 8px;
                display: flex; align-items: center; justify-content: space-between;
            }
            .ns-pip-info-row {
                flex: 0 0 auto;
                display: flex; align-items: center; justify-content: space-between;
                gap: 8px; padding: 0 12px 6px; min-width: 0;
            }
            .ns-pip-info {
                flex: 1 1 auto; min-width: 0;
            }
            .ns-pip-like-btn {
                flex: 0 0 auto; width: 22px; height: 22px; border-radius: 50%;
                border: none; background: rgba(255,255,255,0.12); color: #ffffff;
                display: inline-flex; align-items: center; justify-content: center;
                cursor: pointer; padding: 0;
                transition: background 0.16s ease, transform 0.14s ease;
            }
            .ns-pip-like-btn:hover { background: rgba(255,255,255,0.24); transform: scale(1.08); }
            .ns-pip-like-btn:active { transform: scale(0.92); }
            .ns-pip-like-btn.is-liked { background: transparent; }
            .ns-pip-like-btn.is-liked svg { width: 22px; height: 22px; }
            .ns-pip-title {
                font-size: 17px; font-weight: 700; color: #fff;
                white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
            }
            .ns-pip-artist {
                font-size: 13px; font-weight: 500; color: rgba(255,255,255,0.65);
                white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
                margin-top: 2px;
            }
            .ns-pip-progress {
                width: 100%; margin-top: 6px; padding: 4px 0 3px; cursor: pointer; touch-action: none;
            }
            .ns-pip-progress-track {
                width: 100%; height: 4px; border-radius: 99px;
                background: rgba(217,217,217,0.24); overflow: hidden;
            }
            .ns-pip-progress-fill {
                height: 100%; width: 0%;
                background: rgba(255,255,255,0.68);
                border-radius: 99px 0 0 99px;
            }
            .ns-pip-progress:hover .ns-pip-progress-fill {
                background: #ffffff;
            }
            .ns-pip-time-row {
                display: flex; align-items: center; justify-content: space-between;
                font-size: 10px; line-height: 12px;
                color: rgba(255,255,255,0.48);
                font-variant-numeric: tabular-nums;
            }
            .ns-pip-btn {
                width: 28px; height: 28px; border-radius: 50%; border: none;
                background: transparent; color: #fff;
                display: inline-flex; align-items: center; justify-content: center;
                cursor: pointer; transition: transform 0.14s ease, color 0.16s ease;
            }
            .ns-pip-btn:hover { transform: scale(1.12); }
            .ns-pip-btn:active { transform: scale(0.92); }
            .ns-pip-btn-side {
                width: 24px; height: 24px;
                color: rgba(255,255,255,0.42);
            }
            .ns-pip-btn-side:hover { color: rgba(255,255,255,0.88); }
            .ns-pip-btn-side.is-active { color: #ffffff; }
            .ns-pip-right {
                flex: 1 1 auto; min-width: 0;
                display: flex; flex-direction: column; overflow: hidden;
            }
            .ns-pip-lyrics-host {
                flex: 1 1 auto; min-height: 0; position: relative;
                overflow-y: auto; overflow-x: hidden; scrollbar-width: none;
                padding: 12px 12px 32px;
                -webkit-mask-image: linear-gradient(180deg, transparent 0%, #000 18%, #000 78%, transparent 100%);
                mask-image: linear-gradient(180deg, transparent 0%, #000 18%, #000 78%, transparent 100%);
            }
            .ns-pip-lyrics-host::-webkit-scrollbar { display: none; }
            .ns-pip-line {
                font-size: clamp(16px, 3.6vw, 21px);
                font-weight: 700; line-height: 1.32;
                color: rgba(255, 255, 255, 0.38);
                padding: 5px 0; cursor: pointer;
                transform-origin: left center;
                transition: color 0.65s ease-in-out,
                            opacity 0.65s ease-in-out,
                            transform 0.55s cubic-bezier(0.22, 1, 0.36, 1),
                            filter 0.55s ease-in-out;
                will-change: transform, color, filter, opacity;
            }
            .ns-pip-line:hover { color: rgba(255, 255, 255, 0.85); }
            .ns-pip-line.is-active {
                color: #ffffff;
                transform: scale(1.03);
                filter: blur(0px);
                opacity: 1;
            }
            .ns-pip-line.is-dist-1 { filter: blur(0.9px); opacity: 0.78; }
            .ns-pip-line.is-dist-2 { filter: blur(1.9px); opacity: 0.56; }
            .ns-pip-line.is-dist-far { filter: blur(3px); opacity: 0.38; }
            .ns-pip-lyrics-host:hover .ns-pip-line {
                filter: blur(0px) !important;
                opacity: 0.85;
            }
            .ns-pip-lyrics-host:hover .ns-pip-line.is-active {
                opacity: 1;
            }
            .ns-pip-line.is-gap {
                display: flex; align-items: center; gap: 7px;
                padding: 10px 0;
            }
            .ns-pip-dot {
                width: 9px; height: 9px; border-radius: 50%;
                background: currentColor; opacity: 0.32;
                transition: opacity 0.6s ease, transform 0.6s ease;
            }
            .ns-pip-line.is-gap.is-active .ns-pip-dot {
                animation: nsPipDotPulse 3s ease-in-out infinite;
            }
            .ns-pip-line.is-gap.is-active .ns-pip-dot:nth-child(2) { animation-delay: 0.55s; }
            .ns-pip-line.is-gap.is-active .ns-pip-dot:nth-child(3) { animation-delay: 1.1s; }
            @keyframes nsPipDotPulse {
                0%, 100% { opacity: 0.32; transform: scale(0.94); }
                50% { opacity: 0.95; transform: scale(1.08); }
            }
            .ns-pip-sub {
                display: block; font-size: 0.72em; font-weight: 500;
                color: rgba(255, 255, 255, 0.56); margin-top: 2px;
            }
            .ns-pip-empty {
                font-size: 13px; color: rgba(255,255,255,0.5);
                padding-top: 24px;
            }
        `;
        doc.head.appendChild(style);

        doc.body.innerHTML = `
            <div class="ns-pip-bg"></div>
            <div class="ns-pip-shell">
                <div class="ns-pip-left-col">
                    <div class="ns-pip-art-wrap">
                        <img class="ns-pip-art" alt="" />
                        <div class="ns-pip-art-overlay">
                            <div class="ns-pip-controls-center">
                                <button type="button" class="ns-pip-btn" data-pip="prev" title="Sebelumnya">${SVG_PREV.replace('width="34" height="22"', 'width="19" height="13"')}</button>
                                <button type="button" class="ns-pip-btn" data-pip="play" title="Putar / Jeda">${SVG_PAUSE.replace('width="34" height="34"', 'width="24" height="24"')}</button>
                                <button type="button" class="ns-pip-btn" data-pip="next" title="Berikutnya">${SVG_NEXT.replace('width="34" height="22"', 'width="19" height="13"')}</button>
                            </div>
                            <div class="ns-pip-controls-sub">
                                <button type="button" class="ns-pip-btn ns-pip-btn-side" data-pip="shuffle" title="Acak">${SVG_SHUFFLE.replace('width="24" height="24"', 'width="16" height="16"')}</button>
                                <button type="button" class="ns-pip-btn ns-pip-btn-side" data-pip="repeat" title="Ulangi">${SVG_REPEAT.replace('width="24" height="24"', 'width="16" height="16"')}</button>
                            </div>
                        </div>
                    </div>
                    <div class="ns-pip-progress" title="Seek">
                        <div class="ns-pip-progress-track">
                            <div class="ns-pip-progress-fill"></div>
                        </div>
                    </div>
                    <div class="ns-pip-time-row">
                        <span class="ns-pip-time-cur">0:00</span>
                        <span class="ns-pip-time-dur">0:00</span>
                    </div>
                </div>
                <div class="ns-pip-right">
                    <div class="ns-pip-info-row">
                        <div class="ns-pip-info">
                            <div class="ns-pip-title">NewSync</div>
                            <div class="ns-pip-artist"></div>
                        </div>
                        <button type="button" class="ns-pip-like-btn" data-pip="like" title="Suka" aria-label="Suka">${SVG_LIKE.replace('width="22" height="22"', 'width="16" height="16"')}</button>
                    </div>
                    <div class="ns-pip-lyrics-host"></div>
                </div>
            </div>
        `;

        const bgEl = doc.querySelector('.ns-pip-bg');
        const artImg = doc.querySelector('.ns-pip-art');
        const titleEl = doc.querySelector('.ns-pip-title');
        const artistEl = doc.querySelector('.ns-pip-artist');
        const lyricsHost = doc.querySelector('.ns-pip-lyrics-host');
        const playBtn = doc.querySelector('[data-pip="play"]');
        const likeBtn = doc.querySelector('[data-pip="like"]');
        const shuffleBtn = doc.querySelector('[data-pip="shuffle"]');
        const repeatBtn = doc.querySelector('[data-pip="repeat"]');
        const progBar = doc.querySelector('.ns-pip-progress');
        const progFill = doc.querySelector('.ns-pip-progress-fill');
        const timeCurEl = doc.querySelector('.ns-pip-time-cur');
        const timeDurEl = doc.querySelector('.ns-pip-time-dur');

        let lastArt = '';
        let lastLyricsKey = '';
        let lastActiveIdx = -1;
        let lastPlayState = '';

        likeBtn?.addEventListener('click', () => {
            getNativeLikeBtn()?.click();
            setTimeout(() => { syncLikeState(); syncPiP(); }, 120);
        });
        doc.querySelector('[data-pip="shuffle"]')?.addEventListener('click', () => {
            document.querySelector('ytmusic-player-bar .shuffle button, ytmusic-player-bar yt-icon-button.shuffle')?.click();
        });
        doc.querySelector('[data-pip="repeat"]')?.addEventListener('click', () => {
            document.querySelector('ytmusic-player-bar .repeat button, ytmusic-player-bar yt-icon-button.repeat')?.click();
        });
        doc.querySelector('[data-pip="prev"]')?.addEventListener('click', () => {
            document.querySelector('ytmusic-player-bar .previous-button')?.click();
        });
        doc.querySelector('[data-pip="next"]')?.addEventListener('click', () => {
            document.querySelector('ytmusic-player-bar .next-button')?.click();
        });
        playBtn?.addEventListener('click', () => {
            document.querySelector('ytmusic-player-bar #play-pause-button')?.click();
        });
        let isScrubbingPip = false;
        let pendingPipSeekPct = 0;
        const updatePipScrubUI = (clientX) => {
            const video = getMainMediaVideo();
            if (!video || !Number.isFinite(video.duration) || video.duration <= 0 || !progBar) return;
            const rect = progBar.getBoundingClientRect();
            if (rect.width <= 0) return;
            pendingPipSeekPct = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
            progFill.style.width = `${(pendingPipSeekPct * 100).toFixed(2)}%`;
            if (timeCurEl) timeCurEl.textContent = formatFsTime(pendingPipSeekPct * video.duration);
        };
        progBar?.addEventListener('pointerdown', (e) => {
            isScrubbingPip = true;
            progBar.setPointerCapture?.(e.pointerId);
            updatePipScrubUI(e.clientX);
        });
        progBar?.addEventListener('pointermove', (e) => {
            if (!isScrubbingPip) return;
            updatePipScrubUI(e.clientX);
        });
        progBar?.addEventListener('pointerup', (e) => {
            if (!isScrubbingPip) return;
            isScrubbingPip = false;
            progBar.releasePointerCapture?.(e.pointerId);
            const video = getMainMediaVideo();
            if (video && Number.isFinite(video.duration) && video.duration > 0) {
                video.currentTime = pendingPipSeekPct * video.duration;
            }
        });

        let targetScrollTop = 0;
        let hasScrollTarget = false;
        let userScrollingUntil = 0;
        lyricsHost?.addEventListener('wheel', () => {
            userScrollingUntil = performance.now() + 2500;
            hasScrollTarget = false;
        }, { passive: true });

        let lastMetaSync = 0;
        const syncPiP = (now = performance.now()) => {
            if (pipWin.closed) return;

            const video = getMainMediaVideo();
            if (video) {
                if (!isScrubbingPip) {
                    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
                    const cur = Number.isFinite(video.currentTime) ? video.currentTime : 0;
                    progFill.style.width = `${dur > 0 ? Math.min(100, (cur / dur) * 100).toFixed(3) : 0}%`;
                    if (timeCurEl) timeCurEl.textContent = formatFsTime(cur);
                    if (timeDurEl) timeDurEl.textContent = formatFsTime(dur);
                }

                const isPlaying = !video.paused && !video.ended;
                const st = isPlaying ? 'playing' : 'paused';
                if (st !== lastPlayState) {
                    lastPlayState = st;
                    playBtn.innerHTML = isPlaying
                        ? SVG_PAUSE.replace('width="34" height="34"', 'width="24" height="24"')
                        : SVG_PLAY.replace('width="34" height="34"', 'width="24" height="24"');
                }
            }

            // Smooth Apple Music-style gentle glide scroll for lyrics at 60fps
            if (hasScrollTarget && lyricsHost && now > userScrollingUntil) {
                const diff = targetScrollTop - lyricsHost.scrollTop;
                if (Math.abs(diff) > 0.3) {
                    lyricsHost.scrollTop += diff * 0.065;
                } else {
                    lyricsHost.scrollTop = targetScrollTop;
                    hasScrollTarget = false;
                }
            }

            // Sync metadata & button states at ~4Hz (no need for 60fps)
            if (now - lastMetaSync > 240) {
                lastMetaSync = now;
                const srcArt = document.querySelector('ytmusic-player-bar img.image, #song-image img')?.src || '';
                if (srcArt && srcArt !== lastArt) {
                    lastArt = srcArt;
                    artImg.src = srcArt;
                    bgEl.style.backgroundImage = `url("${srcArt}")`;
                }

                const srcTitle = document.querySelector('ytmusic-player-bar .title')?.textContent?.trim()
                    || document.querySelector('#lyrics-song-title')?.textContent?.trim() || 'NewSync';
                const rawArtist = document.querySelector('ytmusic-player-bar .byline')?.textContent?.trim()
                    || document.querySelector('#lyrics-song-artist')?.textContent?.trim() || '';
                const srcArtist = rawArtist.replace(/\s*[•—–-]\s*\d{4}\s*$/, '').trim();
                if (titleEl.textContent !== srcTitle) titleEl.textContent = srcTitle;
                if (artistEl.textContent !== srcArtist) artistEl.textContent = srcArtist;

                const nativeLike = getNativeLikeBtn();
                const isLiked = nativeLike?.getAttribute('aria-pressed') === 'true';
                if (likeBtn) {
                    likeBtn.classList.toggle('is-liked', Boolean(isLiked));
                    const nextLikeState = isLiked ? 'liked' : 'unliked';
                    if (likeBtn.dataset.likeState !== nextLikeState) {
                        likeBtn.innerHTML = isLiked
                            ? SVG_LIKE_FILLED
                            : SVG_LIKE.replace('width="22" height="22"', 'width="16" height="16"');
                        likeBtn.dataset.likeState = nextLikeState;
                    }
                }

                const nativeShuffle = document.querySelector('ytmusic-player-bar .shuffle button, ytmusic-player-bar yt-icon-button.shuffle');
                const shufflePressed = nativeShuffle?.getAttribute('aria-pressed') === 'true'
                    || nativeShuffle?.closest('yt-icon-button')?.getAttribute('aria-pressed') === 'true';
                shuffleBtn?.classList.toggle('is-active', Boolean(shufflePressed));

                const nativeRepeat = document.querySelector('ytmusic-player-bar .repeat button, ytmusic-player-bar yt-icon-button.repeat');
                const repeatLabel = (nativeRepeat?.getAttribute('aria-label') || nativeRepeat?.getAttribute('title') || '').toLowerCase();
                const isRepeatOne = repeatLabel.includes('one') || repeatLabel.includes('satu');
                const repeatActive = repeatLabel.includes('all') || isRepeatOne || repeatLabel.includes('semua')
                    || nativeRepeat?.getAttribute('aria-pressed') === 'true';
                repeatBtn?.classList.toggle('is-active', Boolean(repeatActive));
                if (repeatBtn) {
                    const mode = isRepeatOne ? 'one' : 'normal';
                    if (repeatBtn.dataset.repeatMode !== mode) {
                        repeatBtn.innerHTML = (isRepeatOne ? SVG_REPEAT_ONE : SVG_REPEAT).replace('width="24" height="24"', 'width="16" height="16"');
                        repeatBtn.dataset.repeatMode = mode;
                    }
                }
            }

            // Mirror lyrics from main page without moving #lyrics-plus-container (including .lyrics-gap dots)
            const srcLines = Array.from(document.querySelectorAll('#lyrics-plus-container .lyrics-line'));
            const key = `${srcLines.length}|${srcLines[0]?.className || ''}|${srcLines[0]?.textContent?.slice(0, 24) || ''}|${srcLines[srcLines.length - 1]?.textContent?.slice(0, 24) || ''}`;
            if (key !== lastLyricsKey) {
                lastLyricsKey = key;
                lastActiveIdx = -1;
                if (srcLines.length === 0) {
                    lyricsHost.innerHTML = '<div class="ns-pip-empty">Lirik tidak tersedia untuk lagu ini.</div>';
                } else {
                    lyricsHost.innerHTML = '';
                    srcLines.forEach((srcLine, idx) => {
                        const div = doc.createElement('div');
                        const isGap = srcLine.classList.contains('lyrics-gap');
                        div.className = isGap ? 'ns-pip-line is-gap' : 'ns-pip-line';
                        if (isGap) {
                            div.innerHTML = '<span class="ns-pip-dot"></span><span class="ns-pip-dot"></span><span class="ns-pip-dot"></span>';
                        } else {
                            const mainText = srcLine.querySelector('.main-vocal-container')?.textContent?.trim()
                                || srcLine.textContent?.trim() || '';
                            const subText = srcLine.querySelector('.lyrics-translation-container, .lyrics-romanization-container')?.textContent?.trim() || '';
                            div.textContent = mainText;
                            if (subText) {
                                const sub = doc.createElement('span');
                                sub.className = 'ns-pip-sub';
                                sub.textContent = subText;
                                div.appendChild(sub);
                            }
                        }
                        div.addEventListener('click', () => {
                            const liveLines = document.querySelectorAll('#lyrics-plus-container .lyrics-line');
                            liveLines[idx]?.click();
                        });
                        lyricsHost.appendChild(div);
                    });
                }
            }

            if (srcLines.length > 0) {
                const activeIdx = srcLines.findIndex((el) => el.classList.contains('active'));
                const pipLines = lyricsHost.querySelectorAll('.ns-pip-line');
                pipLines.forEach((el, idx) => {
                    const isAct = activeIdx >= 0 && idx === activeIdx;
                    const dist = activeIdx >= 0 ? Math.abs(idx - activeIdx) : (idx + 1);
                    el.classList.toggle('is-active', isAct);
                    el.classList.toggle('is-dist-1', !isAct && dist === 1);
                    el.classList.toggle('is-dist-2', !isAct && dist === 2);
                    el.classList.toggle('is-dist-far', !isAct && dist >= 3);
                });
                if (activeIdx >= 0 && activeIdx !== lastActiveIdx && pipLines[activeIdx]) {
                    lastActiveIdx = activeIdx;
                    targetScrollTop = Math.max(0, pipLines[activeIdx].offsetTop - lyricsHost.clientHeight * 0.28);
                    hasScrollTarget = true;
                }
            }
        };

        let pipRafId = 0;
        const pipLoop = (now) => {
            if (pipWin.closed) return;
            syncPiP(now);
            pipRafId = pipWin.requestAnimationFrame(pipLoop);
        };
        pipRafId = pipWin.requestAnimationFrame(pipLoop);
        pipWin.addEventListener('pagehide', () => {
            pipWin.cancelAnimationFrame(pipRafId);
        });
    };

    pillTL.addEventListener('click', (e) => {
        const btn = e.target.closest('.ns-fs-btn');
        if (!btn) return;
        const action = btn.getAttribute('data-action');
        if (action === 'exit-fs') {
            exitFullscreenNow();
        } else if (action === 'mini-player') {
            openFloatingLyricsPiP();
        }
    });

    pillBR.addEventListener('click', (e) => {
        const btn = e.target.closest('.ns-fs-btn');
        if (!btn) return;
        const action = btn.getAttribute('data-action');
        const currentSelected = pillBR.getAttribute('data-selected');
        const tabs = getTabs();

        if (action === 'lyrics' && currentSelected === 'lyrics' && !panelHidden) {
            // Only the Lyrics button toggles the side panel off into centered artwork-only mode
            panelHidden = true;
            applyPanelHiddenState(true);
            updateSelectedTab();
            return;
        }
        if (action === 'queue' && currentSelected === 'queue' && !panelHidden) {
            // Up Next stays selected when clicked again
            return;
        }

        const wasHidden = panelHidden;
        panelHidden = false;
        applyPanelHiddenState(wasHidden);
        if (action === 'lyrics' && tabs[1]) {
            tabs[1].click();
        } else if (action === 'queue' && tabs[0]) {
            tabs[0].click();
        }
        setTimeout(() => {
            updateSelectedTab();
            positionArtActions();
        }, 60);
    });

    const updatePillZoomCompensation = () => {
        const refWidth = window.outerWidth || window.screen.width || window.innerWidth;
        const zoomFactor = refWidth > 0 && window.innerWidth > 0 ? (refWidth / window.innerWidth) : 1;
        const invScale = zoomFactor > 0.25 && zoomFactor < 5 ? (1 / zoomFactor) : 1;
        pillTL.style.transform = `scale(${invScale})`;
        pillTR.style.transform = `scale(${invScale})`;
        pillBR.style.transform = `scale(${invScale})`;
        artActions.style.transform = `translateX(-100%) scale(${invScale})`;
        positionArtActions();
    };

    let lastIsFs = false;
    const syncFullscreenVisibility = () => {
        const hasBrowserFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
        const hasLayoutFs = Boolean(
            document.querySelector('ytmusic-app-layout[player-ui-state="FULLSCREEN"]')
        );
        const isFs = hasBrowserFs || hasLayoutFs;
        const justEnteredFs = isFs && !lastIsFs;
        lastIsFs = isFs;
        pillTL.classList.toggle('is-visible', isFs);
        pillTR.classList.toggle('is-visible', isFs);
        pillBR.classList.toggle('is-visible', isFs);
        artActions.classList.toggle('is-visible', isFs);
        fsControls.classList.toggle('is-visible', isFs);
        if (isFs) {
            updateSelectedTab();
            syncLikeState();
            syncPlaybackControls();
            updatePillZoomCompensation();
            if (justEnteredFs) {
                setTimeout(() => {
                    const tabs = getTabs();
                    const isQueue = tabs[0] && (tabs[0].hasAttribute('selected') || tabs[0].getAttribute('aria-selected') === 'true');
                    if (isQueue && tabs[1]) {
                        tabs[1].click();
                        requestAnimationFrame(() => {
                            tabs[0].click();
                            updateSelectedTab();
                            positionArtActions();
                        });
                    } else {
                        updateSelectedTab();
                        positionArtActions();
                    }
                }, 150);
            }
        } else {
            panelHidden = false;
            document.body.classList.remove('ns-fs-queue-mode');
            applyPanelHiddenState(false);
        }
    };

    window.addEventListener('resize', updatePillZoomCompensation, { passive: true });
    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', updatePillZoomCompensation, { passive: true });
    }
    document.addEventListener('fullscreenchange', syncFullscreenVisibility, { passive: true });
    document.addEventListener('webkitfullscreenchange', syncFullscreenVisibility, { passive: true });
    new MutationObserver(syncFullscreenVisibility).observe(document.documentElement, {
        attributes: true,
        subtree: true,
        attributeFilter: ['player-fullscreened', 'player-ui-state', 'aria-selected', 'selected']
    });

    syncFullscreenVisibility();
}

initFullscreenCornerPills();
