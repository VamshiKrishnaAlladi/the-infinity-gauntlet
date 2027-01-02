# Context

## Glossary

### Screenshot Review Tab

The screenshot editor: a browser tab at `src/screenshot-review.html?id=<screenshot ID>`, opened next to the captured tab after a capture, or in the same tab from the Screenshot Library and Overview. Its parts live in `src/editor/`.

### Temporary Screenshot

A capture made before the Screenshot Library existed. Nothing reads or writes these any more, but the `temporaryScreenshots` store in IndexedDB can still hold some, so it is kept and never emptied.

### Full Page Capture

Scrolls the page's Scrolling Area and joins the pieces into one image. This is what "Capture" does. Only one capture runs at a time. Parts that stay still while the rest scrolls, such as a sidebar or a chat button, are hidden after the first piece, and bars along the bottom are shown under the last one. A sidebar with its own scroll shows only its visible part.

A list that loads more as it scrolls is followed up to 20,000 pixels, or its starting height if that is larger. A picture that is known to be incomplete keeps a Capture Note.

### Scrolling Area

The part of the page that a Full Page Capture scrolls: the window, or a scrolling element in the page, in an open shadow root, or in a frame at any depth. `src/page-capture.js` runs in every frame to find it, hide what stays still, and put everything back. `src/capture-frames.js` runs in the service worker, picks the area, and adds up the places of the frames around it. A frame proves which one it is by sending its parent a random token made for this capture. Everything else in the message is ignored, because any page can send one.

If the area's place on screen isn't certain, for example in a scaled frame, only the visible part is captured, with a Capture Note.

### Capture Note

Why a screenshot in the library is incomplete: `cut-short`, `visible-only` or `stopped-scrolling`. The editor shows its text, from `CAPTURE_NOTES` in `src/screenshot-store.js`, above the picture.

### Visible Area Capture

One image of what the tab shows now, without scrolling.

### Capture Status

The progress or failure of the latest capture, kept in Chrome session storage under `captureStatus` so the popup shows the same thing after it is closed and opened again.

### Interrupted Capture

A capture records only the tab it started on. If that tab stops being the active tab, the capture stops, saves nothing, restores the page, and leaves a notice on it. The same happens when the page changes too much to go on, for example when the captured frame is removed or the window is resized.

### Lost Capture

A capture that ended because the browser stopped the extension's service worker. The captured page asks about its capture every two seconds, which normally keeps the worker running and otherwise starts it again. The new worker finds the saved Capture Status, restores the page, and says on the page and in the popup that the capture stopped. Reloading or updating the extension during a capture cuts that link, and the page then restores itself.

### Cancelled Capture

A capture the user stopped from the popup. It saves nothing, restores the page, and leaves no failure behind.

### Screenshot Library

Every captured screenshot, kept in IndexedDB until the user confirms deletion. It is shown on the Library tab of the Screenshots page (`src/main.html#/screenshots`). The Options tab next to it holds the capture area, the default redaction style, and whether file names include the capture time. That last setting is also in the editor's top bar, as "Include capture time". The capture time is only ever added to the saved file's name, never to the title.

### Screenshot Library Item

A saved screenshot addressed by an opaque screenshot ID. It stores the original PNG Blob, editable Screenshot Edit objects, title, created/updated timestamps, thumbnail Blob, and approximate byte counts. Newer items also store the site's hostname, never the full address. `isThumbnailCurrent` is missing or false when the thumbnail doesn't show the latest edits, and the library then draws it again.

### Screenshot Edit

A redaction (Solid, Mosaic or Blur), highlight or pen mark made in the Screenshot Review Tab and saved with the Screenshot Library Item. The original image is never changed. Edits are drawn only by `src/tools/screenshots/drawing.js`, so the editor, thumbnails and exported files look the same. A redaction without a saved style is drawn as Mosaic.

### Autosave

