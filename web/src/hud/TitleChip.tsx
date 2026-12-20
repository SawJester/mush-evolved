import { Popover } from "@base-ui/react/popover";
import { useTranslation } from "react-i18next";
import type { CharacterId, PlayerView, TitleView } from "@mush2/shared";
import { TITLE_ICONS } from "../art/assets.ts";
import { useNames } from "../i18n/names.ts";
import { allPeople } from "../viewPeople.ts";

const NO_DEAD: ReadonlySet<CharacterId> = new Set();

/** The dead aboard, you included unless `observer` (who is dead is public), for striking them out of the lines of succession. */
export function deadCharacters(view: Pick<PlayerView, "you" | "players">, observer = false): ReadonlySet<CharacterId> {
  return new Set(allPeople(view, observer).filter((p) => !p.alive).map((p) => p.character));
}

/** A title's line of succession: the holder in bold, anyone who lost it or is dead struck through, anyone without it muted. */
export function TitleSuccession({
  entry: title,
  preselection = false,
  dead = NO_DEAD,
}: {
  entry: TitleView;
  preselection?: boolean;
  /** Characters who are dead (public), struck through wherever they are in the line. */
  dead?: ReadonlySet<CharacterId>;
}) {
  const names = useNames();
  const holderIndex = title.holder !== null ? title.line.indexOf(title.holder) : -1;
  return (
    <ol>
      {title.line.map((character, index) => {
        const isHolder = character === title.holder;
        const isLost = !isHolder && (holderIndex !== -1 ? index < holderIndex : title.holder === null && !preselection);
        const isDead = dead.has(character);
        const className = [isHolder && "holder", (isLost || isDead) && "lost"].filter(Boolean).join(" ") || undefined;
        return (
          <li key={character} className={className}>
            {names.characterGiven(character)}
          </li>
        );
      })}
    </ol>
  );
}

/** Desktop top bar: one commander-icon button opening a single popover with every title and its line of succession. */
export function TitlesChip({
  titles,
  preselection = false,
  dead = NO_DEAD,
}: {
  titles: TitleView[];
  preselection?: boolean;
  dead?: ReadonlySet<CharacterId>;
}) {
  const { t } = useTranslation();
  const names = useNames();
  const allVacant = titles.every((title) => title.holder === null);
  return (
    <Popover.Root>
      <Popover.Trigger
        openOnHover
        delay={200}
        className={allVacant ? "ship-titles-button vacant" : "ship-titles-button"}
        aria-label={t(($) => $.titles.label)}
      >
        <img src={TITLE_ICONS.commander} alt="" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6}>
          <Popover.Popup className="tooltip resource-card title-card titles-card">
            <p className="titles-line-heading">{t(($) => $.titles.line)}</p>
            <div className="titles-grid">
              {titles.map((title) => (
                <section key={title.id} className="title-section">
                  <h3 className="title-section-heading">
                    <img src={TITLE_ICONS[title.id]} alt="" />
                    <span>{names.title(title.id)}</span>
                  </h3>
                  <TitleSuccession entry={title} preselection={preselection} dead={dead} />
                </section>
              ))}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** A title's icon and who holds it (the icon alone, muted, while vacant); its line of succession (public) opens in a popover on hover, focus, or tap. */
export function TitleChip({
  entry: title,
  preselection = false,
  dead = NO_DEAD,
}: {
  entry: TitleView;
  preselection?: boolean;
  dead?: ReadonlySet<CharacterId>;
}) {
  const { t } = useTranslation();
  const names = useNames();
  const name = names.title(title.id);
  const holder = title.holder === null ? null : names.characterGiven(title.holder);
  return (
    <Popover.Root>
      <Popover.Trigger
        openOnHover
        delay={200}
        nativeButton={false}
        render={<span role="button" tabIndex={0} />}
        className={holder === null ? "resource vacant" : "resource"}
        aria-label={holder === null ? t(($) => $.titles.holderVacant, { title: name }) : t(($) => $.titles.holder, { title: name, name: holder })}
      >
        <img src={TITLE_ICONS[title.id]} alt="" />
        {/* Vacant: the icon alone, muted (the name is in the label and the popover). */}
        {holder}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6}>
          <Popover.Popup className="tooltip resource-card title-card">
            <strong>{name}</strong>
            <p>{t(($) => $.titles.line)}</p>
            <TitleSuccession entry={title} preselection={preselection} dead={dead} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
