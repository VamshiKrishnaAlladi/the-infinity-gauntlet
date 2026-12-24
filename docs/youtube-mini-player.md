# YouTube and YouTube Music mini player

Reload the unpacked extension and refresh your YouTube tab. Click the popout icon
in the video's right-hand controls to open a 400 × 225, resizable, always-on-top
player. On YouTube Music, the popout icon appears in the bottom playback bar.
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

The mini player is on by default. Turn it off under Settings > YouTube: open tabs
lose the icon without a reload, and an open mini player closes and returns its video.

Browsers without Document Picture-in-Picture use native video picture-in-picture
with browser-provided controls instead. The browser owns the popout title bar.

Validation: unit tests cover mounting, playback controls, restoration, navigation,
retries, and fallback. A local animated-video fixture was used to inspect hidden
and hover states and exercise the native popout. The live YouTube Music DOM was inspected to verify its playback bar and artwork
selectors. End-to-end playback on YouTube and Music still
requires checking after the extension is reloaded.
