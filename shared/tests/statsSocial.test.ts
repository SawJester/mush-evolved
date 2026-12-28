// Wiring tests for the v2 comms, social and leadership stats (#757, part of #562).

import { describe, expect, it } from "vitest";
import { MEGAPHONE_ITEM, postAnnouncement } from "../src/announcement.ts";
import { createChannel, createThread, inviteToChannel, roomChannel, sendChat } from "../src/chat.ts";
import { callRebel } from "../src/comms.ts";
import { breakDoor, doorsOf } from "../src/doors.ts";
import { CAT_ITEM, DOCUMENT_ITEM, FORGOTTEN_SOUL_ITEM, ITRACKIE_ITEM, POST_IT_BLOCK_ITEM, TABULATOR_ITEM } from "../src/itemIds.ts";
import { arriveMerchant } from "../src/merchants.ts";
import { swapMinds } from "../src/mind.ts";
import { postPlan } from "../src/plans.ts";
import { spoofChat } from "../src/radioPiracy.ts";
import { createGame, viewFor } from "../src/rules.ts";
import { endGame } from "../src/victory.ts";
import type { GameState, ItemState, PrivateChannelId, RoomId } from "../src/types.ts";
import { makeSeats, must, mustApply, noCharacterModifiers, player, testConfig, withoutDrugs } from "./support.ts";

/** p0 Mush, p1–p3 human, no character modifiers so costs and chances are predictable. */
function ship(overrides: Parameters<typeof testConfig>[0] = {}): GameState {
  return withoutDrugs(createGame(makeSeats(4), noCharacterModifiers(testConfig(overrides)), 1, { p0: "mush" }));
}

function give(s: GameState, id: string, itemId: string, type: string, extra: Partial<ItemState> = {}): void {
  s.items.push({ id: itemId, type, at: { kind: "player", id }, ...(type === ITRACKIE_ITEM && { owner: id }), ...extra } as ItemState);
}

function drop(s: GameState, room: RoomId, itemId: string, type: string, extra: Partial<ItemState> = {}): void {
  s.items.push({ id: itemId, type, at: { kind: "room", id: room }, ...extra } as ItemState);
}

function findEquip(s: GameState, type: string): { room: RoomId; id: string } {
  for (const [room, list] of Object.entries(s.equipment)) {
    const eq = list.find((e) => e.type === type);
    if (eq) return { room: room as RoomId, id: eq.id };
  }
  throw new Error(`No equipment of type ${type}`);
}

