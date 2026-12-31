# The Infinity Gauntlet

A browser extension with a few everyday tools for Chrome, Brave and other Chromium browsers. It has no accounts and sends nothing anywhere.

| Tool | What it does |
|---|---|
| **Blocking** | Blocks a whole site, a section of it, or one exact page. Getting past a block takes a wait, and lasts 5, 15 or 60 minutes. |
| **Appearance** | Dark mode for websites: always, on a schedule, or set for one site. |
| **Screenshots** | Captures a full page or the visible area, keeps it in a library, and lets you redact, highlight and draw before you copy or export it. |
| **Video** | Hides YouTube Shorts on Home, and everywhere else if you want, and adds a mini player button to YouTube, YouTube Music, LinkedIn Learning and learn.cantrill.io. |

## Install

1. Get the code: `git clone https://github.com/VamshiKrishnaAlladi/the-infinity-gauntlet.git`
2. Open `chrome://extensions` (or `brave://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and choose the folder.

There is nothing to build. To update, run `git pull` in the folder, click the reload icon on the extension's card, and refresh the tabs that are already open.

Keep the folder where it is. The browser derives the extension's identity from the folder's path, so loading it from another place starts with empty settings and an empty screenshot library.

## Use

- Click the extension's icon for the tools that apply to the page you're on.
- **All tools and settings** in that popup opens the full page, with a page for each tool.
- To capture with a keyboard shortcut, set one under **General**.

### Editing a screenshot by keyboard

Press Tab until the picture has the focus. The keys are also listed above it.

| Key | What it does |
|---|---|
| S, R, H, P | Choose Select, Redact, Highlight or Pen |
| Enter | With Redact or Highlight, add a box. With Select, go to the next box (Shift+Enter: the previous one) |
| Arrow keys | Move the selected box, or scroll when nothing is selected |
| Shift + arrow keys | Resize the selected box |
| Alt with either | Smaller steps |
| Delete | Remove the selected box |
| Escape | Select nothing |
| Cmd/Ctrl + Z, Shift + Cmd/Ctrl + Z | Undo, redo |

The Pen needs a mouse or trackpad.

## Your data

- Settings and the block list are in the browser's synced storage, so they follow your browser profile if you use its sync.
- Screenshots stay on this device until you delete them.
- Switching a tool off keeps its data.

Solid is the safest redaction. Text under Mosaic or Blur may still be readable. "Original image" always exports the picture without your edits.

## Permissions

| Permission | Used for |
|---|---|
| Access to all websites, `scripting`, `activeTab` | Dark mode, captures, hiding Shorts and the mini player |
| `webNavigation`, `tabs` | Noticing when a blocked page opens |
| `alarms` | Ending temporary access on time |
| `storage` | Settings |
| `downloads` | Exporting screenshots |
| `offscreen` | Joining the parts of a full page capture |

## Develop

```bash
npm ci
npm test
```

`src/tools/registry.js` lists the tools, and each has its own folder in `src/tools/`. `src/service-worker.js` does the blocking and capturing in the background. `CONTEXT.md` explains the terms the code uses and where things are saved.
