# Changes in Mush: Evolved compared to eMush

This document summarizes the **implemented** gameplay, mechanical, and UI differences between **Mush: Evolved** and **eMush**, ordered from **most meta-defining** to **quality-of-life**, as a quick reference for eMush veterans. Mechanics that work the same in both games are omitted or noted only briefly for context; features not yet built are excluded.

**Impact Legend:**
🔴 **Meta-Changing** (win conditions, deduction rules, core loop) · 🟠 **High Impact** (skills, sabotage, health, botany) · 🟡 **Medium Impact** (space, projects, ship upkeep) · 🔵 **QoL & Modes** (UI, chat, solo play)

**Jump to:**
[Quick Warning](#most-significant-changes-summarized) ·
[1. Win Conditions & Endgame](#1-win-conditions--endgame) ·
[2. Deduction & Anti-Testing](#2-mush-identity-deduction--anti-testing) ·
[3. Action Loop & Research Sabotage](#3-real-time-action-loop--research-sabotage) ·
[4. Skills, Traits & Morale](#4-mush--human-skill-trait--morale-reworks) ·
[5. Health, Diseases, Surgery & Botany](#5-health-diseases-surgery--botany) ([Diseases](#how-diseases-work)) ·
[6. Space, Projects & Ship Upkeep](#6-space-projects-drones--merchants) ·
[7. Chat, UI & Solo Mode](#7-communication-ui--single-player-mode)

---

## Most significant changes summarized

> [!CAUTION]
>
> 1. **Eden is ALWAYS a Human win** — even if Mush are alive aboard. Passive Mush lose by default, and crews have a real reason to push Eden instead of stalling.
> 2. **No solo Commander launches** — returning to Sol or jumping to Eden requires **all three title holders' Launch Keys** inserted at the Command terminal, and the launch resolves at the next cycle change.
> 3. **No mechanical humanity tests** — Mush track **real morale** (they are not locked at 14) and **catch, carry, and spread diseases** with symptom logs (see [How Diseases Work](#how-diseases-work)). Morale math and vomiting no longer prove anyone human.
> 4. **Research can spoil & be sabotaged** — lab progress sits in pending samples tested by **Assays** at 25/50/75/100%, and Mush can covertly contaminate samples. On the bright side, **relaying is automatically pooled**.
> 5. **Actions take 1.5 seconds** — movement and almost all actions have a real-time cast bar (queue up to 3) with a visible overhead progress bar for public actions.
> 6. **Hidden tells are gone** — **Body Transfer** preserves human skills, **THE List** can name converted Mush (or Chun), and **Retro-Fungal Serum** puts *any* target into a 2-cycle blind coma.

---

## 1. Win Conditions & Endgame

### Eden Is Always a Human Win

> [!IMPORTANT]
> 🔴 **Eden Is Always a Human Win:** Unlike eMush (where reaching Eden with any Mush or infected cat aboard is a Mush victory), **Travel to Eden is always a human win** in Mush: Evolved, even with Mush alive. This breaks eMush's stalemate loop: the crew no longer has to pause endgame progress until every Mush is dead, and passive Mush can no longer win simply by waiting.
>
> - Computing at the Super Calculator works as in eMush (2 AP or 1 Computer point, 33% with the usual failure streak, 3 unhidden fragments on the Nexus floor, success public in the room, failure private), except the button shows disabled while fragments are short instead of hiding with none.
> - No star map tree or False Eden yet.

### Three-Key Launch Lock

> [!WARNING]
> 🔴 **No Solo Commander Jumps:** In eMush, the Commander alone can send the ship to Sol or Eden (allowing a Mush Commander or a Transfer into the Commander to end the game instantly). In Mush: Evolved, **Return to Sol** and **Travel to Eden** require **all three Launch Keys** inserted at a working Command terminal:
>
> - Each title (**Commander**, **NERON Admin**, **Comms Officer**) has a launch key its holder inserts or removes for **0 AP** (public room log).
> - A title changing hands automatically **switches its key off**, and **only people on the Bridge** can see which keys are currently inserted.
> - Launching does **not** end the game immediately: everyone off-ship dies, travel locks, and the game ends at the **next cycle change** with no cycle-change processing (showing a faster-than-light star field meanwhile).

| Impact | Mechanic | eMush | Mush: Evolved |
| :--- | :--- | :--- | :--- |
| 🟠 | **Hostile NPCs Aboard Ship** | Creatures exist only on planetary expeditions. | Hostile creatures can board and roam the Daedalus with HP, AP, and MP like players, taking a turn at each cycle change (Move or Punch; Pacifist, Bodyguard, Elusive, Ceasefire, and guardians apply to them as to players). Targetable by Punch, Attack, and Throw Out. Planned, but not yet implemented. |

---

## 2. Mush Identity, Deduction & Anti-Testing

> [!IMPORTANT]
> 🔴 **Core Design Pillar — No Incidental Proof of Humanity:** In Mush: Evolved, mechanics that accidentally clear humans in eMush have been closed so deduction comes from clues and detective work rather than mechanical proofs.

### Real Mush Morale & Disease Carrying

> [!NOTE]
> 🔴 **Mush Track Real Morale:** In eMush, Mush morale is permanently locked at 14 and unaffected by food, traits, or penalties (allowing "what's your morale?" arithmetic checks). In **Mush: Evolved**, **Mush track real morale** so a Mush's morale naturally mirrors a human's:
>
> - Mush keep their current morale on conversion and gain or lose morale from **every source**: consumables (food, alien fruits, and drugs apply their morale delta to Mush even though Mush still gain 0 AP/HP/MP/buffs from them, while still adding satiety), daily morale loss, innate character traits (Raluca's **Antisocial**, Finola's **Germaphobe**), crew deaths (−1, or −2 for Chun, plus −2 if Pregnant), incidents, speeches, Comfort, and Demoralizer.
> - At **0 morale**, Mush receive the private **Hopeless** status just like humans, but **never die from it**.

| Impact | Mechanic | eMush | Mush: Evolved |
| :--- | :--- | :--- | :--- |
| 🔴 | **Mush as Disease Carriers** | Mush are immune to diseases and silently cure existing ones at cycle change. | Mush **catch, carry, and spread diseases** with the same odds and delays as humans and produce symptom logs (vomiting, sneezing), but **suffer no stat penalties** (see [How Diseases Work](#how-diseases-work)). |
| 🔴 | **Body Transfer** | Deletes the victim's human skills (leaving a visible reset trace); can target inactive players. | **0 AP**: **preserves the victim's human skills** (no reset trace) and **cannot target inactive players**. (In both games, private logs and private channels stay with the body.) |
| 🟠 | **Spore Sucker** | Blocks Chun; different log for Mush; applies a 4-cycle cooldown status (not curable by surgery). | **1 AP**, reusable: removes 1 contamination from a human (blocks the Immunity trait, shown disabled with reason; neutral private log), deals **3 HP damage**, and inflicts a **4-cycle Stiff Neck injury** (prevents lying down, gets you out of bed, acts as cooldown, and **is curable by surgery**). |
| 🟠 | **Starting Contamination** | Off by default: an optional setting gives 2–4 random non-immune humans 1 spore each when the ship fills. | **Always on:** at Mush selection, **2 random humans** without Immunity start at **contamination 1**, silently (no Hygienist roll, no Mush-channel notice, no log line; Mush see it only via same-room spore badges). If fewer than 2 humans are eligible, nobody is contaminated. |
| 🟠 | **Finola's Lost Analysis** | Always marks Chun negative. | **Chun is rolled like any other non-Mush character** (2.5 × starting Mush, rounded down, non-Mush bodies marked negative at Mush selection). |

#### 🔴 Retro-Fungal Serum Coma

In eMush, vaccinating a Mush cures them and strips their human skills immediately, with no coma for anyone. In **Mush: Evolved**:

- **Cost:** **1 AP** on a living roommate (consumes the serum; public room log that a serum was used, private result to the vaccinator and cured target).
- **2-cycle blind coma:** vaccinating **any** target (human or Mush, cured or not) puts them into a **2-cycle coma** with **total blindness** (room and ship-wide views are hidden until it ends).
- **While comatose:** all actions are blocked except marking ready; active stances, queued actions, wheelchair pushes, and Icarus boarding are cleared; inactivity is reset; inventory and bed AP gain are kept.
- **Missed logs & chat:** all logs and chat messages (including system messages) written during the coma are **permanently omitted** from the patient's view.

#### 🔴 THE List (Tabulator)

In eMush, THE List is Bridge equipment that prints `non-starting-Mush count − 1` every 12h and guarantees a living starting Mush only. In **Mush: Evolved**:

- **Fixed equipment:** sits in **Front Storage** (cannot be taken, dropped, hidden, dismantled, or sent by tube; can break at cycle change or be sabotaged; repairs at 12%).
- **Cost & limit:** **0 AP** with a **Tracker**, **once per game** (never again once torn).
- **Name count:** prints **8 names minus 1 per whole day since Mush selection** (minimum 1).
- **Guarantee:** guarantees a living **starting Mush** if any, else a living **converted Mush**, else **Chun**; filler is living crew other than Chun. Still prints if no Mush remain, stating none are left aboard.

#### 🔴 Critical Items on Takeoff

In eMush, humans must leave critical items behind on takeoff while Mush cannot drop them (except the hacker kit), creating a humanity test; plants/hydropots are only dropped on high inactivity. In **Mush: Evolved**:

- **Mush choice:** before taking off (patrol ship, Pasiphae, or boarding the Icarus) while carrying critical items, a **Mush chooses** whether to leave them behind (identical logs to a human) or keep them; everyone still leaves the hacker kit.
- **Plants & hydropots:** now count as **critical items**, so they are also left behind on takeoff.
- **Logs:** each left item prints a public **"left behind"** line in the room and sends a private notice to the player in the craft.
- **Super inactivity:** a super-inactive player drops all critical items in their room, Mush or not.

#### 🔴 Pheromodem

In eMush, completing the Pheromodem research lets any human carrying a Tracker read the Mush channel. In **Mush: Evolved**:

- **Lab item:** completing the research spawns a **Pheromodem** item in the Laboratory (humans never gain access to the Mush channel).
- **Daily query:** once per day ship-wide, anyone holding it or in its room can spend **4 AP** to learn privately whether **any Mush are still alive** (never how many).
- **Social play:** using it leaves a **public room log**, so a Mush who burns the day's query and lies about the result can be caught.
- **Item rules:** can be carried, hidden, broken, and repaired; cannot be dismantled; counts as a critical item on takeoff.

Unchanged from eMush: spore extraction, Fertile's free first daily extraction, personal/daily spore caps, covert spiking with 4-cycle cooldown, same-room spore badges for Mush, Epigenetics, and Schrödinger infection.

### Room Log Changes

Shared baseline: both games use the same four visibility tiers (Public, Secret, Covert, Private), 8-cycle room log window (16 with Tracker), Tracker-only movement direction for players, and never let cameras reveal camera sabotage or green jellying.

| Impact | Mechanic | eMush | Mush: Evolved |
| :--- | :--- | :--- | :--- |
| 🟠 | **Observant Rolls Per Holder** | One 25% roll if any Observant is in the room. | Rolls **25% independently per living Observant** in the room. |
| 🟡 | **NPC Movement Direction** | Hidden without Tracker. | Drones, Schrödinger, and hostile NPCs **always show their movement direction** in room logs without needing Tracker. |
| 🟡 | **Your Private Lines** | Shown in the room they happened in, with the same window as the rest of the room's history. | Kept for **16 cycles for everyone**, Tracker or not. The Room tab's **Room** and **Personal** chips show the room's lines, all your private lines from any room (each with its room's name), or both. |
| 🟡 | **Private Do the Thing / Spend Time Together Logs** | Public room logs naming both partners. | Private: only the two partners see them. Do the Thing keeps eMush's line; Spend Time Together shows each partner "You spent time with X" (#506). |
| 🟡 | **Bond and Flirt** | Flirt needs the pair bonded; Antisocial, already flirted (and same family) show it disabled. Do the Thing needs the partner to have flirted with you. | Flirt needs a **bond both ways** and is **hidden** for Antisocial and once you have flirted (no family check); it is free and timed. **Do the Thing needs a flirt both ways**, and **Spend Time Together needs a bond both ways** (shown disabled without one). Both need the two **alone in the room** (shown disabled), and both give a human 1 spore from a Mush partner. Bond and Flirt log **privately** to the actor (a plain confirmation) and the target (eMush's line, with the target as "you"). |

---

## 3. Real-Time Action Loop & Research Sabotage

### 🔴 Research Samples & Assays

In eMush, lab research adds progress immediately with no sample spoilage or sabotage. In **Mush: Evolved**:

- **Pending samples:** each **Research** action (**2 AP**, 15% dirty chance, private log) adds a pending sample worth **6–9%** (+4% per Biologist or Medic skill) to the research's pool.
- **Assays at 25 / 50 / 75 / 100%:** whenever verified + pending progress reaches a quarter mark, an **assay** tests all pending samples.
  - Each uncontaminated sample has a **12% natural spoil chance**; spoiled samples are discarded, while passing samples become **verified** (verified progress never drops).
  - The relay penalty counts only samples tested in the same assay: once an assay ends, its samples' worth is fixed, and the next assay's samples start a fresh run.
  - A public lab log reports what the batch added and how many samples spoiled, naming nobody; the lab's batch popover lists who contributed and whose samples spoiled, without stating why.
- **Own Spoil (Mush):** any Mush can submit a pre-contaminated sample at the same **2 AP** cost, requirements, and **15% dirty chance** as normal Research. It looks identical until the next assay, where it **always spoils** (recorded in the Mush's private action history).
- **Contaminate (Saboteur):** **1 AP**, private. Contaminates one uncontaminated pending sample made by **someone else**, picking from a contributor with the **fewest pending samples** on that research; that sample then spoils at the next assay. Offered whenever someone else has a pending sample (does nothing if all of them are already contaminated).

| Impact | System | eMush | Mush: Evolved |
| :--- | :--- | :--- | :--- |
| 🔴 | **Action Resolution & Queue** | Instant turn-based actions on click. | Almost all actions (including movement and taking items, but not terminal actions or dropping items, which are instant) take **1.5 seconds** of real time and resolve at the end of a cast bar, with a **queue of up to 3 actions**. If a modifier changes a queued action's AP cost before it resolves, it is cancelled at no cost. Roommates see a generic overhead progress bar for actions that leave a visible room log. |
| 🟠 | **Research & PILGRED Relaying** | Strict turn-order relay penalty (−2% per consecutive action by the same player). | **Pooled Relay Tokens:** contributions enter a pool as tokens and are **automatically arranged** for the lowest possible repeat penalty. A player is only penalized if they hold more tokens than everyone else combined + 1, and highest rolls are assigned to the highest bases so progress never drops. |
| 🟠 | **NERON Project Relaying** | Strict turn-order relay penalty (−2% per consecutive action by the same player). | **Relay sessions in the Nexus:** contributions pool automatically among people who are **in the Nexus at the same time**. A session lasts while someone who contributed there is still there; a late partner **wins back** progress lost to the penalty. If you worked alone, leaving and returning does not clear your penalty. Contributions from an auxiliary terminal join an open session, or **wait without counting** until someone contributes in the Nexus. |
| 🟠 | **ACTOPI (BIOS Toggle & Research)** | Off at game start; requires completing the *ACTOPI Protocol* NERON project or carrying an iTrackie 2 to see who is in each room. | Starts **off** at game start; *ACTOPI Protocol* is moved from NERON projects to an **early-game lab research** (no requirements). Completing it turns ACTOPI on and unlocks its NERON BIOS toggle so the NERON Admin can switch it off/on afterwards. |
| 🟠 | **Minimap follows the iTrackie** | The minimap shows where each living crew member really is. | Outside your own room, the minimap shows where each person's **iTrackie** is, even if they dropped it and walked away. If you can see for yourself that a marker is wrong (they are in your room but their iTrackie isn't, or the reverse), it gets a **red X badge**. With ACTOPI off, an iTrackie left elsewhere by someone in your room keeps its normal marker. |

> [!TIP]
> **Lab Relaying Tip:** Because relay tokens are automatically pooled and optimally ordered, you no longer need to wait for a partner to click between every single lab or PILGRED action—just avoid putting in more total actions than the rest of the team combined + 1.

---

## 4. Mush & Human Skill, Trait & Morale Reworks

### Reworked Mush Skills

*(**Demoralizer** works the same as eMush's Disheartening Contact, with only its English name changed.)*

| Impact | Mush Skill | eMush | Mush: Evolved |
| :--- | :--- | :--- | :--- |
| 🟠 | **Nightmarish (Bad Luck Curse)** | 0 AP; gives nightmares to a sleeping player, costing sleep bonuses. | **2 AP covert** action on any living human roommate (in bed or not) applying the curse **Bad Luck** for **8–16 cycles** (recursing rerolls it): the victim's action **injury and dirt chances are multiplied by 4**, and Metal Plate / Tremor incidents always deal **maximum** damage. **Curses** are hidden from the holder (even in action odds); Mush see it on roommates as a Mush-only status, never overhead. |
| 🟠 | **Nimble Fingers** | Grants secret camera install/remove actions only. | **0 AP instant toggle** (enter/exit Nimble mode, private status). While active, all public actions **except ship-wide bridge actions** (*Travel*, *Leave Orbit*, *Return to Sol*, *Travel to Eden*) — including movement — become **Secret**: hidden when unwitnessed and unfilmed, and shown as revealed secret lines when a living roommate or working camera sees them. |
| 🟠 | **Doorman** | Once per day (0 AP) on a **random** working door in the room. | Lets the Mush **choose which working door** in the room to break, with **no daily limit** (**0 AP** for the first use each day, **2 AP** for subsequent uses). |
| 🟠 | **Infector** | Has no effect. | The Mush holds **2 Spike charges**: they can spike twice in a row (even in the same cycle), and both charges return **4 cycles** after the first spike. |
| 🟠 | **Hard-boiled** | Takes 1 off each non-critical combat hit (not expeditions), stacking with Plastenite Armor; a 1-damage hit is fully absorbed (0 damage). | Same reduction and stacking, but armor and Hard-boiled together **never reduce a hit below 1 damage**: no punch or weapon hit is fully absorbed. Plastenite Armor alone has the same 1-damage floor, including in expedition fights. |

#### 🔴 Radio Pirate

In eMush, Radio Pirate costs 3 AP, breaks the target's iTrackie, and lets the Mush write in their place until the target speaks again. In **Mush: Evolved**:

- **Cost & limit:** once per day, private — **3 AP** at the Communication Center on any other living player anywhere (Mush included), or **2 AP** on a living roommate. Never rings Myco-alarms.
- **Silent surveillance & spoofing:** nothing breaks and nobody is told. The Mush reads every channel the target reads, **including private channels (new messages only, never history)**, and can **post as the target** anywhere the target can post; spoofed messages reach everyone **except the target**.
- **How it ends:** lasts until the target runs **Factory reset** on their iTrackie (**1 AP**; never says whether a hack existed, while the Mush is notified the hack was lost), the Mush hacks someone else, either player dies, or the Mush uses Body Transfer.

#### 🟠 Mycelium Spirit (Fairy Ring)

In eMush, Mycelium Spirit lets the Mush produce 1 extra spore per day while the holder is alive. In **Mush: Evolved**:

- **Grow Fairy Ring:** once per game, **2 spores** (no AP) grows a **Fairy Ring** in your room, invisible to humans (visible to Mush in the room). Each ring raises the Mush's **daily spore limit by 1**.
- **Draw spore:** once per day, **one Mush** can draw **1 spore** from it for **1 AP** (**2 AP** after Constipaspore serum), **without getting dirty**. It **counts toward the daily spore limit**, and the personal holding cap of 2 still applies.
- **Visibility & duration:** both growing and drawing are **Secret**. Growing triggers Myco-alarms; drawing does not. The ring **never vanishes**, even if its creator dies, is cured, or loses the skill.

#### 🟡 Sneaky Shower (new)

eMush has nothing like it. In **Mush: Evolved**, every Mush standing next to a dormitory can **Sneaky shower** on the door to it: they walk in and shower in **one action**, for the price of the move plus the shower.

- **What others see:** only the move. The origin room and the dormitory get the usual "left" and "entered" lines; the shower stays private, as any shower is.
- **The record:** the action history (Interrogate, Chitchat) shows a plain **shower**, never the move, exactly as if they had moved and then showered.
- **Order:** everything about entering happens first (wheelchair push, disease spread, vomiting on entry), then the shower, so the Mush always comes out clean. The shower still burns them (4 HP, none with Water Resistant).
- **Blocked** whenever the move or the shower would be: a broken or guarded door, a broken shower, being pushed.

### Reworked Human Skills & Actions

*(Only English display names changed for **Designer** [formerly Conceptor] and **Computer Scientist** [formerly IT Expert]; mechanics and point pools match eMush.)*

| Impact | Skill / Action | eMush | Mush: Evolved |
| :--- | :--- | :--- | :--- |
| 🟡 | **Radio Expert** | Helps only with contacting Sol (and NERON projects). | Also: **each** living Radio Expert on the Bridge gives rebel base decodes **+100% progress**, stacking with each other. |
| 🟡 | **Rebel** | Speeds up decoding rebel base messages. | No decoding bonus. Instead: a **Rebel Blaster** (a Blaster only its owner can fire, +1 in expedition fights, counts for Centauri) that lets **whoever carries it** use every iTrackie channel while it works; on expeditions the Rebel **sees the next sector** and can **Divert** (2 AP, once per sector: the next sector becomes a random other unexplored sector). |
| 🟠 | **Technician & Reinforce** | Reinforce works on unbroken targets only, uses metal scraps only (consumed on failure), and grants a binary Reinforced status. | Engineer points and Technician-only Dismantle match eMush. **Reinforce** (**1 AP** or 1 Engineer point, **35%** chance, 50% dirty, 20% injury) works on **working or broken** targets and auto-picks scrap (+10% metal / +5% plastic, cap 50%, **consumed only on success**): gives percentage resistance to single-pick breakdown incidents, and **25%+ shielding blocks Dismantle and Sabotage**. |
| 🟠 | **Politician (Coup)** | Once per game at NERON's Core, Commander only. | **Unlimited uses**, targeting **any ship title** you don't hold (**3 AP**, 50% dirty, secret, at any working NERON Core); one pending coup per cycle (can spend 3 AP again to switch the targeted title); resolves per title at the next cycle change if still alive and active. |
| 🟠 | **Persecutor (Anathema)** | The Outcast loses a fifth of their success chances and their stealth; titles are untouched. | **1 AP**: also drops the Outcast to the **bottom of every title line** while cursed; any title they hold passes on at once (unless nobody else can take it), and the reordered lines are visible to the whole crew. Lifting the curse restores their place but not their titles. |
| 🟠 | **Genius** | Instant Research or Project completion once per game. | **0 AP** private action (once per game) granting the private **Genius** status: completes the next **Research** (skipping assay) or **NERON Project** at once, **or** guarantees the next **equipment repair or hull repair** succeeds (excluding PILGRED). |
| 🟠 | **Determined** | After a failed action, the success chance of the next try rises faster. | **0 AP** private action (once per day) granting the private **Determination** status: the next action with a chance of failure below 99% succeeds at **99%**, success or not it is used up. The faster rise after a failure is gone. |
| 🟡 | **Commander — Issue Mission** | Order dialog with custom text and accept/refuse step. | Simplified: **1 AP** from any room (once per ship per day, Commander title only) to privately grant **+3 AP** to any active living crewmate anywhere. |
| 🟠 | **Cold Blooded** | Gain 3 AP each time a crewmate dies. | Gain **3 AP** (up to max) when a **Mush or a hostile intruder** dies **in your room**, even when the death announcement doesn't reveal the role, so it can tip you off that someone was Mush. Human deaths give nothing. Being **hit in combat** by someone else gives a private, **stacking** buff: each stack makes your next weapon attack or punch **25% more likely** to succeed (compounded), until one succeeds and clears them all. |
| 🟠 | **Optimist** | eMushpedia lists Optimist for Kuan Ti and Roland: daily morale loss reduced by 1. | Replaced with joke actions. **Tell joke** (**2 AP**, once per day, public room log): write a joke for a roommate, who reads it privately, gains **+1–3 morale**, and has disorders calmed for **2–4 cycles**. Listeners can **Retell joke** (**1 AP**, once per joke heard) to any roommate who hasn't heard it, spreading it until day end. |
| 🟡 | **Premonition** | Always costs 1 morale. | Each use gives you a private **Terrible visions** stack, and each stack makes Premonition cost **1 more morale** (1, then 2, then 3...). One stack wears off at each cycle change. The stacks stay with the body in a Body Transfer. |
| 🟡 | **Hauler** | Not in eMush (Derek has 5 skills). | New 6th pickable skill for **Derek** (and available in random skill books): **+1 inventory slot** and **no MP penalty when carrying heavy objects**. |

### Innate Character Traits, Morale & Titles

Both games start characters with 0 skills (3 pickable + 1 book slot) and permanent innate traits that persist through conversion and Body Transfer. Only differences are listed below.

| Impact | Mechanic / Character | eMush | Mush: Evolved |
| :--- | :--- | :--- | :--- |
| 🟠 | **Eleesha — Chronic Vertigo** | Curable disorder (psychiatrist / cure / time limit). | A **permanent, public trait** (no cure, no time limit) that **applies to a Mush Eleesha too**. Same symptom: cannot take off (patrol ship, Pasiphae, Icarus launch) or land on a planet, but can ride the Icarus as a passenger. Takeoff shows disabled with the reason instead of being hidden. |
| 🟠 | **Hopeless (0 Morale) & Death Morale** | Named Suicidal at 0 morale (humans die at cycle change); almost any crew death costs living humans −1 morale (−3 if Chun dies). | Renamed to **Hopeless** at **0 morale** (living humans still at 0 morale when any cycle ends die of depression). Every non-traded crew death (human or Mush) costs every living player **−1 morale** (**−2** if **Chun** dies via *Mankind's Only Hope*), and a **Pregnant crewmate's death** (when not traded) adds an extra **−2 morale**. |
| 🟠 | **Pregnancy (Do the Thing)** | Opposite-gender pairs only (neither already pregnant) roll 8% for the female partner (no extra spore or death morale penalty). | **All characters (human or Mush)** are eligible on Do the Thing: each living non-pregnant partner rolls **8% independently** to gain the permanent public **Pregnant** status. Becoming pregnant from a Mush partner inflicts **+1 extra contamination** (+2 total), and a pregnant crewmate's death (when not traded) costs every living player **−2 morale**. |
| 🟡 | **Title Succession** | Titles pass on death or inactivity and **revert** when a higher-priority holder returns. | Same succession lines on death or inactivity, but titles **do not revert** when an inactive holder returns. |
| 🟡 | **Inactive Players & Beds** | Inactive players remain lying in their bed, occupying it until they return or are moved. | Going inactive (or abdicating a seat) immediately gets the player up from their bed silently, freeing it for others; on cycle change, any inactive player in a bed is forced to get up before AP refill. |

#### 🟠 Terrence — Wheelchair

In eMush, Terrence gets −2 MP on AP-to-MP conversions and can exit any room for 0 MP whenever any roommate is present. In **Mush: Evolved**:

- **Passive free exit (30-second rule):** keeps the −2 MP conversion penalty and free exit (public room log naming the helper, waiving heavy items and Broken Ribs), but requires an **active, non-comatose** roommate to have stood in the room for at least **30 seconds** (preventing infinite pursuit evasion).
- **Accommodate (pushing):** any roommate can offer to push Terrence for **0 AP** without waiting 30 seconds (offers expire after **5 minutes**; accepting or stopping is **0 AP**).
  - While pushed, Terrence moves with and is steered by his pusher for **0 MP**.
  - Any public action on equipment or another person ends the push.

---

## 5. Health, Diseases, Surgery & Botany

### Injuries & Surgery

| Impact | Mechanic | eMush | Mush: Evolved |
| :--- | :--- | :--- | :--- |
| 🟠 | **Surgery & Sepsis** | **Medic-only**, requires the patient to be **lying down**; failure inflicts permanent **Sepsis** (−4 HP/cycle until cured with 2 heal actions). | Anyone at a working Surgery Pod (or a Medic with a Medikit) can operate on **any injured patient** (no lying-down requirement; **2 AP on others / 4 AP on self** or 1 Nurse care point). **Failure inflicts Sepsis (1–3 cycles):** **−6 HP immediately**, then **−4 HP and −1 morale per cycle**. |
| 🟠 | **Damaged / Destroyed Ears** | Uppercases your sent messages and replaces others' messages with `"..."` while active. | **Total deafness to other players' messages** across all channels while injured: missed messages are **permanently omitted** from your view (even after surgery) and trigger **no unread badges, chips, or notifications**. Your own messages are not uppercased. |
| 🟡 | **Burnt Hand** | +1 AP on actions (exempting Move, Consume, Surgery, and Admin/immune actions). | **+1 AP surcharge applies only to actions that already cost more than 0 AP** (free actions, skill-point actions, and moves are unaffected). |
| 🟡 | **Third-Degree Burn (50%)** | +1 AP on actions; +10% chance to fall ill at cycle change. | +1 AP only on actions that already cost AP (moves unaffected); a **3% chance** at each cycle change to catch one of the incident diseases. |
| 🟡 | **Third-Degree Burn (90%)** | −4 max HP; +10% chance to fall ill; die of sepsis if you act, at cycle change, or if you get dirty. | −4 max HP, +1 AP on actions that cost AP, 3% incident-disease chance per cycle; **only getting dirty** kills by sepsis. |

### How Diseases Work

*(**Viscous Oozing** is eMush's Rejuvenation with only its English name changed (owner, 2026-12-09); French and Spanish use eMush's Verdoiement and Verdidermis, and the code key stays `rejuvenation_disease`.)*

> [!NOTE]
> 🟠 Diseases are private statuses that **run out on their own**. Each one lasts a set number of cycles, rolled when you catch it (for example Cold, Flu, Pink Eye and Migraine 8–12; Smallpox, Rubella and Tapeworm 12–20 or 20–32; Quincke's Oedema 1–3). Injuries are separate: they last until surgery. Disorders are separate too: they last forever (see below).

**Catching a disease:**

- **Disease incident:** spends incident points at a cycle change. One person aboard (Mush included) catches a random disease they don't have from the incident pool: Cold, Skin Inflammation, Migraine, Sinus Storm, Flu, Cat Allergy or Vitamin Deficiency. They get a private notice.
- **Room spread:** Cold, Flu, Rubella, Gastroenteritis and Skin Inflammation are contagious:
  - At each cycle change, each one rolls once against every other living player in the carrier's room.
  - When someone walks into a room, each contagious disease on either side rolls once to reach the other.
  - Flu and Syphilis also spread through Do the Thing and Spend Time Together.
- **Food:** alien fruits carry 0–3 diseases, each at 30–80% odds, arriving **2–16 cycles** after the meal. Spoiled food gives Food Poisoning: 50% when hazardous, 90% when decomposing.
- **Expeditions:**
  - The Disease event (Forest, Swamp, Insects) gives one member a random disease. The report doesn't say who caught it.
  - After a lost fight, each member has a **5%** chance to catch one.
- **Other sources:**
  - **Viscous Oozing** and a **Third-Degree Burn** give a **3%** chance per cycle to catch an incident disease.
  - A failed surgery gives **Sepsis**.
  - The Mush skill **Bacteriophilia** (1 AP, covert, no limit) gives a roommate a random disease: Space Rabies, Fungal Infection, Cold or Extreme Tinnitus.

**Resisting and immunity:**

- A human **Hygienist** resists each new disease **50%** of the time, silently.
- When a disease **runs out naturally**, you can't catch that same disease again for **2 cycles**. You aren't told. A cure gives no such immunity.

**Treating and curing:**

- **Drugs:** the 12 drug types get random effects per ship. Each treats **1–4 diseases**, and every disease is treated by at least one drug. Taking a drug that treats a disease you have marks it **treated**: it then loses **2 cycles of duration per cycle** instead of 1, so it ends about twice as fast.
  - Only living Biologists, Medics, Nurses and Mush see what each drug does. Everyone else learns by trying.
  - The Medlab starts with 12 drugs: 8 types once each plus 4 repeats, so 4 types are missing.
- **Treat Disease fruit buff:** every disease you have loses 1 extra cycle of duration per cycle for **4 cycles**.
- **Ultraheal (Jar of Alien Oil):** 0 AP, on yourself. It removes every disease and injury at once (not disorders), restores full HP, and always makes you dirty.
- **Heal (2 AP on others / 3 AP on yourself)** restores HP only. It does not touch diseases.

**Mush:** Mush catch, carry and spread every disease with the same odds as humans. They show the same vomiting and sneezing logs, but suffer **no stat penalties** (see [Section 2](#2-mush-identity-deduction--anti-testing)).

### New Disorders

Disorders last forever, do nothing to a Mush, and are paused for 2–8 cycles by a Shrink's Comfort (as Depression).

| Impact | Disorder | Effect in Mush: Evolved (none of these exist in eMush) |
| :--- | :--- | :--- |
| 🟡 | **Addiction** | −2 max morale; every action's success chance ×0.75 and injury/dirt chances ×1.5; every morale loss is 1 bigger. Consuming any drug calms it for 3 cycles (a drug while already calmed does nothing). |
| 🟡 | **Aquaphobia** | A shower costs **2 more AP** and **3 morale**, and only **one shower a day** is allowed (any shower that day counts). |
| 🟡 | **Kleptophobia** | Dropping an item costs **2 AP** (3 in a crowded room with Agoraphobia); losing a carried item to an expedition's lost-item event costs **4 morale**. |
| 🟡 | **Pyromania** | −2 max morale; extinguishing succeeds ×0.5. Each cycle change, a 10% chance to become **compelled** for 4 cycles, gaining a secret **Ignite** for 2 AP. Igniting ends it; not igniting costs **6 morale**. A hidden 2-cycle grace with no roll follows either way. |

### Botany, Starting Items & Hyperfreeze

#### 🟠 Value-Budgeted Alien Fruits

Replaces eMush's independent per-trait rolls with a balanced per-species budget:

- **Budget & grow time:** each of the 12 alien species is rolled within a **3–6 point value budget**, growing in **4 cycles per point (12–24 cycles — always faster than bananas' 36 cycles)**.
- **Effects:** base **+1 AP and +1 satiety** for humans, plus budgeted extra AP (+1/+2), morale (+1/+2/+3/−2), and HP (+1/+2).
- **Timed buffs & diseases:** **0–3 timed buffs** (**Treat Disease**, **Energize**, **Resistance**, **Perception**) and **0–3 delayed diseases** (30–80% odds, arriving **2–16 cycles** after eating).

#### 🟠 Graft Hybrids

Instead of swapping a plant for the fruit's species as in eMush, **Graft** creates a **hybrid** of the two alien species:

- **Cost & risk:** **2 AP** (or 1 Garden point), Botanist-only, **30% dirty chance**. On failure, both the fruit and the plant are destroyed (the empty pot remains).
- **Hybrid stats:** one fixed hybrid per unordered pair of the 12 alien species per ship (66 possible), drawn at launch from both parents (AP, morale, and HP each taken from one parent at random; each parent buff and disease kept at 50%, up to 3 each) and fitted to a **4–9 point value budget**.
- **Grow time & Green Thumb:** 4 cycles per point, capped at **32 cycles**. **Green Thumb** grafts start at **25%** of their grow time.
- **Green Thumb reworked:** it gives no hydropots (the ship starts with 2 more in the storages instead). Plants in the same room as a Green Thumb produce oxygen outside the Hydroponic Garden, and a sick plant there has a **10%** chance per Green Thumb to recover at each cycle change.
- **Limits & secrecy:** a pair that cannot fit the budget has no graft; bananas and hybrids cannot be grafted. A hybrid's effects stay unknown to everyone until first grafted (then visible to fruit-lore holders only).

| Impact | Mechanic | Difference in Mush: Evolved |
| :--- | :--- | :--- |
| 🟡 | **Garden-Only Oxygen & Plant Care** | Producing plants add **+1 oxygen** only in the **Hydroponic Garden** (floor or carried there; plants elsewhere still bear fruit and show a **No oxygen** status). **Treat** costs **1 AP** (down from 2 AP in eMush), and **Garden points** pay for Water, Treat, Sow, and Graft on a plant anywhere. |
| 🟡 | **Plant Disease Cooldown** | Same incident as eMush, but it can strike **at most once every 8 cycles**. |
| 🟡 | **Hydroponics Terminal** | New equipment in the **Hydroponic Garden** (not in eMush): starts **broken** at launch; while working, protects plants in the Garden from fire; can break, be sabotaged, and be repaired (12%). |
| 🟡 | **Spacesuits Starting Location** | The **6 spacesuits** start in the **Icarus Bay** (instead of the ship-wide random pool). |
| 🟡 | **Cooking Corpses** | A **Chef's Cook** can turn a corpse into **Organic Waste** (+6 AP, +16 satiety, −4 morale; doesn't spoil). |
| 🟡 | **Hyperfreeze** | **1 AP**: targets **cooked rations and alien steaks only** (never fruits) and **preserves their current spoilage stage** when turning them into non-perishable uncooked rations (eMush freezes fruits with a Frozen status and resets ration spoilage). |

---

## 6. Space, Projects, Drones & Merchants

### Space Combat, Expeditions, Drones & Merchants

| Impact | Mechanic | eMush | Mush: Evolved |
| :--- | :--- | :--- | :--- |
| 🟡 | **Hunters During Pre-Selection** | Spawns 4 opening Hunters immediately when the ship is created; random waves can roll during pre-selection outside early safe cycles. | Spawns the same 4 opening Hunters at ship creation and random waves can roll from the first cycle change (no safe cycles), but **Hunters hold their fire until the Mush are chosen**. The crew can still shoot them from turrets and patrol ships. |
| 🟠 | **Plasma Shield & Damage Split** | Inactive until the Plasma Shield project completes; when active, absorbs 100% of hunter damage up to current shield (0% of asteroids). | Starts **broken at 0/100** with its BIOS switch **off**, and can be repaired and switched on before the Plasma Shield project completes (+5/cycle when repaired and on). When active, it **splits every hit** (including asteroids), absorbing **33% base** or **67% with the Plasma Shield project** (rounded to the nearest integer). |
| 🟡 | **Following Hunters on Jump** | Following plain Hunters unpool on arrival (spending pool points, or spawning at least 1 from half the pool if 0 were present). | Following hunters (half of plain Hunters and Aracks rounded up, plus all Trax) resolve at departure without spending pool points; jumping with **0 hunters present brings 0 hunters**. |
| 🟡 | **Activity Overload (Hunter & Incident Points)** | Multiplied by every boarded player (dead included) ÷ max players while day's AP spent ≤ 7 × max players, else AP spent ÷ threshold; real AP only. | Same formula and threshold (7 × the ship's 16 seats), but the low-activity share counts **only living players**, and actions paid with a **skill point count the AP they would have cost**. |
| 🟡 | **Support Drones** | Failure counters (repair, extinguish) only ever grow; repairs any broken door, equipment, or item in the room, hidden ones included. | **Failure counters reset** on a successful repair or extinguish; drones **skip hidden items and items in an inventory**. |
| 🟡 | **Link with Sol During Pre-Selection** | The link with Sol can be established at any time, including before the Mush are chosen. | Attempts during pre-selection **always fail** (shown as 0%), but each one still raises the signal quality as usual. The link can only be established once the Mush are chosen. |
| 🟡 | **Xyloph Printing** | Xyloph items/documents queue in the Tabulatrix printer. | Xyloph items/documents spawn **directly on the Bridge floor** (no Tabulatrix). |

#### 🟡 Leaving a Ship in Pre-Selection

In eMush, once you join a ship in pre-selection you cannot abdicate your seat. In **Mush: Evolved**:

- **Abdicate:** a living player can **leave the ship** during pre-selection.
- **Unclaimed body:** their body stays aboard **unclaimed** and **inactive** where it stood, gets up from any bed silently, cancels its active action and queue, and drops carried items into the room (keeping personal/owned items like the iTrackie and an owned blaster).
- **Replacement & selection:** a later joiner picking that character takes over the body where it was left. Unclaimed bodies do not count toward ship seats or Mush selection, and remain aboard as inactive humans if still unclaimed when the Mush are chosen.

#### 🟡 Expeditions — Boarding & Instant Landing

In eMush, launching picks up to 4 random living players in Icarus Bay, and Landing resolves on the first exploration step. In **Mush: Evolved**:

- **Explicit boarding:** players **Board** (**0 AP**, checks spacesuit on airless planets) and **Leave** (**0 AP**) the docked Icarus before launch.
  - Boarded players **stay in the Icarus Bay** until takeoff (still reachable there); a public aggressive action on a boarded player knocks them off the Icarus.
- **Takeoff & timing:** the launcher pays **4 AP** (alone) to take off with everyone aboard (patrol ship landing is **2 AP**). The **Landing event resolves immediately at takeoff**, followed by **1 sector every 10 real minutes**.
- **Return:** the returning crew **stays aboard** while unexplored sectors remain, so they go on the next expedition unless they **Leave**.

#### 🟡 Merchant Ships (Transport)

In eMush, human officers trade 48h-AFK anywhere or 24h-AFK in Storage (Mush officers can trade active crew in Storage), trading is blocked during hunter attacks, Techno Rewrite deactivates random projects, and NERON announces fleeing attacked merchants. In **Mush: Evolved**:

- **Deal cost:** closing a deal costs **2 AP** (private; **1 AP** with Spatial Wave Radar).
- **Crew trades:** any Comms Officer can trade **any 24h+ Inactive crewmate from anywhere** (never active crew), and trading is **allowed during hunter attacks**.
- **Techno Rewrite:** the officer **chooses** which finished ongoing-effect projects to trade away (**lost for good**).
- **Attacking merchants:** shooting a merchant requires confirmation, closes its conversation, and causes it to flee at the next cycle change (or drop wreckage at 0 HP) with **no public NERON announcement**.

### Reworked and Rebalanced NERON Projects & Research

*(**Floor Heating**, **Noise Reducer**, **Heuristic Targeting**, and **Quantum Sensors** match eMush.)*

| Impact | Project / Research | eMush | Mush: Evolved |
| :--- | :--- | :--- | :--- |
| 🟡 | **Pneumatic Tubes** *(was Pneumatic Dispenser)* | Automatically moves garden-grown fruits to the Refectory at day change. | Spawns **1 output tube and 2 input tubes** on the Nexus floor. Installing an input tube in a room lets anyone transfer items (**0 AP**) to a random room with an installed output tube. |
| 🟡 | **Icarus Magnetic Return** | Returns only the empty Icarus when all explorers die/get lost/are stranded; planet loot is destroyed. | Jumping or leaving orbit while an expedition (Icarus or patrol ship on a planet) is away **immediately recalls the living crew and loot safely** to its bay. |
| 🟡 | **Spatial Wave Radar** | Upgrades antenna for −1 AP on all comms actions and double Sol contact odds while unbroken. | **Unconditional passive** once built: **−1 AP** on contacting Sol and closing merchant deals, and rebel decodes take **the higher of two 1–40 rolls** instead of their average. |
| 🟡 | **Jukebox** | Gives a jukebox kit to build; plays one character's song per cycle (dead included); +2 morale if in room at cycle change. | **No kit**: spawns directly in the **Refectory** (eMush: Alpha Bay 2) and plays songs from **living** players only. Cycle-change bonus is replaced by **Listen** (**0 AP**, once per day, only while your own song plays, **+3 morale**, public log naming you and the song). Check playlist (next 3 songs, private) is kept. |
| 🟡 | **Thalasso** | Unbreakable showers; grants **at most one** of the three 25% bonuses per shower. | Showering as a human rolls **three independent 25% checks** for **+1 HP**, **+1 morale**, and **+2 MP**. |
| 🟡 | **Scrap Heap** | Spawns 5 random items from a 14-item weighted pool across storages. | Spawns **7 specific items** distributed across the 5 storages: *thick tube, plastic scraps, 1 random skill book, 1 random gun blueprint (Rocket Launcher, Lizaro Jungle, or Old Faithful), rope, bandage, and 1 random misc item (knife, soap, hydropot, or gloves)*. |
| 🟡 | **Dismantling** | Spawns **5** metal scraps in the Engine Room. | Spawns **8** metal scraps on the Engine Room floor. |
| 🟡 | **Meridon Scrambler** | 20% chance for plain **Hunters** to target any other hunter (including asteroids/transports). | Applies to **all shooting hunter types** and only targets a **random other shooting hunter** (never asteroids or merchants). |

#### 🟡 Nerox Machine

New NERON project (not in eMush; efficiency 6, Engineer + Designer), inspired by [Mush: Respored](https://mushrespored.miraheze.org/wiki/NERON_Projects):

- **Location & status:** reveals the **Nerox machine** in **Rear Alpha Storage** (breakable and sabotageable).
- **Print blueprint:** on **even days**, anyone (including Mush) can spend **0 AP** once per day ship-wide to print a random blueprint from the start-of-ship weighted table (public room log naming the blueprint).
- **Cooldown display:** shown disabled on odd days and after the day's print is used.

#### 🟡 NERON's Foodstuff Destruction

In eMush, the BIOS Foodstuff destruction setting starts on **Unstable** (NERON destroys unstable, hazardous and decomposing food at each day change), and food destroyed while carried gets a private line. In **Mush: Evolved**:

- **Default:** the setting starts on **Never**; the NERON Admin can raise it at the BIOS terminal.
- **Public line:** every destroyed item gets a **public line in its room**, carried or hidden ones included, naming only the item.

#### 🟡 Switching Projects Off at the BIOS

In eMush, only a few projects (such as Magnetic Net) have a BIOS switch. In **Mush: Evolved**:

- **Broad control:** the NERON Admin can switch off **almost every finished ongoing project** in the BIOS terminal's Projects tab (**0 AP**, private, no daily limit; all start on). Switching one off suspends its effect while keeping it finished.
- **Not switchable:** one-time projects (those that hand out items or equipment), Noise Reducer, Auxiliary Terminal, Icarus Larger Bay, and Plasma Shield (which keeps its own switch).

---

## 7. Communication, UI & Single-Player Mode

| Impact | Feature | eMush | Mush: Evolved |
| :--- | :--- | :--- | :--- |
| 🔵 | **Single-Player Mode** | None. | **9-seat solo mode** where you are always the sole Mush against 8 AI bots (scripted or LLM-backed with your own API key), with manual cycle advancement and instant expeditions. |
| 🔵 | **Room Positions & Focused** | Abstract room presence only (accessing a terminal grants Focused). | Adds **tile walking** and **sitting on chairs** (visible to roommates). Opening a terminal physically seats/stands you at it while Focused. |
| 🔵 | **Rich Chat, Checklists & Channels** | Plain chat with 200-message truncation. | Supports Markdown formatting, **author-editable task checklists** (tickable on any page without rewriting message text), Discord-style threads under global chat, and 9 crew-wide feature channels (*Botany, Research, Inventory, Space Battle, Comms, PILGRED, NERON, Astrophysics, Expeditions*). History uses **50-message pages** with **no 200-message truncation**. |
| 🔵 | **Planet & Expedition Report Sharing** | Manual copy-paste into chat. | At the Astro terminal, share a planet into the Astrophysics feature, where each planet has its own thread (also opened automatically when the ship orbits a planet nobody shared), with editable text plus **structured sector-slot icons** (true planet name and sector count are fixed; sector tags can be edited or faked). Shares automatically mark as *"no longer applicable"* when the ship jumps or leaves orbit (except the destination planet). Every finished expedition's report is published automatically, unchangeable, under its planet in the Astrophysics feature, for the whole crew to read and discuss in the planet's thread. |
| 🔵 | **Expedition Plan** | U-turn, Traitor and Rebel actions must be used by hand while the expedition is under way. | Holders of **U-turn**, **Traitor** or **Rebel** can tick, per skill, any sector types in advance; whenever one of them is the next sector, that skill's action is used for them automatically if they have the AP. Private, free to set, kept until changed. |
| 🔵 | **Unified Signals Tab (Comms Officer Only)** | Separate interfaces; visible at terminal. | Rebel base calls and merchant ships are combined into one **Signals** conversation UI at the Comms Center (Active/Inactive lists, live garbled-to-clear rebel transcriptions, 3-second cosmetic reply delay). **Only players with Comms Officer access** (holder, hacker, or cheat) can view the Signals tab; bystanders cannot see rebel decode progress or merchant deals. |
| 🔵 | **Graveyard Channel** | No dedicated dead chat. | Dead players can read global and feature chat (and dead Mush read the Mush channel) and talk with other dead players in a dedicated **Graveyard** channel. |