describe("Comms, Signals, Merchants & Diplomacy stats (v2)", () => {
  it("counts sol_contacts on success only, and xyloph_contacts", () => {
    let s = ship({ comms: { sol: { startChance: 0, chancePerFail: 0 } } });
    const com = findEquip(s, "COM_CENTER");
    player(s, "p1").room = com.room;
    player(s, "p1").ap = 12;

    // Failure does not count
    s = mustApply(s, "p1", { type: "contact_sol", equipment: com.id });
    expect(s.comms.linked).toBe(false);
    expect(player(s, "p1").stats.sol_contacts).toBeUndefined();

    // Success counts
    let s2 = ship({ comms: { sol: { startChance: 100, chancePerFail: 0 } } });
    const com2 = findEquip(s2, "COM_CENTER");
    player(s2, "p1").room = com2.room;
    player(s2, "p1").ap = 12;
    s2.titles.comms_officer = "p1";

    s2 = mustApply(s2, "p1", { type: "contact_sol", equipment: com2.id });
    expect(s2.comms.linked).toBe(true);
    expect(player(s2, "p1").stats.sol_contacts).toBe(1);
    expect(s2.shipStats.sol_contacts).toBe(1);

    // Xyloph contact
    s2 = mustApply(s2, "p1", { type: "contact_xyloph", equipment: com2.id });
    expect(player(s2, "p1").stats.xyloph_contacts).toBe(1);
    expect(s2.shipStats.xyloph_contacts).toBe(1);
  });

  it("counts rebel_decode_progress (clamped at 100) and rebel_bases_decoded", () => {
    let s = ship();
    const com = findEquip(s, "COM_CENTER");
    player(s, "p1").room = com.room;
    player(s, "p1").ap = 12;
    s.titles.comms_officer = "p1";
    s.comms.linked = true;

    const call = callRebel(s, "CENTAURI");
    call.rebel!.progress = 95;

    s = mustApply(s, "p1", { type: "decode_rebel", equipment: com.id, base: "CENTAURI" });
    // Even if rolled gain > 5, progress is clamped at 100 so only 5 was added.
    const gain = player(s, "p1").stats.rebel_decode_progress!;
    expect(gain).toBeGreaterThan(0);
    expect(gain).toBeLessThanOrEqual(5);
    expect(s.shipStats.rebel_decode_progress).toBe(gain);

    // Finish decoding if not yet 100
    while (s.signals.list.find((sig) => sig.id === call.id)!.status === "open") {
      player(s, "p1").ap = 12;
      s = mustApply(s, "p1", { type: "decode_rebel", equipment: com.id, base: "CENTAURI" });
    }
    expect(player(s, "p1").stats.rebel_decode_progress).toBe(5);
    expect(player(s, "p1").stats.rebel_bases_decoded).toBe(1);
    expect(s.shipStats.rebel_bases_decoded).toBe(1);
  });

  it("counts signals_contacted, signals_refused, merchant_deals_closed, and crew_traded_to_merchants", () => {
    let s = ship();
    const com = findEquip(s, "COM_CENTER");
    player(s, "p1").room = com.room;
    player(s, "p1").ap = 12;
    s.titles.comms_officer = "p1";

    // Signal 1: contact then refuse
    const m1 = arriveMerchant(s, "transport");
    s = mustApply(s, "p1", { type: "contact_signal", equipment: com.id, signal: m1.id });
    expect(player(s, "p1").stats.signals_contacted).toBe(1);
    expect(s.shipStats.signals_contacted).toBe(1);

    s = mustApply(s, "p1", { type: "refuse_signal", equipment: com.id, signal: m1.id });
    expect(player(s, "p1").stats.signals_refused).toBe(1);
    expect(s.shipStats.signals_refused).toBe(1);

    // Signal 2: contact and close a deal that trades 2 crew: 1 Forgotten Soul + 1 inactive crew member
    const m2 = arriveMerchant(s, "transport");
    m2.merchant!.deals = [{ give: [{ kind: "crew", count: 2 }], receive: [{ kind: "oxygen", count: 2 }] }];
    player(s, "p2").inactivity = "inactive";
    drop(s, s.config.merchants.deliveryRoom, "soul1", FORGOTTEN_SOUL_ITEM);

    s = mustApply(s, "p1", { type: "contact_signal", equipment: com.id, signal: m2.id });
    s = mustApply(s, "p1", { type: "close_deal", equipment: com.id, signal: m2.id, deal: 0 });
    expect(player(s, "p1").stats.signals_contacted).toBe(2);
    expect(player(s, "p1").stats.merchant_deals_closed).toBe(1);
    expect(s.shipStats.merchant_deals_closed).toBe(1);
    // Only the actual crew member (p2) counts, not the Forgotten Soul item
    expect(player(s, "p1").stats.crew_traded_to_merchants).toBe(1);
    expect(s.shipStats.crew_traded_to_merchants).toBe(1);
  });

  it("counts missions_issued, reports_filed, the_list_printed, documents_torn, and post_its_written", () => {
    let s = ship();
    const room = player(s, "p1").room;
    player(s, "p1").ap = 12;
    s.titles.commander = "p1";

    // Mission issued
    s = mustApply(s, "p1", { type: "issue_mission", subordinate: "p2" });
    expect(player(s, "p1").stats.missions_issued).toBe(1);
    expect(s.shipStats.missions_issued).toBe(1);

    // Reports filed: fire, equipment, door
    s.fires.push(room);
    s = mustApply(s, "p1", { type: "report_fire" });
    const eq = findEquip(s, "COM_CENTER");
    player(s, "p1").room = eq.room;
    s.equipment[eq.room]!.find((e) => e.id === eq.id)!.broken = true;
    s = mustApply(s, "p1", { type: "report_equipment", equipment: eq.id });
    const door = doorsOf(s, eq.room)[0]!;
    breakDoor(s, door.id);
    s = mustApply(s, "p1", { type: "report_door", door: door.id });
    expect(player(s, "p1").stats.reports_filed).toBe(3);
    expect(s.shipStats.reports_filed).toBe(3);

    // THE List printed
    player(s, "p1").skills.push("hunt");
    s.theList.selectedAt = 1;
    drop(s, eq.room, "tab1", TABULATOR_ITEM);
    s = mustApply(s, "p1", { type: "print_list", item: "tab1" });
    expect(player(s, "p1").stats.the_list_printed).toBe(1);
    expect(s.shipStats.the_list_printed).toBe(1);

    // Post-it written
    drop(s, eq.room, "block1", POST_IT_BLOCK_ITEM);
    s = mustApply(s, "p1", { type: "write_post_it", item: "block1", text: "Check oxygen" });
    expect(player(s, "p1").stats.post_its_written).toBe(1);
    expect(s.shipStats.post_its_written).toBe(1);

    // Documents torn (the printed list + the post-it)
    const doc = s.items.find((i) => i.type === DOCUMENT_ITEM)!;
    const postIt = s.items.find((i) => i.document?.kind === "post_it")!;
    s = mustApply(s, "p1", { type: "tear", item: doc.id });
    s = mustApply(s, "p1", { type: "tear", item: postIt.id });
    expect(player(s, "p1").stats.documents_torn).toBe(2);
    expect(s.shipStats.documents_torn).toBe(2);
  });
});