The Screenshot Review Tab saves the title, edits and thumbnail together 0.8 seconds after the last change. Leaving through its own links saves first; closing the tab with unsaved changes makes the browser ask.

### Export Edited

Downloads a flattened PNG of the original screenshot with its edits, from the editor or the library. Both use `src/tools/screenshots/export.js`, so the image and file name are the same.

### Export Original

Downloads the original PNG without edits, from the editor or the library. It asks for confirmation when the item has edits, because the original shows everything that was covered, and the file name ends in "original".

### Redact

A rectangle-based edit intended to obscure information before saving. The Redact tool offers Solid, Mosaic, and Gaussian Blur modes, and defaults to Solid.

### Select

The only tool that moves or resizes existing edits. Redact, Highlight, and Pen always add a new edit, so drawing over a redaction never uncovers what it hides.

### Editing by Keyboard

What the picture in the Screenshot Review Tab does while it has the focus, in `src/editor/keyboard.js`. Enter adds a box with Redact or Highlight and switches to Select, or picks the next box with Select. Arrow keys move the selected box and Shift with arrow keys resizes it; Alt makes the steps small. S, R, H and P choose a tool. All presses of one move or resize are one undo step. Pen needs a mouse or trackpad.

### Solid

An opaque black rectangle redaction mode. It is the default and the recommended mode for sensitive text because none of the original detail remains.

### Blur

A Gaussian visual-obscuring redaction mode. It is available for user convenience, but the UI warns that Solid is safest for sensitive text.

### Mosaic

A pixelated rectangle redaction mode. It destroys more visual detail than Gaussian blur, but Solid is safer for sensitive text.

### Blocked Entry

One line of the block list, stored as a string in Chrome sync storage under `blockedUrls`. Entries are interpreted when a page opens and are never rewritten. In settings, + Add site in the Blocked sites heading opens a card at the top of the list with the address and its scope (Block: Whole site, This section or Only this page), focused on the address; Add or Enter blocks it at once and closes the card. A card with no address typed just goes when it is closed (× or Escape) or left for an entry; one with an address asks in the page's own dialog: Add blocks it first and stays open to show a problem, Discard drops it, Cancel stays. With nothing blocked and no card open the list says so. Clicking one in settings turns it into a field with its scope, in its own row: Enter or leaving the row saves, Escape puts it back. Saving is checked like adding, including the question about a group site, and then adds the new entry at once and removes the old one as Weakening a Block, counted down in the old entry's row.

### Site Rule

A Blocked Entry such as `example.com` that covers a hostname, its subdomains, and every page on them. Adding a path, as in `example.com/news`, narrows it to that section. This is what "Block site" saves.

### Page Rule

A Blocked Entry prefixed with `page:` that covers one exact address. In-page anchors and extra query parameters do not get past it. This is what "Only this page" saves.

### Allowance

Temporary access to what one Blocked Entry covers, for 5, 15 or 60 minutes. A page opens only while every entry that covers it is allowed. End times are kept in Chrome local storage under `allowedUntil`, on this device only, and an alarm ends them on time. If one runs out while the browser is closed, the block is back when the browser opens. Setting the computer's clock back doesn't add time.

### Blocked Page

`src/blocked.html`, shown in place of a blocked address. It takes that address's place in the tab's history, so Back doesn't lead into it again, and its Go back button skips every address that is still blocked. A Spend Site never opens from it by itself: once time is earned back, it says so and offers Open, and the site then asks.

### Wait

The seconds the Blocked Page counts before it offers an Allowance; more minutes cost a longer wait. It counts only while the page is in view and starts again after a reload. The three lengths (Short, Standard, Long) are in `src/utils/block-waits.js`, and the chosen one is kept in Chrome sync storage under `blockWaitLength`. Missing means Standard.

### Weakening a Block

