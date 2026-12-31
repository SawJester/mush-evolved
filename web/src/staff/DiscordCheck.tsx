// Checks whether a Discord user ID is the one linked to a player's account (#970), on their staff record. The server
// answers only match, mismatch or not linked, so the account's own Discord ID is never on the page.

import { DISCORD_USER_ID, type DiscordCheckResult, type StaffCheckDiscordResponse } from "@mush2/shared";
import type { TFunction } from "i18next";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../account/api.ts";

const RATE_LIMITED = 429;

type Refusal = Extract<StaffCheckDiscordResponse, { ok: false }>["reason"] | "network";

type CheckState = { status: "idle" } | { status: "checking" } | { status: "done"; result: DiscordCheckResult } | { status: "refused"; reason: Refusal };

async function postCheck(accountId: string, discordId: string): Promise<StaffCheckDiscordResponse> {
  const response = await api.api.staff.players[":id"]["check-discord"].$post({ param: { id: accountId }, json: { discordId } });
  if ((response.status as number) === RATE_LIMITED) return { ok: false, reason: "rate_limited" };
  return (await response.json()) as StaffCheckDiscordResponse;
}

function refusalText(t: TFunction, reason: Refusal): string {
  if (reason === "invalid") return t(($) => $.staff.players.discord.invalid);
  return t(($) => $.staff.players.errors[reason]);
}

export function DiscordCheck({ accountId }: { accountId: string }) {
  const { t } = useTranslation();
  const [discordId, setDiscordId] = useState("");
  const [state, setState] = useState<CheckState>({ status: "idle" });
  const checking = state.status === "checking";

  const edit = (value: string) => {
    setDiscordId(value);
    // An answer is about the ID it was asked for, so it goes when the ID changes.
    setState({ status: "idle" });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (checking) return;
    const entered = discordId.trim();
    if (!DISCORD_USER_ID.test(entered)) return setState({ status: "refused", reason: "invalid" });
    setState({ status: "checking" });
    try {
      const answer = await postCheck(accountId, entered);
      setState(answer.ok ? { status: "done", result: answer.result } : { status: "refused", reason: answer.reason });
    } catch {
      setState({ status: "refused", reason: "network" });
    }
  };

  return (
    <form className="staff-card staff-discord" onSubmit={submit}>
      <h2>{t(($) => $.staff.players.discord.title)}</h2>
      <p className="sub">{t(($) => $.staff.players.discord.hint)}</p>
      <label className="field">
        <span className="field-label">{t(($) => $.staff.players.discord.label)}</span>
        <input value={discordId} onChange={(e) => edit(e.target.value)} readOnly={checking} inputMode="numeric" maxLength={64} autoComplete="off" required />
      </label>
      <button type="submit" disabled={checking}>
        {t(($) => $.staff.players.discord.submit)}
      </button>
      {state.status === "done" && <p role="status">{t(($) => $.staff.players.discord.results[state.result])}</p>}
      {state.status === "refused" && <p role="alert">{refusalText(t, state.reason)}</p>}
    </form>
  );
}
