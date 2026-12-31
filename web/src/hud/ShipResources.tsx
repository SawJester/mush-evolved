import { Popover } from "@base-ui/react/popover";
import type { ReactNode } from "react";
import { Trans, useTranslation } from "react-i18next";
import { DEFAULT_CONFIG, doorRooms, type CharacterId, type PlayerView } from "@mush2/shared";
import { bustIcon, CRISIS_ICONS, GRAVITY_ICON, SHIP_RESOURCE_ICONS, SOL_LINK_ICONS } from "../art/assets.ts";
import { useNames } from "../i18n/names.ts";
import { alarmBreakdownReported } from "./alarmEquipment.ts";
import { TitleChip } from "./TitleChip.tsx";
import { ArtImg } from "../art/ArtImg.tsx";
import { GameTip } from "./GameTip.tsx";

const SHIP_COUNTERS = ["oxygen", "fuel", "hull", "plasmaShield"] as const;
/** The desktop top bar's counters on each side of the AlertBar (`TopBarShip`). */
const LEFT_COUNTERS = ["oxygen", "fuel"] as const;
const RIGHT_COUNTERS = ["hull", "plasmaShield"] as const;
const ALERT_COUNTERS = ["hunters", "hostiles", "fires", "alerts", "doors"] as const;
type CounterId = (typeof SHIP_COUNTERS)[number] | (typeof ALERT_COUNTERS)[number];
/** How many hunters there are, how many have a target, and how many hostiles are aboard (`view.hunters`, passed whole so it keeps its identity). */
type Hunters = Pick<PlayerView["hunters"], "count" | "targeting" | "hostilesAboard">;

/**
 * The ship card (ShipOverlay on phones; the desktop top bar has `TopBarShip`) with the ship's resource counters, how many hunters
 * are attacking, active fires, broken equipment alerts, crewmates lost on a planet, and the ship titles, all public.
 * Where the ship is (orbit, expedition) is in ShipStatus.tsx, right of the clock. Hunters, fires
 * and alerts can be left out, to show apart (`alertsApart`).
 * Fires count every fire aboard and alerts count every broken piece of equipment; each popover locates only the
 * reported ones (owner, 2026-11-14, #444). The Gravity Simulator has its own alert icon, like the Sol link, while gravity
 * is down (`alerts.gravity`, eMush's `no_gravity` and `gravity_reboot`; owner, 2026-11-22). Broken doors are a section of
 * their own (`door.png`), shown only while a door is broken (owner, 2026-12-03). A report never names the project that
 * detected it (owner, 2026-12-03: too verbose). Hostiles count the hostile NPCs aboard, every kind, never where
 * (`hunters.hostilesAboard`, `in_game.png`; owner, 2026-12-06). Crew lost on a planet are alerts on the alert bar, one
 * each with its bust (owner, 2026-12-08).
 */
export function ShipResources({
  ship,
  hunters,
  titles,
  dead,
  preselection = false,
  alertsApart = false,
  alerts,
}: {
  ship: NonNullable<PlayerView["ship"]>;
  hunters: Hunters;
  titles: PlayerView["titles"];
  /** The dead aboard (`deadCharacters`), struck out of the lines of succession. */
  dead?: ReadonlySet<CharacterId>;
  preselection?: boolean;
  /** Leave hunters, fires and alerts out: they are in the AlertRow. */
  alertsApart?: boolean;
  alerts: PlayerView["alerts"];
}) {
  const { t } = useTranslation();
  const ids: readonly CounterId[] = (alertsApart ? SHIP_COUNTERS : [...SHIP_COUNTERS, ...ALERT_COUNTERS]).filter((id) => shown(id, alerts, hunters));
  return (
    <ul className="ship-resources" aria-label={t(($) => $.shipResources.title)}>
      {ids.map((id) => (
        <Counter key={id} id={id} ship={ship} hunters={hunters} alerts={alerts} />
      ))}
      {titles.map((title) => (
        <li key={title.id} className="ship-title">
          <TitleChip entry={title} preselection={preselection} dead={dead} />
        </li>
      ))}
    </ul>
  );
}

