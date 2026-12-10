// Staff player search (#660), at /staff/players?q=: by account ID, the start of a current name or the start of a past
// name (`GET /api/staff/players`). The query is in the URL, so going back from a dossier shows the same results.
// Each search is audited by the server.

import { MAX_PLAYER_QUERY_LENGTH, type StaffPlayerMatch, type StaffPlayerSearchResponse } from "@mush2/shared";
import { type FormEvent, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { api } from "../account/api.ts";

type Load = { status: "idle" } | { status: "loading" } | { status: "error"; reason: string } | { status: "ok"; players: StaffPlayerMatch[] };

async function search(q: string): Promise<StaffPlayerSearchResponse> {
  const response = await api.api.staff.players.$get({ query: { q } });
  if ((response.status as number) === 429) return { ok: false, reason: "rate_limited" };
  return (await response.json()) as StaffPlayerSearchResponse;
}

export function PlayerLookup() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const [text, setText] = useState(q);
  const [load, setLoad] = useState<Load>({ status: "idle" });

  useEffect(() => {
    setText(q);
    if (!q) return setLoad({ status: "idle" });
    let live = true;
    setLoad({ status: "loading" });
    search(q).then(
      (r) => live && setLoad(r.ok ? { status: "ok", players: r.players } : { status: "error", reason: r.reason }),
      () => live && setLoad({ status: "error", reason: "network" }),
    );
    return () => {
      live = false;
    };
  }, [q]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (trimmed) setParams({ q: trimmed });
  };

  return (
    <>
      <form className="staff-card staff-player-search" onSubmit={submit} role="search">
        <label className="field">
          <span className="field-label">{t("staff.players.searchLabel")}</span>
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={MAX_PLAYER_QUERY_LENGTH} autoComplete="off" required />
        </label>
        <p className="sub">{t("staff.players.searchHint")}</p>
        <button type="submit" disabled={!text.trim()}>
          {t("staff.players.search")}
        </button>
      </form>
      {load.status === "loading" && <p className="sub loading">{t("staff.players.searching")}</p>}
      {load.status === "error" && <p role="alert">{t(`staff.players.errors.${load.reason}` as "staff.players.errors.network")}</p>}
      {load.status === "ok" &&
        (load.players.length === 0 ? (
          <p className="sub">{t("staff.players.noMatches")}</p>
        ) : (
          <ul className="staff-list" aria-label={t("staff.players.resultsLabel")}>
            {load.players.map((p) => (
              <li key={p.accountId} className="staff-card staff-row">
                <Link to={`/staff/players/${encodeURIComponent(p.accountId)}`}>{p.displayName}</Link>
                {p.pastName !== null && <p className="sub">{t("staff.players.formerly", { name: p.pastName })}</p>}
              </li>
            ))}
          </ul>
        ))}
    </>
  );
}
