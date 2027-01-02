const fs = require('fs');
const path = require('path');
require('../../src/youtube-settings');
const source = ['mini-player.js', 'youtube-player.js']
    .map(file => fs.readFileSync(path.join(__dirname, '../../src', file), 'utf8')).join('\n');

describe.each(['YouTube', 'YouTube Music'])('%s mini player', service => {
    const isMusic = service === 'YouTube Music';
    let video;
    let pip;
    let launcher;
    let observe;
    let refresh;
    let disconnect;
    const flush = async () => { for (let turn = 0; turn < 8; turn += 1) await Promise.resolve(); };
    const setMiniPlayer = newValue => {
        for (const [listener] of chrome.storage.onChanged.addListener.mock.calls) {
            listener({ youtubeMiniPlayer: { newValue } }, 'sync');
        }
    };

    beforeEach(async () => {
        jest.useFakeTimers();
        document.body.innerHTML = '<div id="movie_player"><video style="width: 640px" controls></video><div class="ytp-right-controls"></div></div>';
        if (isMusic) {
            const musicPlayer = document.createElement('ytmusic-player');
            document.querySelector('#movie_player').replaceWith(musicPlayer);
            musicPlayer.innerHTML = '<div id="song-image"><img src="https://example.com/cover.jpg"></div><div id="movie_player"><video style="width: 640px" controls></video></div>';
            document.body.insertAdjacentHTML('beforeend', '<ytmusic-player-bar><div id="right-controls"><div class="right-controls-buttons ytp-right-controls"></div></div></ytmusic-player-bar>');
        }
        video = document.querySelector('video');
        Object.defineProperty(video, 'paused', { configurable: true, writable: true, value: false });
        Object.defineProperty(video, 'duration', { configurable: true, writable: true, value: 120 });
        video.play = jest.fn(async () => { video.paused = false; video.dispatchEvent(new Event('play')); });
        video.pause = jest.fn(() => { video.paused = true; video.dispatchEvent(new Event('pause')); });
        pip = new EventTarget();
        pip.navigator = { userActivation: { hasBeenActive: false } };
        pip.document = document.implementation.createHTMLDocument();
        pip.closed = false;
        pip.focus = jest.fn();
        pip.close = jest.fn(() => {
            pip.closed = true;
            pip.dispatchEvent(new Event('pagehide'));
        });
        window.documentPictureInPicture = { requestWindow: jest.fn().mockResolvedValue(pip) };
        disconnect = jest.fn();
        chrome.storage.sync.get.mockResolvedValue({});
        chrome.storage.local.get.mockResolvedValue({});
        observe = jest.spyOn(window, 'MutationObserver').mockImplementation(callback => {
            refresh = callback;
            return { observe: jest.fn(), disconnect };
        });
        window.eval(source);
        await flush();
        launcher = document.getElementById('infinity-mini-player-button');
    });

    afterEach(() => {
        if (!pip.closed) pip.close();
        observe.mockRestore();
        jest.useRealTimers();
        delete window.documentPictureInPicture;
        delete document.pictureInPictureEnabled;
        document.body.innerHTML = '';
    });

    it('adds one launcher and reattaches when YouTube replaces its controls', () => {
        refresh();
        expect(document.querySelectorAll('#infinity-mini-player-button')).toHaveLength(1);
        document.querySelector('.ytp-right-controls').innerHTML = '';
        refresh();
        expect(document.querySelectorAll('#infinity-mini-player-button')).toHaveLength(1);
    });

    it('removes the launcher when switched off and adds it back when switched on', () => {
        setMiniPlayer(false);
        expect(document.getElementById('infinity-mini-player-button')).toBeNull();
        expect(disconnect).toHaveBeenCalledTimes(1);
        setMiniPlayer(true);
        expect(document.querySelectorAll('#infinity-mini-player-button')).toHaveLength(1);
    });

    it('stays off on load when it was switched off', async () => {
        launcher.remove();
        chrome.storage.sync.get.mockResolvedValue({ youtubeMiniPlayer: false });
        window.eval(source);
        await flush();
        expect(document.getElementById('infinity-mini-player-button')).toBeNull();
    });

    it('returns the video when switched off with the mini player open', async () => {
        const parent = video.parentNode;
        launcher.click();
        await flush();
        setMiniPlayer(false);
        expect(pip.close).toHaveBeenCalledTimes(1);
        expect(video.parentNode).toBe(parent);
        expect(video.paused).toBe(false);
    });

    it('discards an opening popout when switched off', async () => {
        launcher.click();
        setMiniPlayer(false);
        await flush();
        expect(pip.close).toHaveBeenCalledTimes(1);
        expect(pip.document.querySelector('video')).toBeNull();
        expect(document.querySelector('#movie_player video')).toBe(video);
    });

    it.each([
        ['at the default place when none was saved', {}, true],
        ['near the saved place, then lets the worker put it exactly there', { miniPlayerLayout: { left: 1, top: 2, width: 3, height: 4 } }, false]
    ])('opens %s', async (_, stored, preferInitialWindowPlacement) => {
        chrome.storage.local.get.mockResolvedValue(stored);
        launcher.click();
        await flush();
        expect(window.documentPictureInPicture.requestWindow).toHaveBeenCalledWith({ width: 400, height: 225, preferInitialWindowPlacement });
        expect(chrome.runtime.sendMessage.mock.calls).toEqual([[{ type: 'placeMiniPlayer' }]]);
    });

    describe('reset button', () => {
        const reset = () => pip.document.querySelector('[aria-label="Reset size and position"]');

        beforeEach(async () => {
            Object.assign(pip, { innerWidth: 400, innerHeight: 225, outerWidth: 400, outerHeight: 259 });
            launcher.click();
            await flush();
            chrome.runtime.sendMessage.mockClear();
        });

        it('sits just before the button that returns to the page', () => {
            expect(reset().nextElementSibling.getAttribute('aria-label')).toBe(`Return to ${service}`);
        });

        it('asks the worker to put the window back, with the browser bar it measured', async () => {
            chrome.runtime.sendMessage.mockResolvedValue({ success: true });
            reset().click();
            await flush();
            expect(chrome.runtime.sendMessage.mock.calls).toEqual([[{ type: 'resetMiniPlayer', frame: { width: 0, height: 34 } }]]);
            expect(pip.document.querySelector('.status').textContent).toBe('');
        });

        it('says so when the worker could not do it', async () => {
            const log = jest.spyOn(console, 'error').mockImplementation(() => {});
            chrome.runtime.sendMessage.mockResolvedValue({ success: false, error: 'No window.' });
            reset().click();
            await flush();
            expect(pip.document.querySelector('.status').textContent).toBe('Couldn\u2019t reset the size and position.');
            expect(log).toHaveBeenCalledTimes(1);
            log.mockRestore();
        });
    });

    describe('controls', () => {
        let player;
        const isShown = () => player.classList.contains('active');
        const send = (target, type) => target.dispatchEvent(new Event(type, { bubbles: true }));

        beforeEach(async () => {
            launcher.click();
            await flush();
            player = pip.document.querySelector('.player');
        });

        it('show on a move and hide after three still seconds while playing', () => {
            expect(isShown()).toBe(false);
            send(player, 'pointermove');
            expect(isShown()).toBe(true);
            jest.advanceTimersByTime(2900);
            send(player, 'pointermove');
            jest.advanceTimersByTime(2900);
            expect(isShown()).toBe(true);
            jest.advanceTimersByTime(100);
            expect(isShown()).toBe(false);
        });

        it('stay while paused under the pointer, and hide once it plays', async () => {
            send(player, 'pointermove');
            video.pause();
            jest.advanceTimersByTime(6000);
            expect(isShown()).toBe(true);
            await video.play();
            jest.advanceTimersByTime(3000);
            expect(isShown()).toBe(false);
        });

        it('stay while the pointer is on one of them', () => {
            send(player, 'pointermove');
            const matches = jest.spyOn(player, 'querySelector').mockImplementation(selector => (selector.includes(':hover') ? player : null));
            jest.advanceTimersByTime(6000);
            expect(isShown()).toBe(true);
            matches.mockRestore();
            jest.advanceTimersByTime(3000);
            expect(isShown()).toBe(false);
        });

        it('come back on a key, and hide at once when the pointer leaves', () => {
            pip.document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
            expect(isShown()).toBe(true);
            send(player, 'pointermove');
            send(player, 'pointerleave');
            expect(isShown()).toBe(false);
        });
    });

    it('still opens when the extension was reloaded and can no longer be asked', async () => {
        const log = jest.spyOn(console, 'error').mockImplementation(() => {});
        chrome.storage.local.get.mockRejectedValue(new Error('Extension context invalidated.'));
        chrome.runtime.sendMessage.mockImplementationOnce(() => { throw new Error('Extension context invalidated.'); });
        launcher.click();
        await flush();
        expect(pip.document.querySelector('video')).toBe(video);
        expect(pip.close).not.toHaveBeenCalled();
        log.mockRestore();
    });

    it('moves the same video and restores its placement, styles, controls and playback', async () => {
        const parent = video.parentNode;
        launcher.click();
        await flush();
        expect(pip.document.querySelector('video')).toBe(video);
        expect(video.controls).toBe(false);
        expect(video.play).toHaveBeenCalledTimes(1);
        expect(launcher.getAttribute('aria-label')).toBe('Focus mini player');
        pip.close();
        expect(video.parentNode).toBe(parent);
        expect(video.getAttribute('style')).toBe('width: 640px');
        expect(video.controls).toBe(true);
        expect(video.play).toHaveBeenCalledTimes(2);
        expect(launcher.getAttribute('aria-label')).toBe('Open mini player');
    });

    it('does not start a paused video', async () => {
        video.paused = true;
        launcher.click();
        await flush();
        pip.close();
        expect(video.play).not.toHaveBeenCalled();
    });

    it('supports pause, play, mute and seeking', async () => {
        launcher.click();
        await flush();
        const control = name => pip.document.querySelector(`[aria-label="${name}"]`);
        control('Pause').click();
        expect(video.pause).toHaveBeenCalled();
        control('Play').click();
        await flush();
        expect(video.paused).toBe(false);
        control('Mute').click();
        expect(video.muted).toBe(true);
        const seek = control('Seek video');
        seek.value = '65';
        seek.dispatchEvent(new Event('input'));
        expect(video.currentTime).toBe(65);
        video.dispatchEvent(new Event('timeupdate'));
        expect(pip.document.querySelector('.time').textContent).toBe('1:05 / 2:00');
    });

    // Browsers drop the click when the pressed icon is replaced before the mouse button is released.
    it('keeps the pressed icon in place while the video plays, and changes it with the state', async () => {
        launcher.click();
        await flush();
        for (const name of ['Pause', 'Mute']) {
            const control = pip.document.querySelector(`[aria-label="${name}"]`);
            const pressed = control.firstElementChild;
            video.dispatchEvent(new Event('timeupdate'));
            expect(control.firstElementChild).toBe(pressed);
            control.click();
            video.dispatchEvent(new Event('volumechange'));
            expect(control.firstElementChild.innerHTML).not.toBe(pressed.innerHTML);
        }
    });

    it('seeks by ten seconds with arrow keys, including focused controls, and clamps bounds', async () => {
        launcher.click();
        await flush();
        const press = (target, key) => {
            target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
            target.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
        };
        video.currentTime = 30;
        press(pip.document.body, 'ArrowLeft');
        expect(video.currentTime).toBe(20);
        press(pip.document.querySelector('button'), 'ArrowRight');
        expect(video.currentTime).toBe(30);
        video.currentTime = 118;
        press(pip.document.querySelector('input'), 'ArrowRight');
        expect(video.currentTime).toBe(120);
        video.currentTime = 2;
        press(pip.document.body, 'ArrowLeft');
        expect(video.currentTime).toBe(0);
    });

    it('increases held arrow seeking through the total offsets and resets on release', async () => {
        video.duration = 1000;
        video.currentTime = 200;
        launcher.click();
        await flush();
        const key = (type, value, repeat = false) => pip.document.body.dispatchEvent(
            new KeyboardEvent(type, { key: value, repeat, bubbles: true })
        );
        key('keydown', 'ArrowRight');
        expect(video.currentTime).toBe(210);
        for (const target of [220, 230, 260, 380]) {
            key('keydown', 'ArrowRight', true);
            jest.advanceTimersByTime(750);
            expect(video.currentTime).toBe(target);
        }
        jest.advanceTimersByTime(5000);
        expect(video.currentTime).toBe(380);
        key('keyup', 'ArrowRight');
        key('keydown', 'ArrowLeft');
        expect(video.currentTime).toBe(370);
        key('keyup', 'ArrowLeft');
        jest.advanceTimersByTime(1000);
        expect(video.currentTime).toBe(370);
    });

    it('supports pointer holds without an extra seek from the release click', async () => {
        video.duration = 1000;
        video.currentTime = 400;
        launcher.click();
        await flush();
        const rewind = pip.document.querySelector('[aria-label^="Rewind"]');
        rewind.dispatchEvent(new MouseEvent('pointerdown', { button: 0, bubbles: true }));
        expect(video.currentTime).toBe(390);
        jest.advanceTimersByTime(2250);
        expect(video.currentTime).toBe(340);
        rewind.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
        rewind.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true }));
        jest.advanceTimersByTime(2000);
        expect(video.currentTime).toBe(340);
        pip.document.querySelector('[aria-label^="Forward"]').click();
        expect(video.currentTime).toBe(350);
    });

    it('stops held seeking when the window loses focus or closes', async () => {
        launcher.click();
        await flush();
        const key = () => pip.document.body.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'ArrowRight', bubbles: true
        }));
        key();
        pip.dispatchEvent(new Event('blur'));
        jest.advanceTimersByTime(3000);
        expect(video.currentTime).toBe(10);
        key();
        pip.close();
        jest.advanceTimersByTime(3000);
        expect(video.currentTime).toBe(20);
    });

    it('toggles playback once per Space press even when a different control has focus', async () => {
        launcher.click();
        await flush();
        const mute = pip.document.querySelector('[aria-label="Mute"]');
        const press = repeat => mute.dispatchEvent(new KeyboardEvent('keydown', {
            key: ' ', code: 'Space', repeat, bubbles: true, cancelable: true
        }));
        press(false);
        expect(video.paused).toBe(true);
        press(true);
        expect(video.paused).toBe(true);
        press(false);
        await flush();
        expect(video.paused).toBe(false);
        expect(video.muted).toBe(false);
    });

    it('does not seek live streams or intercept modified arrow shortcuts', async () => {
        launcher.click();
        await flush();
        video.currentTime = 30;
        pip.document.body.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'ArrowRight', altKey: true, bubbles: true
        }));
        expect(video.currentTime).toBe(30);
        video.duration = Infinity;
        pip.document.body.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'ArrowLeft', bubbles: true
        }));
        expect(video.currentTime).toBe(30);
    });

    it('disables seeking for live streams', async () => {
        video.duration = Infinity;
        launcher.click();
        await flush();
        expect(pip.document.querySelector('input').disabled).toBe(true);
        expect(pip.document.querySelector('.time').textContent).toBe('Live');
    });

    it('focuses the existing window instead of opening a duplicate', async () => {
        launcher.click();
        launcher.click();
        await flush();
        launcher.click();
        expect(window.documentPictureInPicture.requestWindow).toHaveBeenCalledTimes(1);
        expect(pip.focus).toHaveBeenCalledTimes(1);
    });

    it('restores YouTube on navigation but keeps Music playing across browsing routes', async () => {
        launcher.click();
        await flush();
        document.dispatchEvent(new Event('yt-navigate-start'));
        if (isMusic) {
            expect(pip.close).not.toHaveBeenCalled();
            expect(pip.document.querySelector('video')).toBe(video);
        } else {
            expect(pip.close).toHaveBeenCalled();
            expect(document.querySelector('#movie_player video')).toBe(video);
        }
    });

    it('leaves the source intact when opening is rejected and allows retry', async () => {
        window.documentPictureInPicture.requestWindow.mockRejectedValueOnce(new Error('Denied'));
        launcher.click();
        await flush();
        expect(document.querySelector('#movie_player video')).toBe(video);
        expect(launcher.title).toContain('Denied');
        launcher.click();
        await flush();
        expect(pip.document.querySelector('video')).toBe(video);
    });

    it('falls back to native video picture-in-picture on older browsers', async () => {
        delete window.documentPictureInPicture;
        document.pictureInPictureEnabled = true;
        video.requestPictureInPicture = jest.fn().mockResolvedValue({});
        launcher.click();
        await flush();
        expect(video.requestPictureInPicture).toHaveBeenCalledTimes(1);
        expect(document.querySelector('#movie_player video')).toBe(video);
    });

    describe('when YouTube offers to jump ahead', () => {
        const jump = () => pip.document.querySelector('.jump-ahead');
        const forward = () => pip.document.querySelector('.center-controls').lastElementChild;
        const player = () => document.querySelector('#movie_player');
        let pressed;

        // YouTube adds its button with the offer and removes it afterwards.
        function offer(html = '<button aria-label="Avancer"><svg></svg><div>Avancer</div></button>') {
            player().querySelector('.ytp-timely-actions-overlay')?.remove();
            player().insertAdjacentHTML('beforeend', `<div class="ytp-timely-actions-overlay">${html}</div>`);
            pressed = jest.fn();
            player().querySelector('.ytp-timely-actions-overlay button')?.addEventListener('click', pressed);
            refresh();
        }

        beforeEach(async () => {
            launcher.click();
            await flush();
        });

        it('shows no button until then', () => {
            expect(jump().hidden).toBe(true);
            offer('');
            expect(jump().hidden).toBe(true);
        });

        if (isMusic) {
            it('shows none on Music', () => {
                offer();
                expect(jump().hidden).toBe(true);
            });
            return;
        }

        it('shows YouTube\u2019s own label, presses YouTube\u2019s button, and goes when it goes', () => {
            offer();
            expect([jump().hidden, jump().textContent, jump().title]).toEqual([false, 'Avancer', 'Avancer']);
            jump().click();
            expect(pressed).toHaveBeenCalledTimes(1);
            offer('');
            expect(jump().hidden).toBe(true);
        });

        it('uses the spoken label when the button has no text, and leaves out a disabled one', () => {
            offer('<button aria-label="Jump ahead"><svg></svg></button>');
            expect(jump().textContent).toBe('Jump ahead');
            offer('<button aria-disabled="true">Jump ahead</button>');
            expect(jump().hidden).toBe(true);
        });

        it('keeps the same label element while the video plays, so a press is not lost', () => {
            offer();
            const label = jump().lastElementChild.firstChild;
            video.dispatchEvent(new Event('timeupdate'));
            expect(jump().lastElementChild.firstChild).toBe(label);
        });

        it('does nothing when the offer ended just before the press', () => {
            offer();
            player().querySelector('.ytp-timely-actions-overlay').remove();
            expect(() => jump().click()).not.toThrow();
        });

        describe('after its own ten second skip', () => {
            let keys;

            beforeEach(() => {
                keys = [];
                // YouTube's L key skips ten seconds too.
                player().addEventListener('keydown', event => {
                    keys.push([event.key, event.keyCode]);
                    video.currentTime += 10;
                });
                video.currentTime = 30;
            });

            it.each(['the button', 'the arrow key'])('lets YouTube know about %s, and still skips only ten seconds', way => {
                if (way === 'the button') forward().click();
                else pip.document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
                expect(keys).toEqual([['l', 76]]);
                expect(video.currentTime).toBe(40);
            });

            it('tells it once for a hold, and never for a rewind or a live stream', () => {
                pip.document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
                jest.advanceTimersByTime(750);
                expect(video.currentTime).toBe(50);
                pip.document.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight' }));
                pip.document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
                video.duration = Infinity;
                forward().click();
                expect(keys).toHaveLength(1);
            });
        });
    });

    it('shows no captions button when the page has none', async () => {
        launcher.click();
        await flush();
        expect(pip.document.querySelector('.captions-toggle').hidden).toBe(true);
    });

    if (!isMusic) {
        describe('with captions on the page', () => {
            const toggle = () => pip.document.querySelector('.captions-toggle');
            const caption = () => pip.document.querySelector('.caption');
            let pageToggle;

            beforeEach(async () => {
                document.querySelector('#movie_player').insertAdjacentHTML('beforeend', `
                    <button class="ytp-subtitles-button" aria-pressed="false" aria-label="Subtitles/closed captions unavailable"><svg></svg></button>
                    <div class="ytp-caption-window-container"></div>`);
                pageToggle = document.querySelector('.ytp-subtitles-button');
                pageToggle.addEventListener('click', () => {
                    pageToggle.setAttribute('aria-pressed', String(pageToggle.getAttribute('aria-pressed') !== 'true'));
                    refresh();
                });
                launcher.click();
                await flush();
            });

            it('presses the page\u2019s button and follows it, whichever side is used', () => {
                expect(toggle().hidden).toBe(false);
                expect(toggle().getAttribute('aria-label')).toBe('Captions');
                expect(toggle().getAttribute('aria-pressed')).toBe('false');
                toggle().click();
                expect(pageToggle.getAttribute('aria-pressed')).toBe('true');
                expect(toggle().getAttribute('aria-pressed')).toBe('true');
                pageToggle.click();
                expect(toggle().getAttribute('aria-pressed')).toBe('false');
            });

            it('shows the page\u2019s caption lines, without its settings notice', () => {
                const line = text => `<span class="caption-visual-line"><span class="ytp-caption-segment">${text}</span></span>`;
                document.querySelector('.ytp-caption-window-container').innerHTML = `
                    <div class="caption-window">${line('Hello')}${line('there <i>you</i>')}</div>
                    <div class="caption-window">${line('English')}${line('Click <svg></svg> for settings')}</div>`;
                refresh();
                expect(caption().textContent).toBe('Hello\nthere you');
                document.querySelector('.ytp-caption-window-container').innerHTML = '';
                refresh();
                expect(caption().hidden).toBe(true);
            });

            it('follows a caption whose text YouTube changes in place', async () => {
                pip.close();
                observe.mockRestore();
                document.querySelector('.ytp-caption-window-container').innerHTML = '<div class="caption-window"><span class="caption-visual-line">First</span></div>';
                pip.document = document.implementation.createHTMLDocument();
                pip.closed = false;
                launcher.click();
                await flush();
                expect(caption().textContent).toBe('First');
                document.querySelector('.caption-visual-line').firstChild.data = 'Second';
                await flush();
                expect(caption().textContent).toBe('Second');
            });

            it.each([
                ['fades its icon', '<svg fill-opacity="0.3"></svg>', ''],
                ['hides its button', '', 'display: none']
            ])('hides the button while a video has no captions and the page %s', (_, icon, style) => {
                pageToggle.innerHTML = icon;
                pageToggle.style.cssText = style;
                refresh();
                expect(toggle().hidden).toBe(true);
                pageToggle.innerHTML = '<svg></svg>';
                pageToggle.style.cssText = '';
                refresh();
                expect(toggle().hidden).toBe(false);
            });

            it('stops watching the page once the window closes', () => {
                disconnect.mockClear();
                pip.close();
                expect(disconnect).toHaveBeenCalledTimes(1);
            });
        });
    }

    if (isMusic) {
        it('uses the Music playback bar and updates artwork as songs change', async () => {
            expect(launcher.closest('ytmusic-player-bar')).not.toBeNull();
            launcher.click();
            await flush();
            expect(pip.document.title).toBe('YouTube Music · Mini player');
            const art = pip.document.querySelector('.artwork');
            expect(art.hidden).toBe(false);
            expect(art.src).toBe('https://example.com/cover.jpg');
            document.querySelector('#song-image img').src = 'https://example.com/next.jpg';
            video.dispatchEvent(new Event('loadedmetadata'));
            expect(art.src).toBe('https://example.com/next.jpg');
            document.querySelector('ytmusic-player').setAttribute('video-mode', '');
            Object.defineProperty(video, 'videoWidth', { configurable: true, value: 640 });
            video.dispatchEvent(new Event('loadedmetadata'));
            expect(art.hidden).toBe(true);
        });

        it('carries on in the same window when Music replaces its media element', async () => {
            launcher.click();
            await flush();
            video.muted = true;
            const next = document.createElement('video');
            next.play = jest.fn().mockResolvedValue();
            next.pause = jest.fn();
            document.querySelector('#movie_player').append(next);
            refresh();
            expect(pip.close).not.toHaveBeenCalled();
            expect(pip.document.querySelectorAll('video')).toHaveLength(1);
            expect(pip.document.querySelector('video')).toBe(next);
            expect(next.muted).toBe(true);
        });
    } else {
        const goTo = pageType => document.dispatchEvent(new CustomEvent('yt-navigate-start', { detail: { pageType } }));

        describe('when the browser refuses the next video in a window nobody has clicked in', () => {
            let playedFrom;

            const endVideo = () => {
                Object.defineProperty(video, 'ended', { configurable: true, value: true });
                video.pause();
            };
            const loadNextVideo = async () => {
                Object.defineProperty(video, 'ended', { configurable: true, value: false });
                video.dispatchEvent(new Event('emptied'));
                video.dispatchEvent(new Event('canplay'));
                await flush();
            };

            beforeEach(async () => {
                launcher.click();
                await flush();
                playedFrom = [];
                video.play = jest.fn(async () => {
                    playedFrom.push(video.ownerDocument);
                    refresh();
                    video.paused = false;
                });
            });

            it('starts it in the page and brings it straight back', async () => {
                endVideo();
                await loadNextVideo();
                expect(playedFrom).toEqual([document]);
                expect(video.paused).toBe(false);
                expect(pip.document.querySelector('.player').firstElementChild).toBe(video);
                expect(document.querySelector('video')).toBeNull();
            });

            it('leaves it to the page once the window has been clicked in', async () => {
                pip.navigator.userActivation.hasBeenActive = true;
                endVideo();
                await loadNextVideo();
                expect(playedFrom).toEqual([]);
            });

            it('does not start a video that was paused on purpose', async () => {
                video.pause();
                await loadNextVideo();
                expect(playedFrom).toEqual([]);
            });

            it('does not replay the last video', async () => {
                endVideo();
                video.dispatchEvent(new Event('canplay'));
                await flush();
                expect(playedFrom).toEqual([]);
            });

            it('asks for a press when the page may not start it either', async () => {
                video.play = jest.fn().mockRejectedValue(new Error('NotAllowedError'));
                endVideo();
                await loadNextVideo();
                expect(pip.document.querySelector('.status').textContent).toBe('Press play to continue.');
                expect(pip.document.querySelector('video')).toBe(video);
            });

            it('leaves the video in the page when the window closes meanwhile', async () => {
                video.play = jest.fn(async () => { video.paused = false; });
                endVideo();
                const loading = loadNextVideo();
                pip.close();
                await loading;
                expect(document.querySelector('#movie_player video')).toBe(video);
            });
        });

        it('stays open for the next video, and returns the video before any other page', async () => {
            launcher.click();
            await flush();
            goTo('watch');
            expect(pip.close).not.toHaveBeenCalled();
            expect(pip.document.querySelector('video')).toBe(video);
            goTo('browse');
            expect(pip.close).toHaveBeenCalledTimes(1);
            expect(document.querySelector('#movie_player video')).toBe(video);
        });

        it.each(['browse', 'channel', 'shorts', 'search'])('closes on a %s page', async pageType => {
            launcher.click();
            await flush();
            goTo(pageType);
            expect(pip.close).toHaveBeenCalledTimes(1);
        });
    }

    it.each(['the button', 'the M key'])('presses the page\u2019s own mute button with %s, so the next video keeps it', async way => {
        const pageMute = document.createElement('button');
        if (isMusic) {
            pageMute.className = 'volume';
            document.querySelector('ytmusic-player-bar').append(pageMute);
        } else {
            pageMute.className = 'ytp-mute-button';
            document.querySelector('#movie_player').append(pageMute);
        }
        const pressed = jest.fn(() => { video.muted = !video.muted; });
        pageMute.addEventListener('click', pressed);
        launcher.click();
        await flush();
        const toggle = () => way === 'the button'
            ? pip.document.querySelector('[aria-label="Mute"], [aria-label="Unmute"]').click()
            : pip.document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true }));
        toggle();
        expect([pressed.mock.calls.length, video.muted]).toEqual([1, true]);
        toggle();
        expect([pressed.mock.calls.length, video.muted]).toEqual([2, false]);
    });

    it('keeps the style the page gave a later video when it returns', async () => {
        launcher.click();
        await flush();
        video.setAttribute('style', 'width: 300px');
        pip.close();
        expect(video.getAttribute('style')).toBe('width: 300px');
    });

    it('says so when the next video does not load, until one does', async () => {
        launcher.click();
        await flush();
        const status = pip.document.querySelector('.status');
        video.dispatchEvent(new Event('emptied'));
        jest.advanceTimersByTime(9999);
        expect(status.textContent).toBe('');
        jest.advanceTimersByTime(1);
        expect(status.textContent).toBe(`This video isn\u2019t loading. Return to ${service} to see why.`);
        video.dispatchEvent(new Event('loadedmetadata'));
        expect(status.textContent).toBe('');
        expect(pip.close).not.toHaveBeenCalled();
    });

    it('discards an opening popout if navigation removed the source video', async () => {
        launcher.click();
        video.remove();
        await flush();
        expect(pip.close).toHaveBeenCalledTimes(1);
        expect(pip.document.querySelector('video')).toBeNull();
    });
});