/** Desktop top bar's middle: oxygen and fuel, the AlertBar, then hull and plasma shield. */
export function TopBarShip(props: Parameters<typeof AlertBar>[0]) {
  const { t } = useTranslation();
  const { ship, hunters, alerts } = props;
  return (
    <ul className="ship-resources" aria-label={t(($) => $.shipResources.title)}>
      {LEFT_COUNTERS.map((id) => (
        <Counter key={id} id={id} ship={ship} hunters={hunters} alerts={alerts} />
      ))}
      <li className="alert-bar-item">
        <AlertBar {...props} />
      </li>
      {RIGHT_COUNTERS.map((id) => (
        <Counter key={id} id={id} ship={ship} hunters={hunters} alerts={alerts} />
      ))}
    </ul>
  );
}

/**
 * Desktop top bar: hunters, fires, alerts, and the Sol link icon (when down) in the original game's alarm bar, in
 * the middle of `TopBarShip`. It flashes red (the original's animated "on" art) while `alarmOn`. When the link to Sol is up, its
 * icon is tucked away in the alerts popover.
 */
export function AlertBar({
  ship,
  hunters,
  alerts,
  solLinked,
  lost = [],
}: {
  ship: NonNullable<PlayerView["ship"]>;
  hunters: Hunters;
  alerts: PlayerView["alerts"];
  solLinked: boolean;
  /** Crew lost on a planet (`view.lost`), one alert each. */
  lost?: PlayerView["lost"];
}) {
  const { t } = useTranslation();
  const on = alarmOn(hunters, alerts, solLinked);
  return (
    <ul className={on ? "alert-bar kit-alarm on" : "alert-bar kit-alarm"} aria-label={t(($) => $.shipResources.alertBar)}>
      <AlertItems ship={ship} hunters={hunters} alerts={alerts} solLinked={solLinked} lost={lost} />
    </ul>
  );
}

/**
 * Phones: the AlertBar's counters as a row at the bottom of the ship card (ShipOverlay), each with its own popover as on
 * desktop, without the alarm frame: the ship button glows red instead (`alarmOn`).
 */
export function AlertRow({
  ship,
  hunters,
  alerts,
  solLinked,
  lost = [],
}: {
  ship: NonNullable<PlayerView["ship"]>;
  hunters: Hunters;
  alerts: PlayerView["alerts"];
  solLinked: boolean;
  /** Crew lost on a planet (`view.lost`), one alert each. */
  lost?: PlayerView["lost"];
}) {
  const { t } = useTranslation();
  return (
    <ul className="ship-resources alert-row" aria-label={t(($) => $.shipResources.alertBar)}>
      <AlertItems ship={ship} hunters={hunters} alerts={alerts} solLinked={solLinked} lost={lost} />
    </ul>
  );
}

/**
 * Phones: the count on the ship button's badge. Every hunter, hostile aboard, fire, broken piece of equipment, broken door and crew member
 * lost on a planet, plus one each for the Gravity Simulator while it is off, the Sol link while it is down, low oxygen, low hull and
 * famine: one per alert the card lists. The rules' `shipAlertTotal` (Panic) counts the same, ship-wide.
 */
export const alertTotal = (hunters: Hunters, alerts: PlayerView["alerts"], solLinked: boolean, lost: PlayerView["lost"] = []): number =>
  hunters.count +
  hunters.hostilesAboard +
  alerts.fires +
  alertCount(alerts) +
  alerts.doors +
  lost.length +
  CRISES.filter((id) => alerts[id]).length +
  (alerts.gravity !== null ? 1 : 0) +
  (solLinked ? 0 : 1);

/**
 * Whether the alarm is on: a hunter with a target, a hostile aboard (owner, 2026-12-06), a fire, no link to Sol, low oxygen, low hull,
 * famine (owner, 2026-12-08), or a reported breakdown of alarm equipment (`ALARM_EQUIPMENT`: an oxygen tank or the emergency reactor).
 * Hunters with no target yet, broken doors, crew lost on a planet and other broken equipment leave it calm (owner, 2026-12-05, 2026-12-08).
 */
export const alarmOn = (hunters: Hunters, alerts: PlayerView["alerts"], solLinked: boolean): boolean =>
  hunters.targeting > 0 ||
  hunters.hostilesAboard > 0 ||
  alerts.fires > 0 ||
  !solLinked ||
  alerts.lowOxygen ||
  alerts.lowHull ||
  alerts.famine ||
  alarmBreakdownReported(alerts);

/**
 * The alert counters (broken doors only while one is broken), then the Gravity Simulator's icon while gravity is off,
 * the Sol link's while it is down, low oxygen, low hull, famine, and one bust per crew member lost on a planet, each with
 * its own popover.
 */
