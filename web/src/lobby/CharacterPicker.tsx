import { Dialog } from "@base-ui/react/dialog";
import { Tabs } from "@base-ui/react/tabs";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { CHARACTERS, CHARACTER_SKILLS, DIFFICULTIES, RANDOM_CHARACTER, type CharacterChoice, type CharacterId, type Difficulty } from "@mush2/shared";
import { STAR_ICON, characterImage, skillIcon } from "../art/assets.ts";
import { DialogHeader } from "../hud/DialogHeader.tsx";
import { Podium } from "../hud/Podium.tsx";
import { SkillPopover } from "../hud/SkillPopover.tsx";
import { UnknownFigure } from "../hud/UnknownFigure.tsx";
import { useNames } from "../i18n/names.ts";
import { useMobile } from "../useMobile.ts";
import "../hud/settings.css";
import { TerminalTabList } from "../hud/TerminalTabList.tsx";

const LEVEL = { 1: "easy", 2: "medium", 3: "hard" } as const satisfies Record<Difficulty, string>;

type Character = (typeof CHARACTERS)[number];

type Tier = { difficulty: Difficulty; crew: Character[] };

/** The Random card's tier (#576): picking Random always counts as a hard character (owner, 2026-12-09). */
const RANDOM_DIFFICULTY: Difficulty = 3;

/**
 * The crew the ship offers in tiers, easiest first, alphabetical by given name (what the cards show) within a tier.
 * `lineup` is the ship's (lineup.ts: Derek or Chao, Andie or Finola); null offers everyone (single player, or not known yet).
 */
function tiersOf(lineup: readonly CharacterId[] | null): Tier[] {
  const offered = CHARACTERS.filter((c) => lineup === null || lineup.includes(c.id));
  return DIFFICULTIES.map((difficulty) => ({
    difficulty,
    crew: offered.filter((c) => c.difficulty === difficulty).sort((a, b) => a.given.localeCompare(b.given)),
  }));
}

/** Filled and empty (grayscale) stars for a difficulty; decoration only, the text label next to it says the same. */
function Stars({ difficulty }: { difficulty: Difficulty }) {
  return (
    <span className="pod-stars" aria-hidden="true">
      {DIFFICULTIES.map((d) => (
        <img key={d} className={d <= difficulty ? "pod-star" : "pod-star pod-star-off"} src={STAR_ICON} alt="" />
      ))}
    </span>
  );
}

/**
 * The character step. Desktop: three rows of standing sprites on podiums, one per difficulty (labelled
 * sideways on the left), with a pane on the right for the selected crew member and the button
 * that boards; selection starts on the first one still free. Phone: a tab per difficulty (three sprites
 * a row), and tapping a crew member opens their details in a modal with the button that boards. A character in
 * `unclaimed` (a body whose player left, #529) is free; its tile says so.
 * The hard tier ends with a Random card (#576): the server boards you as a free character it picks, and you see which
 * only once aboard. It is free while any character is.
 */
export function CharacterPicker({
  taken,
  unclaimed = [],
  lineup = null,
  pending = false,
  onBoard,
}: {
  taken: readonly CharacterId[];
  unclaimed?: readonly CharacterId[];
  lineup?: readonly CharacterId[] | null;
  /** Still waiting for the ship's taken list and lineup: the picker is hidden (keeping its size) so it doesn't switch once they arrive. */
  pending?: boolean;
  onBoard: (character: CharacterChoice) => void;
}) {
  const mobile = useMobile();
  const tiers = useMemo(() => tiersOf(lineup), [lineup]);
  const freeCharacter = (id: CharacterId) => !taken.includes(id) && (lineup === null || lineup.includes(id));
  const free = (id: CharacterChoice) => (id === RANDOM_CHARACTER ? CHARACTERS.some((c) => freeCharacter(c.id)) : freeCharacter(id));
  const left = (id: CharacterChoice) => id !== RANDOM_CHARACTER && unclaimed.includes(id);
  const props = { tiers, free, left, onBoard, pending };
  return mobile ? <PhonePicker {...props} /> : <DesktopPicker {...props} />;
}

type PickerProps = {
  tiers: Tier[];
  free: (id: CharacterChoice) => boolean;
  left: (id: CharacterChoice) => boolean;
  onBoard: (character: CharacterChoice) => void;
  pending: boolean;
};

