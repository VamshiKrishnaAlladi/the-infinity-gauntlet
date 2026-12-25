# Context

## Glossary

### Screenshot Review Tab

An extension-owned browser tab opened after a screenshot is captured into the Screenshot Library. It loads the persistent Screenshot Library Item, keeps edits active, and opens as an active tab next to the captured source tab.

### Temporary Screenshot

Legacy name for the pre-library review handoff. Temporary screenshots are no longer the normal capture flow; captured PNGs are now stored as Screenshot Library Items.

### Full Page Capture

Scrolls the page and joins the pieces into one image. This is what "Capture" does. Only one capture runs at a time.

### Visible Area Capture

One image of what the tab shows now, without scrolling.

### Capture Status

The progress or failure of the latest capture, kept in Chrome session storage under `captureStatus` so the popup shows the same thing after it is closed and opened again.

### Interrupted Capture

A capture records only the tab it started on. If that tab stops being the active tab, the capture stops, saves nothing, restores the page, and leaves a notice on it.

### Cancelled Capture

A capture the user stopped from the popup. It saves nothing, restores the page, and leaves no failure behind.

### Screenshot Library

A persistent extension-owned IndexedDB library of captured screenshots. Items are retained until the user explicitly confirms deletion.

### Screenshot Library Item

A persisted screenshot draft addressed by an opaque screenshot ID. It stores the original PNG Blob, editable Screenshot Edit objects, title, created/updated timestamps, thumbnail Blob, and approximate byte counts.

### Screenshot Edit

A change applied in the Screenshot Review Tab and autosaved with the Screenshot Library Item. The first version supports redaction, highlighting, freehand pen marks, undo, redo, and reset.

### Autosave

The Screenshot Review Tab saves title and editable object changes after 2 seconds of idle time. Thumbnail refresh runs after autosave with a separate 5-second debounce.

### Export Edited

Downloads a flattened PNG rendered from the original screenshot and current editable objects. Export flushes pending autosave before downloading and does not delete the library item.

### Export Original

Downloads the unedited original PNG from a Screenshot Library Item. The library page requires confirmation because the original may contain sensitive content.

### Close Review

Closes the Screenshot Review Tab while keeping the Screenshot Library Item. Pending autosave is flushed before close.

### Redact

A rectangle-based edit intended to obscure information before saving. The Redact tool offers Solid, Mosaic, and Gaussian Blur modes, and defaults to Solid.

### Select

The only tool that moves or resizes existing edits. Redact, Highlight, and Pen always add a new edit, so drawing over a redaction never uncovers what it hides.

### Solid

An opaque black rectangle redaction mode. It is the default and the recommended mode for sensitive text because none of the original detail remains.

### Blur

A Gaussian visual-obscuring redaction mode. It is available for user convenience, but the UI warns that Solid is safest for sensitive text.

### Mosaic

A pixelated rectangle redaction mode. It destroys more visual detail than Gaussian blur, but Solid is safer for sensitive text.

### Blocked Entry

One line of the block list, stored as a string in Chrome sync storage under `blockedUrls`. Entries are interpreted when a page opens and are never rewritten.

### Site Rule

A Blocked Entry such as `example.com` that covers a hostname, its subdomains, and every page on them. Adding a path, as in `example.com/news`, narrows it to that section. This is what "Block site" saves.

### Page Rule

A Blocked Entry prefixed with `page:` that covers one exact address. In-page anchors and extra query parameters do not get past it. This is what "Only this page" saves.

### Allowance

Temporary access to a blocked site and its subdomains. Its end time is kept in Chrome local storage under `allowedUntil`, on this device only, and an alarm ends it on time. If it runs out while the browser is closed, the block is back when the browser opens.

### Undo Window

The 10 seconds after blocking from the popup in which Undo removes the new Blocked Entry and returns the tab to its page.

### Main Page

`src/main.html`, one page for every setting, also used as Chrome's Options page. Its address names the page inside it, such as `#/blocking`. An address without one opens the page used last on this device, kept in Chrome local storage under `lastPage`, or Overview.

### Tool

One feature area with a row in the popup and a page on the Main Page: Blocking, Appearance, Screenshots, or YouTube. Each lives in `src/tools/<id>/` and is listed in `src/tools/registry.js`. The person's own order is kept in Chrome sync storage under `toolOrder`.

### Switched-Off Tool

A tool with `toolEnabled:<id>` set to false in Chrome sync storage. It leaves the popup and stops working on websites right away, and its saved data stays. A missing value means on.

### Site Dark Mode Choice

Auto, On, or Off for one hostname, set from the popup or the Appearance page. On and Off are stored in Chrome sync storage under `darkModeSite:<hostname>` and win over the all-sites settings. Auto stores nothing.

## Flagged Ambiguities

None.
