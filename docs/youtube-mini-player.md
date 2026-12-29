# YouTube and YouTube Music mini player

Click the popout icon in the video's right-hand controls to open a 400 × 225,
resizable, always-on-top player. On YouTube Music, the popout icon appears in the bottom playback bar.
Keep the source tab open. Songs show their current artwork; music videos retain
the video view. Both use the same hover controls and keyboard shortcuts.

Hover over the mini player or tab into it to reveal play/pause, mute, the timeline,
and return-to-YouTube controls in a floating overlay on the video. Left/Right arrow
keys and the left/right overlay buttons rewind/advance 10 seconds. Holding either
increases the total seek from the starting position to 20s, 30s, 1m, and 3m at
750ms intervals, then stops at 3m until released. Space or K toggles playback,
including when a control has focus. M toggles mute. Live streams show a Live label with seeking disabled.

Closing the window returns the same video to its original location. Navigating
within YouTube closes the mini player before the source player is replaced.
YouTube Music browsing keeps the popout open, with artwork refreshed as tracks
change. If Music replaces its media element, the popout closes safely; reopen it
from the playback bar.

## Size and position

The mini player opens the way it was last left, for every video, tab and restart.
YouTube and YouTube Music share one layout. "Reset" on the extension's YouTube page
goes back to the default size, in the place the browser picks.

- The layout is `miniPlayerLayout` in Chrome local storage, so it stays on one computer.
- A page can't move the window, so `src/mini-player-layout.js` does it from the service
  worker, and saves each move and resize there.
- If the saved place no longer fits, the window is kept fully on the main screen and the
  saved layout is left alone. The hidden page that stitches screenshots reads the screen
  size, because in Brave the page's own values are disguised.
- Chrome lets an extension open the window at up to a quarter of the screen's area. A
  larger saved size opens at that limit, except again in the same tab, and is not forgotten.
- On a second screen Chrome only checks that half of the window is visible.

## Switching it off

The button is on by default. Turn it off on the extension's YouTube page, or under
Options in the popup on YouTube: open tabs lose the icon without a reload, and an
open mini player closes and returns its video.

Browsers without Document Picture-in-Picture use native video picture-in-picture
with browser-provided controls instead. The browser owns the popout title bar.

Unit tests in `tests/unit/youtube-player.test.js` cover opening, playback controls,
returning the video, navigation, retries and the fallback. Check it on the real site
after YouTube changes its player, because the button and the video are found by
YouTube's own class names.
