# Moderation design

The design for [#69](https://github.com/nearbear/mush-evolved/issues/69): what is moderated, what moderators can do about it, and how players are told. Decided by the owner on 2026-12-05 unless marked otherwise. Open questions are at the end. Not built.

Related issues: the epic [#48](https://github.com/nearbear/mush-evolved/issues/48), sanctions [#76](https://github.com/nearbear/mush-evolved/issues/76) (split into [#658](https://github.com/nearbear/mush-evolved/issues/658)–[#663](https://github.com/nearbear/mush-evolved/issues/663), detailed in `docs/plans/sanctions.md`), staff tools [#77](https://github.com/nearbear/mush-evolved/issues/77), staff roles [#352](https://github.com/nearbear/mush-evolved/issues/352), reports [#74](https://github.com/nearbear/mush-evolved/issues/74), the code of conduct [#290](https://github.com/nearbear/mush-evolved/issues/290), terms [#84](https://github.com/nearbear/mush-evolved/issues/84).

## What is moderated

- **Free text:** chat, player names, and every other text a player writes (renaming a plant, a drone or a private channel, post-its, announcements). [#300](https://github.com/nearbear/mush-evolved/issues/300) enforces that every such field goes through moderation.
- **Griefing**, for example:
  - wasting shared resources on purpose as a human
  - sabotage as a human
  - spamming
  - going AFK after joining a ship
- **Inactivity** is a violation on its own, but only when it is repeated.
- **Cheating:**
  - **Out-of-game interference (OGI):** sharing information about a live game outside it, one person playing several seats, and friends coordinating through a side channel. Friends may join the same ship, but may not discuss the game until the Mush are confirmed dead. The one exception: a Mush may tell a friend that all Mush are dead, and nothing more. They may lie about it. Being dead changes nothing: a dead player may not talk about the game with a living friend.
  - **Not playing to your faction's win condition.** Deliberately playing against your own faction is cheating; playing badly is not. A human must never ask to be converted, or do things they know will get them converted. A Mush must take part in the game, not wait for the cure; repeatedly never acting as a Mush is a violation. Both are gray areas left to moderators' judgment.
- **Lying in character is the game** and is never a violation ([#290](https://github.com/nearbear/mush-evolved/issues/290)).
- **Streaming:** whether, and how, a live game may be streamed is undecided.

## The no-amnesia rule (a game mechanic)

A Mush cured by the serum goes into a coma (built: `ANTI_MUSH_SERUM`, `config.vaccine.comaCycles`). At the end of the coma, the game writes a red room-log line, like a myco alarm's, naming every Mush the player knew as Mush when the coma started. The Mush therefore have the coma to react, for example by killing the player first. Apart from this line, a cured player has no obligation to share anything about the Mush. This is a game rule, so it is built through the `rule` skill and recorded in `docs/rules/rules-design.md`.

- **When the list is taken:** when the cure lands, that is, at the start of the coma. A Mush converted later isn't on it.
- **Who is on it:** every other Mush, living or dead.
- **Where the line goes:** the room log of the room where the player wakes.
- **When there is no line:** if the list is empty. This covers a human who was injected, since humans don't know who the Mush are, and a player who is no longer human by the time they wake, for example converted during the coma.

## Responses

Every moderator action cites a rule number from the code of conduct. A written reason is optional.

- **Warning.**
- **Warning:** the player must acknowledge it before playing again.
- **Name reset:** the account's name becomes a randomly generated one, immediately, including in a running game. It is a word from a predefined list followed by a number that makes it unique. It doesn't have to look like a reset. There is no follow-up restriction on renaming. Past games show the player's current name once [#807](https://github.com/nearbear/mush-evolved/issues/807) is built (owner, 2026-12-22); until then they keep the name the player had then.
- **Game ban** (timed or permanent): no matchmaking. Optionally it also kicks the player from their current game at once.
- **Site ban** (timed or permanent): a site-banned player can still sign in, read their sanction notice, appeal, and see the read-only pages a signed-out visitor can see. Nothing else.
- **Kick:** removes the player from their current game, with or without a ban.
  - **During pre-selection:** the seat is left empty.
  - **After the Mush are chosen:** NERON "quarantines" the character (a game rule, built through the `rule` skill):
    - It counts as a death. The character leaves a corpse, and their inventory drops to the floor.
    - There is no public room-log line. Instead NERON makes a unique announcement giving quarantine as the cause of death and stating the character's role, like other death announcements. It is made even when death announcements are turned off.
    - Nobody loses morale for the death, as when a player is traded away.
    - Next to the corpse, the death also leaves a **Soul of the Forgotten** (working name). It is a separate item that can be carried, and it pays for exactly one inactive player in a merchant trade, which uses it up. It has no icon yet, and the fr/es names are still to be chosen.
  - **After a kick without a ban,** the player may join another ship at once.
- **Disqualification:** of a game, or of a set of players in it, for stats and glory. Details are under "Disqualification" below.
- **No mutes,** neither moderator mutes nor player-to-player mute, block or ignore. Chat is central to a social deduction game, so a muted player might as well be banned. This replaces [#75](https://github.com/nearbear/mush-evolved/issues/75) and [#299](https://github.com/nearbear/mush-evolved/issues/299).
- **No minor or major sanctions.** Every sanction takes effect immediately. A ban removes the player from their game only when the moderator chooses to. This replaces the minor/major split decided on 2026-10-29 in [#298](https://github.com/nearbear/mush-evolved/issues/298).
- **Moderators may issue permanent bans.** Banning is not limited to admins.

### Escalation

There is no fixed table of offenses and sanctions. Moderators escalate at their discretion, based on how severe the violation is. The code of conduct lists example consequences for each rule and says that a severe case (a slur, for example) can skip straight to a permanent ban. The staff page suggests a next step from the player's history. A violation is forgiven after a set period and then no longer counts toward that suggestion. Moderators still see forgiven violations in the history. The period lives in config with a default of 4 years; whether it should be shorter, or vary by rule, is deferred.

**Inactivity:** a game where a player is warned for inactivity doesn't count as a violation on its own. The third such game is a violation, with consequences.

### What the player is told

- Every sanction notice cites the rule number and shows the reason, if one was written.
- The moderator's name is never shown.

### Appeals

- Appeals happen on the site.
- An appeal is handled by a different moderator from the one who issued the sanction.
- A sanction can be appealed more than once, with no deadline. A player can appeal even after a ban has expired, to get it off their record.

### Automatic action on reports

Instead of the chat restriction in [#296](https://github.com/nearbear/mush-evolved/issues/296), a player who passes the weighted-report threshold gets two things until a moderator reviews the case:

- their case is flagged for priority review
- they can't join new games

## Disqualification

- **Scope:** a moderator disqualifies either the whole game or a chosen set of players in it.
- **What stays public:** the replay and the outcome stay public, with a "disqualified" mark.
- **Other players:** when only some players are disqualified, the others keep their stats and glory and aren't told.
- **Reversal:** a disqualification can be reversed, for example after an appeal. Rankings are recomputed whenever a disqualification is applied or reversed.
- **Force-ended games:** a game force-ended by staff ([#353](https://github.com/nearbear/mush-evolved/issues/353)) is always disqualified.

## Bans and identity ([#78](https://github.com/nearbear/mush-evolved/issues/78))

The database ties each Google or Discord login to exactly one account; the key on `identities` is `(provider, provider_user_id)`. So signing in again with the same login always reaches the same banned account. To evade a ban, a person needs a new Google or Discord account, which is [#78](https://github.com/nearbear/mush-evolved/issues/78) and [#291](https://github.com/nearbear/mush-evolved/issues/291)'s problem.

A banned account may still unlink a login or delete itself ([#310](https://github.com/nearbear/mush-evolved/issues/310)), for GDPR reasons. Unlinking frees that login to make a new account; that is accepted for now. Deleting does not wipe the slate: violations, sanctions and the logins behind them are kept until forgiven, and a new account made with a retained login inherits them, including an active ban (owner, 2026-12-06, `docs/rules/rules-design.md` "Account deletion").

## Staff

- **One central staff page** for everything ([#77](https://github.com/nearbear/mush-evolved/issues/77)), plus a few actions where they're needed:
  - On a player's page: the player actions.
  - On the end-game screen: only "disqualify this game".
- **Language queues:** moderators can act on any language. Their report queue shows their own language, and a checkbox shows the others ([#302](https://github.com/nearbear/mush-evolved/issues/302)).
- **Reports about running games (owner, 2026-12-30, [#961](https://github.com/nearbear/mush-evolved/issues/961)):** moderators see them in full, with the context from private and Mush channels and no written reason needed, including for games they are playing in.
- **Conflicts of interest:** moderators may act on reports about games they played in. They are asked not to take reports about friends or other cases where they have a conflict of interest. This is a guideline, not a check in code.
- **No staff badge in game** (decided earlier in #69). Roles and permissions are [#352](https://github.com/nearbear/mush-evolved/issues/352).

## Code of conduct and terms

There are two separate pages:

- **The code of conduct** covers gameplay: numbered rules, each with example consequences ([#290](https://github.com/nearbear/mush-evolved/issues/290)).
- **The terms of use** are the legal text for the site ([#84](https://github.com/nearbear/mush-evolved/issues/84)).

Player rules decided so far, for the code of conduct to include:

- **Don't share your double Mush odds setting** ([#690](https://github.com/nearbear/mush-evolved/issues/690)): telling others whether your account enters its name twice in the Mush draw, or asking someone about theirs, is against the rules. The code doesn't enforce it; nothing in the game shows the setting to anyone else.

## Open questions

1. **Inactivity warnings:** who issues them is not decided. The owner leans towards moderators rather than the game.
2. **Soul of the Forgotten:** the final name, the fr/es names and an icon.
3. **Streaming** is undecided.
4. **Forgiveness period** (default 4 years) is deferred.
