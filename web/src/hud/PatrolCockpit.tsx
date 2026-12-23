// What the room view shows while you fly a patrol ship (docs/plans/archive/patrol.md; owner, 2026-11-10): a space scene.
// The scene itself (`SpaceScene`) is shared with the turret, which shows it without the ship (TurretCockpit.tsx). Your
// ship, drawn with its docked sprite, sits in the upper right with its nose to the lower left; the star field streams
// the other way to show the speed. The hunter you aim at is drawn large just ahead of the ship's nose, inside a reticle;
// the rest wait in the lower left as one small sprite per kind with a count (so 99 hunters take the room of one), and
// pressing a kind's sprite aims at the next hunter of that kind. An asteroid's readout adds its impact countdown, a pirate ship's its boarding countdown. Both your ship and the targeted hunter show their name, a stack of shield icons and
// their hp underneath the sprite. The ship and the hunters each weave on their own beat, the ship a moment behind, so it
// reads as a chase. The bar under the scene (a TechnoBox) has the ship's charges at the top (the number centred, the charges alternating left and right of it), Shoot flanked
// by the two target-cycling arrow buttons (a patrol ship only; the Pasiphae can't shoot), and the ship's other actions
// (Land, Collect scrap: whatever the view offers on its command, less Examine). Collect scrap's tooltip says how much
// debris floats nearby (the view leaves the count out while a patrol ship can't collect); when the rules refuse it (no debris, or a patrol ship while the Pasiphae exists) it shows disabled with why.
// The merchants in space are targets too, after the hunters (`view.hunters.merchants`; owner, 2026-11-21), drawn with the
// original's trading ship sprites and named as in the Signals tab; firing at one asks for confirmation first.
// The ship's six turrets are in a grid in the lower right, half size and each as it stands in its room, with whoever
// sits on its chair and its charges (`ShipTurrets` in TurretSeat.tsx; owner, 2026-12-10). They don't sway. The turret's
// window shows this same scene without the ship. Nothing in the scene goes under your ID card (`useBand`, as the room overlays).

