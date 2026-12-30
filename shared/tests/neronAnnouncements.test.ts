import { describe, expect, it } from "vitest";
import { createGame, DEFAULT_CONFIG, isNeronMessage, MUSH_CHANNEL, NERON_MESSAGE_KEYS, neronAnnounce, sendChat, viewFor } from "../src/index.ts";
import { makeSeats, must, player } from "./support.ts";

describe("NERON announcements (#176)", () => {
  it("lists all 56 NERON keys (2 for the Pheromodem's answer since 2026-12-29, 3 for PILGRED's repair stages since 2026-12-28, 1 for NERON's Depression since 2026-12-25, 13 ship-wide events since #579, 2 inhibitor transitions since #555, 2 quarantines since #616, 2 pirate ship events since 2026-12-06) and excludes plain info keys", () => {
    expect(NERON_MESSAGE_KEYS.size).toBe(56);
    for (const key of [
      "diedHuman",
      "diedMush",
      "titlePassed",
      "titleVacant",
      "pilgredDoneCrew",
      "pilgredStage",
      "pilgredStageAhead",
      "pilgredDoneBanked",
      "neronProjectCompleted",
      "leftOrbit",
      "shipInOrbit",
      "shipMoving",
      "solLinkEstablished",
      "hunterWave",
      "merchantLeft",
      "merchantTraded",
      "solLinkLost",
      "shieldBreach",
      "plantDiseased",
      "neronStartGame",
      "oxygenOut",
      "patrolDestroyed",
      "crewLost",
      "shipDestroyed",
      "returnedToSol",
      "piratesBoarded",
      "pirateShipLeft",
      "neronIntrusion",
      "pheromodemYes",
      "pheromodemNo",
    ]) {
      expect(isNeronMessage(key)).toBe(true);
    }
    for (const key of ["mushChosen", "mushContaminated", "leftThisWorld", "channelRenamed", "channelNameCleared"]) {
      expect(isNeronMessage(key)).toBe(false);
    }
  });

  it("sendChat always sets from to the player id and leaves system undefined", () => {
    const s = createGame(makeSeats(3), DEFAULT_CONFIG, 42);
    const next = must(sendChat(s, "p0", "global", "NERON: Alert, 99 hostile ships detected!"));
    const msg = next.chat.at(-1)!;
    expect(msg.from).toBe("p0");
    expect(msg.system).toBeUndefined();
    expect(msg.channel).toBe("global");
  });

  it("dead players read all global NERON announcements, cannot post to global, and announcements never appear in Mush chat", () => {
    const s = createGame(makeSeats(4), DEFAULT_CONFIG, 7);
    player(s, "p1").alive = false;
    player(s, "p2").role = "mush";
    neronAnnounce(s, "shieldBreach");
    neronAnnounce(s, "plantDiseased");
    neronAnnounce(s, "solLinkLost");

    const deadView = viewFor(s, "p1");
    expect(deadView.chat.some((m) => m.channel === "announcements" && m.system?.key === "shieldBreach")).toBe(true);
    expect(deadView.chat.some((m) => m.channel === "announcements" && m.system?.key === "plantDiseased")).toBe(true);
    expect(deadView.chat.some((m) => m.channel === "announcements" && m.system?.key === "solLinkLost")).toBe(true);
    expect(sendChat(s, "p1", "global", "hello from beyond").ok).toBe(false);

    const mushView = viewFor(s, "p2");
    expect(mushView.chat.some((m) => m.channel === MUSH_CHANNEL && m.system && isNeronMessage(m.system.key))).toBe(false);
  });
});
