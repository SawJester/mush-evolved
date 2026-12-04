import { memo } from "react";
import { useTranslation } from "react-i18next";
import { REBEL_BASES, type PlayerView, type RebelBaseId } from "@mush2/shared";
import { REBEL_BASE_ICONS } from "../art/assets.ts";
import { useNames } from "../i18n/names.ts";
import { TerminalCollapsible } from "./TerminalCollapsible.tsx";
import { EntryTip } from "./TerminalDialog.tsx";

/**
 * The Comms feature's tracker (owner, 2026-12-03): every rebel base in one sideways strip like the research tracker,
 * complete ones first and in colour, then the rest greyed out, the lost ones last and marked lost. No progress: the
 * view has only each base's outcome (`view.comms.rebels`).
 */
export const RebelTracker = memo(
  function RebelTracker({ view }: { view: PlayerView }) {
    const { t } = useTranslation();
    const names = useNames();
    const status = (id: RebelBaseId) => view.comms.rebels[id] ?? "pending";
    const order = { complete: 0, pending: 1, lost: 2 } as const;
    const ids = [...REBEL_BASES].sort((a, b) => order[status(a)] - order[status(b)]);
    const completed = ids.filter((id) => status(id) === "complete").length;
    const title = t("itrackie.rebelTracker");
    return (
      <section className="tracker" aria-label={title}>
        <TerminalCollapsible
          heading={
            <>
              {title} <span className="sub tracker-count">{`${completed}/${REBEL_BASES.length}`}</span>
            </>
          }
        >
          <ul className="research-tracker" aria-label={title}>
            {ids.map((id) => {
              const s = status(id);
              const statusText = s === "complete" ? t("comms.rebelStatus.complete") : s === "lost" ? t("comms.rebelStatus.lost") : t("comms.rebelStatus.notComplete");
              const label = names.rebelBase(id);
              const desc = t(`comms.rebels.${id}.effect` as never, { defaultValue: "" }) || undefined;
              return (
                <li key={id} className={s === "complete" ? "research-tracker-card" : `research-tracker-card pending${s === "lost" ? " lost" : ""}`} aria-label={`${label}: ${statusText}`}>
                  <EntryTip name={label} desc={desc} trigger={<div className="research-tracker-card-body" />}>
                    <img src={REBEL_BASE_ICONS[id]} alt="" />
                    <span aria-hidden={desc ? undefined : true}>{label}</span>
                    {s === "lost" && (
                      <span className="tracker-lost" aria-hidden>
                        {statusText}
                      </span>
                    )}
                  </EntryTip>
                </li>
              );
            })}
          </ul>
        </TerminalCollapsible>
      </section>
    );
  },
  (a, b) => a.view.comms.rebels === b.view.comms.rebels,
);
