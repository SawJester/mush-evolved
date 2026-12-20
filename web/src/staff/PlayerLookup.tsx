// Staff player search (#660), at /staff/players?q=: by account ID, the start of a current name or the start of a past
// name (`GET /api/staff/players`). The query is in the URL, so going back from a dossier shows the same results.
// Each search is audited by the server.

import { MAX_PLAYER_QUERY_LENGTH, type StaffPlayerMatch, type StaffPlayerSearchResponse } from "@mush2/shared";
import { type FormEvent, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { api, throwIfRateLimited } from "../account/api.ts";
import { LoadedView, useLoad } from "../useLoad.tsx";

async function search(q: string, signal: AbortSignal): Promise<StaffPlayerSearchResponse> {
  const response = await api.api.staff.players.$get({ query: { q } }, { init: { signal } });
  throwIfRateLimited(response);
  if ((response.status as number) >= 500) throw new Error(String(response.status));
  return (await response.json()) as StaffPlayerSearchResponse;
}

export function PlayerLookup() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const [text, setText] = useState(q);

  useEffect(() => setText(q), [q]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (trimmed) setParams({ q: trimmed });
  };

  return (
    <>
      <form className="staff-card staff-player-search" onSubmit={submit} role="search">
        <label className="field">
          <span className="field-label">{t(($) => $.staff.players.searchLabel)}</span>
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={MAX_PLAYER_QUERY_LENGTH} autoComplete="off" required />
        </label>
        <p className="sub">{t(($) => $.staff.players.searchHint)}</p>
        <button type="submit" disabled={!text.trim()}>
          {t(($) => $.staff.players.search)}
        </button>
      </form>
      {q && <Results q={q} />}
    </>
  );
}

/** One search's results; mounted only while there is a query, so there is no idle state to load. */
function Results({ q }: { q: string }) {
  const { t } = useTranslation();
  const load = useLoad((signal) => search(q, signal), [q]);
  return (
    <LoadedView state={load} loading={t(($) => $.staff.players.searching)} error={t(($) => $.staff.players.searchError)}>
      {(r) =>
        !r.ok ? (
          <p role="alert">{t(($) => $.staff.players.errors[r.reason])}</p>
        ) : r.players.length === 0 ? (
          <p className="sub">{t(($) => $.staff.players.noMatches)}</p>
        ) : (
          <ul className="staff-list" aria-label={t(($) => $.staff.players.resultsLabel)}>
            {r.players.map((p: StaffPlayerMatch) => (
              <li key={p.accountId} className="staff-card staff-row">
                <Link to={`/staff/players/${encodeURIComponent(p.accountId)}`}>{p.displayName}</Link>
                {p.pastName !== null && <p className="sub">{t(($) => $.staff.players.formerly, { name: p.pastName })}</p>}
              </li>
            ))}
          </ul>
        )
      }
    </LoadedView>
  );
}