function DesktopPicker({ tiers, free, left, onBoard, pending }: PickerProps) {
  const { t } = useTranslation();
  const order = tiers.flatMap((tier) => tier.crew);
  const [selected, setSelected] = useState<CharacterChoice | null>(null);
  // Someone may take the selected one while you look: fall back to the first free one.
  const current = selected && free(selected) ? selected : (order.find((c) => free(c.id))?.id ?? null);
  const selectedCharacter = order.find((c) => c.id === current);
  const random = current === RANDOM_CHARACTER;

  return (
    <div className="pod-picker" inert={pending} data-pending={pending || undefined}>
      <div className="pod-tiers">
        {tiers.map(({ difficulty, crew }) => (
          <section key={difficulty} className="pod-tier" aria-labelledby={`pod-tier-${difficulty}`}>
            <h2 className="pod-tier-heading" id={`pod-tier-${difficulty}`}>
              <Stars difficulty={difficulty} />
              <span className="pod-tier-label">{t(($) => $.lobby.difficulty[LEVEL[difficulty]])}</span>
            </h2>
            <Crew crew={crew} random={difficulty === RANDOM_DIFFICULTY} free={free} left={left} current={current} onPick={setSelected} />
          </section>
        ))}
      </div>
      <div className="pod-side">
        <div className="pod-detail">
          <DetailFigure character={random ? RANDOM_CHARACTER : selectedCharacter?.id} />
          {/* Every crew member's text and skills in one grid cell each, only the selected one visible, so the text
              area keeps one height (the longest, in any language) between selections. */}
          <div className="pod-detail-stack pod-detail-texts">
            {order.map((c) => (
              <div key={c.id} className="pod-detail-stacked pod-detail-text" inert={c.id !== current}>
                <CharacterText character={c} tooltips />
              </div>
            ))}
            <div className="pod-detail-stacked pod-detail-text" inert={!random}>
              <RandomText tooltips />
            </div>
          </div>
          <button type="button" className="big pod-board" disabled={current === null} onClick={() => current && onBoard(current)}>
            {t(($) => $.lobby.board)}
          </button>
        </div>
      </div>
    </div>
  );
}

