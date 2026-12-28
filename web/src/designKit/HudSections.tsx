// The kit's in-game HUD sections: top bar, ship card (phone), Inspect, inventory, action queue, tip, peek bar and the
// status and item attribute icon catalogs. Each renders the real component on a sample view (samples.ts). Dev-only.

import { DEFAULT_CONFIG, doorId, statusIdsFor, type PlayerView, type RoomId, type Target } from "@mush2/shared";
import { useState } from "react";
import { ActionQueue } from "../hud/ActionQueue.tsx";
import { InspectPanel } from "../hud/InspectPanel.tsx";
import { ItemAttrIcons } from "../hud/ItemAttrIcons.tsx";
import { InventoryOverlay } from "../hud/InventoryOverlay.tsx";
import { ZoomControls } from "../hud/ZoomControls.tsx";
import { PeekBar } from "../hud/PeekBar.tsx";
import { PlantStates } from "../hud/PlantStates.tsx";
import { ShipOverlay } from "../hud/ShipOverlay.tsx";
import { StatusIcons } from "../hud/StatusIcons.tsx";
import { TipCard } from "../hud/TipCard.tsx";
import { TopBar } from "../hud/TopBar.tsx";
import { useShipLayout } from "../iso/shipLayout.ts";
import { GameFrame } from "./GameFrame.tsx";
import { Figure, noop, Section } from "./KitSection.tsx";
import { brokenView, freshView, humanView, itemsView, mushView, preselectionView, queueView } from "./samples.ts";

const self = (view: PlayerView): Target => ({ kind: "player", id: view.you.id });

/** Twenty minutes from page load, so the countdown has something to count. */
const NEXT_CYCLE = Date.now() + 20 * 60_000;

export function SampleTopBar({ view, ...rest }: { view: PlayerView } & Partial<Parameters<typeof TopBar>[0]>) {
  return (
    <TopBar
      view={view}
      strip={false}
      canReady={false}
      onReady={noop}
      nextCycleAt={NEXT_CYCLE}
      botsPaused={null}
      onLeave={noop}
      onResults={noop}
      cheatsAllowed={false}
      onCheat={noop}
      onRoleCheat={noop}
      onLeaveShip={noop}
      {...rest}
    />
  );
}

export function TopBarSection() {
  return (
    <Section
      id="top-bar"
      heading="Top bar"
      about={
        <>
          <code>hud/TopBar.tsx</code>: day and cycle with <code>CycleCountdown</code>, the ship&apos;s resources and titles (
          <code>ShipResources</code>, <code>TitleChip</code>; desktop only), and the settings gear, which opens the real{" "}
          <code>SettingsDialog</code>. On a phone (<code>strip</code>) it is one strip of the clock, the alerts and a menu holding the
          buttons; the phone&apos;s ID card (<code>PlayerSummary</code>) is over the room view.
        </>
      }
      row="m2k-stack"
    >
      <Figure caption="Commander, cycle countdown running">
        <SampleTopBar view={humanView} />
      </Figure>
      <Figure caption="Pre-selection, AI crew paused (budget), End cycle offered, cheats allowed (gear → Cheats tab)">
        <SampleTopBar view={preselectionView} botsPaused="budget" canReady cheatsAllowed />
      </Figure>
      <Figure caption="Final cycle after Return to Sol: FTL transit (ShipStatus)">
        <SampleTopBar view={{ ...humanView, launched: { destination: "sol", by: humanView.you.id } }} />
      </Figure>
      <Figure caption="Phone strip (strip)">
        <SampleTopBar view={mushView} strip />
      </Figure>
    </Section>
  );
}

/** The phone's ship card with its own open state (the game's comes from useRoomFocus in GameView). */
export function KitShipOverlay({ view }: { view: PlayerView }) {
  const [open, setOpen] = useState(false);
  return <ShipOverlay view={view} open={open} onOpenChange={setOpen} />;
}

export function ShipOverlaySection() {
  return (
    <Section
      id="ship-overlay"
      heading="Ship card (phone)"
      about={
        <>
          <code>hud/ShipOverlay.tsx</code>: on a phone the top bar has no room for the ship&apos;s resources, so a button in
          the room&apos;s lower right opens them (the same <code>ShipResources</code> as the desktop top bar) in the
          inventory&apos;s band, with the alerts at the bottom (<code>AlertRow</code>, each with its own popover). The button glows red while the
          alarm is on. Click it.
        </>
      }
    >
      <Figure caption="Closed until pressed">
        <div className="room-view m2k-room m2k-room-tall">
          <KitShipOverlay view={humanView} />
        </div>
      </Figure>
    </Section>
  );
}

export function SampleInspect({ view, target }: { view: PlayerView; target: Target }) {
  const layout = useShipLayout();
  return <InspectPanel view={view} {...(layout && { layout })} target={target} onAction={noop} onDeselect={target.id === view.you.id ? undefined : noop} />;
}

