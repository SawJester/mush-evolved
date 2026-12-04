import { memo } from "react";
import { useTranslation } from "react-i18next";
import { RESEARCH_COMPLETE, RESEARCH_IDS, type PlayerView } from "@mush2/shared";
import { RESEARCH_CARDS } from "../art/assets.ts";
import { useNames } from "../i18n/names.ts";
import { TerminalCollapsible } from "./TerminalCollapsible.tsx";
import { EntryTip } from "./TerminalDialog.tsx";

/**
 * The Research feature's tracker: a collapsible sideways-scrolling strip of every research card, completed ones first
 * and in colour, the rest greyed out. Progress is known only in the lab (`view.relay.research` is filled there);
 * elsewhere the view has only completed researches, so the others read "not complete".
 */
export const ResearchTracker = memo(
  function ResearchTracker({ view }: { view: PlayerView }) {
    const { t } = useTranslation();
    const names = useNames();
    const done = (id: string) => (view.research[id] ?? 0) >= RESEARCH_COMPLETE;
    const completed = RESEARCH_IDS.filter(done);
    const ids = [...completed, ...RESEARCH_IDS.filter((id) => !done(id))];
    const title = t("itrackie.researchTracker");
    return (
      <section className="tracker" aria-label={title}>
        <TerminalCollapsible
          heading={
            <>
              {title} <span className="sub tracker-count">{`${completed.length}/${RESEARCH_IDS.length}`}</span>
            </>
          }
        >
          <ul className="research-tracker" aria-label={title}>
            {ids.map((id) => {
              const complete = done(id);
              const card = RESEARCH_CARDS[id.toLowerCase()];
              const inLab = view.relay.research[id] !== undefined;
              const status = complete ? t("research.done") : inLab ? t("research.progress", { percent: view.research[id] ?? 0 }) : t("research.notDone");
              const label = names.research(id);
              const desc = t(`research.desc.${id}` as never, { defaultValue: "" }) || undefined;
              const flavor = t(`research.flavor.${id}` as never, { defaultValue: "" }) || undefined;
              return (
                <li key={id} className={complete ? "research-tracker-card" : "research-tracker-card pending"} aria-label={`${label}: ${status}`}>
                  <EntryTip name={label} desc={desc} flavor={flavor} trigger={<div className="research-tracker-card-body" />}>
                    {card && <img src={card} alt="" />}
                    <span aria-hidden={desc ? undefined : true}>{label}</span>
                  </EntryTip>
                </li>
              );
            })}
          </ul>
        </TerminalCollapsible>
      </section>
    );
  },
  (a, b) => a.view.research === b.view.research && a.view.relay.research === b.view.relay.research,
);
