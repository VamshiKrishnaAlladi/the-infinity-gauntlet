import { appearance } from './appearance/index.js';
import { blocking } from './blocking/index.js';
import { screenshots } from './screenshots/index.js';
import { youtube } from './youtube/index.js';

/*
 * Every tool in the toolbox, in the order people see them. To add one, create its folder and add it here.
 *
 * id, name       What the tool is called.
 * stone, shapes  Its colour (a --stone-* token) and the drawing on it. No two tools share an outline.
 * page           Where its name and "Open" lead.
 * isAvailable    Whether it has a row on the page the popup is open on.
 * mountPopupRow  Fills its row with one status and one control. See src/ui/tool-row.js.
 */
export const TOOLS = [ blocking, appearance, screenshots, youtube ];