Removing a Blocked Entry, turning Blocking off, or shortening the Wait. Each takes 60 seconds, counted while the Main Page is in view, and is dropped when that page closes or reloads. Strengthening a block is instant. While it counts, one gold chip (`createPendingChip` in `src/ui/pending-chip.js`) stands in for the details or status of what is changing: what happens and the time left as m:ss, such as "**Short** applies in 0:42", then a Keep button with an undo arrow that stops it. On the Blocking page the Length of the wait is one line: its name, its details (such as `10 s for 5 min · 20 s for 15 min · 60 s for 1 h`) and a filled pill of Short, Standard and Long; a shorter wait that is counting down is outlined in dashed gold while the one in force stays chosen.

### Undo Window

The 10 seconds after blocking from the popup in which Undo removes the new Blocked Entry and returns the tab to its page.

### Earned Time Group

A set of Earn Sites and Spend Sites with a rate (kept as whole minutes on Earn Sites for minutes on Spend Sites, shown and entered as minutes to spend per minute earned, such as `1 : 0.5`), an expiry in days and a cap. Groups are kept in Chrome sync storage under `earnedTimeGroups`. The names the person sees, such as "Earn sites", are in `LABELS` in `src/utils/earned-time.js`. In settings they are listed under Earning groups, and each group's card has a one-line head: the name, then details such as `1 Earn · 1 Spend · 1 : 1 · Holds 4 h`, which show in full or hide whole when the line is too narrow (a change waiting shows in their place and never hides), then the Balance in words and the delete button. A group's name is at most 30 characters; a longer name saved before that stays as it is until the group is saved again. Clicking a group's card opens its editor inside that card, one group at a time: Earn Sites and Spend Sites side by side with the rate between them. Clicking the card's head or × closes it, and every saved group's head, open or closed, ends with its delete button (a trash icon), which asks first and doesn't open the card. Add group opens a card of its own at the top of the list; once saved, the group stays at the top while its card is open, and takes its place at the end, in the order groups are kept, when the card closes or the page reloads. Redrawing the list keeps the open card as it is, so typing isn't interrupted. Clicking the rate turns only its number into a field, in place; Enter or leaving it takes the number and shows the label again. The expiry and the cap are always shown under the sites, under Limits, as two lines with a − and + stepper each (a day; 5 min or half an hour); the cap is kept in minutes, entered in minutes or hours, and is at most 24 h, and, like every duration of minutes the extension shows, it reads as `2 h 30 min` (`formatMinutes`). Save stays at the end of the card's foot. Changes stay in the form until Save. Leaving a saved group with unsaved changes, by closing it, opening another group or Add group, asks in the page's own dialog (`askInDialog` in `src/ui/dialog.js`, which every page uses instead of the browser's confirm, alert or prompt; deleting a group or a screenshot asks with its `askToDelete`, Cancel first and a red Delete): Save goes through the normal save, waiting included, and then does what was asked, or stays on the group to show a problem; Discard drops the changes; Cancel or Esc stays. A change counts only while the form differs from what was saved, compared with trimmed sites in any order, the rate as shown, and the cap in minutes in either unit, so a change undone by hand isn't one; a new group is kept only once it has a name, an Earn Site and a Spend Site; one left as it opened goes without asking when it is closed or left, and one with anything in it asks like a saved group. A group saved with no name and no sites is never listed, and the settings page takes it out of storage when it opens. Editing a group so that more time can be spent, deleting one that has Spend Sites, or moving a site off the block list into one is Weakening a Block.

### Earn Site

A site rule in one Earned Time Group whose active time adds to that group's Balance. Active means the tab is the visible tab of the focused window and there was input in the last minute or a video is playing in it, or a video from it is playing in the Mini Player. The service worker decides which tab is in front from Chrome's own active tab and focused window, not from what the page says; a tab in the back, a window behind another, or sound from a tab in the back earns nothing. An Earn Site belongs to one group only, and no rule is both an Earn Site and a Spend Site.

### Spend Site

