(() => {
    'use strict';

    const { MINI_PLAYER_LAYOUT_KEY, MINI_PLAYER_SIZE, watchFeature } = globalThis.InfinityGauntletYouTube;
    const BUTTON_ID = 'infinity-mini-player-button';
    const NEXT_VIDEO_WAIT_MS = 10000;
    const LOADING_WAIT_MS = 10000;
    const CONTROLS_IDLE_MS = 3000;

    const icons = {
        popout: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v8h9"/><path d="m12 12 8-7"/>',
        rewind: '<path d="m11 5-8 7 8 7V5Zm10 0-8 7 8 7V5Z"/>',
        forward: '<path d="m3 5 8 7-8 7V5Zm10 0 8 7-8 7V5Z"/>',
        play: '<path d="m9 5 11 7-11 7Z"/>',
        pause: '<path d="M9 5v14M15 5v14"/>',
        volume: '<path d="m11 5-5 4H3v6h3l5 4Z"/><path d="M15 8a6 6 0 0 1 0 8M18 5a10 10 0 0 1 0 14"/>',
        muted: '<path d="m11 5-5 4H3v6h3l5 4Z"/><path d="m16 9 6 6m0-6-6 6"/>',
        captions: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10.5 10.5a2 2 0 1 0 0 3m6.5-3a2 2 0 1 0 0 3"/>',
        back: '<path d="M9 4H4v16h16v-5M20 4l-9 9m0-7v7h7"/>',
        target: '<path d="M3 8V5a1 1 0 0 1 1-1h3M17 4h3a1 1 0 0 1 1 1v3M21 16v3a1 1 0 0 1-1 1h-3M7 20H4a1 1 0 0 1-1-1v-3"/><circle cx="12" cy="12" r="3"/><path d="M12 6.5v2M12 15.5v2M6.5 12h2M15.5 12h2"/>'
    };

    // Browsers drop a click whose icon was replaced mid-press, and playing videos sync many times a second.
    function setIcon(button, name) {
        if (button.dataset.icon === name) return;
        button.dataset.icon = name;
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

    async function resetPlace(pip) {
        const frame = { width: pip.outerWidth - pip.innerWidth, height: pip.outerHeight - pip.innerHeight };
        const response = await chrome.runtime.sendMessage({ type: 'resetMiniPlayer', frame });
        if (!response?.success) throw new Error(response?.error || 'No answer from the extension.');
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

    // Keeps the button in the page's controls while the feature is on.
    function addLauncher(site, { onPress, getLabel = () => 'Open mini player', onSwitch }) {
        function attach() {
            const controls = site.findControls();
            if (!controls || controls.querySelector(`#${BUTTON_ID}`)) return;
            const launcher = button(document, getLabel(), 'popout', onPress);
            launcher.id = BUTTON_ID;
            launcher.className = site.button.className;
            launcher.style.cssText = `display:inline-flex;align-items:center;justify-content:center;vertical-align:top;border:0;background:transparent;color:inherit;cursor:pointer;${site.button.style}`;
            launcher.firstElementChild.style.cssText = site.button.iconStyle;
            controls.insertBefore(launcher, site.button.findNext?.(controls) ?? controls.firstChild);
        }

        const observer = new MutationObserver(attach);

        watchFeature(site.settingKey, isOn => {
            if (isOn) {
                observer.observe(document.documentElement, { childList: true, subtree: true });
                attach();
            } else {
                observer.disconnect();
                document.getElementById(BUTTON_ID)?.remove();
            }
            onSwitch?.(isOn);
        });

        return {
            setLabel(label) {
                const launcher = document.getElementById(BUTTON_ID);
                if (!launcher) return;
                launcher.title = label;
                launcher.setAttribute('aria-label', label);
            }
        };
    }

    // A site says where its video and controls are, and what happens when its page changes under an open mini player.
    function addMiniPlayer(site) {
        let popout = null;
        let opening = false;
        let enabled = false;

        async function openPlayer() {
            if (popout && !popout.closed) {
                popout.focus();
                return;
            }
            if (opening) return;
            const video = site.findVideo();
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
                    ...MINI_PLAYER_SIZE,
                    preferInitialWindowPlacement: !await hasSavedPlace()
                });
                // Navigation can replace the source player, or the feature can be switched off, while the browser opens the window.
                if (!video.isConnected || !enabled) {
                    popout.close();
                    popout = null;
                    return;
                }
                mountPlayer(popout, video);
                restorePlace();
                labelLauncher('Focus mini player');
            } catch (error) {
                if (popout && !popout.closed) popout.close();
                popout = null;
                labelLauncher(`Could not open mini player: ${error.message}`);
            } finally {
                opening = false;
            }
        }

        const labelLauncher = label => (site.labelLauncher ?? launcher.setLabel)(label);

        function mountPlayer(pip, firstVideo) {
            let video = firstVideo;
            const doc = pip.document;
            doc.title = `${site.name} · Mini player`;
            doc.documentElement.lang = 'en';
            const style = doc.createElement('style');
            style.textContent = `
                * { box-sizing: border-box; }
                html, body { margin: 0; width: 100%; height: 100%; background: #090909; color: white; font: 12px system-ui, sans-serif; }
                .player { position: relative; width: 100%; height: 100%; overflow: hidden; }
                video, canvas { display: block !important; width: 100% !important; height: 100% !important; position: static !important; object-fit: contain !important; transform: none !important; }
                .artwork { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; background: #090909; }
                .artwork[hidden] { display: none; }
                .caption { position: absolute; left: 8%; right: 8%; bottom: 12px; margin: 0; text-align: center; font-size: clamp(12px, 4vw, 26px); line-height: 1.35; pointer-events: none; transition: bottom 160ms; }
                .caption span { padding: 2px 8px; border-radius: 3px; background: #000000bf; white-space: pre-line; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
                .player.active .caption, .player:has(:focus-visible) .caption { bottom: 80px; }
                .controls { position: absolute; inset: 0; pointer-events: none; opacity: 0; transition: opacity 160ms; }
                .transport { position: absolute; inset: auto 12px 12px; padding: 6px 8px; border-radius: 10px; background: #101010b8; backdrop-filter: blur(8px); pointer-events: auto; }
                .center-controls { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); display: flex; gap: 12px; pointer-events: auto; }
                .center-controls button { width: 44px; height: 44px; border-radius: 50%; background: #101010b8; pointer-events: auto; }
                .player.active .controls, .player:has(:focus-visible) .controls { opacity: 1; }
                .player:not(.active):not(:has(:focus-visible)) { cursor: none; }
                .player:not(.active):not(:has(:focus-visible)) .controls, .player:not(.active):not(:has(:focus-visible)) .controls * { pointer-events: none; }
                .row { display: flex; align-items: center; gap: 8px; }
                button { display: grid; place-items: center; width: 30px; height: 30px; padding: 5px; border: 0; border-radius: 6px; color: inherit; background: transparent; cursor: pointer; }
                button:hover { background: #ffffff24; }
                button:focus-visible, input:focus-visible { outline: 2px solid white; outline-offset: 2px; }
                svg { width: 20px; height: 20px; }
                .captions-toggle[hidden] { display: none; }
                .captions-toggle[aria-pressed="true"] rect { fill: currentColor; }
                .captions-toggle[aria-pressed="true"] path { stroke: #101010; }
                .time { margin-right: auto; font-variant-numeric: tabular-nums; white-space: nowrap; color: #eee; }
                input { display: block; width: 100%; height: 14px; margin: 0 0 3px; accent-color: white; cursor: pointer; }
                input:disabled { opacity: .35; cursor: default; }
                .top { position: absolute; top: 10px; left: 12px; right: 12px; display: flex; align-items: flex-start; gap: 8px; pointer-events: none; }
                .status { flex: 1; min-width: 0; margin: 0; text-shadow: 0 1px 4px black; }
                .jump-ahead { display: flex; align-items: center; gap: 5px; flex: none; width: auto; max-width: 70%; padding: 5px 10px 5px 7px; font: inherit; font-weight: 600; background: #101010b8; backdrop-filter: blur(8px); pointer-events: auto; }
                .jump-ahead:hover { background: #3a3a3ae0; }
                .jump-ahead[hidden] { display: none; }
                .jump-ahead svg { flex: none; }
                .jump-ahead span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
                @media (max-width: 280px) { .row { gap: 0; } }
                @media (hover: none) { .controls { opacity: 1; } .caption { bottom: 80px; } }
                @media (prefers-reduced-motion: reduce) { .controls, .caption { transition: none; } }
            `;
            doc.head.append(style);
            const player = doc.createElement('main');
            player.className = 'player';
            player.setAttribute('aria-label', `${site.name} mini player`);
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
                    status.textContent = `Playback unavailable. Return to ${site.name} to continue.`;
                }
            };
            const play = button(doc, 'Play', 'play', togglePlay);
            play.className = 'play-toggle';
            // A site sets its own mute on each new video, so press its button where it has one.
            function toggleMute() {
                const muted = !video.muted;
                site.findMuteButton?.()?.click();
                if (video.muted !== muted) video.muted = muted;
            }
            const mute = button(doc, 'Mute', 'volume', toggleMute);
            const captionsToggle = button(doc, 'Captions', 'captions', () => site.getCaptionToggle?.()?.press());
            captionsToggle.className = 'captions-toggle';
            const timestamp = doc.createElement('span');
            timestamp.className = 'time';
            const back = button(doc, `Return to ${site.name}`, 'back', () => {
                window.focus();
                pip.close();
            });
            const reset = button(doc, 'Reset size and position', 'target', async () => {
                try {
                    await resetPlace(pip);
                } catch (error) {
                    console.error('Infinity Gauntlet: Could not reset the mini player\u2019s size and position:', error);
                    status.textContent = 'Couldn\u2019t reset the size and position.';
                }
            });
            row.append(mute, captionsToggle, timestamp, reset, back);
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

            // The page's own offer, so it shows without hovering and only for as long as the page makes it.
            const jumpAhead = button(doc, 'Jump ahead', 'forward', () => site.getJumpAhead?.()?.press());
            jumpAhead.className = 'jump-ahead';
            const jumpAheadLabel = doc.createElement('span');
            jumpAhead.append(jumpAheadLabel);
            function syncJumpAhead() {
                const label = site.getJumpAhead?.()?.label;
                jumpAhead.hidden = !label;
                if (!label || jumpAheadLabel.textContent === label) return;
                jumpAheadLabel.textContent = label;
                jumpAhead.title = label;
                jumpAhead.setAttribute('aria-label', label);
            }
            const top = doc.createElement('div');
            top.className = 'top';
            top.append(status, jumpAhead);

            const artwork = doc.createElement('img');
            artwork.className = 'artwork';
            artwork.alt = 'Current track artwork';
            artwork.hidden = true;
            function syncArtwork() {
                const url = site.getArtwork?.(video);
                artwork.hidden = !url;
                if (url && artwork.getAttribute('src') !== url) artwork.src = url;
            }

            const caption = doc.createElement('p');
            caption.className = 'caption';
            const captionText = doc.createElement('span');
            caption.append(captionText);
            function syncCaption() {
                const toggle = site.getCaptionToggle?.();
                captionsToggle.hidden = !toggle;
                captionsToggle.setAttribute('aria-pressed', String(Boolean(toggle?.isOn)));
                const text = site.getCaption?.() ?? '';
                if (captionText.textContent !== text) captionText.textContent = text;
                caption.hidden = !text;
            }

            const placeholder = document.createComment('Infinity Gauntlet mini player video');
            const events = ['play', 'pause', 'timeupdate', 'durationchange', 'volumechange', 'loadedmetadata', 'ended'];
            let original = null;
            let nextVideoTimer = null;
            let loadingTimer = null;
            let wantsToPlay = false;
            let isStartingInPage = false;
            player.append(artwork, caption, top, controls);
            doc.body.append(player);

            function takeVideo() {
                const wasPlaying = !video.paused;
                wantsToPlay = wasPlaying;
                original = { style: video.getAttribute('style'), controls: video.controls };
                video.before(placeholder);
                video.removeAttribute('style');
                video.controls = false;
                player.prepend(video);
                site.onVideoTaken?.(video);
                events.forEach(event => video.addEventListener(event, sync));
                video.addEventListener('emptied', waitForLoading);
                video.addEventListener('loadedmetadata', stopWaitingForLoading);
                video.addEventListener('playing', noteIntent);
                video.addEventListener('pause', noteIntent);
                video.addEventListener('canplay', startInPage);
                if (wasPlaying) video.play().catch(() => {
                    status.textContent = 'Press play to continue.';
                });
            }

            function letGoOfVideo() {
                stopWaitingForLoading();
                events.forEach(event => video.removeEventListener(event, sync));
                video.removeEventListener('emptied', waitForLoading);
                video.removeEventListener('loadedmetadata', stopWaitingForLoading);
                video.removeEventListener('playing', noteIntent);
                video.removeEventListener('pause', noteIntent);
                video.removeEventListener('canplay', startInPage);
            }

            // A video that reached its end is paused too, but nobody asked it to stop.
            function noteIntent() {
                wantsToPlay = !video.paused || video.ended;
            }

            // Browsers refuse to start a video in a window nobody has clicked in, which stops a playlist at its
            // next video. The page has been clicked, so the video starts there and comes straight back.
            async function startInPage() {
                if (!wantsToPlay || !video.paused || video.ended || isStartingInPage) return;
                if (pip.navigator.userActivation?.hasBeenActive || isVideoGone()) return;
                const starting = video;
                isStartingInPage = true;
                placeholder.after(starting);
                try {
                    await starting.play();
                } catch {
                    status.textContent = 'Press play to continue.';
                } finally {
                    isStartingInPage = false;
                    if (!pip.closed && video === starting && placeholder.isConnected) player.prepend(starting);
                }
            }

            function returnVideo() {
                const resumePlayback = !video.paused;
                letGoOfVideo();
                // A style set by the page since then is for the video playing now, which can have another shape.
                if (original.style !== null && !video.hasAttribute('style')) video.setAttribute('style', original.style);
                video.controls = original.controls;
                if (placeholder.parentNode) placeholder.replaceWith(video);
                if (resumePlayback && video.isConnected) video.play().catch(() => {});
            }

            // The page took its player away, which is not the same as closing the mini player.
            function isVideoGone() {
                return !placeholder.isConnected || !player.contains(video);
            }

            function switchVideo(next) {
                clearTimeout(nextVideoTimer);
                nextVideoTimer = null;
                stopHold();
                letGoOfVideo();
                next.muted = video.muted;
                video.pause();
                video.remove();
                placeholder.remove();
                video = next;
                takeVideo();
                labelLauncher('Focus mini player');
                sync();
            }

            function waitForNextVideo() {
                if (nextVideoTimer) return;
                video.pause();
                status.textContent = 'Waiting for the next video\u2026';
                nextVideoTimer = setTimeout(() => {
                    nextVideoTimer = null;
                    if (isVideoGone()) pip.close();
                }, NEXT_VIDEO_WAIT_MS);
            }

            // Not every video in a playlist can play, and the page's own message about it stays in the page.
            function waitForLoading() {
                clearTimeout(loadingTimer);
                loadingTimer = setTimeout(() => {
                    status.textContent = `This video isn\u2019t loading. Return to ${site.name} to see why.`;
                }, LOADING_WAIT_MS);
            }

            function stopWaitingForLoading() {
                clearTimeout(loadingTimer);
                status.textContent = '';
            }

            // For when the page changes: it can keep its video, replace it, or have none.
            function followPage() {
                if (isStartingInPage) return;
                const next = site.findVideo();
                if (next && (isVideoGone() || next.parentElement === placeholder.parentElement)) switchVideo(next);
                else if (isVideoGone()) waitForNextVideo();
                else sync();
            }

            function sync() {
                syncArtwork();
                syncCaption();
                syncJumpAhead();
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
                if (offset === holdSteps[0]) site.onSkipForward?.();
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
            let idleTimer = null;
            let isPointerInside = false;

            function showControls() {
                player.classList.add('active');
                clearTimeout(idleTimer);
                idleTimer = setTimeout(hideIdleControls, CONTROLS_IDLE_MS);
            }

            // They stay while in use, and while paused under the pointer, with nothing playing to uncover.
            function hideIdleControls() {
                const isOverControl = Boolean(player.querySelector('.transport:hover, .center-controls:hover, .top button:hover'));
                if (hold || isOverControl || (isPointerInside && video.paused)) {
                    idleTimer = setTimeout(hideIdleControls, CONTROLS_IDLE_MS);
                    return;
                }
                hideControls();
            }

            function hideControls() {
                clearTimeout(idleTimer);
                idleTimer = null;
                player.classList.remove('active');
            }

            player.addEventListener('pointermove', () => {
                isPointerInside = true;
                showControls();
            });
            player.addEventListener('pointerdown', showControls);
            player.addEventListener('pointerleave', () => {
                isPointerInside = false;
                hideControls();
            });
            doc.addEventListener('keydown', showControls);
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
                if (event.key.toLowerCase() === 'm' && !event.repeat) toggleMute();
            });
            doc.addEventListener('keyup', event => {
                if (hold?.source === event.key) stopHold();
                if (event.code === 'Space' || event.key === ' ') event.preventDefault();
            });
            takeVideo();
            const stopWatching = site.watchPage({
                close: () => pip.close(),
                followPage
            });
            pip.addEventListener('pagehide', () => {
                clearTimeout(nextVideoTimer);
                hideControls();
                stopHold();
                stopWatching();
                pip.removeEventListener('blur', stopHold);
                returnVideo();
                labelLauncher('Open mini player');
                popout = null;
            }, { once: true });
            sync();
        }

        const launcher = addLauncher(site, {
            onPress: openPlayer,
            getLabel: () => (popout && !popout.closed ? 'Focus mini player' : 'Open mini player'),
            onSwitch(value) {
                enabled = value;
                if (!enabled && popout && !popout.closed) popout.close();
            }
        });
        return { open: openPlayer };
    }

    globalThis.InfinityGauntletMiniPlayer = { addMiniPlayer, addLauncher };
})();
