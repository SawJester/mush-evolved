// @vitest-environment jsdom
//
// Self is optional across the crew-reading HUD (#726): with no `you` (an observer, #652) nothing draws, counts or
// highlights a placeholder self. Real English translations.

import { cleanup, render, screen } from "@testing-library/react";
import type { CharacterId, ChatLine, OtherPlayerView, PlayerView, RoomId } from "@mush2/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

const hits = vi.hoisted((): ChatLine[] => {
  window.matchMedia = (query: string) =>
    ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList;
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  return [];
});
vi.mock("../src/chatSearchClient.tsx", () => ({
  useChatSearch: () => ({ state: { hits, answer: 1, more: false }, search: () => {} }),
}));

import { loadGameLocale } from "../src/i18n/index.ts";
await loadGameLocale();
import { allPeople } from "../src/viewPeople.ts";
import { ShipPlanSvg, SHIP_PLAN } from "../src/scene/ShipPlanMap.tsx";
import { ChatSearchPanel } from "../src/hud/ChatSearch.tsx";
import { MentionsProvider, useMentions, type MentionsInfo } from "../src/hud/mentionsContext.tsx";
import { deadCharacters } from "../src/hud/TitleChip.tsx";

afterEach(cleanup);

const room = SHIP_PLAN.rooms[0]!.id as RoomId;
const person = (id: string, character: CharacterId, alive = true) =>
  ({ id, isBot: false, character, room, alive, ready: false, statuses: [], skills: [] }) as unknown as OtherPlayerView;
/** The pointed room's tooltip, one entry per line. */
const tipLines = () => [...document.querySelectorAll(".tooltip li")].map((li) => li.textContent);
const players = [person("p2", "chun"), person("p3", "hua", false)];
const you = { ...person("p1", "kuan_ti", false) } as unknown as PlayerView["you"];

describe("allPeople", () => {
  it("puts you first, or leaves you out for an observer", () => {
    expect(allPeople({ you, players }).map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
    expect(allPeople({ you, players }, true).map((p) => p.id)).toEqual(["p2", "p3"]);
  });
});

describe("deadCharacters", () => {
  it("leaves an observer's placeholder out", () => {
    expect([...deadCharacters({ you, players })].sort()).toEqual(["hua", "kuan_ti"]);
    expect([...deadCharacters({ you, players }, true)]).toEqual(["hua"]);
  });
});

describe("ship plan without a you", () => {
  it("highlights no dot as you", () => {
    const { container } = render(<ShipPlanSvg here={room} people={players} unidentified={[]} invalidMarkers={[]} pointed={null} interactive={false} onPoint={() => {}} />);
    expect(container.querySelectorAll(".minimap-person")).toHaveLength(2);
    expect(container.querySelector(".minimap-person.you")).toBeNull();
  });

  it("lists the highlighted room's occupants instead of You are here", () => {
    render(<ShipPlanSvg pointed={room} interactive onPoint={() => {}} here={room} people={players} unidentified={[]} invalidMarkers={[]} />);
    expect(tipLines()).not.toContain("You are here");
    expect(tipLines()).toContain("Chun");
  });

  it("says Nobody here for an empty highlighted room", () => {
    render(<ShipPlanSvg pointed={room} interactive onPoint={() => {}} here={room} people={[]} unidentified={[]} invalidMarkers={[]} />);
    expect(tipLines()).toEqual(["Nobody here"]);
  });

  it("still says You are here with a you", () => {
    render(<ShipPlanSvg pointed={room} interactive onPoint={() => {}} here={room} youId="p1" people={[person("p1", "kuan_ti"), ...players]} unidentified={[]} invalidMarkers={[]} />);
    expect(tipLines()).toContain("You are here");
  });
});

describe("invalid markers (#802)", () => {
  const invalidMarkers = [{ room, character: "chun" as CharacterId }, { room }];

  it("gives them an X badge and a title that says so, apart from the people there", () => {
    const { container } = render(
      <ShipPlanSvg here={room} people={[]} unidentified={[room]} invalidMarkers={invalidMarkers} pointed={null} interactive={false} onPoint={() => {}} />,
    );
    const titles = [...container.querySelectorAll(".minimap-person.invalid title")].map((x) => x.textContent);
    expect(titles).toEqual([expect.stringMatching(/^.*Chun.* \(mislocated iTrackie\)$/), "Unidentified (mislocated iTrackie)"]);
    expect(container.querySelectorAll(".minimap-person:not(.invalid)")).toHaveLength(1);
    expect(container.querySelectorAll(".minimap-invalid-badge")).toHaveLength(2);
  });

  it("says so in the room tooltip", () => {
    render(<ShipPlanSvg pointed={room} interactive onPoint={() => {}} here={room} people={[]} unidentified={[]} invalidMarkers={invalidMarkers} />);
    expect(tipLines()).toEqual(["Chun (mislocated iTrackie)", "1 unidentified (mislocated iTrackie)"]);
  });
});

describe("ChatSearchPanel without a you", () => {
  it("lists only the players as authors and marks no hit as yours", () => {
    hits.splice(0, hits.length, { channel: "global", seq: 1, cycle: 1, from: "p2", text: "hello" } as ChatLine);
    render(<ChatSearchPanel threads={[]} privateChannels={[]} players={players} readChannels={[]} cyclesPerDay={8} quiet onOpen={() => {}} />);
    const options = [...document.querySelectorAll("option")].map((o) => o.value).sort();
    expect(options).toEqual(["", "p2", "p3"]);
    expect(screen.getByText("hello")).toBeTruthy();
    expect(document.querySelector(".me")).toBeNull();
  });
});

describe("MentionsProvider without a you", () => {
  it("offers only the real players, with no self and not alive", () => {
    let info: MentionsInfo | undefined;
    const Probe = () => {
      info = useMentions();
      return null;
    };
    render(
      <MentionsProvider view={{ you: { character: "kuan_ti", alive: true }, players }} observer>
        <Probe />
      </MentionsProvider>,
    );
    expect(info!.crew.map((c) => c.character).sort()).toEqual(["chun", "hua"]);
    expect(info!.usernames.size).toBe(2);
    expect(info!.self).toBe("");
    expect(info!.alive).toBe(false);
  });
});