A site rule whose active time, by the same rule as an Earn Site, uses up the Balance of its groups; tabs in the back spend nothing. One Spend Site can be in several groups: it uses the positive minutes that expire soonest first, then an open Loan, and it is blocked only when none of those groups has anything left to spend. The tab is blocked at the address it shows then, which a page such as YouTube may have changed in place since it loaded. While a Spend Site is in use nothing is earned, and time is counted once however many tabs report it.

### Spend Session

Opening a Spend Site with time left first covers the page with the Spend Question: a card over the blurred page, in a closed shadow root that is put back if the page removes it, with the time left per group. The page hears no keys, Escape does nothing, focus stays on Go back and Continue, and its videos and sounds stay paused, including a lesson that plays in another site's frame through a stand-in on the page, such as Cantrill's Hotmart player. Media on a Spend Site waits for the worker's answer from the moment the page starts, so nothing plays before the question appears. Nothing is spent until Continue is pressed, and that tab may then move between Spend Sites without asking again. Anything else starts a new session that asks again: the Blocked Page, a reload, or a Loan. Go back goes back in the tab, or leaves it. With nothing left to spend the Blocked Page takes over instead. Leaving Spend Sites in that tab ends the session, so coming back asks again. Sessions are kept per tab in Chrome session storage under `earnedTimeSpendTabs`.

### Earned Time Indicator

A small pill on Earn and Spend Sites, in its own closed shadow root, that starts in the bottom-left corner: on an Earn Site it shows whether time is being earned and the group's Balance, on a Spend Site the Balance counting down, below zero in gold marked "borrowed" while a Loan is spent. It never counts past what can be spent, so it stops at 0:00, or at the loan's limit, until the Blocked Page takes over. On an Earn Site a Balance below zero is red and marked "owed", and rises through 0:00. Clicking folds it to the dot and time; that choice is kept in Chrome local storage under `earnedTimeIndicatorCollapsed`. It can be dragged anywhere, or moved with the arrow keys while focused, and stays inside the window when it is resized. Its place is kept per hostname in Chrome local storage under `earnedTimeIndicatorPositions`; double-clicking it removes that site's place and puts it back in the corner, but not when the two clicks end a drag. Settings have no badge options. On hover or keyboard focus a × beside it hides it in that tab until the page is reloaded: moving between pages of a single-page site such as YouTube keeps it hidden, and hiding it changes nothing else about earning or spending. About a minute before a Spend Site runs out, at 0:00 or at the Loan's limit, it unfolds and says so, coming back if it was hidden; hidden again in that minute it stays hidden.

### Balance

A group's one signed figure, such as 4:25 or −2:00, in Chrome local storage under `earnedTime`, so it stays on this device. Earning raises it and spending lowers it. Positive time is kept in hourly amounts that each expire after the group's days, and it never grows past the cap; time below zero (`owedMs`) never expires. Every place that shows a Balance shows this figure (settings says it in words, such as "Earned 14 min 34 s" or "Owes 6 min"), and a split by group appears only for a site in two or more groups, in the same figures. Balances saved before this, as earned time beside a debt, are read as one figure: the debt takes the minutes that expire soonest, and anything still owed stays below zero as a closed Loan.

### Loan

Room to spend below zero, offered on the Blocked Page only when a group is at exactly 0:00 with no open loan: 5 or 10 minutes. Borrowing adds no time; it lets the Balance go down to minus the loan (`loanMs`). Once a 5-minute loan is used up, and before any of it is earned back, the Blocked Page offers 5 more, down to −10:00 in all. At the limit the Spend Site is blocked, and the Blocked Page says "You owe m:ss" and links every Earn Site of the group. The first time earned below zero closes the loan: unused borrowed minutes are dropped, Spend Sites stay blocked until the Balance is back to 0:00, and no loan is offered until then. A positive Balance never borrows. A Spend Site in several groups borrows from the first of them, in the order of the settings, that is at exactly 0:00 with no open loan.

### Hard Block and Spend Block

