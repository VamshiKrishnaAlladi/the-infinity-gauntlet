(() => {
    'use strict';

    const { MINI_PLAYER_KEY, MINI_PLAYER_LAYOUT_KEY, watchFeature } = globalThis.InfinityGauntletYouTube;
    const BUTTON_ID = 'infinity-youtube-popout';
    const isMusic = location.hostname === 'music.youtube.com' || Boolean(document.querySelector('ytmusic-player-bar'));
    const serviceName = isMusic ? 'YouTube Music' : 'YouTube';
    let popout = null;
    let opening = false;
    let enabled = false;

    const icons = {
        popout: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v8h9"/><path d="m12 12 8-7"/>',
        rewind: '<path d="m11 5-8 7 8 7V5Zm10 0-8 7 8 7V5Z"/>',
        forward: '<path d="m3 5 8 7-8 7V5Zm10 0 8 7-8 7V5Z"/>',
        play: '<path d="m9 5 11 7-11 7Z"/>',
        pause: '<path d="M9 5v14M15 5v14"/>',
        volume: '<path d="m11 5-5 4H3v6h3l5 4Z"/><path d="M15 8a6 6 0 0 1 0 8M18 5a10 10 0 0 1 0 14"/>',
        muted: '<path d="m11 5-5 4H3v6h3l5 4Z"/><path d="m16 9 6 6m0-6-6 6"/>',
        back: '<path d="M9 4H4v16h16v-5M20 4l-9 9m0-7v7h7"/>'
    };

    function setIcon(button, name) {
        button.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
    }

    function button(doc, label, icon, action) {
        const element = doc.createElement('button');
        element.type = 'button';
        element.title = label;
        element.setAttribute('aria-label', label);
        setIcon(element, icon);
        element.addEventListener('click', action);
        return element;
    }

    function time(seconds) {
        if (!Number.isFinite(seconds)) return 'Live';
        const total = Math.max(0, Math.floor(seconds));
        const hours = Math.floor(total / 3600);
        return `${hours ? `${hours}:` : ''}${String(Math.floor(total / 60) % 60).padStart(hours ? 2 : 1, '0')}:${String(total % 60).padStart(2, '0')}`;
    }

    // Without a saved place, the browser would still reuse the last one from this tab, even after a reset.
    async function hasSavedPlace() {
        try {
            return Boolean((await chrome.storage.local.get([MINI_PLAYER_LAYOUT_KEY]))[MINI_PLAYER_LAYOUT_KEY]);
        } catch {
            return true;
        }
    }

    // The page can't move the window, so the service worker does.
    async function restorePlace() {
        try {
            await chrome.runtime.sendMessage({ type: 'placeMiniPlayer' });
        } catch (error) {
            console.error('Infinity Gauntlet: Could not restore the mini player\u2019s place:', error);
        }
    }

    async function openPlayer(launcher) {
        if (popout && !popout.closed) {
            popout.focus();
            return;
        }
        if (opening) return;
        const video = document.querySelector(isMusic ? 'ytmusic-player video' : '#movie_player video');
        if (!video) return;
        opening = true;
        try {
            if (!window.documentPictureInPicture) {
                if (!document.pictureInPictureEnabled || !video.requestPictureInPicture) {
                    throw new Error('Picture-in-picture is unavailable in this browser.');
                }
                await video.requestPictureInPicture();
                return;
            }
            popout = await window.documentPictureInPicture.requestWindow({
                width: 400,
                height: 225,
                preferInitialWindowPlacement: !await hasSavedPlace()
            });
            // Navigation can replace the source player, or the feature can be switched off, while the browser opens the window.
            if (!video.isConnected || !enabled) {
                popout.close();
                popout = null;
                return;
            }
            mountPlayer(popout, video, launcher);
            restorePlace();
            launcher.title = 'Focus mini player';
            launcher.setAttribute('aria-label', launcher.title);
        } catch (error) {
            if (popout && !popout.closed) popout.close();
            popout = null;
            launcher.title = `Could not open mini player: ${error.message}`;
            launcher.setAttribute('aria-label', launcher.title);
        } finally {
            opening = false;
        }
    }

    function mountPlayer(pip, video, launcher) {
        const doc = pip.document;
        doc.title = `${serviceName} · Mini player`;
        doc.documentElement.lang = 'en';
        const style = doc.createElement('style');
        style.textContent = `
            * { box-sizing: border-box; }
            html, body { margin: 0; width: 100%; height: 100%; background: #090909; color: white; font: 12px system-ui, sans-serif; }
            .player { position: relative; width: 100%; height: 100%; overflow: hidden; }
            video { display: block !important; width: 100% !important; height: 100% !important; position: static !important; object-fit: contain !important; transform: none !important; }
            .artwork { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; background: #090909; }
            .artwork[hidden] { display: none; }
            .controls { position: absolute; inset: 0; pointer-events: none; opacity: 0; transition: opacity 160ms; }
            .transport { position: absolute; inset: auto 12px 12px; padding: 6px 8px; border-radius: 10px; background: #101010b8; backdrop-filter: blur(8px); pointer-events: auto; }
            .center-controls { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); display: flex; gap: 12px; pointer-events: auto; }
            .center-controls button { width: 44px; height: 44px; border-radius: 50%; background: #101010b8; pointer-events: auto; }
            .player:hover .controls, .player:focus-within .controls { opacity: 1; }
            .row { display: flex; align-items: center; gap: 8px; }
            button { display: grid; place-items: center; width: 30px; height: 30px; padding: 5px; border: 0; border-radius: 6px; color: inherit; background: transparent; cursor: pointer; }
            button:hover { background: #ffffff24; }
            button:focus-visible, input:focus-visible { outline: 2px solid white; outline-offset: 2px; }
            svg { width: 20px; height: 20px; }
            .time { margin-right: auto; font-variant-numeric: tabular-nums; white-space: nowrap; color: #eee; }
            input { display: block; width: 100%; height: 14px; margin: 0 0 3px; accent-color: white; cursor: pointer; }
            input:disabled { opacity: .35; cursor: default; }
            .status { position: absolute; top: 10px; left: 12px; right: 12px; margin: 0; text-shadow: 0 1px 4px black; }
            @media (hover: none) { .controls { opacity: 1; } }
            @media (prefers-reduced-motion: reduce) { .controls { transition: none; } }
        `;
        doc.head.append(style);
        const player = doc.createElement('main');
        player.className = 'player';
        player.setAttribute('aria-label', `${serviceName} mini player`);
        const controls = doc.createElement('div');
        controls.className = 'controls';
        const seek = doc.createElement('input');
        seek.type = 'range';
        seek.min = '0';
        seek.step = '0.1';
        seek.setAttribute('aria-label', 'Seek video');
        const row = doc.createElement('div');
        row.className = 'row';
        const status = doc.createElement('p');
        status.className = 'status';
        status.setAttribute('role', 'status');
        const togglePlay = async () => {
            try {
                if (video.paused) await video.play();
                else video.pause();
                status.textContent = '';
            } catch {
                status.textContent = `Playback unavailable. Return to ${serviceName} to continue.`;
            }
        };
        const play = button(doc, 'Play', 'play', togglePlay);
        play.className = 'play-toggle';
        const mute = button(doc, 'Mute', 'volume', () => { video.muted = !video.muted; });
        const timestamp = doc.createElement('span');
        timestamp.className = 'time';
        const back = button(doc, `Return to ${serviceName}`, 'back', () => {
            window.focus();
            pip.close();
        });
        row.append(mute, timestamp, back);
        const transport = doc.createElement('div');
        transport.className = 'transport';
        transport.append(seek, row);
        const rewind = button(doc, 'Rewind 10 seconds; hold for more', 'rewind', event => {
            if (event.detail === 0) seekBy(-10);
        });
        const forward = button(doc, 'Forward 10 seconds; hold for more', 'forward', event => {
            if (event.detail === 0) seekBy(10);
        });
        const centerControls = doc.createElement('div');
        centerControls.className = 'center-controls';
        centerControls.append(rewind, play, forward);
        controls.append(centerControls, transport);

        const artwork = doc.createElement('img');
        artwork.className = 'artwork';
        artwork.alt = 'Current track artwork';
        artwork.hidden = true;
        function syncArtwork() {
            if (!isMusic) return;
            const musicPlayer = document.querySelector('ytmusic-player');
            const image = musicPlayer?.querySelector('#song-image img');
            const url = image?.currentSrc || image?.src;
            const audioOnly = !musicPlayer?.hasAttribute('video-mode') || video.videoWidth === 0;
            artwork.hidden = !audioOnly || !url;
            if (url && artwork.getAttribute('src') !== url) artwork.src = url;
        }

        const placeholder = document.createComment('YouTube mini player video');
        const originalStyle = video.getAttribute('style');
        const originalControls = video.controls;
        const wasPlaying = !video.paused;
        video.before(placeholder);
        video.removeAttribute('style');
        video.controls = false;
        player.append(video, artwork, status, controls);
        doc.body.append(player);
        if (wasPlaying) video.play().catch(() => {
            status.textContent = 'Press play to continue.';
        });

        function sync() {
            syncArtwork();
            const label = video.paused ? 'Play' : 'Pause';
            play.title = label;
            play.setAttribute('aria-label', label);
            setIcon(play, video.paused ? 'play' : 'pause');
            mute.title = video.muted ? 'Unmute' : 'Mute';
            mute.setAttribute('aria-label', mute.title);
            setIcon(mute, video.muted ? 'muted' : 'volume');
            const seekable = Number.isFinite(video.duration) && video.duration > 0;
            seek.disabled = !seekable;
            rewind.disabled = !seekable;
            forward.disabled = !seekable;
            seek.max = seekable ? String(video.duration) : '0';
            seek.value = String(video.currentTime);
            seek.setAttribute('aria-valuetext', `${time(video.currentTime)} of ${time(video.duration)}`);
            timestamp.textContent = seekable ? `${time(video.currentTime)} / ${time(video.duration)}` : video.duration === Infinity ? 'Live' : 'Loading…';
        }
        seek.addEventListener('input', () => {
            if (!seek.disabled) video.currentTime = Number(seek.value);
        });
        const holdSteps = [10, 20, 30, 60, 180];
        let hold = null;

        function seekBy(offset, origin = video.currentTime) {
            if (!Number.isFinite(video.duration) || video.duration <= 0) return;
            video.currentTime = Math.max(0, Math.min(video.duration, origin + offset));
            status.textContent = `${offset < 0 ? '−' : '+'}${Math.abs(offset) < 60 ? `${Math.abs(offset)}s` : `${Math.abs(offset) / 60}m`}`;
            sync();
        }

        function stopHold() {
            if (hold) clearTimeout(hold.timer);
            hold = null;
            status.textContent = '';
        }

        function startHold(direction, source) {
            if (hold?.source === source) return;
            stopHold();
            hold = { source, direction, origin: video.currentTime, step: 0, timer: null };
            const advance = () => {
                seekBy(hold.direction * holdSteps[hold.step], hold.origin);
                if (hold.step < holdSteps.length - 1) {
                    hold.step += 1;
                    hold.timer = setTimeout(advance, 750);
                }
            };
            advance();
        }

        for (const [control, direction] of [[rewind, -1], [forward, 1]]) {
            control.addEventListener('pointerdown', event => {
                if (event.button !== 0) return;
                control.setPointerCapture?.(event.pointerId);
                startHold(direction, 'pointer');
            });
            control.addEventListener('lostpointercapture', stopHold);
        }
        doc.addEventListener('pointerup', () => { if (hold?.source === 'pointer') stopHold(); });
        doc.addEventListener('pointercancel', stopHold);
        pip.addEventListener('blur', stopHold);
        doc.addEventListener('visibilitychange', () => { if (doc.hidden) stopHold(); });
        doc.addEventListener('keydown', event => {
            if (event.altKey || event.ctrlKey || event.metaKey || event.target.isContentEditable) return;
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault();
                event.stopPropagation();
                if (!event.repeat) startHold(event.key === 'ArrowLeft' ? -1 : 1, event.key);
                return;
            }
            if (event.code === 'Space' || event.key === ' ' || event.key.toLowerCase() === 'k') {
                event.preventDefault();
                if (!event.repeat) togglePlay();
            }
            if (event.key.toLowerCase() === 'm' && !event.repeat) video.muted = !video.muted;
        });
        doc.addEventListener('keyup', event => {
            if (hold?.source === event.key) stopHold();
            if (event.code === 'Space' || event.key === ' ') event.preventDefault();
        });
        const events = ['play', 'pause', 'timeupdate', 'durationchange', 'volumechange', 'loadedmetadata', 'ended'];
        events.forEach(event => video.addEventListener(event, sync));
        const closeOnNavigation = () => pip.close();
        // Music keeps playing across browsing routes; only close if its player is replaced.
        if (!isMusic) document.addEventListener('yt-navigate-start', closeOnNavigation);
        const musicObserver = isMusic ? new MutationObserver(() => {
            if (!placeholder.isConnected || document.querySelector('ytmusic-player video')) {
                pip.close();
                return;
            }
            syncArtwork();
        }) : null;
        musicObserver?.observe(document.documentElement, {
            subtree: true, childList: true, attributes: true,
            attributeFilter: ['src', 'video-mode']
        });
        pip.addEventListener('pagehide', () => {
            stopHold();
            musicObserver?.disconnect();
            pip.removeEventListener('blur', stopHold);
            events.forEach(event => video.removeEventListener(event, sync));
            document.removeEventListener('yt-navigate-start', closeOnNavigation);
            const resumePlayback = !video.paused;
            if (originalStyle === null) video.removeAttribute('style');
            else video.setAttribute('style', originalStyle);
            video.controls = originalControls;
            if (placeholder.parentNode) placeholder.replaceWith(video);
            if (resumePlayback && video.isConnected) video.play().catch(() => {});
            launcher.title = 'Open mini player';
            launcher.setAttribute('aria-label', launcher.title);
            popout = null;
        }, { once: true });
        sync();
    }

    function attachLauncher() {
        const controls = document.querySelector(isMusic
            ? 'ytmusic-player-bar .right-controls-buttons, ytmusic-player-bar #right-controls'
            : '#movie_player .ytp-right-controls');
        if (!controls || controls.querySelector(`#${BUTTON_ID}`)) return;
        const launcher = button(document, 'Open mini player', 'popout', () => openPlayer(launcher));
        launcher.id = BUTTON_ID;
        launcher.className = isMusic ? 'infinity-music-popout' : 'ytp-button';
        launcher.style.cssText = 'width:48px;min-width:40px;height:40px;display:inline-flex;align-items:center;justify-content:center;vertical-align:top;border:0;background:transparent;color:inherit;cursor:pointer';
        launcher.firstElementChild.style.cssText = 'width:23px;height:23px';
        controls.prepend(launcher);
    }

    const launcherObserver = new MutationObserver(attachLauncher);

    function setEnabled(value) {
        enabled = value;
        if (enabled) {
            launcherObserver.observe(document.documentElement, { childList: true, subtree: true });
            attachLauncher();
            return;
        }
        launcherObserver.disconnect();
        document.getElementById(BUTTON_ID)?.remove();
        if (popout && !popout.closed) popout.close();
    }

    watchFeature(MINI_PLAYER_KEY, setEnabled);
})();
