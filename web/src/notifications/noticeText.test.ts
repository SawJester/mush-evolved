// @vitest-environment jsdom
import type { SiteNotification } from "@mush2/shared";
import { describe, expect, it } from "vitest";
import i18n from "../i18n/index.ts";
import { noticeText } from "./NotificationsPage.tsx";

const at = { id: 1, createdAt: 0, read: false };

describe("noticeText", () => {
  it("renders each kind from its params", () => {
    const t = i18n.getFixedT("en");
    expect(noticeText(t, { ...at, kind: "test", params: {} })).toBe("Test notification.");
    expect(noticeText(t, { ...at, kind: "appeal_rejected", params: { sanctionId: 2, sanctionKind: "game_ban" } })).toBe("Your appeal was rejected: Game ban.");
    expect(noticeText(t, { ...at, kind: "sanction_revoked", params: { sanctionId: 2, sanctionKind: "warning", viaAppeal: true } })).toContain("appeal was accepted");
    expect(noticeText(t, { ...at, kind: "disqualification_issued", params: { roomId: "r", ruleCode: null, reason: null } })).toBe("You were disqualified from a game.");
    expect(noticeText(t, { ...at, kind: "disqualification_reversed", params: { roomId: "r" } })).toContain("was reversed");
  });

  it("shows the generic line for an unreadable notice or a kind this client doesn't know", () => {
    const t = i18n.getFixedT("en");
    const generic = "A notification this version of the site can't show.";
    expect(noticeText(t, { ...at, kind: "unknown", params: {} })).toBe(generic);
    expect(noticeText(t, { ...at, kind: "from_the_future", params: {} } as unknown as SiteNotification)).toBe(generic);
  });
});