import { HUNTER_TYPES, PROJECT_COMPLETE, actionVisibility, patrolShip, type Action, type ActionOption, type HunterView, type MerchantTargetView, type PlayerView, type ShipLayout } from "@mush2/shared";
import { Children, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { FX_CHARGE, FX_SHIELD, HUNTER_SPRITES, HUNTER_SPRITES_SMALL, MERCHANT_SPRITES, MERCHANT_SPRITES_SMALL } from "../art/assets.ts";
import { useNames } from "../i18n/names.ts";
import { atlasUrl } from "../iso/shipLayout.ts";
import { ActionButton } from "./ActionButton.tsx";
import { ActionLabel } from "./ActionLabel.tsx";
import { FxSprite } from "./FxSprite.tsx";
import { ConfirmPanel } from "./ConfirmPanel.tsx";
import { NO_FORMATION, aimedSlot, hunterIn, lostTarget, nextOfKind, stepAim, track } from "./hunterSlots.ts";
import { spaceSky } from "./spaceSky.ts";
import { useSignalName } from "./Signals.tsx";
import { useBand } from "./RoomOverlay.tsx";
import { optionsOn } from "./targets.ts";
import { ShipTurrets } from "./TurretSeat.tsx";
import { TechnoBox } from "./TechnoBox.tsx";

interface Props {
  view: PlayerView;
  ship: NonNullable<PlayerView["patrolShip"]>;
  /** The ship's art, for the patrol ship's sprite; none is drawn until it loads. */
  layout: ShipLayout | undefined;
  onAction: (action: Action) => void;
}

/** Something in space to aim at: a hunter, or a merchant (its `type` is then its kind, and `merchant` says who it is). */
type SpaceTarget = { id: string; type: HunterView["type"] | MerchantTargetView["kind"]; hp: number; countdown: number | null; merchant?: MerchantTargetView };
const SPRITES = { ...HUNTER_SPRITES, ...MERCHANT_SPRITES };
const SPRITES_SMALL = { ...HUNTER_SPRITES_SMALL, ...MERCHANT_SPRITES_SMALL };
const KINDS = [...HUNTER_TYPES, ...(Object.keys(MERCHANT_SPRITES) as MerchantTargetView["kind"][])];
/** The hunters, then the merchants. */
const spaceTargets = (view: PlayerView): SpaceTarget[] => [
  ...(view.hunters.list ?? []),
  ...(view.hunters.merchants ?? []).map((m) => ({ id: m.id, type: m.kind, hp: m.hp, countdown: null, merchant: m })),
];
/** The aimed plain hunter is drawn at twice its size (whole pixels, so it stays crisp); the other kinds' sprites are
    already 66-104px, so they stay at 1x. */
const aimScale = (type: SpaceTarget["type"]): number => (type === "hunter" ? 2 : 1);
const aimSize = (type: SpaceTarget["type"]): CSSProperties => {
  const [, , w, h] = SPRITES[type];
  return { width: w * aimScale(type), height: h * aimScale(type) };
};

export function PatrolCockpit({ view, ship, layout, onAction }: Props) {
  const names = useNames();
  const { t } = useTranslation();
  const extraAmmo = (view.projects.PATROLSHIP_EXTRA_AMMO ?? 0) >= PROJECT_COMPLETE;
  const blasterGun = (view.projects.PATROLSHIP_BLASTER_GUN ?? 0) >= PROJECT_COMPLETE;
  const shipOptions = view.roomEquipment
    .flatMap((e) => optionsOn(view, { kind: "equipment", id: e.id }))
    .filter((o) => o.action.type !== "patrol_attack" && o.action.type !== "examine");
  return (
    <SpaceScene
      view={view}
      layout={layout}
      className="patrol-cockpit"
      label={t(($) => $.patrol.flying, { ship: names.room(ship.id) })}
      craft={
        <>
          <span className="space-sway">
            <ShipSprite layout={layout} ship={ship.id} extraAmmo={extraAmmo} blasterGun={blasterGun} />
          </span>
          <CraftReadout name={names.room(ship.id)} hp={ship.armor} />
        </>
      }
      charges={ship.charges}
      shootFor={(id) => view.actions.find(({ action: a }) => a.type === "patrol_attack" && a.hunter === id)}
      onAction={onAction}
    >
      {shipOptions.map((option) => (
        <ActionButton
          key={JSON.stringify(option.action)}
          view={view}
          option={option}
          onAction={onAction}
          hint={option.action.type === "collect_scrap" && ship.debris ? t(($) => $.patrol.debris, { count: ship.debris }) : undefined}
        >
          <ActionLabel text={names.action(option.action.type)} cost={option.cost} chance={option.chance} visibility={actionVisibility(option.action.type, view)} />
        </ActionButton>
      ))}
    </SpaceScene>
  );
}

interface SceneProps {
  view: PlayerView;
  /** The ship's art, for the turrets' sprites. */
  layout: ShipLayout | undefined;
  /** `patrol-cockpit` or `turret-cockpit`. */
  className: string;
  label: string;
  /** Your craft in the upper right: the patrol ship and its readout. None at a turret. */
  craft?: ReactNode;
  charges: number | null;
  /** The Shoot option on a target, if the view offers one. */
  shootFor: (target: string) => ActionOption | undefined;
  onAction: (action: Action) => void;
  /** The craft's other buttons, under Shoot. */
  children?: ReactNode;
  onKeyDown?: (e: KeyboardEvent) => void;
}

/** The space scene shared by the patrol cockpit and the turret (TurretCockpit.tsx): the targets, the pack, the turrets and the bar. */
export function SpaceScene({ view, layout, className, label, craft, charges, shootFor, onAction, children, onKeyDown: onSceneKeyDown }: SceneProps) {
  const { t } = useTranslation();
  const kindName = (type: SpaceTarget["type"]): string =>
    (HUNTER_TYPES as readonly string[]).includes(type) ? t(($) => $.turret.kinds[type as HunterView["type"]]) : t(($) => $.comms.merchants.kinds[type as MerchantTargetView["kind"]]);
  const list = spaceTargets(view);
  const [confirming, setConfirming] = useState(false);

  // Derived state, adjusted while rendering: `track` hands back the same object unless the hunters changed.
  const [kept, setKept] = useState(NO_FORMATION);
  const [aim, setAimSlot] = useState(0);
  // The hunter you were aiming at that has just gone: its death plays in the reticle before the next target shows. As in
  // the original, any hunter that leaves plays it. A merchant doesn't: it usually leaves because it fled.
  const [dying, setDying] = useState<{ id: string; type: HunterView["type"]; number: number }>();
  const formation = track(kept, list);
  if (formation !== kept) {
    setKept(formation);
    const lost = lostTarget(kept, formation, aim);
    const type = HUNTER_TYPES.find((k) => k === lost?.kind);
    if (lost && type) setDying({ id: lost.id, type, number: lost.number });
  }
  /** Aiming elsewhere cuts the death short. */
  const setAim = (next: number) => {
    setDying(undefined);
    setAimSlot(next);
  };
  const slot = aimedSlot(formation, aim);
  const targetId = hunterIn(formation, slot);
  const target = list.find((h) => h.id === targetId);
  const shoot = target && shootFor(target.id);

  // The hit flash plays only for hits landed while the hunter is the target: the count it had when you aimed at it is
  // the baseline, so stepping to a hunter someone else already hit does not flash.
  const hits = targetId === undefined ? 0 : (formation.hits[targetId] ?? 0);
  const [aimedAt, setAimedAt] = useState({ id: targetId, hits });
  if (aimedAt.id !== targetId) setAimedAt({ id: targetId, hits });
  const flash = aimedAt.id === targetId && hits > aimedAt.hits;

  const step = (dir: -1 | 1) => setAim(stepAim(formation, aim, dir));
  const onKeyDown = (e: KeyboardEvent) => {
    const dir = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0;
    if (dir === 0) return;
    e.preventDefault();
    step(dir);
  };

  const [sky] = useState(spaceSky);
  // The scene starts under your ID card, as the room overlays' panels do; only the sky goes behind it.
  const ref = useRef<HTMLElement>(null);
  const band = useBand(true, ref);
  // The pack: how many of each kind are not the target, in `HUNTER_TYPES` order.
  const pack = KINDS.map((type) => ({ type, count: list.filter((h) => h.type === type && h !== target).length })).filter((k) => k.count > 0);

  return (
    <section
      ref={ref}
      className={`iso-room space-cockpit ${className}`}
      aria-label={label}
      onKeyDown={onSceneKeyDown}
      style={{ ...(sky && { "--sky": `url(${sky.sky})`, "--stars": `url(${sky.stars})` }), ...(band && { "--card-clear": `${band.top}px` }) } as CSSProperties}
    >
      <div className="space-sky" aria-hidden="true" />
      <div className="space-sky space-stars" aria-hidden="true" />
      <div className="space-scene">
        {craft && <div className="space-ship">{craft}</div>}
        <ShipTurrets view={view} layout={layout} />
        {dying && (
          <div className="space-aim" aria-live="polite">
            <RedTint />
            <div className="space-sway" aria-hidden="true">
              <div className="space-reticle">
                <div
                  key={dying.id}
                  className="space-dying"
                  style={aimSize(dying.type)}
                  onAnimationEnd={(e) => {
                    if (e.animationName === "space-vanish") setDying(undefined);
                  }}
                >
                  <FxSprite slice={SPRITES[dying.type]} className={aimScale(dying.type) === 2 ? "x2" : undefined} />
                </div>
              </div>
            </div>
            <CraftReadout name={t(($) => $.turret.hunter, { kind: t(($) => $.turret.kinds[dying.type]), index: dying.number })} hp={0} />
          </div>
        )}
        {!dying && target && slot !== undefined && (
          <div className="space-aim" aria-live="polite">
            <div className="space-sway" aria-hidden="true">
              <div className="space-reticle">
                <div style={aimSize(target.type)}>
                  <FxSprite
                    key={`${target.id}:${hits}`}
                    slice={SPRITES[target.type]}
                    className={[aimScale(target.type) === 2 && "x2", flash && "hit"].filter(Boolean).join(" ") || undefined}
                  />
                </div>
              </div>
            </div>
            {target.merchant ? (
              <MerchantReadout merchant={target.merchant} />
            ) : (
              <CraftReadout name={t(($) => $.turret.hunter, { kind: t(($) => $.turret.kinds[target.type as HunterView["type"]]), index: formation.numbers[target.id] ?? 1 })} hp={target.hp} />
            )}
            {target.countdown !== null && <span>{t(($) => (target.type === "pirate_ship" ? $.turret.boarding : $.turret.countdown), { count: target.countdown })}</span>}
          </div>
        )}
        {pack.length > 0 && (
          <div className="space-pack space-sway">
            {pack.map(({ type, count }) => (
              <button
                key={type}
                type="button"
                className="space-hunter"
                aria-label={t(($) => $.patrol.others, { count, kind: kindName(type) })}
                onClick={() => setAim(nextOfKind(formation, aim, type))}
              >
                <FxSprite slice={SPRITES_SMALL[type]} />
                <span aria-hidden="true">×{count}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <TechnoBox className="space-bar">
        {charges !== null && (
          <div className="space-charges">
            <ChargeRow count={Math.ceil(charges / 2)} />
            <span aria-hidden="true">{charges}</span>
            <ChargeRow count={Math.floor(charges / 2)} />
            <span className="sr-only">{t(($) => $.turret.charges, { charges })}</span>
          </div>
        )}
        {target && slot !== undefined ? (
          <div className="space-fire" role="group" aria-label={t(($) => $.turret.label)} onKeyDown={onKeyDown}>
            <button type="button" aria-label={t(($) => $.patrol.prevTarget)} disabled={list.length < 2} onClick={() => step(-1)}>
              <span aria-hidden="true">◀</span>
            </button>
            {shoot && (
              <ActionButton view={view} option={shoot} onAction={target.merchant ? () => setConfirming(true) : onAction} className="big space-shoot">
                <ActionLabel text={t(($) => $.actions.turretAttack)} cost={shoot.cost} chance={shoot.chance} visibility={actionVisibility(shoot.action.type, view)} />
              </ActionButton>
            )}
            {shoot && target.merchant && (
              <MerchantConfirm merchant={target.merchant} open={confirming} onOpenChange={setConfirming} onYes={() => onAction(shoot.action)} />
            )}
            <button type="button" aria-label={t(($) => $.patrol.nextTarget)} disabled={list.length < 2} onClick={() => step(1)}>
              <span aria-hidden="true">▶</span>
            </button>
          </div>
        ) : (
          <p>{t(($) => $.turret.none)}</p>
        )}
        {Children.count(children) > 0 && <div className="space-actions">{children}</div>}
      </TechnoBox>
    </section>
  );
}

/** The original's colour transform on a dying hunter (SpaceBattle.hx: red +255, blue x-1), which CSS filters can't
 *  express: every pixel becomes (255, its green, 0). Used by `.space-dying` in space.css. */
function RedTint() {
  return (
    <svg className="space-tint" aria-hidden="true">
      <filter id="space-red" colorInterpolationFilters="sRGB">
        <feColorMatrix values="1 0 0 0 1  0 1 0 0 0  0 0 -1 0 0  0 0 0 1 0" />
      </filter>
    </svg>
  );
}

/** A merchant's name as in the Signals tab ("Transport 2") and its hp. */
function MerchantReadout({ merchant }: { merchant: MerchantTargetView }) {
  return <CraftReadout name={useSignalName(merchant)} hp={merchant.hp} />;
}

/** Asks before firing at a merchant (owner, 2026-11-21): a hit ends any deal with it and makes it flee. */
function MerchantShotConfirm({ open, onOpenChange, name, onYes }: { open: boolean; onOpenChange: (open: boolean) => void; name: string; onYes: () => void }) {
  const { t } = useTranslation();
  return (
    <ConfirmPanel
      open={open}
      onOpenChange={onOpenChange}
      heading={t(($) => $.turret.merchantTitle)}
      message={t(($) => $.turret.merchantConfirm, { name })}
      yesLabel={t(($) => $.turret.merchantConfirmYes)}
      backLabel={t(($) => $.turret.merchantConfirmBack)}
      onYes={() => {
        onYes();
        onOpenChange(false);
      }}
    />
  );
}

function MerchantConfirm({ merchant, ...props }: { merchant: MerchantTargetView; open: boolean; onOpenChange: (open: boolean) => void; onYes: () => void }) {
  return <MerchantShotConfirm name={useSignalName(merchant)} {...props} />;
}

/** A craft's name and hp (overlapping shield icons beside the figure), shown underneath both your ship and the aimed hunter. */
function CraftReadout({ name, hp }: { name: string; hp: number }) {
  const { t } = useTranslation();
  return (
    <>
      <strong>{name}</strong>
      <span className="space-stat">
        <IconStack slice={FX_SHIELD} count={hp} />
        <span>{t(($) => $.turret.hp, { hp })}</span>
      </span>
    </>
  );
}

/** A horizontal stack of `count` icons, each overlapping the one before by all but 5px (decorative: the number is beside it). */
function IconStack({ slice, count }: { slice: readonly [number, number, number, number]; count: number }) {
  if (count <= 0) return null;
  const style = { "--overlap": `${5 - slice[2]}px` } as CSSProperties;
  return (
    <span className="space-stack" style={style} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <FxSprite key={i} slice={slice} />
      ))}
    </span>
  );
}

/** One side of the charges around the centred number: the charges alternate left and right (the odd ones left), side by
 *  side without overlapping (decorative: the number says it). */
function ChargeRow({ count }: { count: number }) {
  return (
    <span className="space-charge-row" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <FxSprite key={i} slice={FX_CHARGE} />
      ))}
    </span>
  );
}

/** The ship as it stands in its bay: the room art's `spaceship` slice (or its upgrade / the Pasiphae's), at 1x. */
function ShipSprite({ layout, ship, extraAmmo, blasterGun }: { layout: ShipLayout | undefined; ship: string; extraAmmo: boolean; blasterGun: boolean }) {
  const kind = patrolShip(ship)?.kind;
  const sliceName =
    kind === "pasiphae"
      ? "pasiphae"
      : extraAmmo && blasterGun
        ? "spaceship_upgrade_ab"
        : extraAmmo
          ? "spaceship_upgrade_a"
          : blasterGun
            ? "spaceship_upgrade_b"
            : "spaceship"; // i18n-ignore: slice names
  const slice = layout?.slices[sliceName];
  const url = layout && slice && atlasUrl(layout, slice.sheet);
  if (!slice || !url) return null;
  const style: CSSProperties = { width: slice.width, height: slice.height, backgroundImage: `url(${url})`, backgroundPosition: `-${slice.x}px -${slice.y}px` };
  return <span className="fx-sprite" style={style} aria-hidden="true" />;
}