function AlertItems({
  ship,
  hunters,
  alerts,
  solLinked,
  lost = [],
}: {
  ship: NonNullable<PlayerView["ship"]>;
  hunters: Hunters;
  alerts: PlayerView["alerts"];
  solLinked: boolean;
  /** Crew lost on a planet (`view.lost`), one alert each. */
  lost?: PlayerView["lost"];
}) {
  const { t } = useTranslation();
  return (
    <>
      {ALERT_COUNTERS.filter((id) => shown(id, alerts, hunters)).map((id) => (
        <Counter key={id} id={id} ship={ship} hunters={hunters} alerts={alerts} solUp={id === "alerts" && solLinked} />
      ))}
      {alerts.gravity !== null && (
        <StatusAlertItem icon={GRAVITY_ICON} label={t(($) => (alerts.gravity === "broken" ? $.shipResources.gravityBroken : $.shipResources.gravityRestarting))}>
          <GravityAlert state={alerts.gravity} />
        </StatusAlertItem>
      )}
      {!solLinked && (
        <StatusAlertItem icon={SOL_LINK_ICONS.down} label={t(($) => $.shipResources.solDown)}>
          <SolLinkAlert linked={false} />
        </StatusAlertItem>
      )}
      {CRISES.filter((id) => alerts[id]).map((id) => (
        <StatusAlertItem key={id} icon={CRISIS_ICONS[id]} label={t(($) => $.shipResources[id])}>
          <CrisisAlert id={id} />
        </StatusAlertItem>
      ))}
      {lost.map((l) => (
        <LostAlert key={l.name} entry={l} />
      ))}
    </>
  );
}

/** The on/off ship alerts (owner, 2026-12-08), in bar order. */
const CRISES = ["lowOxygen", "lowHull", "famine"] as const;
type CrisisId = (typeof CRISES)[number];

/** A low oxygen, low hull or famine popover: its name and the threshold that lit it (`config.alerts`). */
function CrisisAlert({ id }: { id: CrisisId }) {
  const { t } = useTranslation();
  const { lowOxygen, lowHull, famineHungry } = DEFAULT_CONFIG.alerts;
  const level = id === "lowOxygen" ? lowOxygen : id === "lowHull" ? lowHull : famineHungry;
  return (
    <div className="alert-crisis" data-crisis={id}>
      <GameTip icon={CRISIS_ICONS[id]} head={t(($) => $.shipResources[id])} about={t(($) => $.shipResources[`${id}Text`], { level })} />
    </div>
  );
}

/** An alert bar icon of its own with its popover: the Sol link while it is down, the Gravity Simulator while it is off. */
function StatusAlertItem({ icon, label, children }: { icon: string; label: string; children: ReactNode }) {
  return (
    <li>
      <Popover.Root>
        <Popover.Trigger
          openOnHover
          delay={300}
          nativeButton={false}
          render={<span role="button" tabIndex={0} />}
          className="ship-resource"
          aria-label={label}
        >
          <ArtImg src={icon} fit="trim" />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner sideOffset={6}>
            <Popover.Popup className="tooltip alert-status-popup">{children}</Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </li>
  );
}