/** Inspect in the left column of a game-screen frame, the rest of the screen as a skeleton. */
function InspectFigure({ caption, view, target }: { caption: string; view: PlayerView; target: Target }) {
  return (
    <Figure caption={caption}>
      <GameFrame panel="inspect" inspect={<SampleInspect view={view} target={target} />} />
    </Figure>
  );
}

export function InspectSection() {
  const neighbour = humanView.players.find((p) => p.room === humanView.you.room);
  const equipment = humanView.roomEquipment[0];
  const item = itemsView.inventory.find((i) => i.type === "blaster");
  const heavy = itemsView.inventory.find((i) => i.type === "machine_gun");
  const brokenItem = brokenView.inventory.find((i) => i.broken);
  const brokenEquipment = brokenView.roomEquipment.find((e) => e.broken);
  return (
    <Section
      id="inspect"
      heading="Inspect"
      about={
        <>
          <code>hud/InspectPanel.tsx</code>: the left panel, whatever is selected, with the legal actions as{" "}
          <code>ActionButton</code>s (<code>ActionLabel</code> costs and odds). For a person it shows{" "}
          <code>SkillSlots</code> (click a free slot for the picker, which confirms the pick in the same window) and{" "}
          <code>StatusIcons</code>; for an item, <code>ItemFace</code> and <code>ItemAttrIcons</code>. Broken items and equipment offer a repair. Hacking isn&apos;t in the game, so there is no hacked sample. Each sits in the game screen&apos;s left column.
        </>
      }
      row="m2k-stack"
    >
      <InspectFigure caption="Yourself: commander, Pilot, one free slot" view={humanView} target={self(humanView)} />
      <InspectFigure caption="Yourself as Mush (spores; the slots toggle to Mush skills)" view={mushView} target={self(mushView)} />
      {neighbour && (
        <InspectFigure caption="Someone else in the room" view={humanView} target={{ kind: "player", id: neighbour.id }} />
      )}
      {equipment && (
        <InspectFigure caption="Equipment (with its sprite once the ship layout loads)" view={humanView} target={{ kind: "equipment", id: equipment.id }} />
      )}
      {item && (
        <InspectFigure caption="A blaster you carry" view={itemsView} target={{ kind: "item", id: item.id }} />
      )}
      {heavy && (
        <InspectFigure caption="A heavy item (ItemAttrIcons: hover the weight for its MP penalty)" view={itemsView} target={{ kind: "item", id: heavy.id }} />
      )}
      {brokenItem && (
        <InspectFigure caption="A broken blaster (repair instead of use)" view={brokenView} target={{ kind: "item", id: brokenItem.id }} />
      )}
      {brokenEquipment && (
        <InspectFigure caption="Broken equipment: the coffee machine" view={brokenView} target={{ kind: "equipment", id: brokenEquipment.id }} />
      )}
    </Section>
  );
}

function SampleInventory({ view }: { view: PlayerView }) {
  const [zoom, setZoom] = useState(1);
  const [selected, setSelected] = useState<Target>(self(view));
  const [open, setOpen] = useState(false);
  return (
    <div className="room-view m2k-room m2k-room-tall">
      <ZoomControls zoom={zoom} onZoom={setZoom} />
      <InventoryOverlay view={view} selected={selected} onAction={noop} onSelect={(t) => setSelected(t ?? self(view))} open={open} onOpenChange={setOpen} />
    </div>
  );
}

export function InventorySection() {
  return (
    <Section
      id="inventory"
      heading="Inventory"
      about={
        <>
          <code>hud/InventoryOverlay.tsx</code>: the sack in the room&apos;s lower right (under <code>ZoomControls</code>) opens{" "}
          <code>InventoryPanel</code>: your slots and the room&apos;s floor, each item an <code>ItemIcon</code> with its{" "}
          <code>ConsumeEffects</code>. Click the sack.
        </>
      }
    >
      <Figure caption="A blaster, a ration and a heavy machine gun">
        <SampleInventory view={itemsView} />
      </Figure>
      <Figure caption="The starting inventory">
        <SampleInventory view={freshView} />
      </Figure>
    </Section>
  );
}

export function RoomCornerSection() {
  return (
    <Section
      id="room-corners"
      heading="Action queue and tips"
      about={
        <>
          <code>hud/ActionQueue.tsx</code> covers the top bar while you have
          actions under way; <code>hud/TipCard.tsx</code> floats over the room&apos;s bottom middle. Dismissed and muted tips
          are remembered in this browser, as in the game.
        </>
      }
    >
      <Figure caption="One search under way, two waiting">
        <header className="top-bar">
          <div className="action-queue-overlay">
            <ActionQueue view={queueView} onClear={noop} />
          </div>
        </header>
      </Figure>
      <Figure caption="The first tip of a fresh ship">
        <div className="room-view m2k-room m2k-room-tall">
          <TipCard view={freshView} />
        </div>
      </Figure>
    </Section>
  );
}