describe("Social, Chat, Leadership & Pets stats (v2)", () => {
  it("counts per-channel chat messages and chat_characters_typed (including threads and spoofChat)", () => {
    let s = ship();
    give(s, "p0", "it0", ITRACKIE_ITEM);
    give(s, "p1", "it1", ITRACKIE_ITEM);
    give(s, "p2", "it2", ITRACKIE_ITEM);

    // Global message (5 chars)
    s = must(sendChat(s, "p1", "global", "hello"));
    // Global thread message (6 chars)
    s = must(createThread(s, "p1", "Topic", undefined, "thread"));
    // Room message (4 chars)
    s = must(sendChat(s, "p1", roomChannel(player(s, "p1").room), "room"));
    // Feature message (7 chars)
    s = must(sendChat(s, "p1", "research", "science"));
    // Private channel + message (4 chars)
    s = must(createChannel(s, "p1", "Secret", ["p2"]));
    const pcId = s.channels[0]!.id as PrivateChannelId;
    s = must(sendChat(s, "p1", pcId, "psst"));

    expect(player(s, "p1").stats.chat_messages_global).toBe(2);
    expect(player(s, "p1").stats.chat_messages_room).toBe(1);
    expect(player(s, "p1").stats.chat_messages_feature).toBe(1);
    expect(player(s, "p1").stats.chat_messages_private).toBe(1);
    expect(player(s, "p1").stats.chat_messages_mush).toBeUndefined();
    expect(player(s, "p1").stats.chat_characters_typed).toBe(5 + 6 + 4 + 7 + 4);
    expect(s.shipStats.chat_characters_typed).toBe(26);

    // Mush chat message (4 chars)
    s = must(sendChat(s, "p0", "mush", "mush"));
    expect(player(s, "p0").stats.chat_messages_mush).toBe(1);
    expect(player(s, "p0").stats.chat_characters_typed).toBe(4);
    expect(s.shipStats.chat_messages_mush).toBe(1);

    // Radio Piracy spoofChat credits the hacker (p0) on the target's channel
    player(s, "p0").mushSkills.push("radio_piracy");
    player(s, "p0").radioHack = { item: "it1", chatSeq: {} };
    s.items.find((i) => i.id === "it1")!.owner = "p1";
    s = must(spoofChat(s, "p0", "global", "spoof"));
    expect(player(s, "p0").stats.chat_messages_global).toBe(1);
    expect(player(s, "p0").stats.chat_characters_typed).toBe(9);
    expect(player(s, "p1").stats.chat_messages_global).toBe(2);
  });

  it("counts announcements_made, private_channels_created, channel_invites_sent, plans_posted, and plan_tasks_completed", () => {
    let s = ship();
    give(s, "p1", "it1", ITRACKIE_ITEM);
    give(s, "p2", "it2", ITRACKIE_ITEM);
    give(s, "p1", "mega1", MEGAPHONE_ITEM);
    s.titles.comms_officer = "p1";

    // Announcements (both iTrackie and Megaphone)
    s = must(postAnnouncement(s, "p1", "Attention crew", "itrackie"));
    s = must(postAnnouncement(s, "p1", "Loud update", "megaphone"));
    expect(player(s, "p1").stats.announcements_made).toBe(2);
    expect(s.shipStats.announcements_made).toBe(2);

    // Private channel created with 1 initial member, then 1 more invited
    s = must(createChannel(s, "p1", "Ops", ["p2"]));
    const pcId = s.channels[0]!.id as PrivateChannelId;
    s = must(inviteToChannel(s, "p1", pcId, "p3"));
    expect(player(s, "p1").stats.private_channels_created).toBe(1);
    expect(player(s, "p1").stats.channel_invites_sent).toBe(2);
    expect(s.shipStats.private_channels_created).toBe(1);
    expect(s.shipStats.channel_invites_sent).toBe(2);

    // Plan posted and task completed
    const room = player(s, "p1").room;
    s = must(postPlan(s, "p1", { channel: pcId, room, purpose: "work", slots: [{ kind: "task", task: { type: "repair_pilgred" } }] }));
    expect(player(s, "p1").stats.plans_posted).toBe(1);
    expect(s.shipStats.plans_posted).toBe(1);

    const planId = s.plans[0]!.id;
    s = mustApply(s, "p2", { type: "claim_slot", plan: planId, slot: 0 });
    s = mustApply(s, "p2", { type: "mark_done", plan: planId, slot: 0 });
    expect(player(s, "p2").stats.plan_tasks_completed).toBe(1);
    expect(s.shipStats.plan_tasks_completed).toBe(1);
  });

  it("counts chitchats, stts_had (and ship_stts once), jokes_retold, speeches_given, coups_staged, schrodinger_petted, and schrodinger_mush_caresses", () => {
    let s = ship();
    const room = "BRIDGE";
    player(s, "p1").room = room;
    player(s, "p2").room = room;
    player(s, "p3").room = "LABORATORY";
    player(s, "p0").room = "LABORATORY";
    player(s, "p1").ap = 12;
    player(s, "p2").ap = 12;

    // Chitchat
    player(s, "p2").skills.push("confident");
    s = mustApply(s, "p1", { type: "chitchat", target: "p2" });
    expect(player(s, "p1").stats.chitchats).toBe(1);
    expect(player(s, "p2").stats.chitchats).toBeUndefined();
    expect(s.shipStats.chitchats).toBe(1);

    // STT: credits both partners' stts_had and ship_stts once
    s.bonds.p1 = ["p2"];
    s.bonds.p2 = ["p1"];
    s = mustApply(s, "p1", { type: "stt", target: "p2" });
    expect(player(s, "p1").stats.stts_had).toBe(1);
    expect(player(s, "p2").stats.stts_had).toBe(1);
    expect(s.shipStats.ship_stts).toBe(1);

    // DTT does not count as STT
    s.sharedOnDay = {};
    s.flirts.p1 = ["p2"];
    s.flirts.p2 = ["p1"];
    s = mustApply(s, "p1", { type: "dtt", target: "p2" });
    expect(player(s, "p1").stats.stts_had).toBe(1);
    expect(s.shipStats.ship_stts).toBe(1);

    // Joke retold
    player(s, "p3").room = room;
    player(s, "p1").skills.push("optimistic");
    s = mustApply(s, "p1", { type: "tell_joke", target: "p2", text: "Why did the Mush cross the hall?" });
    const jokeId = s.jokes[0]!.id;
    player(s, "p0").room = room;
    s = mustApply(s, "p2", { type: "retell_joke", target: "p0", joke: jokeId });
    expect(player(s, "p1").stats.jokes_retold).toBe(1); // the first teller's, not the reteller's
    expect(player(s, "p2").stats.jokes_retold).toBeUndefined();
    expect(s.shipStats.jokes_retold).toBe(1);

    // Speeches (both Fiery and Boring)
    player(s, "p1").skills.push("leadership", "motivator");
    s = mustApply(s, "p1", { type: "fiery_speech" });
    s = mustApply(s, "p1", { type: "boring_speech" });
    expect(player(s, "p1").stats.speeches_given).toBe(2);
    expect(s.shipStats.speeches_given).toBe(2);

    // Coup staged
    const core = findEquip(s, "NERON_CORE");
    player(s, "p1").room = core.room;
    player(s, "p1").ap = 12;
    player(s, "p1").skills.push("politician");
    s.titles.commander = "p2";
    s = mustApply(s, "p1", { type: "coup", equipment: core.id, title: "commander" });
    expect(player(s, "p1").stats.coups_staged).toBe(1);
    expect(s.shipStats.coups_staged).toBe(1);

    // Schrödinger petted and infectious caress
    give(s, "p1", "cat1", CAT_ITEM);
    s = mustApply(s, "p1", { type: "caress", item: "cat1" });
    expect(player(s, "p1").stats.schrodinger_petted).toBe(1);
    expect(s.shipStats.schrodinger_petted).toBe(1);

    s.items.find((i) => i.id === "cat1")!.at = { kind: "player", id: "p0" };
    player(s, "p0").spores = 2;
    player(s, "p0").ap = 12;
    s = mustApply(s, "p0", { type: "mush_caress", item: "cat1" });
    expect(player(s, "p0").stats.schrodinger_mush_caresses).toBe(1);
    expect(s.shipStats.schrodinger_mush_caresses).toBe(1);
  });

  it("hides stats including chat_messages_mush during play, follows mind on Transfer, and counts in pre-selection and for Mush", () => {
    // Pre-selection counting
    let pre = createGame(makeSeats(4), noCharacterModifiers(testConfig({ preselection: { enabled: true } })), 1);
    give(pre, "p1", "it1", ITRACKIE_ITEM);
    pre = must(sendChat(pre, "p1", "global", "ready"));
    expect(player(pre, "p1").stats.chat_messages_global).toBe(1);
    expect(player(pre, "p1").stats.chat_characters_typed).toBe(5);

    // Mush role + hidden mid-game + Transfer
    let s = ship();
    give(s, "p0", "it0", ITRACKIE_ITEM);
    s = must(sendChat(s, "p0", "mush", "secret mush plan"));
    expect(player(s, "p0").stats.chat_messages_mush).toBe(1);

    // Hidden from every view while playing (even p0's own view and human views)
    for (const viewer of ["p0", "p1"] as const) {
      const json = JSON.stringify(viewFor(s, viewer));
      expect(json).not.toContain("chat_messages_mush");
      expect(json).not.toContain("chat_characters_typed");
    }

    // Transfer: p0's mind moves into p1's body and brings its stats along
    swapMinds(s, player(s, "p0"), player(s, "p1"));
    expect(player(s, "p1").stats.chat_messages_mush).toBe(1);
    expect(player(s, "p0").stats.chat_messages_mush).toBeUndefined();

    // Revealed once ended
    endGame(s, "mush", "humans_dead");
    const ended = viewFor(s, "p0");
    expect(ended.crew?.find((m) => m.id === "p1")?.stats.chat_messages_mush).toBe(1);
    expect(ended.shipStats?.chat_messages_mush).toBe(1);
  });
});
