// Moderation of a social message's free text (chat, channel and thread names, shares, item names), before the rules
// see it. Pure: the room records what was blocked (`GameRoom.recordBlocked`) and applies the input.

import {
  INVISIBLE,
  moderateChat,
  MAX_CHANNEL_NAME_LENGTH,
  nameRawCap,
  MAX_ITEM_NAME_LENGTH,
  MAX_SHARED_PLANET_LENGTH,
  MAX_SHARED_PLANET_LINES,
  MAX_SHARED_PLANT_EFFECTS_LENGTH,
  MAX_SHARED_PLANT_EFFECTS_LINES,
  MAX_SHARED_PLANT_TEXT_LENGTH,
  MAX_SHARED_PLANT_TEXT_LINES,
  MAX_SHARED_PILGRED_TEXT_LENGTH,
  MAX_SHARED_PILGRED_TEXT_LINES,
  MAX_JOKE_LENGTH,
  MAX_POST_IT_LENGTH,
  MAX_POST_IT_LINES,
  MAX_JOKE_LINES,
  MAX_HANGMAN_WORD_LENGTH,
  MAX_SHIP_NAME_LENGTH,
  MINIGAME_TYPES,
  type Action,
  type BlockedText,
  type Input,
  type PlayerId,
  type SocialMessage,
} from "@mush2/shared";

export type ModeratedSocial =
  /** The input for the rules (text after moderation), and the text as sent when moderation changed it, for the record. */
  | { ok: true; input: Input; raw?: string }
  /** Refused: the error code for the sender, and what moderators see. */
  | { ok: false; error: string; blocked: Pick<BlockedText, "type" | "raw" | "reason"> };

