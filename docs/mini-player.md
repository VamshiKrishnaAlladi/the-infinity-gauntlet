# Mini player for YouTube, YouTube Music and LinkedIn Learning

Click the popout icon in the video's right-hand controls to open a 400 × 225,
resizable, always-on-top player. On YouTube Music, the popout icon appears in the bottom playback bar.
On LinkedIn Learning, it is beside the full screen button.
Keep the source tab open. Songs show their current artwork; music videos retain
the video view. All three use the same hover controls and keyboard shortcuts.

Hover over the mini player or tab into it to reveal play/pause, mute, captions, the timeline,
and return-to-page controls in a floating overlay on the video. Left/Right arrow
keys and the left/right overlay buttons rewind/advance 10 seconds. Holding either
increases the total seek from the starting position to 20s, 30s, 1m, and 3m at
750ms intervals, then stops at 3m until released. Space or K toggles playback,
including when a control has focus. M toggles mute. Live streams show a Live label with seeking disabled.

Closing the window returns the video to its original location.

## Playlists and the next video

The window stays open, in place, when the next video starts: in a playlist, with autoplay,
or picked in the page. It follows the page and never starts a video itself, so with autoplay
off it stays on the finished one. Mute carries over, because the window presses the page's
own mute button. If a video hasn't loaded after 10 seconds, the window says so.

Browsers refuse to start a video in a window nobody has clicked in, even when the page has
been. The next video then starts in the page for a moment and comes straight back.

The window closes when YouTube goes to a page without its player, such as Home, a channel
or Shorts. Loading a page afresh closes it on every site, and browsers only open it on a
click. YouTube Music keeps the window open while browsing, and refreshes the artwork as
tracks change.

## Captions

The captions button presses the page's own captions button and shows its state, so the
two always agree and the choice stays the page's. It is hidden when the video has no
captions, and on YouTube Music. The page keeps drawing the captions, and the window
copies their text.

Signed in, LinkedIn Learning has a menu of languages instead of a button. Turning captions
on picks the language last used in that tab, or else the page's own language.

## Jump ahead

YouTube sometimes offers a "Jump ahead" button after a skip forward, to go past a part most
people skip. The window shows the same button, top right, for as long as YouTube does.
Pressing it presses YouTube's, so YouTube decides where it lands.

YouTube only makes the offer after a skip with its own keys. So a 10 second skip in the
window also presses YouTube's L key, which skips to the same place. YouTube decides who gets
the button and on which videos. YouTube Music and LinkedIn Learning have none.

## LinkedIn Learning

LinkedIn Learning plays lessons with Video.js. The next lesson carries on in the open
window, whether the page loads it into the same video or makes a new player. When no
video follows within 10 seconds, such as at a quiz, the window closes. Browsers only
open it on a click, so press the icon again after the quiz. Loading another page closes it too.

The page's captions show in the window while they are on. Video.js draws them beside the
video, so `src/linkedin-player.js` copies the text. Video.js also stops moving captions on
once its video has changed windows, so `src/linkedin-captions.js` does that, in the page's
own world because only that can reach the Video.js player.

When a lesson starts muted, LinkedIn can show its streaming data as captions: JSON with the
bandwidth and resolution. Once the mini player has opened, `src/linkedin-captions.js` keeps
that off the page and the window, and shows the real captions if they are on. It leaves the
page's track settings alone.

LinkedIn has two plugins that pause a video once its page is hidden, such as behind another
tab or on another desktop: `visibilityMonitor` at once if the sound is off, and
`playbackAudit` after a second. `src/linkedin-background-play.js` stops both while the mini
player is open. It overrides one check in each, so other pauses and the page's progress
reports are unchanged. If LinkedIn renames a check, that pause returns.

## Size and position

The mini player opens the way it was last left, for every video, tab and restart.
YouTube, YouTube Music and LinkedIn Learning share one layout. "Reset" on the extension's Video page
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

The button is on by default. Turn it off on the extension's Video page, or under
Options in the popup. LinkedIn Learning has its own switch in both places, and
switching off the whole Video tool switches off both. Open tabs lose the icon without a reload, and an
open mini player closes and returns its video.

Browsers without Document Picture-in-Picture use native video picture-in-picture
with browser-provided controls instead. The browser owns the popout title bar.

`src/mini-player.js` is the shared player. `src/youtube-player.js` and
`src/linkedin-player.js` say where each site keeps its video and controls, and what
happens when its page changes. Check the real site after it changes its player, because
the button and the video are found by the site's own class names. The signed-in LinkedIn
Learning page was only tested on a copy built with Video.js.
