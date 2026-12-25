import { appearance } from './appearance/index.js';
import { blocking } from './blocking/index.js';
import { screenshots } from './screenshots/index.js';
import { youtube } from './youtube/index.js';

/*
 * Every tool in the toolbox, in the order people see them. To add one, create its folder and add it here.
 *
 * id, name       What the tool is called.
 * stone, shapes  Its colour (a --stone-* token) and the drawing on it. No two tools share an outline.
 * description    One line under its name on the main page.
 * turnOffSeconds How long turning it off takes on the main page. Leave it out for a tool that turns off at once.
 * page           Where its name and "Open" in the popup lead.
 * contentScripts What it runs inside websites, if anything. manifest.json must list the same files.
 * isAvailable    Whether it has a row on the page the popup is open on.
 * mountPopupRow  Fills its row with one status and one control. See src/ui/tool-row.js.
 * describeStatus Resolves to its one-line status on the Overview page.
 * mountPage      Fills its page on the main page, below the name and switch. See src/main.js.
 */
export const TOOLS = [ blocking, appearance, screenshots, youtube ];
