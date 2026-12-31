(() => {
    'use strict';

    const { MINI_PLAYER_KEY } = globalThis.InfinityGauntletYouTube;
    const isMusic = location.hostname === 'music.youtube.com' || Boolean(document.querySelector('ytmusic-player-bar'));
    const button = {
        style: 'width:48px;min-width:40px;height:40px',
        iconStyle: 'width:23px;height:23px'
    };

    const youtube = {
        name: 'YouTube',
        settingKey: MINI_PLAYER_KEY,
        button: { ...button, className: 'ytp-button' },
        findVideo: () => document.querySelector('#movie_player video'),
        findControls: () => document.querySelector('#movie_player .ytp-right-controls'),
        // YouTube draws captions beside the video, so they don't move with it. Its "Click [icon] for settings" notice is left out.
        getCaption: () => [...document.querySelectorAll('#movie_player .caption-window:not(:has(svg)) .caption-visual-line')]
            .map(line => line.textContent.trim()).filter(Boolean).join('\n'),
        getCaptionToggle() {
            const toggle = document.querySelector('#movie_player .ytp-subtitles-button');
            // Without captions YouTube fades the icon or hides the button, depending on the version it serves.
            // Its labels are translated, and one says "unavailable" even with captions.
            if (!toggle || toggle.querySelector('svg[fill-opacity="0.3"]') || getComputedStyle(toggle).display === 'none') return null;
            return { isOn: toggle.getAttribute('aria-pressed') === 'true', press: () => toggle.click() };
        },
        // Its label is translated, so use the place YouTube puts the button, which is empty without an offer.
        getJumpAhead() {
            const jump = document.querySelector('#movie_player .ytp-timely-actions-overlay button:not([aria-disabled="true"])');
            if (!jump) return null;
            return { label: jump.textContent.trim() || jump.getAttribute('aria-label'), press: () => jump.click() };
        },
        // YouTube offers to jump ahead only after a skip with its own keys. Its L key also skips ten seconds, so the
        // mini player's skip to the same place changes nothing more.
        onSkipForward: () => document.querySelector('#movie_player').dispatchEvent(new KeyboardEvent('keydown', {
            key: 'l', code: 'KeyL', keyCode: 76, bubbles: true, cancelable: true
        })),
        findMuteButton: () => document.querySelector('#movie_player .ytp-mute-button'),
        // The next video plays in the same player, but any other page takes the player away.
        watchPage({ close, followPage }) {
            const observer = new MutationObserver(followPage);
            observer.observe(document.querySelector('#movie_player'), {
                subtree: true, childList: true, characterData: true, attributes: true,
                attributeFilter: ['aria-pressed', 'fill-opacity']
            });
            const closeOutsideVideos = event => { if (event.detail?.pageType !== 'watch') close(); };
            document.addEventListener('yt-navigate-start', closeOutsideVideos);
            return () => {
                observer.disconnect();
                document.removeEventListener('yt-navigate-start', closeOutsideVideos);
            };
        }
    };

    const youtubeMusic = {
        name: 'YouTube Music',
        settingKey: MINI_PLAYER_KEY,
        button: { ...button, className: 'infinity-music-popout' },
        findVideo: () => document.querySelector('ytmusic-player video'),
        findControls: () => document.querySelector('ytmusic-player-bar .right-controls-buttons, ytmusic-player-bar #right-controls'),
        getArtwork(video) {
            const musicPlayer = document.querySelector('ytmusic-player');
            const image = musicPlayer?.querySelector('#song-image img');
            const audioOnly = !musicPlayer?.hasAttribute('video-mode') || video.videoWidth === 0;
            return audioOnly ? image?.currentSrc || image?.src : null;
        },
        findMuteButton: () => document.querySelector('ytmusic-player-bar .volume'),
        // Music keeps playing across browsing routes.
        watchPage({ followPage }) {
            const observer = new MutationObserver(followPage);
            observer.observe(document.documentElement, {
                subtree: true, childList: true, attributes: true,
                attributeFilter: ['src', 'video-mode']
            });
            return () => observer.disconnect();
        }
    };

    globalThis.InfinityGauntletMiniPlayer.addMiniPlayer(isMusic ? youtubeMusic : youtube);
})();
