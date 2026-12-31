// Preloads CSS :hover / :active sprite images in the background after startup so the first
// hover or press doesn't flash transparent while the browser fetches and decodes them.
// Keep in sync with styles/buttons.css, styles/tabs.css, hud/modal.css and hud/tips.css.

import chatButtonOver from "../../Mush/derived/ui/chat-button-over.png?url";
import but2BgOver from "../../Mush/www/img/design/but2bgover.png?url";
import but2LeftOver from "../../Mush/www/img/design/but2leftover.png?url";
import but2RightOver from "../../Mush/www/img/design/but2rightover.png?url";
import butBgOn from "../../Mush/www/img/design/butbg_on.gif?url";
import butBgOver from "../../Mush/www/img/design/butbgover.png?url";
import butLeftOn from "../../Mush/www/img/design/butleft_on.gif?url";
import butLeftOver from "../../Mush/www/img/design/butleftover.png?url";
import butRightOn from "../../Mush/www/img/design/butright_on.gif?url";
import butRightOver from "../../Mush/www/img/design/butrightover.png?url";
import closeOver from "../../Mush/www/img/icons/ui/close_over.png?url";
import tabActive from "./styles/tab-active.svg?url";
import tabHover from "./styles/tab-hover.svg?url";

export const UI_STATE_IMAGE_URLS: readonly string[] = [
  butLeftOver,
  butBgOver,
  butRightOver,
  butLeftOn,
  butBgOn,
  butRightOn,
  but2LeftOver,
  but2BgOver,
  but2RightOver,
  chatButtonOver,
  closeOver,
  tabHover,
  tabActive,
];

// Keep references to the decoded images so the browser retains them in its memory cache.
let cached: HTMLImageElement[] | null = null;
let scheduled = false;

function warm(): void {
  if (cached) return;
  cached = UI_STATE_IMAGE_URLS.map((url) => {
    const img = new Image();
    img.src = url;
    void img.decode?.().catch(() => {});
    return img;
  });
}

/** Schedules background preloading of button/tab hover and active sprites once idle. */
export function scheduleUiStatePreload(): void {
  if (scheduled) return;
  scheduled = true;
  if (typeof requestIdleCallback === "function") {
    requestIdleCallback(warm);
  } else {
    setTimeout(warm, 0);
  }
}