function PhonePicker({ tiers, free, left, onBoard, pending }: PickerProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<CharacterChoice | null>(null);
  // Someone may take the one you're looking at: the modal closes.
  const live = open && free(open) ? open : null;
  const shown = live && live !== RANDOM_CHARACTER ? CHARACTERS.find((c) => c.id === live) : undefined;

  return (
    <div className="pod-picker" inert={pending} data-pending={pending || undefined}>
      <Tabs.Root className="pod-tabs" defaultValue={tiers[0]?.difficulty}>
        <TerminalTabList>
          {tiers.map(({ difficulty }) => (
            <Tabs.Tab key={difficulty} className="settings-tab pod-tab" value={difficulty}>
              <Stars difficulty={difficulty} />
              {t(($) => $.lobby.difficulty[LEVEL[difficulty]])}
            </Tabs.Tab>
          ))}
        </TerminalTabList>
        {tiers.map(({ difficulty, crew }) => (
          <Tabs.Panel key={difficulty} className="pod-tab-panel" value={difficulty} keepMounted>
            <Crew crew={crew} random={difficulty === RANDOM_DIFFICULTY} free={free} left={left} onPick={setOpen} />
          </Tabs.Panel>
        ))}
      </Tabs.Root>
      <Dialog.Root open={live !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <Dialog.Portal>
          <Dialog.Backdrop className="settings-backdrop" />
          <Dialog.Popup className="pod-dialog">
            {shown && (
              <>
                <DialogHeader heading={shown.name} closeLabel={t(($) => $.lobby.closeCharacter)} />
                <div className="pod-dialog-body">
                  <DetailFigure character={shown.id} />
                  <div className="pod-detail-text">
                    <CharacterText character={shown} />
                  </div>
                </div>
                <button type="button" className="big pod-board" onClick={() => onBoard(shown.id)}>
                  {t(($) => $.lobby.board)}
                </button>
              </>
            )}
            {live === RANDOM_CHARACTER && (
              <>
                <DialogHeader heading={t(($) => $.lobby.random)} closeLabel={t(($) => $.lobby.closeCharacter)} />
                <div className="pod-dialog-body">
                  <DetailFigure character={RANDOM_CHARACTER} />
                  <div className="pod-detail-text">
                    <RandomText />
                  </div>
                </div>
                <button type="button" className="big pod-board" onClick={() => onBoard(RANDOM_CHARACTER)}>
                  {t(($) => $.lobby.board)}
                </button>
              </>
            )}
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

/**
 * One tier's standing sprites, ending with the Random card when `random`. With `current` (desktop) a tile is a toggle
 * showing which one is selected; without it (phone) a tile opens the details modal.
 */
function Crew({
  crew,
  random = false,
  free,
  left,
  current,
  onPick,
}: {
  crew: readonly Character[];
  random?: boolean;
  free: (id: CharacterChoice) => boolean;
  left: (id: CharacterChoice) => boolean;
  current?: CharacterChoice | null;
  onPick: (id: CharacterChoice) => void;
}) {
  const { t } = useTranslation();
  return (
    <ul className="pod-characters">
      {crew.map((c) => (
        <li key={c.id}>
          <button
            type="button"
            className="pod-character"
            {...(current === undefined ? { "aria-haspopup": "dialog" as const } : { "aria-pressed": c.id === current })}
            disabled={!free(c.id)}
            onClick={() => onPick(c.id)}
          >
            <Podium character={c.id} />
            <span className="pod-character-name">{c.given}</span>
            {!free(c.id) && <span className="pod-character-taken">{t(($) => $.lobby.taken)}</span>}
            {free(c.id) && left(c.id) && <span className="pod-character-taken">{t(($) => $.lobby.unclaimed)}</span>}
          </button>
        </li>
      ))}
      {random && (
        <li>
          <button
            type="button"
            className="pod-character"
            {...(current === undefined ? { "aria-haspopup": "dialog" as const } : { "aria-pressed": current === RANDOM_CHARACTER })}
            disabled={!free(RANDOM_CHARACTER)}
            onClick={() => onPick(RANDOM_CHARACTER)}
          >
            <Podium unknown />
            <span className="pod-character-name">{t(($) => $.lobby.random)}</span>
          </button>
        </li>
      )}
    </ul>
  );
}

/**
 * The selected crew member's portrait: the inspect panel's full-length art and gold outline, across the pane's width at
 * its own aspect ratio, cropped from the bottom (lobby.css). Random gets the unknown figure in a box of the same size.
 */
function DetailFigure({ character }: { character: CharacterChoice | undefined }) {
  if (character === RANDOM_CHARACTER) {
    return (
      <div className="pod-portrait pod-portrait-unknown">
        <UnknownFigure width={70} height={100} />
      </div>
    );
  }
  return <img className="pod-portrait" src={characterImage(character)} alt="" />;
}

/** Who they are: name (desktop only; the modal has it as its title), skills, then profession and difficulty. */
function CharacterText({ character: c, tooltips = false }: { character: Character; tooltips?: boolean }) {
  const { t } = useTranslation();
  return (
    <>
      {tooltips && <p className="pod-detail-name">{c.name}</p>}
      <CharacterSkills character={c} tooltips={tooltips} />
      <p className="pod-detail-profession">{t(($) => $.characters.profession[c.id])}</p>
      <p className="pod-detail-difficulty">
        <Stars difficulty={c.difficulty} />
        {t(($) => $.lobby.difficultyLabel, { level: t(($) => $.lobby.difficulty[LEVEL[c.difficulty]]) })}
      </p>
    </>
  );
}

/** The Random card's details (#576): always hard, and what it does in place of a profession and skills. */
function RandomText({ tooltips = false }: { tooltips?: boolean }) {
  const { t } = useTranslation();
  return (
    <>
      {tooltips && <p className="pod-detail-name">{t(($) => $.lobby.random)}</p>}
      <p className="pod-detail-profession">{t(($) => $.lobby.randomDescription)}</p>
      <p className="pod-detail-difficulty">
        <Stars difficulty={RANDOM_DIFFICULTY} />
        {t(($) => $.lobby.difficultyLabel, { level: t(($) => $.lobby.difficulty[LEVEL[RANDOM_DIFFICULTY]]) })}
      </p>
    </>
  );
}

/** A crew member's starting skills, icon and name each, in two columns. */
function CharacterSkills({ character: c, tooltips = false }: { character: Character; tooltips?: boolean }) {
  const { t } = useTranslation();
  const names = useNames();
  return (
      <ul className="pod-detail-skills" aria-label={t(($) => $.lobby.characterSkills)}>
        {CHARACTER_SKILLS[c.id].map((skill) => (
          <li key={skill}>
            {/* Desktop: the same popover as the in-game skill slot. Phone: plain, the modal is details enough. */}
            {tooltips ? (
              <SkillPopover skill={skill} className="pod-skill">
                <img src={skillIcon(skill)} alt="" />
                {names.skill(skill)}
              </SkillPopover>
            ) : (
              <span className="pod-skill">
                <img src={skillIcon(skill)} alt="" />
                {names.skill(skill)}
              </span>
            )}
          </li>
        ))}
      </ul>
  );
}
