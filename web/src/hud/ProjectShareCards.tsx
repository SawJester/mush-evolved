import { memo } from "react";
import { useTranslation } from "react-i18next";
import type { SharedProjectCard } from "@mush2/shared";
import { PROJECT_CARDS } from "../art/assets.ts";
import { useNames } from "../i18n/names.ts";
import { dynamicKey } from "../i18n/dynamicKey.ts";
import { EntryTip, projectSkillsTip } from "./TerminalDialog.tsx";

/**
 * A NERON project share's cards in chat (sharedProjects.ts): each offered project's card in one centred row, its percent
 * above it (muted at 0%, in the accent your own name has in chat once started) and its name below, with the card's usual name, description, flavor text and skills tooltip (EntryTip, as at the NERON core). The values are the true progress when shared; the message never changes after.
 * Its title ("NERON projects") is drawn above it by the share's entry (chatShares.tsx).
 */
export const ProjectShareCards = memo(function ProjectShareCards({ cards }: { cards: readonly SharedProjectCard[] }) {
  const { t } = useTranslation();
  const names = useNames();
  return (
    <ul className="project-share-cards">
      {cards.map(({ project, percent }) => {
        const label = names.project(project);
        const status = t(($) => $.research.percent, { percent });
        const card = PROJECT_CARDS[project.toLowerCase()];
        const desc = t(($) => $.projects.desc[project], { defaultValue: "" }) || undefined;
        const flavor = t(dynamicKey(`projects.flavor.${project}`), { defaultValue: "" }) || undefined;
        return (
          <li key={project} className="project-share-card" aria-label={`${label}: ${status}`}>
            <strong className={percent > 0 ? "project-share-started" : "sub"} aria-hidden="true">
              {status}
            </strong>
            {card && <EntryTip name={label} desc={desc} flavor={flavor} list={projectSkillsTip(t, names, project)} trigger={<img src={card} alt="" />} />}
            <span aria-hidden="true">{label}</span>
          </li>
        );
      })}
    </ul>
  );
});