/** `msg` from the seat playing body `by`, moderated. A message with no free text passes through unchanged. */
export function moderateSocial(msg: SocialMessage, by: PlayerId): ModeratedSocial {
  if (msg.type === "sharePlants") {
    // Moderate both the optional note and each row's editable effects string.
    let text = "";
    let changed = false;
    if (msg.text.trim()) {
      const mod = moderateChat(msg.text, undefined, { length: MAX_SHARED_PLANT_TEXT_LENGTH, lines: MAX_SHARED_PLANT_TEXT_LINES }, { keepSafeLinks: true });
      if (!mod.ok) return { ok: false, error: "share_text_invalid", blocked: { type: msg.type, raw: msg.text, reason: mod.reason } };
      text = mod.text;
      if (mod.text !== msg.text) changed = true;
    }
    const plants = [];
    for (const row of msg.plants) {
      if (!row.effects.trim()) {
        plants.push({ ...row, effects: "" });
        continue;
      }
      const mod = moderateChat(row.effects, undefined, { length: MAX_SHARED_PLANT_EFFECTS_LENGTH, lines: MAX_SHARED_PLANT_EFFECTS_LINES }, { keepSafeLinks: true });
      if (!mod.ok) return { ok: false, error: "share_text_invalid", blocked: { type: msg.type, raw: row.effects, reason: mod.reason } };
      if (mod.text !== row.effects) changed = true;
      plants.push({ ...row, effects: mod.text });
    }
    const raw = changed ? [msg.text, ...msg.plants.map((r) => r.effects)].filter(Boolean).join("\n---\n") : undefined;
    return { ok: true, input: { type: "sharePlants", by, plants, text }, raw };
  }
  if (msg.type === "renameChannel") {
    if (!msg.name.trim()) return { ok: true, input: { type: "renameChannel", by, channel: msg.channel, name: "" } };
    const mod = moderateChat(msg.name.replace(/\s+/g, " "), undefined, { length: nameRawCap(MAX_CHANNEL_NAME_LENGTH), lines: 1 });
    if (!mod.ok) return { ok: false, error: "channel_name_invalid", blocked: { type: msg.type, raw: msg.name, reason: mod.reason } };
    return { ok: true, input: { type: "renameChannel", by, channel: msg.channel, name: mod.text }, raw: mod.text === msg.name ? undefined : msg.name };
  }
  if (msg.type === "renameItem") {
    if (!msg.name.trim()) return { ok: true, input: { type: "renameItem", by, item: msg.item, name: "" } };
    const mod = moderateChat(msg.name.replace(/\s+/g, " "), undefined, { length: MAX_ITEM_NAME_LENGTH, lines: 1 });
    if (!mod.ok) return { ok: false, error: "item_name_invalid", blocked: { type: msg.type, raw: msg.name, reason: mod.reason } };
    return { ok: true, input: { type: "renameItem", by, item: msg.item, name: mod.text }, raw: mod.text === msg.name ? undefined : msg.name };
  }
  if (msg.type === "sharePilgred") {
    if (!msg.text.trim()) return { ok: true, input: { type: "sharePilgred", by, percent: msg.percent, text: "" } };
    const mod = moderateChat(msg.text, undefined, { length: MAX_SHARED_PILGRED_TEXT_LENGTH, lines: MAX_SHARED_PILGRED_TEXT_LINES }, { keepSafeLinks: true });
    if (!mod.ok) return { ok: false, error: "share_text_invalid", blocked: { type: msg.type, raw: msg.text, reason: mod.reason } };
    return { ok: true, input: { type: "sharePilgred", by, percent: msg.percent, text: mod.text }, raw: mod.text === msg.text ? undefined : msg.text };
  }
  if (msg.type === "createThread") {
    // The name as any thread name, never with links; a non-blank starter message (#589) as chat, links allowed.
    const name = moderateChat(msg.name, undefined, undefined, { keepSafeLinks: false });
    if (!name.ok) return { ok: false, error: name.reason, blocked: { type: msg.type, raw: msg.name, reason: name.reason } };
    const { text: rawText, ...rest } = msg;
    if (rawText === undefined || !rawText.trim()) {
      return { ok: true, input: { ...rest, by, name: name.text }, raw: name.text === msg.name ? undefined : msg.name };
    }
    const text = moderateChat(rawText, undefined, undefined, { keepSafeLinks: true });
    if (!text.ok) return { ok: false, error: text.reason, blocked: { type: msg.type, raw: rawText, reason: text.reason } };
    const changed = name.text !== msg.name || text.text !== rawText;
    return { ok: true, input: { ...rest, by, name: name.text, text: text.text }, raw: changed ? `${msg.name}\n---\n${rawText}` : undefined };
  }
  if (msg.type === "scheduleMinigame") {
    if (!MINIGAME_TYPES[msg.minigame].hasWord) {
      return { ok: true, input: { type: "scheduleMinigame", by, minigame: msg.minigame } };
    }
    const raw = msg.word ?? "";
    const cleaned = raw.replace(INVISIBLE, " ").replace(/\s+/g, " ").trim();
    if (!cleaned) return { ok: false, error: "minigame_word_invalid", blocked: { type: msg.type, raw, reason: "empty_message" } };
    const mod = moderateChat(cleaned, undefined, { length: MAX_HANGMAN_WORD_LENGTH, lines: 1 });
    if (!mod.ok) return { ok: false, error: "minigame_word_invalid", blocked: { type: msg.type, raw, reason: mod.reason } };
    // Minigame free text that would be censored is rejected (#741 invariant 11, #745 invariant 1).
    if (mod.text !== cleaned) return { ok: false, error: "minigame_word_censored", blocked: { type: msg.type, raw, reason: "word_censored" } };
    return { ok: true, input: { type: "scheduleMinigame", by, minigame: msg.minigame, word: mod.text } };
  }
  if (msg.type === "hangmanWord") {
    const raw = msg.word;
    const cleaned = raw.replace(INVISIBLE, " ").replace(/\s+/g, " ").trim();
    if (!cleaned) return { ok: false, error: "hangman_word_invalid", blocked: { type: msg.type, raw, reason: "empty_message" } };
    const mod = moderateChat(cleaned, undefined, { length: MAX_HANGMAN_WORD_LENGTH, lines: 1 });
    if (!mod.ok) return { ok: false, error: "hangman_word_invalid", blocked: { type: msg.type, raw, reason: mod.reason } };
    if (mod.text !== cleaned) return { ok: false, error: "minigame_word_censored", blocked: { type: msg.type, raw, reason: "word_censored" } };
    return { ok: true, input: { type: "hangmanWord", by, word: mod.text } };
  }
  if (msg.type === "submitShipName") {
    const raw = msg.name;
    const cleaned = raw.replace(INVISIBLE, " ").replace(/\s+/g, " ").trim();
    if (!cleaned) return { ok: false, error: "ship_name_invalid", blocked: { type: msg.type, raw, reason: "empty_message" } };
    const mod = moderateChat(cleaned, undefined, { length: MAX_SHIP_NAME_LENGTH, lines: 1 });
    if (!mod.ok) return { ok: false, error: "ship_name_invalid", blocked: { type: msg.type, raw, reason: mod.reason } };
    // Ship naming free text that would be censored is rejected (#741 invariant 11, #743 invariant 3).
    if (mod.text !== cleaned) return { ok: false, error: "ship_name_censored", blocked: { type: msg.type, raw, reason: "word_censored" } };
    return { ok: true, input: { type: "submitShipName", by, name: mod.text } };
  }
  if (msg.type !== "chat" && msg.type !== "announce" && msg.type !== "createChannel" && msg.type !== "sharePlanet") {
    return { ok: true, input: { ...msg, by } };
  }
  // A general announcement (#393) takes chat's limits and moderation.
  const raw = msg.type === "createChannel" ? (msg.name ?? "") : msg.text;
  // A private channel may be created without a name (it shows its day and cycle instead).
  if (msg.type === "createChannel" && !raw.trim()) return { ok: true, input: { ...msg, by, name: "" } };
  // A shared planet's text is longer than a chat message (owner, 2026-10-31).
  const sharing = msg.type === "sharePlanet";
  // Allowlisted links survive in text (#592), never in a channel or thread name.
  const keepSafeLinks = msg.type !== "createChannel";
  const mod = sharing
    ? moderateChat(raw, undefined, { length: MAX_SHARED_PLANET_LENGTH, lines: MAX_SHARED_PLANET_LINES }, { keepSafeLinks })
    : moderateChat(raw, undefined, undefined, { keepSafeLinks });
  // The size errors name chat's limits; a shared planet has its own.
  if (!mod.ok) return { ok: false, error: sharing ? "share_text_invalid" : mod.reason, blocked: { type: msg.type, raw, reason: mod.reason } };
  const input: Input = msg.type === "createChannel" ? { ...msg, by, name: mod.text } : { ...msg, by, text: mod.text };
  return { ok: true, input, raw: mod.text === raw ? undefined : raw };
}