/** One counter with its popover. */
function Counter({
  id,
  ship,
  hunters,
  alerts,
  solUp = false,
}: {
  id: CounterId;
  ship: NonNullable<PlayerView["ship"]>;
  hunters: Hunters;
  alerts: PlayerView["alerts"];
  solUp?: boolean;
}) {
  const { t } = useTranslation();
  const name = t(($) => $.shipResources[id]);
  const value =
    id === "fires"
      ? String(alerts.fires)
      : id === "alerts"
        ? String(alertCount(alerts))
        : id === "doors"
          ? String(alerts.doors)
          : id === "hunters"
            ? String(hunters.count)
            : id === "hostiles"
              ? String(hunters.hostilesAboard)
              : `${ship[id]}/${ship.max[id]}`;
  // No fixed-width slot: one sized for the widest reading left a gap after a short value (55/100). Tabular figures keep
  // a value's width steady until its digit count changes, which is rare.
  // Nothing to report (no hunters, no fires, no alerts) is muted. Values get no warning colour: no thresholds are decided (owner, 2026-11-12).
  const alert = id === "fires" || id === "alerts" || id === "doors" || id === "hunters" || id === "hostiles";
  const empty = (id === "hunters" && hunters.count === 0) || (id === "hostiles" && hunters.hostilesAboard === 0) || (id === "fires" && alerts.fires === 0) || (id === "alerts" && alertCount(alerts) === 0);
  return (
    <li className={empty ? "empty" : undefined}>
      {/* A popover, not a tooltip, so a tap opens it on phones (touch has no hover). */}
      <Popover.Root>
        <Popover.Trigger
          openOnHover
          delay={300}
          nativeButton={false}
          render={<span role="button" tabIndex={0} />}
          className="ship-resource"
          aria-label={`${name}: ${value}`}
        >
          {/* The alert bar's icons are cropped to their art, so the bar centers what is drawn, not the files' empty space. */}
          {alert ? <ArtImg src={SHIP_RESOURCE_ICONS[id]} fit="trim" /> : <img src={SHIP_RESOURCE_ICONS[id]} alt="" />}
          <span className="ship-resource-value">
            {alert ? (
              value
            ) : (
              <>
                {ship[id]}
                <span className="ship-resource-max">/{ship.max[id]}</span>
              </>
            )}
          </span>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner sideOffset={6}>
            <Popover.Popup className="tooltip">
              {/* An alert's count is already on its icon, so its heading is just the name. Below it, this game's state:
                  the located problems or the hunters' targets; then why it matters and how to clear it, or how a
                  resource is gained and lost, which is the same in every game. */}
              {isAlert(id) ? (
                <GameTip
                  head={name}
                  state={
                    <>
                      {id === "hunters" && hunters.count > 0 && <HunterTargets hunters={hunters} />}
                      {id === "fires" && <AlertList kind="fire" total={alerts.fires} reports={alerts.reports} />}
                      {id === "alerts" && <BreakdownAlerts alerts={alerts} solUp={solUp} />}
                      {id === "doors" && <AlertList kind="door" total={alerts.doors} reports={alerts.reports} />}
                    </>
                  }
                  about={t(($) => $.shipResources[`${id}Text`])}
                />
              ) : (
                <GameTip head={`${name}: ${value}`} about={<ResourceInfo id={id} />} />
              )}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </li>
  );
}

/** The hunters popover's two bullets: how many have a target (the danger now), and how many have none yet. */
export function HunterTargets({ hunters }: { hunters: Hunters }) {
  const { t } = useTranslation();
  return (
    <ul className="alert-list hunter-targets">
      <li>{t(($) => $.shipResources.huntersTargeting, { count: hunters.targeting })}</li>
      <li>{t(($) => $.shipResources.huntersIdle, { count: hunters.count - hunters.targeting })}</li>
    </ul>
  );
}

/**
 * The broken doors section shows only while a door is broken, and the hostiles counter only while a hostile is aboard
 * (owner, 2026-12-09); every other counter always shows.
 */
const shown = (id: CounterId, alerts: PlayerView["alerts"], hunters: Hunters): boolean =>
  id === "doors" ? alerts.doors > 0 : id === "hostiles" ? hunters.hostilesAboard > 0 : true;

/**
 * The alerts counter: every broken piece of equipment but the Gravity Simulator, which has its own icon (as the Sol link
 * does), and doors, which have their own section. A broken simulator is in `broken`, so it is taken out.
 */
export const alertCount = (alerts: PlayerView["alerts"]): number => alerts.broken - (alerts.gravity === "broken" ? 1 : 0);

/**
 * The alerts popover's body: the reported breakdowns, and (when the Sol link is up) the tucked-away Sol link status. A
 * broken Gravity Simulator is never reported (reports.ts) and has its own icon, so `alertCount` leaves it out.
 */
export function BreakdownAlerts({ alerts, solUp = false }: { alerts: PlayerView["alerts"]; solUp?: boolean }) {
  return (
    <>
      <AlertList kind="equipment" total={alertCount(alerts)} reports={alerts.reports} />
      {solUp && <SolLinkAlert linked />}
    </>
  );
}

/** The Sol link status row: down (`comm.png`) or up (`revolution.png`). */
export function SolLinkAlert({ linked }: { linked: boolean }) {
  const { t } = useTranslation();
  const key = linked ? "solUp" : "solDown";
  return (
    <div className="alert-sol" data-sol={linked ? "up" : "down"}>
      <GameTip icon={linked ? SOL_LINK_ICONS.up : SOL_LINK_ICONS.down} head={t(($) => $.shipResources[key])} about={linked ? undefined : t(($) => $.shipResources.solDownText)} />
    </div>
  );
}

