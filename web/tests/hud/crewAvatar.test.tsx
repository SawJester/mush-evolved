// @vitest-environment jsdom
//
// The chat avatar shows the same standing pose as the iso view.

import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { standingFrame } from "../../src/art/assets.ts";
import { CrewAvatar } from "../../src/hud/FeedEntry.tsx";

it("draws Terrence's chat avatar from his cast-sheet standing pose, not his walk strip", () => {
  const style = render(<CrewAvatar character="terrence" />).container.querySelector<HTMLElement>(".entry-avatar")!.style;
  expect(style.backgroundImage).toContain(standingFrame("terrence", "face")!.url);
  expect(style.backgroundPosition).toContain("-720px");
});