const NO_ROOMS = new Set<RoomId>();

export function PeekBarSection() {
  const equipment = humanView.roomEquipment[0];
  return (
    <Section
      id="peek-bar"
      heading="Peek bar (phone)"
      about={
        <>
          <code>hud/PeekBar.tsx</code>: the phone&apos;s bar over the bottom of the room view for whatever was tapped (no name: the selection is outlined in the room). Its CSS shows it only
          below 1024px, so narrow the window to see these.
        </>
      }
      row="m2k-stack"
    >
      <Figure caption="Yourself (the default)">
        <PeekBar view={humanView} target={self(humanView)} reachable={NO_ROOMS} onAction={noop} onMove={noop} onMore={noop} />
      </Figure>
      {equipment && (
        <Figure caption="Equipment">
          <PeekBar view={humanView} target={{ kind: "equipment", id: equipment.id }} reachable={NO_ROOMS} onAction={noop} onMove={noop} onMore={noop} />
        </Figure>
      )}
      <Figure caption="A door you can't go through">
        <PeekBar view={humanView} target={{ kind: "door", id: humanView.doors[0]?.id ?? doorId(humanView.you.room, "CORRIDOR_A") }} reachable={NO_ROOMS} onAction={noop} onMove={noop} onMore={noop} />
      </Figure>
    </Section>
  );
}

/** Every status the game knows, so missing art shows at a glance. */
const ALL_STATUSES = statusIdsFor(DEFAULT_CONFIG.diseases.allDiseases, DEFAULT_CONFIG.diseases.allInjuries, DEFAULT_CONFIG.diseases.allDisorders);

export function StatusIconsSection() {
  return (
    <Section
      id="status-icons"
      heading="Status icons"
      about={
        <>
          <code>hud/StatusIcons.tsx</code>: every status (diseases included) in one row, then contamination as a Mush sees
          it on a human. Hover, focus or tap one for its card, with its tags (who can see it, Permanent, its kind). A catalog, not a game state: no one has all of these. Your own
          satiety replaces Full belly with one belly status and its count: in colour at a full belly, grayscale below it.
        </>
      }
    >
      <Figure caption={`All ${ALL_STATUSES.length} statuses, then contamination 3`}>
        <StatusIcons statuses={ALL_STATUSES} contamination={3} />
      </Figure>
      <Figure caption="Your own satiety: 4 (full belly), then 2 (you can eat again)">
        <StatusIcons statuses={["full_belly"]} satiety={4} />
        <StatusIcons statuses={[]} satiety={2} />
      </Figure>
    </Section>
  );
}

export function ItemAttrIconsSection() {
  return (
    <Section
      id="item-attr-icons"
      heading="Item attribute icons"
      about={
        <>
          The icon rows the Inspect panel shows under an item&apos;s name, styled like a player&apos;s statuses:{" "}
          <code>hud/ItemAttrIcons.tsx</code> (heavy, with the MP penalty in its card; critical and supercritical, the fav star) and <code>hud/PlantStates.tsx</code>{" "}
          (a planted hydropot; sickness shows only to the Botanist). Hover, focus or tap one for its card.
        </>
      }
    >
      <Figure caption={`Heavy (${DEFAULT_CONFIG.heavy.mpPenalty} MP per move)`}>
        <ItemAttrIcons item={{ type: "machine_gun" }} mpPenalty={DEFAULT_CONFIG.heavy.mpPenalty} />
      </Figure>
      <Figure caption="Critical (must stay aboard)">
        <ItemAttrIcons item={{ type: "medikit" }} mpPenalty={DEFAULT_CONFIG.heavy.mpPenalty} />
      </Figure>
      <Figure caption="Supercritical (the hacker kit: left behind by everyone)">
        <ItemAttrIcons item={{ type: "hacker_kit" }} mpPenalty={DEFAULT_CONFIG.heavy.mpPenalty} />
      </Figure>
      <Figure caption="Plant: young and thirsty">
        <PlantStates plant={{ species: "fruit_banana", age: 1, thirst: 1 }} />
      </Figure>
      <Figure caption="Plant: dried and sick (as the Botanist sees it)">
        <PlantStates plant={{ species: "fruit_banana", age: null, thirst: 2, sick: true, cyclesLeft: 2 }} />
      </Figure>
      <Figure caption="Plant: outside the Hydroponic Garden (no oxygen)">
        <PlantStates plant={{ species: "fruit_banana", age: null, thirst: 0, outsideGarden: true }} />
      </Figure>
    </Section>
  );
}
