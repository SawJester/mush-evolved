# Changes in Mush: Evolved compared to eMush

This document summarizes the implemented gameplay, mechanical, and UI differences between Mush: Evolved and eMush, as a quick reference for eMush veterans. It runs from the most meta-defining changes to quality-of-life ones. Mechanics that work the same in both games are left out, or noted only briefly for context.

| Impact | Meaning |
| :--- | :--- |
| 🔴 | Meta-defining change |
| 🟠 | Rework of a skill or mechanic |
| 🟡 | Moderate change: numbers, smaller skill changes |
| 🔵 | Interface and chat |

**Jump to:**
[Most Significant Changes](#most-significant-changes-summarized) ·
[1. Win Conditions & Endgame](#1-win-conditions--endgame) ·
[2. Mush Identity, Deduction & Anti-Testing](#2-mush-identity-deduction--anti-testing) ·
[3. Real-Time Action Loop & Research Sabotage](#3-real-time-action-loop--research-sabotage) ·
[4. Skill, Trait & Morale Reworks](#4-mush--human-skill-trait--morale-reworks) ·
[5. Health, Diseases, Surgery & Botany](#5-health-diseases-surgery--botany) ([Diseases](#how-diseases-work)) ·
[6. Space, Projects, Drones & Merchants](#6-space-projects-drones--merchants) ·
[7. Communication & UI](#7-communication--ui)

---

## Most significant changes summarized

> [!CAUTION]
>
> 1. **Eden is always a human win**, even if Mush are alive aboard. Passive Mush lose by default, and crews have a real reason to push Eden instead of stalling.
> 2. **No solo Commander launches.** Returning to Sol or jumping to Eden requires all three title holders' Launch Keys inserted at the Command terminal. The launch resolves at the next cycle change.
> 3. **No mechanical humanity tests.** Mush track real morale instead of being locked at 14. They also catch, carry, and spread diseases, and with the Mush skill Bacteriophilia they show the symptoms too (see [How Diseases Work](#how-diseases-work)). Morale math and vomiting no longer prove anyone human.
> 4. **Research can spoil and be sabotaged.** Lab progress sits in pending samples tested by assays at 25/50/75/100%, and Mush can privately contaminate samples. On the bright side, relaying is pooled automatically.
> 5. **Actions take 2 seconds.** Movement and almost all actions have a real-time cast bar, and you can queue up to 3. Public actions show a progress bar overhead.
> 6. **Hidden tells are gone.** Body Transfer keeps the victim's human skills, so no skill reset gives it away. THE List can name converted Mush or Chun, so it no longer guarantees a starting Mush. Retro-Fungal Serum puts any target, human or Mush, into a 2-cycle blind coma, so the coma doesn't show who was Mush.

---

## 1. Win Conditions & Endgame

### 🔴 Eden Is Always a Human Win

In eMush, reaching Eden with any Mush or infected cat aboard is a Mush victory. In Mush: Evolved, **Travel to Eden is always a human win**, even with Mush alive.

This breaks eMush's stalemate loop. The crew no longer has to pause endgame progress until every Mush is dead, and passive Mush can no longer win simply by waiting.

### 🔴 Three-Key Launch Lock

In eMush, the Commander alone can send the ship to Sol or Eden, so a Mush Commander or a Transfer into the Commander can end the game instantly. In Mush: Evolved, Return to Sol and Travel to Eden require **all three Launch Keys** inserted at a working Command terminal:

- **Keys:** the Commander, NERON Admin and Comms Officer each have a launch key. Its holder inserts or removes it for 0 AP, with a public room log.
- **Title changes:** a title changing hands switches its key off. Only people on the Bridge can see which keys are inserted.
- **Launch:** the game does not end immediately. Everyone off-ship dies, travel locks, and a faster-than-light star field shows until the next cycle change. The game ends then, with no cycle-change processing.

---

## 2. Mush Identity, Deduction & Anti-Testing

🔴 In eMush, some mechanics clear humans by accident. Mush: Evolved closes them, so deduction comes from clues and detective work rather than mechanical proofs.

### 🔴 Real Mush Morale

In eMush, Mush morale is locked at 14 and unaffected by food, traits, or penalties, so asking "what's your morale?" works as a test. In Mush: Evolved, **Mush track real morale**, and it naturally mirrors a human's:

- **On conversion:** Mush keep their current morale.
- **Events:** daily morale loss, incidents, speeches, Comfort, and Demoralizer all affect them. A crew death costs 1 morale, or 2 for Chun, plus 2 more if the victim was Pregnant, once the death is known.
- **Traits:** innate character traits apply, such as Raluca's Antisocial and Finola's Germaphobe.
- **Consumables:** food, alien fruits, and drugs change their morale and add satiety. Mush still gain no AP, HP, MP or buffs from them.
- **At 0 morale:** Mush receive the private Hopeless status just like humans, but never die from it.

### 🔴 Retro-Fungal Serum Coma

In eMush, vaccinating a Mush cures them and strips their human skills immediately, with no coma for anyone. In Mush: Evolved:

- **Cost:** 1 AP on a living roommate, which consumes the serum. A public room log says a serum was used. The result is private to the vaccinator and the cured target.
- **Coma:** any target, human or Mush, cured or not, falls into a **2-cycle coma with total blindness**. Room and ship-wide views are hidden until it ends.
- **While comatose:** all actions are blocked. Active stances, queued actions, wheelchair pushes, and Icarus boarding are cleared, and inactivity is reset. Inventory and bed AP gain are kept.
- **Missed logs and chat:** everything written during the coma, including system messages, is permanently omitted from the patient's view.

### 🔴 THE List (Tabulator)

In eMush, THE List is Bridge equipment that prints `non-starting-Mush count − 1` names every 12h and guarantees a living starting Mush only. In Mush: Evolved:

- **Fixed equipment:** it sits in Front Storage and cannot be taken, dropped, hidden, dismantled, or sent by tube. It can break at cycle change or be sabotaged, and repairs at 12%.
- **Cost and limit:** 0 AP with a Tracker, once per game (never again once torn).
- **Name count:** it prints 8 names, minus 1 per whole day since Mush selection, with a minimum of 1.
- **Guarantee:** it always includes a living starting Mush if there is one, else **a living converted Mush, else Chun**. The other names are living crew other than Chun. If no Mush remain it still prints, stating none are left aboard.

### 🔴 Pheromodem

In eMush, completing the Pheromodem research lets any human carrying a Tracker read the Mush channel. In Mush: Evolved, humans never gain access to it:

- **Lab item:** completing the research spawns a Pheromodem item in the Laboratory.
- **Daily query:** once per day ship-wide, anyone holding it or in its room can spend 4 AP to make NERON announce to the whole ship **whether any Mush is still alive**, never how many or who. The answer is always true, and covers that moment only: a human can still be converted after a "no".
- **Public use:** using it leaves a public room log. The announcement doesn't say who used it.
- **Item rules:** it can be carried, hidden, broken, and repaired, but not dismantled. It counts as a critical item on takeoff.

### 🟠 Unannounced Deaths Stay Secret

In both games, NERON doesn't announce a death if death announcements are off in the BIOS or the room is defaced. In eMush, the death still shows at once: the crew loses morale, the dead player leaves their private channels, and their titles pass on. In Mush: Evolved, **living humans see the dead player as alive until the death is known**:

- **What waits:** the crew's morale loss, leaving private channels, passing on titles and Launch Keys, and the end of bonds and statuses tied to the dead player.
- **Who knows anyway:** the Mush and the dead always see who is really dead. Anyone in the room still sees the death's log line and the body.
- **Reporting a body:** any living player, Mush included, can report a body in their room or inventory for 0 AP. The room sees who reported it, and NERON announces the death to everyone, even from a defaced room.
- **Turning announcements back on:** NERON announces every death the crew doesn't know about yet, in the order they happened.

### Other Mush Changes

| Impact | Mechanic | eMush | Mush: Evolved |
| :--- | :--- | :--- | :--- |
| 🔴 | **Mush as Disease Carriers** | Mush are immune to diseases and silently cure existing ones at cycle change. | Mush **catch, carry, and spread diseases** with the same odds and delays as humans. They suffer no stat penalties and normally show no symptoms. **Only a Mush with the Bacteriophilia skill shows symptoms**, such as vomiting and sneezing, and so fully passes for a sick human (see [How Diseases Work](#how-diseases-work)). |
| 🔴 | **Body Transfer** | Deletes the victim's human skills, leaving a visible reset trace. Can target inactive players. | Costs 0 AP and **preserves the victim's human skills**, with no reset trace. Cannot target inactive players. In both games, private logs and private channels stay with the body. |
| 🟠 | **Chun's Immunity** | Spores never stay on Chun. The Spore Sucker is unusable for her. | Chun still never turns Mush, but **she carries the spores she receives**, with no limit. Each Do the Thing or Spend Time Together with another human passes one of them on, whoever starts it. She never receives spores that way. The Spore Sucker works on her, and Body Transfer can't target her. |
| 🟠 | **Finola's Lost Analysis** | Always marks Chun negative. | **Chun is rolled like any other non-Mush character.** At Mush selection, the analysis marks some non-Mush characters negative: 2.5 per starting Mush, rounded down in total. |
| 🟡 | **Clean Extraction** | Extracting a spore always makes the Mush dirty. | The starting Mush share up to 2 **Clean extraction** stacks, by the number of humans per Mush when the Mush are chosen: none under 5.5, 1 from 5.5, 2 from 7 (a full ship of 16 with 2 Mush: 1 each). Each extraction uses a stack automatically and then doesn't make the Mush dirty. Only the holder sees them. Mush converted later get none. |
| 🟡 | **Dirt at Mush Selection** | Players who got dirty during pre-selection stay dirty when the Mush are chosen. | **Everyone is cleaned** when the Mush are chosen, so no Mush starts with dirt that hides a spore extraction. |

### Room Log Changes

Both games use the same four visibility tiers (Public, Secret, Covert, Private) and the same 8-cycle room log window, or 16 with Tracker. In both, players need Tracker to see movement direction, and cameras never reveal camera sabotage or green jellying.

| Impact | Mechanic | eMush | Mush: Evolved |
| :--- | :--- | :--- | :--- |
| 🟡 | **NPC Movement Direction** | Hidden without Tracker. | Drones, Schrödinger, and hostile NPCs **always show their movement direction** in room logs. |
| 🟡 | **Your Private Lines** | Shown in the room they happened in, with the same window as the rest of the room's history. | Kept for **16 cycles for everyone**, Tracker or not. The Room tab has two chips: Room shows the room's lines, and Personal shows all your private lines from any room, each with its room's name. You can turn on both. |
| 🟡 | **Private Do the Thing / Spend Time Together Logs** | Public room logs naming both partners. | **Only the two partners see them.** Do the Thing keeps eMush's line. Spend Time Together shows each partner "You spent time with X". |

---

## 3. Real-Time Action Loop & Research Sabotage

### 🔴 Action Resolution & Queue

In eMush, actions resolve instantly on click. In Mush: Evolved:

- **Cast bar:** almost all actions, including movement and taking items, **take 2 seconds of real time** and resolve at the end of a cast bar. Terminal actions and dropping items are instant.
- **Queue:** you can queue up to 3 actions. If a modifier changes a queued action's AP cost before it resolves, it is cancelled at no cost.
- **Visibility:** roommates see a generic overhead progress bar for actions that leave a visible room log.

### 🔴 Research Samples & Assays

In eMush, lab research adds progress immediately, with no sample spoilage or sabotage. In Mush: Evolved, **progress must pass an assay** before it counts:

- **Pending samples:** each Research action costs 2 AP, with a 15% dirty chance and a private log. It adds a pending sample worth 6–9% to the research's pool, plus 4% per Biologist or Medic skill.
- **Assays:** whenever verified and pending progress together reach 25, 50, 75 or 100%, an assay tests all pending samples.
  - Each uncontaminated sample has a 12% chance to spoil naturally. Spoiled samples are discarded and passing samples become verified. Verified progress never drops.
  - The relay penalty counts only samples tested in the same assay. Once an assay ends, its samples' worth is fixed, and the next assay's samples start a fresh run.
  - A public lab log reports what the batch added and how many samples spoiled, naming nobody. The lab's batch popover lists who contributed and whose samples spoiled, without stating why.
- **Own Spoil (Mush):** any Mush can submit a pre-contaminated sample. Its cost, requirements and dirty chance match normal Research, and it looks identical until the next assay, where it always spoils. The Mush's private action history records it.
- **Contaminate (Saboteur):** for 1 AP, privately contaminate one pending sample made by someone else, which then spoils at the next assay.
  - It picks an uncontaminated sample from a contributor with the fewest pending samples on that research.
  - It is offered whenever someone else has a pending sample, and does nothing if all of them are already contaminated.

### 🟠 PILGRED Repair Stages

In eMush, PILGRED can be repaired without a pause, and only its completion is announced. In Mush: Evolved, repairs go in **stages** that end at 50, 75, 90, 99 and 100%:

- **Hold:** when progress reaches a stage's percent, it stays there until the next cycle.
- **Banking:** repairs can continue during the hold. What they add is kept and applied at the next cycle, up to the following stage. Going from 50% to 100% therefore takes at least four cycle changes, however much is repaired at once.
- **Announcement:** NERON tells the whole crew each time a stage is reached. If banked repairs already cover later stages, NERON also says how many cycles until each is reached. Neither names anybody.
- **Fresh run:** the relay penalty starts over each time a hold ends. Repairs can't spoil or be sabotaged.

### 🟠 NERON Project Relaying

In eMush, a strict turn-order penalty takes 2% off each consecutive action by the same player. In Mush: Evolved, projects are worked on in **sessions**, and contributions **pool among people in the Nexus at the same time**:

- **Starting a session:** someone in the Nexus picks one of the offered projects, for free. Until the session ends, it is the only project anyone can work on.
- **Ending:** it lasts while someone who started it or contributed to it there is still there, or until the project is finished.
- **Late partners:** a partner who joins later wins back progress lost to the penalty.
- **Working alone:** leaving and returning does not clear your penalty.
- **Auxiliary terminals:** they can contribute to an open session, but not start one.

### Other Research & Tracking Changes

| Impact | System | eMush | Mush: Evolved |
| :--- | :--- | :--- | :--- |
| 🟠 | **Research & PILGRED Relaying** | Strict turn-order relay penalty: −2% per consecutive action by the same player. | Contributions are **arranged automatically** for the lowest possible repeat penalty. There is no need to wait for a partner between actions. You are only penalized for doing much more than everyone else combined: if the others made 3 contributions, you can make 4 before any penalty. |
| 🟠 | **ACTOPI (BIOS Toggle & Research)** | Off at game start. Seeing who is in each room requires the ACTOPI Protocol NERON project or carrying an iTrackie 2. | Also off at game start, but ACTOPI Protocol is now an **early-game lab research** with no requirements. Completing it turns ACTOPI on and lets the NERON Admin switch it off and on in the BIOS. |
| 🟠 | **Public iTrackies** | Only its owner sees an iTrackie, and picking it up or dropping it is private. It only works while carried. | Everyone in the room sees a dropped iTrackie, named after its owner ("Chun's iTrackie"), and **anyone can take it**, with public log lines. It only works for its owner and also **works from the floor** of the room they are in. Carrying someone else's gives you no channels and no tracking. When someone dies, the iTrackies they carried drop to the floor. |
| 🟠 | **Minimap follows the iTrackie** | The minimap shows where each living crew member really is. | Outside your own room, the minimap shows where each person's **iTrackie** is, even if they dropped it and walked away or someone else carries it. A marker gets a red X badge if you can see it is wrong: they are in your room but their iTrackie isn't, or the reverse. With ACTOPI off, an iTrackie left elsewhere by someone in your room keeps its normal marker. |

---

## 4. Mush & Human Skill, Trait & Morale Reworks

### Reworked Mush Skills

Demoralizer works the same as eMush's Disheartening Contact, with only its English name changed.

#### 🔴 Radio Piracy

In eMush, Radio Piracy costs 3 AP, breaks the target's iTrackie, and lets the Mush write in their place until the target speaks again. In Mush: Evolved, **nothing breaks and nobody is told**:

- **Cost and limit:** once per day, private. It costs 3 AP at the Communication Center on any other living player anywhere, Mush included, or 2 AP on a living roommate or on an iTrackie on the floor or in the Mush's own inventory. It never rings Myco-alarms.
- **On the iTrackie:** the hack sits on one iTrackie and always acts as its owner. It makes no difference whether they carry it, it was stolen or dropped, or the Mush holds it. It still works while the owner is in a coma. Once their death is known, it works in global chat and threads only.
- **Reading:** the Mush reads every channel the iTrackie's owner reads. For private channels, that means new messages only, never history.
- **Posting:** the Mush can post as the owner anywhere the owner can post. Spoofed messages reach everyone except the owner.
- **How it ends:** the hack lasts until one of these happens:
  - Someone runs Factory reset on that iTrackie (1 AP): whoever carries it, or its owner while it is on the floor of their room. It never says whether a hack existed, but the Mush is notified the hack was lost.
  - The iTrackie is destroyed.
  - The Mush hacks someone else, or dies.

#### 🔴 Mycelium Spirit (Fairy Ring)

In eMush, Mycelium Spirit lets the Mush produce 1 extra spore per day while the holder is alive. In Mush: Evolved, it **grows a permanent Fairy Ring**:

- **Grow Fairy Ring:** once per game, 2 spores (no AP) grow a ring in your room, visible only to Mush in the room. Each ring raises the Mush's daily spore limit by 1.
- **Draw spore:** once per day, one Mush can draw 1 spore from it for 1 AP, or 2 AP after Constipaspore serum, without getting dirty. It counts toward the daily spore limit, and the personal holding cap of 2 still applies.
- **Visibility:** growing and drawing are both Secret. Growing triggers Myco-alarms, but drawing does not.
- **Duration:** the ring never vanishes, even if its creator dies, is cured, or loses the skill.

#### 🟠 Nightmarish (Bad Luck Curse)

In eMush, Nightmarish costs 0 AP and gives a sleeping player nightmares, which cost them their sleep bonuses. In Mush: Evolved, it **curses a roommate with Bad Luck**:

- **Cost and target:** a 2 AP covert action on any living human roommate, in bed or not.
- **Duration:** 8–16 cycles. Cursing the same player again rerolls it.
- **Effect:** the victim's **injury and dirt chances are multiplied by 4**, and Metal Plate and Tremor incidents always deal them maximum damage.
- **Visibility:** the victim never sees the curse, even in action odds. Mush see it on roommates as a Mush-only status, never overhead.

#### 🟠 NERON's Depression

In eMush, NERON's Depression costs 3 AP, changes NERON's BIOS settings semi-randomly at the next cycle change, when NERON announces it. In Mush: Evolved, it **freezes the settings as they are**:

- **Cost and range:** a 2 AP covert action, from anywhere aboard.
- **Effect:** for 4 cycles, nobody can change any BIOS setting, Mush included.
- **Cooldown:** 6 cycles from the use, shared by all Mush.
- **Visibility:** NERON announces the intrusion at once, without saying who did it. Anyone at the BIOS terminal sees that the settings are frozen and for how long.

#### 🟠 Nimble Fingers

In eMush, Nimble Fingers only grants secret camera install and remove actions. In Mush: Evolved, it is a 0 AP instant toggle with a private status:

- **Effect:** while active, all your public actions, including movement, **become Secret**. They are hidden when unwitnessed and unfilmed, and shown as revealed secret lines when a living roommate or working camera sees them.
- **Exceptions:** Travel, Leave Orbit, Return to Sol and Travel to Eden stay public.

#### 🟠 Doorman

In eMush, Doorman breaks a random working door in the room, once per day for 0 AP. In Mush: Evolved:

- **Target:** you **choose which working door** in the room to break.
- **Cost and limit:** there is no daily limit. The first use each day costs 0 AP, and later ones cost 2 AP.

#### 🟠 Hard-boiled

In eMush, Hard-boiled takes 1 off each non-critical combat hit outside expeditions and stacks with Plastenite Armor, so a 1-damage hit is fully absorbed. In Mush: Evolved, the reduction and stacking are the same, but armor and Hard-boiled together **never reduce a hit below 1 damage**. Plastenite Armor alone has the same floor, including in expedition fights.

### Reworked Human Skills & Actions

Designer (formerly Conceptor) changed only its English name. Its mechanics and point pool match eMush.

#### 🟠 Cold Blooded

In eMush, you gain 3 AP each time a crewmate dies. In Mush: Evolved:

- **Deaths:** you gain 3 AP, up to your max, **only when a Mush or a hostile intruder dies in your room**. Human deaths give nothing. It works even when the death announcement doesn't reveal the role, so it can tip you off that someone was Mush.
- **Being hit:** each time someone else hits you in combat, you gain a private, stacking buff. Each stack makes your next weapon attack or punch 25% more likely to succeed (compounded). One success clears them all.

#### 🟠 Technician & Reinforce

In eMush, Reinforce works on unbroken targets only, uses only metal scraps (lost on failure), and a target is either Reinforced or not. In Mush: Evolved, **each success adds a percentage**:

- **Cost and odds:** 1 AP or 1 Engineer point, on **working or broken** targets. It has a 35% success chance, 50% dirty and 20% injury.
- **Scrap:** picked automatically and used up only on success. Metal adds 10% and plastic adds 5%, up to 50%.
- **Effect:** the percentage is the target's chance to resist a breakdown incident that picks it alone. At 25% or more, it also blocks Dismantle and Sabotage.

#### 🟠 Politician (Coup)

In eMush, a Coup works once per game at NERON's Core, on the Commander title only. In Mush: Evolved, it has **unlimited uses, on any ship title** you don't hold:

- **Cost:** 3 AP at any working NERON Core. It is secret and has a 50% dirty chance.
- **Limit:** one pending coup per cycle. You can spend 3 AP again to switch its title.
- **Result:** it resolves per title at the next cycle change, if you are still alive and active.

#### 🟠 Persecutor (Anathema)

In eMush, the Outcast loses a fifth of their success chances and their stealth, but titles are untouched. In Mush: Evolved, Anathema costs 1 AP and also drops the Outcast to the **bottom of every title line** while cursed:

- **Held titles:** any title they hold passes on at once, unless nobody else can take it.
- **Visibility:** the whole crew sees the reordered lines.
- **Lifting the curse:** this restores their place, but not their titles.

#### 🟠 Genius

In eMush, Genius instantly completes a Research or Project, once per game. In Mush: Evolved, it is a 0 AP private action, once per game, that grants the private Genius status:

- **Effect:** it completes your next Research (skipping the assay) or NERON Project at once, **or guarantees your next equipment or hull repair**.
- **Limit:** it doesn't work on PILGRED.

#### 🟠 Determined

In eMush, after a failed action, the success chance of your next try rises faster. In Mush: Evolved, that faster rise is gone. Determined is a 0 AP private action, once per day, that grants the private Determination status. Your next action with a success chance below 99% **succeeds at 99%**, and uses the status up either way. It doesn't apply to contacting Sol, which leaves the status unused.

#### 🟠 Optimist

In eMush, Optimist reduces your daily morale loss by 1. In Mush: Evolved, that is **replaced with joke actions**:

- **Tell joke:** 2 AP, once per day, with a public room log. You write a joke for a roommate, who reads it privately.
- **Effect:** the listener gains 1–3 morale and has their disorders calmed for 2–4 cycles.
- **Retell joke:** 1 AP, once per joke heard. Listeners can retell it to any roommate who hasn't heard it, until day end.

#### 🟠 Premonition

In eMush, Premonition only works on someone in your room, and always costs 1 morale. In Mush: Evolved:

- **Target:** **any living crewmate, on the ship or off it**.
- **Cost:** each use gives you a private Terrible visions stack, and each stack makes Premonition cost 1 more morale (1, then 2, then 3...). One stack wears off at each cycle change.
- **Body Transfer:** the stacks stay with the body.

#### 🟠 Green Thumb

In eMush, Green Thumb gives 2 hydropots when picked, and your grafts start at 25% of their grow time. In Mush: Evolved, grafts still start at 25%, but the rest differs:

- **Hydropots:** it gives none. The ship starts with 2 more in the storages instead.
- **Oxygen:** plants in your room **produce oxygen outside the Hydroponic Garden**.
- **Sick plants:** a sick plant in your room has a 10% chance per Green Thumb to recover at each cycle change.

#### 🟡 Rebel

In eMush, Rebel speeds up decoding rebel base messages. In Mush: Evolved, it has no decoding bonus and gives you a **Rebel Blaster** instead:

- **Weapon:** only you can fire it. It gives +1 in expedition fights and counts for Centauri.
- **iTrackie channels:** while it works, whoever carries it can use every iTrackie channel.
- **Divert:** on expeditions you see the next sector. Once per sector, you can spend 2 AP to swap it for a random other unexplored one.

#### 🟡 Radio Expert

In eMush, Radio Expert helps only with contacting Sol (and NERON projects). In Mush: Evolved, each living Radio Expert on the Bridge also gives rebel base decodes **+100% progress**, stacking with each other.

#### 🟡 Hauler

Hauler is not in eMush, where Derek has 5 skills. In Mush: Evolved, it is a **new 6th pickable skill for Derek**, also found in random skill books. It gives +1 inventory slot and no MP penalty when carrying heavy objects.

#### 🟡 Commander's Issue Mission

In eMush, the Commander writes an order in a dialog, and the target accepts or refuses it. In Mush: Evolved, it privately **grants +3 AP** to any active living crewmate anywhere. It costs 1 AP from any room, once per ship per day, and needs the Commander title.

### Innate Character Traits, Morale & Titles

Both games start characters with 0 skills (3 pickable + 1 book slot) and permanent innate traits that persist through conversion and Body Transfer. Only differences are listed below.

| Impact | Mechanic / Character | eMush | Mush: Evolved |
| :--- | :--- | :--- | :--- |
| 🟠 | **Pregnancy (Do the Thing)** | Only opposite-gender pairs with neither already pregnant roll 8%, for the female partner. No extra spore or death morale penalty. | **All characters are eligible**, human or Mush. Each living non-pregnant partner rolls 8% independently to gain the permanent public Pregnant status. Becoming pregnant from a Mush partner who has a spore inflicts 1 extra contamination (2 total) at no extra spore cost. A pregnant crewmate's death costs every living player 2 morale, unless they were traded. |
| 🟡 | **Hopeless (0 Morale)** | Named Suicidal and shown at 1 morale or less. Humans at 0 morale die at cycle change. | Renamed Hopeless and shown only at 0 morale. A human dies of it only if they were already at 0 when the cycle ended and the cycle change doesn't lift them. Anyone the cycle change itself takes to 0 gets **one more cycle**. |
| 🟡 | **Title Succession** | Titles pass on death or inactivity and revert when a higher-priority holder returns. | Same succession lines, but titles **do not revert** when an inactive holder returns. |
| 🟡 | **Inactive Players & Beds** | Inactive players stay in their bed, occupying it until they return or are moved. | Going inactive or abdicating a seat **gets the player up from their bed** at once, silently, freeing it for others. On cycle change, any inactive player in a bed is forced up before AP refill. |

#### 🟠 Terrence — Wheelchair

In eMush, Terrence gets −2 MP on AP-to-MP conversions and can exit any room for 0 MP whenever any roommate is present. In Mush: Evolved:

- **Free exit:** the helper must be an active, non-comatose roommate who has **stood in the room for at least 30 seconds**. This prevents infinite pursuit evasion. The exit still waives heavy items and Broken Ribs, and a public room log names the helper. The −2 MP conversion penalty stays.
- **Accommodate (pushing):** any roommate can offer to push Terrence without waiting 30 seconds. Offering, accepting and stopping all cost 0 AP, and offers expire after 5 minutes.
  - While pushed, Terrence moves with and is steered by his pusher for 0 MP.
  - Any public action on equipment or another person ends the push, and so does a public attack on either of them.

---

## 5. Health, Diseases, Surgery & Botany

### Injuries & Surgery

#### 🟠 Surgery & Sepsis

In eMush, only a Medic can operate, and the patient must be lying down. Failure inflicts permanent Sepsis: −4 HP per cycle until cured with 2 heal actions. In Mush: Evolved:

- **Who can operate:** **anyone at a working Surgery Pod**, or a Medic with a Medikit.
- **Patient:** anyone injured, lying down or not.
- **Cost:** 2 AP on others, 4 AP on yourself, or 1 Nurse care point.
- **Failure:** Sepsis for 1–3 cycles. It deals −6 HP immediately, then −4 HP and −1 morale per cycle.

#### Injury effects

| Impact | Mechanic | eMush | Mush: Evolved |
| :--- | :--- | :--- | :--- |
| 🟠 | **Damaged / Destroyed Ears** | Uppercases your sent messages and replaces others' messages with `"..."` while active. | **You are deaf to other players' messages** in every channel while injured. Missed messages are permanently omitted from your view, even after surgery, and trigger no unread badges, chips, or notifications. Your own messages are not uppercased. |
| 🟡 | **Burnt Hand** | +1 AP on actions, except Move, Consume, Surgery, and Admin or immune actions. | +1 AP **only on actions that already cost AP**. Free actions, skill-point actions, and moves are unaffected. |
| 🟡 | **Third-Degree Burn (50%)** | +1 AP on actions. +10% chance to fall ill at cycle change. | +1 AP only on actions that already cost AP, and moves are unaffected. **3% chance** at each cycle change to catch one of the incident diseases. |
| 🟡 | **Third-Degree Burn (90%)** | −4 max HP and +10% chance to fall ill. You die of sepsis if you act, at cycle change, or if you get dirty. | −4 max HP, +1 AP on actions that cost AP, and a 3% incident-disease chance per cycle. **Only getting dirty** kills by sepsis. |

### How Diseases Work

🟠 Diseases are private statuses that **run out on their own**. Each lasts a set number of cycles, rolled when you catch it. For example:

- Cold, Flu, Pink Eye and Migraine last 8–12 cycles.
- Smallpox and Rubella last 12–20.
- Tapeworm lasts 20–32.
- Quincke's Oedema lasts 1–3.

Injuries are separate and last until surgery. Disorders are separate too, and last forever (see [New Disorders](#new-disorders)).

**Catching a disease:**

- **Disease incident:** spends incident points at a cycle change. One person aboard, Mush included, catches a random disease they don't have and gets a private notice. The incident pool is Cold, Skin Inflammation, Migraine, Sinus Storm, Flu, Cat Allergy and Vitamin Deficiency.
- **Room spread:** Cold, Flu, Rubella, Gastroenteritis and Skin Inflammation are contagious:
  - At each cycle change, each one rolls once against every other living player in the carrier's room.
  - When someone walks into a room, each contagious disease on either side rolls once to reach the other.
  - Flu and Syphilis also spread through Do the Thing and Spend Time Together.
- **Food:** alien fruits carry 0–3 diseases, each at 30–80% odds, arriving 2–16 cycles after the meal. Spoiled food gives Food Poisoning: 50% when hazardous, 90% when decomposing.
- **Expeditions:**
  - The Disease event (Forest, Swamp, Insects) gives one member a random disease. The report doesn't say who caught it.
  - After a lost fight, each member has a 5% chance to catch one.
- **Other sources:**
  - Viscous Oozing (eMush's Rejuvenation, renamed in English only) and a Third-Degree Burn give a 3% chance per cycle to catch an incident disease.
  - A failed surgery gives Sepsis.
  - The Mush skill Bacteriophilia (1 AP, covert, no limit) gives a roommate a random disease: Space Rabies, Fungal Infection, Cold or Extreme Tinnitus. It also makes the Mush show symptoms (see **Mush** below).

**Resisting and immunity:**

- A human Hygienist resists each new disease 50% of the time, silently.
- When a disease runs out naturally, you can't catch that same disease again for 2 cycles. You aren't told. A cure gives no such immunity.

**Treating and curing:**

- **Drugs:** the 12 drug types get random effects per ship. Each treats 1–4 diseases, and every disease is treated by at least one drug.
  - Taking a drug that treats a disease you have marks it treated. It then loses 2 cycles of duration per cycle instead of 1, so it ends about twice as fast.
  - Only living Biologists, Medics, Nurses and Mush see what each drug does. Everyone else learns by trying.
  - The Medlab starts with 12 drugs: 8 types once each plus 4 repeats, so 4 types are missing.
- **Treat Disease fruit buff:** every disease you have loses 1 extra cycle of duration per cycle for 4 cycles.
- **Ultraheal (Jar of Alien Oil):** 0 AP, on yourself. It removes every disease and injury at once, but not disorders. It restores full HP and always makes you dirty.
- **Heal:** 2 AP on others or 3 AP on yourself. It restores HP only and does not touch diseases.

**Mush:** Mush catch, carry and spread every disease with the same odds as humans. They suffer no stat penalties, and without the Mush skill Bacteriophilia they show no symptoms. With it, they show the same symptoms as a human: the vomiting and sneezing logs, getting dirty, and Space Rabies' weapon attacks. They can switch these off and on for 0 AP, and nobody else can tell (see [Section 2](#2-mush-identity-deduction--anti-testing)).

### New Disorders

None of these exist in eMush. Disorders last forever, do nothing to a Mush, and are paused for 2–8 cycles by a Shrink's Comfort (as Depression).

| Impact | Disorder | Effect in Mush: Evolved |
| :--- | :--- | :--- |
| 🟡 | **Addiction** | −2 max morale, and every morale loss is 1 bigger. Every action's success chance is ×0.75, and injury and dirt chances are ×1.5. Consuming any drug calms it for 3 cycles, but a drug while already calmed does nothing. |
| 🟡 | **Aquaphobia** | A shower costs 2 more AP and 3 morale. Only one shower a day is allowed, and any shower that day counts. |
| 🟡 | **Kleptophobia** | Dropping an item costs 2 AP, or 3 in a crowded room with Agoraphobia. Losing a carried item to an expedition's lost-item event costs 4 morale. |
| 🟡 | **Pyromania** | −2 max morale, and extinguishing succeeds ×0.5. Each cycle change has a 10% chance to make you compelled for 4 cycles, gaining a secret Ignite for 2 AP. Igniting ends it, and not igniting costs 6 morale. Either way, a hidden 2-cycle grace with no roll follows. |

### Botany, Starting Items & Hyperfreeze

#### 🟠 Value-Budgeted Alien Fruits

eMush rolls each fruit trait independently. Mush: Evolved gives each species a **balanced point budget**:

- **Budget and grow time:** each of the 12 alien species is rolled within a 3–6 point value budget. It grows in 4 cycles per point, so 12–24 cycles, always faster than bananas' 36.
- **Effects:** a base of +1 AP and +1 satiety for humans, plus budgeted extra AP (+1/+2), morale (+1/+2/+3/−2), and HP (+1/+2).
- **Timed buffs:** 0–3 of Treat Disease, Energize, Resistance and Perception.
- **Delayed diseases:** 0–3, at 30–80% odds, arriving 2–16 cycles after eating.

#### 🟠 Graft Hybrids

In eMush, Graft swaps a plant for the fruit's species. In Mush: Evolved, it creates a **hybrid of the two alien species**:

- **Cost and risk:** 2 AP or 1 Garden point, Botanist-only, with a 30% dirty chance. On failure, both the fruit and the plant are destroyed, and the empty pot remains.
- **Hybrid stats:** each ship has one fixed hybrid per unordered pair of the 12 alien species (66 possible), drawn at launch from both parents and fitted to a 4–9 point value budget.
  - AP, morale, and HP are each taken from one parent at random.
  - Each parent buff and disease is kept at 50%, up to 3 of each.
- **Grow time:** 4 cycles per point, capped at 32 cycles.
- **Limits:** a pair that cannot fit the budget has no graft. Bananas and hybrids cannot be grafted.
- **Secrecy:** a hybrid's effects stay unknown to everyone until first grafted, then only Botanists, Chefs, Polyvalents and Mush can see them.

#### Other botany and item changes

| Impact | Mechanic | eMush | Mush: Evolved |
| :--- | :--- | :--- | :--- |
| 🟡 | **Garden-Only Oxygen & Garden Points** | A producing plant adds 1 oxygen wherever it is. | Producing plants add 1 oxygen **only in the Hydroponic Garden**, on the floor or carried there. Plants elsewhere still bear fruit and show a No oxygen status. Garden points pay for Water, Treat, Sow, and Graft on a plant anywhere. |
| 🟡 | **Hydroponics Terminal** | None. | New equipment in the Hydroponic Garden that **protects plants there from fire** while working. It starts broken at launch, and can break, be sabotaged, and be repaired (12%). |
| 🟡 | **Spacesuits Starting Location** | The 6 spacesuits start in the ship-wide random item pool. | The 6 spacesuits start in the **Icarus Bay**. |
| 🟡 | **Cooking Corpses** | There is no corpse item to cook. | A Chef's Cook can turn a corpse into **Organic Waste**: +6 AP, +16 satiety and −4 morale. It doesn't spoil. |
| 🟡 | **Hyperfreeze** | Also freezes fruits, with a Frozen status, and resets ration spoilage. | Costs 1 AP and works on cooked rations and alien steaks only, never fruits. It turns them into non-perishable uncooked rations that **keep their current spoilage stage**. |

---

## 6. Space, Projects, Drones & Merchants

### 🟠 Hostile NPCs Aboard Ship

In eMush, creatures exist only on planetary expeditions. In Mush: Evolved, **pirates and vermin can come aboard** and roam the Daedalus:

- **Turns:** they have HP, AP and MP like players, and each takes a turn at every cycle change.
- **Fighting:** players can Punch, Attack or Throw them Out. They strike back when attacked in melee.
- **Skills:** Pacifist, Bodyguard, Elusive, Ceasefire and guardians apply to them as to players.
- **Visibility:** everyone sees how many are aboard, but not where.

#### 🟠 Pirates

- **Arrival:** from day 5, hunter waves can include a pirate ship that never shoots.
- **Boarding:** unless the ship is shot down within 2 cycles, **2 armed pirates** (10 HP each) board together in a random bay: Alpha Bay, Alpha Bay 2, Bravo Bay or the Icarus Bay. NERON announces the boarding, but not the room.
- **Behaviour:** they attack anyone in their room and pick up items when alone.
- **Escape:** once full, they head back to a bay and leave with their loot. Shooting down their ship and scrapping the debris recovers it.

#### 🟠 Vermin

- **Arrival:** an expedition that went through a Forest, Swamp or Predators sector can bring back **2 to 4 vermin** (5 HP each).
- **Behaviour:** they bite people, with a small chance of Space Rabies. They eat food and corpses off the floor, and breed once fed.
- **Mush vermin:** a Mush can Spike a vermin to make it Mush. Its bites can then give humans a spore, and its babies are Mush. Only Mush players can tell which vermin are Mush.

### Space Combat, Expeditions, Drones & Merchants

| Impact | Mechanic | eMush | Mush: Evolved |
| :--- | :--- | :--- | :--- |
| 🟠 | **Plasma Shield & Damage Split** | Inactive until the Plasma Shield project completes. When active, absorbs 100% of hunter damage up to its current shield, and 0% of asteroids. | **Splits every hit between shield and hull**, asteroids included. The shield takes 33%, or 67% with the Plasma Shield project, and the hull takes the rest, plus anything the shield has too few points left to take. It starts broken at 0/100 with its BIOS switch off, but can be repaired and switched on before the project completes. It gains 5 per cycle when repaired and on. |
| 🟡 | **Hunters During Pre-Selection** | 4 opening Hunters spawn when the ship is created. Random waves can roll during pre-selection outside early safe cycles. | The same 4 Hunters spawn, and random waves can roll from the first cycle change, with no safe cycles. However, **Hunters hold their fire until the Mush are chosen**. The crew can still shoot them from turrets and patrol ships. |
| 🟡 | **Following Hunters on Jump** | Following plain Hunters unpool on arrival, spending pool points. If 0 were present, at least 1 spawns from half the pool. | Following hunters resolve at departure without spending pool points: half of plain Hunters and Aracks, rounded up, plus all Trax. Jumping with **0 hunters present brings 0 hunters**. |
| 🟡 | **Activity Overload (Hunter & Incident Points)** | The points that bring hunters and incidents scale with how much AP the crew spends in a day. Up to 7 AP per seat, they are multiplied by players aboard (dead included) ÷ seats. Above that, by AP spent ÷ (7 × seats). Only real AP counts. | Same formula, but up to the threshold **only living players** count, not the dead. Actions paid with a skill point count the AP they would have cost. |
| 🟡 | **Support Drones** | Failure counters for repair and extinguish only ever grow. Drones repair any broken door, equipment, or item in the room, hidden ones included. | **Failure counters reset** on a successful repair or extinguish. Drones skip hidden items and items in an inventory. |
| 🟡 | **Pilot Drones** | Fire up to 2 shots per action. Take off in a random patrol ship with at least 5 charges. | Fire **1 shot per action**. Take off in the ship with the fewest charges, 6 at least, and more than 4 armor. They **land early when in danger**: at 4 armor or less, with 30 or more Hunters around, or with 8 or more from their second cycle in flight. A drone in a player's ship never flies it. |
| 🟡 | **Lockboxes** | Fuel and oxygen capsules from space capsules, merchants and Snoop arrive loose. | They arrive in **lockboxes**, which hold up to 4 capsules of one kind in a single slot and, unlike loose capsules, can be dropped and hidden. Opening one costs 0 AP, is public, and puts one capsule in your inventory. |
| 🟡 | **Link with Sol During Pre-Selection** | The link with Sol can be established at any time, including before the Mush are chosen. | Attempts during pre-selection **always fail** (shown as 0%), but each one still raises the signal quality as usual. |
| 🟡 | **Xyloph Printing** | Xyloph items and documents queue in the Tabulatrix printer. | Xyloph items and documents spawn **directly on the Bridge floor**, with no Tabulatrix. |

#### 🟡 Leaving a Ship in Pre-Selection

In eMush, once you join a ship in pre-selection you cannot abdicate your seat. In Mush: Evolved:

- **Abdicate:** a living player can **leave the ship** during pre-selection.
- **Unclaimed body:** their body stays aboard where it stood, unclaimed and inactive. It gets up from any bed silently and cancels its active action and queue. It drops carried items into the room, but keeps personal and owned items like the iTrackie and an owned blaster.
- **Replacement:** a later joiner picking that character takes over the body where it was left.
- **Selection:** unclaimed bodies do not count toward ship seats or Mush selection. Any still unclaimed when the Mush are chosen remain aboard as inactive humans.

#### 🟡 Expeditions — Boarding & Instant Landing

In eMush, launching picks up to 4 random living players in Icarus Bay, and Landing resolves on the first exploration step. In Mush: Evolved, **players choose to board**:

- **Boarding:** players Board or Leave the docked Icarus for 0 AP before launch. Boarding checks for a spacesuit on airless planets.
  - Boarded players stay in the Icarus Bay until takeoff and are still reachable there. A public aggressive action on a boarded player knocks them off the Icarus.
- **Takeoff:** the launcher alone pays 4 AP to take off with everyone aboard.
- **Timing:** the Landing event resolves immediately at takeoff, followed by 1 sector every 10 real minutes.
- **Return:** the returning crew stays aboard while unexplored sectors remain, so they go on the next expedition unless they Leave.

#### 🟡 Merchant Ships (Transport)

In eMush:

- Human officers trade crew who are 48h-AFK anywhere or 24h-AFK in Storage. Mush officers can trade active crew in Storage.
- Trading is blocked during hunter attacks.
- Techno Rewrite deactivates random projects.
- NERON announces fleeing attacked merchants.

In Mush: Evolved:

- **Deal cost:** closing a deal privately costs 2 AP, or 1 AP with Spatial Wave Radar.
- **Crew trades:** any Comms Officer can trade **any crewmate inactive for 24h or more, from anywhere**, but never active crew. Trading is allowed during hunter attacks.
- **Techno Rewrite:** the officer chooses which finished ongoing-effect projects to trade away. They are lost for good.
- **Attacking merchants:** shooting a merchant requires confirmation and closes its conversation. It flees at the next cycle change, or drops wreckage at 0 HP, with no public NERON announcement.

### Reworked and Rebalanced NERON Projects & Research

| Impact | Project / Research | eMush | Mush: Evolved |
| :--- | :--- | :--- | :--- |
| 🟡 | **Pneumatic Tubes** (was Pneumatic Dispenser) | Automatically moves garden-grown fruits to the Refectory at day change. | Spawns 1 output tube and 2 input tubes on the Nexus floor. An input tube installed in a room lets anyone **send items (0 AP) to a random room with an output tube**. |
| 🟡 | **Icarus Magnetic Return** | Returns only the empty Icarus when all explorers die, get lost or are stranded. Planet loot is destroyed. | Jumping or leaving orbit while an expedition is away, in the Icarus or a patrol ship, **recalls the living crew and loot safely** to its bay at once. |
| 🟡 | **Spatial Wave Radar** | Upgrades the antenna for −1 AP on all comms actions and double Sol contact odds while unbroken. | An **unconditional passive** once built. Contacting Sol and closing merchant deals cost 1 AP less. Rebel decodes take the higher of two 1–40 rolls instead of their average. |
| 🟡 | **Thalasso** | Unbreakable showers that grant at most one of the three 25% bonuses per shower. | Showering as a human rolls **three independent 25% checks** for +1 HP, +1 morale, and +2 MP. |
| 🟡 | **Scrap Heap** | Spawns 5 random items from a 14-item weighted pool across storages. | Spawns **7 set items** across the 5 storages: thick tube, plastic scraps, rope, bandage, 1 random skill book, 1 random gun blueprint (Rocket Launcher, Lizaro Jungle, or Old Faithful), and 1 random misc item (knife, soap, hydropot, or gloves). |
| 🟡 | **Dismantling** | Spawns 5 metal scraps in the Engine Room. | Spawns **8** metal scraps on the Engine Room floor. |
| 🟡 | **Meridon Scrambler** | 20% chance for plain Hunters to target any other hunter, including asteroids and transports. | Applies to **all shooting hunter types**, and only targets a random other shooting hunter, never asteroids or merchants. |

#### 🟡 Nerox Machine

A **new NERON project**, not in eMush (efficiency 6, Engineer + Designer), inspired by [Mush: Respored](https://mushrespored.miraheze.org/wiki/NERON_Projects):

- **Location:** it reveals the Nerox machine in Rear Alpha Storage, which can break and be sabotaged.
- **Print blueprint:** on even days, once per day ship-wide, anyone (including Mush) can print a random blueprint for 0 AP. It comes from the start-of-ship weighted table, and a public room log names it.
- **Cooldown display:** it shows disabled on odd days and after the day's print is used.

#### 🟡 Jukebox

In eMush, the project gives a jukebox kit to build. It plays one character's song per cycle, dead included, and gives +2 morale if you are in the room at cycle change. In Mush: Evolved:

- **Location:** the jukebox appears directly in the Refectory, with no kit.
- **Songs:** it plays songs from living players only.
- **Listen:** this **replaces the cycle-change bonus**. Once per day, while your own song plays, you can listen for 0 AP and +3 morale. A public log names you and the song.

#### 🟡 NERON's Foodstuff Destruction

In eMush, the BIOS Foodstuff destruction setting starts on Unstable, so NERON destroys unstable, hazardous and decomposing food at each day change. In Mush: Evolved, it **starts on Never**. The NERON Admin can raise it at the BIOS terminal.

#### 🟡 Switching Projects Off at the BIOS

In eMush, only a few projects (such as Magnetic Net) have a BIOS switch. In Mush: Evolved:

- **Broad control:** the NERON Admin can switch off **almost every finished ongoing project** in the BIOS terminal's Projects tab. It costs 0 AP, is private, and has no daily limit. All start on. Switching one off suspends its effect while keeping it finished.
- **Not switchable:** one-time projects that hand out items or equipment, Noise Reducer, Auxiliary Terminal, Icarus Larger Bay, and Plasma Shield, which keeps its own switch.

---

## 7. Communication & UI

| Impact | Feature | eMush | Mush: Evolved |
| :--- | :--- | :--- | :--- |
| 🟡 | **Comms Officer Minigames** | None. | The Comms Officer, or a hacker at the Comms Center, can schedule **one minigame for the next day** for 0 AP. Living crew who aren't mute play it on their own working iTrackie, and only the winner earns glory. **Hangman:** the crew guesses the officer's hidden word with 7 wrong letters allowed, for 2 glory. The officer can't win. **Ship naming** (once per game): players submit names anonymously, then cast ranked public votes. The winning name replaces "Daedalus" in the interface, for 1 glory. |
| 🔵 | **Room Positions & Focused** | Abstract room presence only. Accessing a terminal grants Focused. | Adds **tile walking and sitting on chairs**, visible to roommates. Opening a terminal physically seats or stands you at it while Focused. |
| 🔵 | **Rich Chat, Checklists & Channels** | Plain chat with 200-message truncation. | Adds **Markdown, threads and 9 crew-wide feature channels**: Botany, Research, Inventory, Space Battle, Comms, PILGRED, NERON, Astrophysics and Expeditions. Threads sit under global chat, Discord-style. Authors can add task checklists and tick them on any page without rewriting the message. History uses 50-message pages with no truncation. |
| 🔵 | **Expedition Plan** | U-turn, Traitor and Rebel actions must be used by hand while the expedition is under way. | Holders of U-turn, Traitor or Rebel can **tick sector types in advance** for each skill. When one is the next sector, the skill's action is used automatically if they have the AP. The plan is private, free to set, and kept until changed. |
| 🔵 | **Unified Signals Tab** | Separate interfaces, visible at the terminal. | Rebel base calls and merchant ships share one Signals conversation UI at the Comms Center. It has Active and Inactive lists, rebel transcriptions that go from garbled to clear, and a cosmetic 3-second reply delay. **Only players with Comms Officer access** (holder or hacker) can view it, so bystanders cannot see rebel decode progress or merchant deals. |
| 🔵 | **Graveyard Channel** | No dedicated dead chat. | Dead players can talk together in a **dedicated Graveyard channel**. They can also read global and feature chat, and dead Mush can read the Mush channel. |

### 🔵 Planet & Expedition Report Sharing

In eMush, reports are copied and pasted into chat by hand. In Mush: Evolved, they are **shared in the Astrophysics feature**:

- **Planets:** you can share a planet from the Astro terminal. Each planet has its own thread, which also opens automatically when the ship orbits a planet nobody shared.
- **What can be edited:** the text and the sector tags, shown as structured sector-slot icons, can be edited or faked. The true planet name and sector count are fixed.
- **Expiry:** shares are marked "no longer applicable" when the ship jumps or leaves orbit, except for the destination planet.
- **Expedition reports:** every finished expedition's report is published automatically under its planet. It can't be changed, and the whole crew can read it and discuss it in the planet's thread.