A Blocked Entry is a hard block, opened only through a Wait. A Spend Site is blocked only while its Balance is empty, and waiting can't open it. The same rule can't be both: adding one where the other exists asks which it should be. Overlapping rules can be both, and the most specific rule decides each page: a page rule, then a longer hostname, then a longer path. When two are just as specific, a hard block beats a Spend Site, which beats an Earn Site. So with `youtube.com` blocked and `youtube.com/watch` a Spend Site, videos use earned time and the rest of YouTube stays blocked.

### Main Page

`src/main.html`, one page for every setting, also used as Chrome's Options page. Its address names the page inside it, such as `#/blocking`. An address without one opens the page used last on this device, kept in Chrome local storage under `lastPage`, or Overview. Every page, the Screenshot Library too, sits in one centred column of the same width (`--page-width`), so moving between pages never shifts the layout. Every page is built from the same parts in `src/ui/page-parts.js` and `src/ui/controls.js`, with sizes and colours from `src/ui/tokens.css`: a header with a mark and the page's name, the same height on every page (`createPageHeader`), sections whose action sits on the line of their name so it never pushes the first row down (`createSection`), and rows in one kind of box (`createRowsBox`), so the first heading and the first row are at the same place on every page; `tests/unit/settings-layout.test.js` keeps pages on these parts. A setting that picks one of a few options is one line: its name, details for the option in force, and a filled pill. The sidebar can collapse to icons only; that choice is kept in Chrome local storage under `isSidebarCollapsed`. A collapsed sidebar opens over the page while the pointer rests on it, without moving the page. Across the extension, every remove or delete action shows the trash icon, and × only closes something, such as an open group.

### Tool

One feature area with a row in the popup and a page on the Main Page: Blocking, Appearance, Screenshots, or Video. Each lives in `src/tools/<id>/` and is listed in `src/tools/registry.js`. Video was called YouTube, and its id is still `youtube`, because saved settings and links use it. The person's own order is kept in Chrome sync storage under `toolOrder`.

### Switched-Off Tool

A tool with `toolEnabled:<id>` set to false in Chrome sync storage. It leaves the popup and stops working on websites right away, and its saved data stays. A missing value means on.

### Dark Mode Default

What every site without an override gets: Light, Dark, or Scheduled (dark between two times, any hours). It is stored as two switches in Chrome sync storage: `alwaysDarkMode` for Dark and `darkModeScheduleEnabled` with `darkModeStartTime` and `darkModeEndTime` for Scheduled; both off is Light. A schedule that starts when it ends can't be entered, and one saved by an older version becomes Dark when the service worker starts. The Appearance switch in the page header turns dark mode off everywhere, overrides too.

### Dark Mode Override

Light or Dark for one hostname, fixed whatever the Default is. Set from the Appearance page or from the popup, whose choice is Default, Light or Dark: Default removes the override. Stored in Chrome sync storage under `darkModeSite:<hostname>` as `off` for Light and `on` for Dark; a site that follows the Default stores nothing.

### Hiding Shorts

Two separate switches, both done with CSS in `src/youtube-shorts.js`. `youtubeHideShorts` covers the Home page and is on when missing. `youtubeHideShortsElsewhere` covers search, channels, hashtags, the list beside a video and the left menu, and is off when missing. A Shorts tab that someone has opened, and a Short opened by its link, still work.

### Mini Player

A button in the player on YouTube, YouTube Music, LinkedIn Learning and learn.cantrill.io that shows the video in a small window on top. It moves the video there, except on learn.cantrill.io, where the lesson keeps playing in the page and the window shows a live copy of its picture. The `youtubeMiniPlayer`, `linkedinLearningMiniPlayer` and `cantrillMiniPlayer` switches are on when missing. Its last size and position are `miniPlayerLayout` in Chrome local storage, shared by every video; the player's reset button forgets them. See `docs/mini-player.md`.

## Flagged Ambiguities

None.