export type ModeratedAction =
  /** The action for the rules (its text after moderation), and the text as sent when moderation changed it. */
  | { ok: true; action: Action; raw?: string }
  | { ok: false; error: string; blocked: Pick<BlockedText, "type" | "raw" | "reason"> };

/** Whether this action carries free text, so it must pass `moderateActionText` and the chat rate limit. */
export const hasActionText = (action: Action): boolean => action.type === "tell_joke" || action.type === "write_post_it";

/**
 * An action's free text, moderated like chat (the Optimist's joke, owner, 2026-11-28; a post-it, 2026-12-02). An action without any passes
 * through. An empty joke is refused here, since the rules offer Tell joke with an empty text for the client to fill.
 */
export function moderateActionText(action: Action): ModeratedAction {
  if (action.type === "write_post_it") {
    // A blank post-it is allowed (owner, 2026-12-03): whitespace only becomes no text at all.
    if (action.text.trim() === "") return { ok: true, action: { ...action, text: "" }, raw: action.text === "" ? undefined : action.text };
    const mod = moderateChat(action.text, undefined, { length: MAX_POST_IT_LENGTH, lines: MAX_POST_IT_LINES }, { keepSafeLinks: true });
    if (!mod.ok) return { ok: false, error: "post_it_invalid", blocked: { type: "write_post_it", raw: action.text, reason: mod.reason } };
    return { ok: true, action: { ...action, text: mod.text }, raw: mod.text === action.text ? undefined : action.text };
  }
  if (action.type !== "tell_joke") return { ok: true, action };
  const mod = moderateChat(action.text, undefined, { length: MAX_JOKE_LENGTH, lines: MAX_JOKE_LINES }, { keepSafeLinks: true });
  if (!mod.ok) return { ok: false, error: mod.reason === "empty_message" ? "joke_empty" : "joke_invalid", blocked: { type: "tell_joke", raw: action.text, reason: mod.reason } };
  return { ok: true, action: { ...action, text: mod.text }, raw: mod.text === action.text ? undefined : action.text };
}