/** The Gravity Simulator's popover: broken, or restarting until the next cycle change (gravity.ts). */
function GravityAlert({ state }: { state: "broken" | "restarting" }) {
  const { t } = useTranslation();
  const key = state === "broken" ? "gravityBroken" : "gravityRestarting";
  return (
    <div className="alert-gravity" data-gravity={state}>
      <GameTip icon={GRAVITY_ICON} head={t(($) => $.shipResources[key])} about={t(($) => $.shipResources[`${key}Text`], { mp: DEFAULT_CONFIG.gravitySimulator.brokenMpPenalty })} />
    </div>
  );
}

const isAlert = (id: CounterId): id is (typeof ALERT_COUNTERS)[number] => (ALERT_COUNTERS as readonly CounterId[]).includes(id);

/** How one of the ship's four resources is gained and lost, and what happens at 0 (rules: ship.ts and the modules it names). */
function ResourceInfo({ id }: { id: "oxygen" | "fuel" | "hull" | "plasmaShield" }) {
  // Each line is one whole sentence with its label ("Gained:", "Lost:", "At 0:") in a <b> tag, so translators keep the word order.
  const bold = { b: <strong /> };
  return (
    <ul className="alert-list resource-info">
      <li>
        <Trans i18nKey={($) => $.shipResources.info[id].gain} components={bold} />
      </li>
      <li>
        <Trans i18nKey={($) => $.shipResources.info[id].loss} components={bold} />
      </li>
      <li>
        <Trans i18nKey={($) => $.shipResources.info[id].zero} components={bold} />
      </li>
    </ul>
  );
}

/**
 * The reported fires, broken equipment or broken doors, then how many more there are that nobody reported. A report from
 * a detector project names no one; the project itself is left out (owner, 2026-12-03). Doors leave out "broken door",
 * which their section's heading already says.
 */
function AlertList({
  kind,
  total,
  reports,
}: {
  kind: "fire" | "equipment" | "door";
  total: number;
  reports: PlayerView["alerts"]["reports"];
}) {
  const { t } = useTranslation();
  const names = useNames();
  const matching = reports.filter((r) => r.kind === kind);
  const unreported = total - matching.length;
  if (total === 0) return null;
  return (
    <ul className="alert-list">
      {matching.map((r, i) => {
        const detected = r.by === "FIRE_SENSOR" || r.by === "EQUIPMENT_SENSOR" || r.by === "DOOR_SENSOR";
        const reporter = detected ? {} : { name: names.characterGiven(r.by) };
        let text: string;
        if (r.kind === "fire") {
          text = t(($) => (detected ? $.shipResources.alertFireDetected : $.shipResources.alertFire), { room: names.room(r.room), ...reporter });
        } else if (r.kind === "equipment") {
          const params = { room: names.room(r.room), equipment: names.equipment(r.equipment), ...reporter };
          text = t(($) => (detected ? $.shipResources.alertBrokenDetected : $.shipResources.alertBroken), params);
        } else {
          const [a, b] = doorRooms(r.door);
          // No reporter for doors: the list stays short (owner, 2026-12-05).
          text = t(($) => $.shipResources.alertDoor, { roomA: names.room(a), roomB: names.room(b) });
        }
        // By position: two broken pieces of one type in one room share a room and a type. The list is short and rebuilt whole.
        return <li key={i}>{text}</li>;
      })}
      {unreported > 0 && <li>{t(($) => $.shipResources.alertsUnreported, { count: unreported })}</li>}
    </ul>
  );
}

/** A crewmate lost on a planet: a public alert (owner, 2026-11-08, #357), on the alert bar with their bust (owner, 2026-12-08). */
function LostAlert({ entry }: { entry: PlayerView["lost"][number] }) {
  const { t } = useTranslation();
  const names = useNames();
  const text = t(($) => $.shipResources.lost, { name: names.characterGiven(entry.name), planet: entry.planet });
  return (
    <StatusAlertItem icon={bustIcon(entry.name)} label={text}>
      <GameTip icon={bustIcon(entry.name)} head={text} />
    </StatusAlertItem>
  );
}
