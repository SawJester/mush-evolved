// Gameplay statistic ids (#564, #566, #753, #754, #755, #756, #757): the one catalog of what `stats.ts` counts. The per-mind stats are grouped
// as the post-game Stats tab shows them (`web/src/hud/EndStats.tsx`); each type below is derived from these lists, so
// a new stat is one entry here plus its `site.json` label.

/** Per-mind gameplay statistic ids (`PlayerState.stats`), by group, in display order. */
export const STAT_GROUPS = {
  // Movement, Time & Resources
  movement: [
    "rooms_moved",
    "ap_spent",
    "mp_spent",
    "cycles_survived",
    "cycles_slept",
    "actions_performed",
    "actions_failed",
    // v2, #753
    "ap_converted_to_mp",
    "ap_gained_from_beds",
    "cycles_inactive",
    "cycles_comatose",
    "critical_successes",
    "critical_failures",
    "actions_queued_dropped",
    "wheelchair_pushes",
    "summons_called",
    "times_summoned",
  ],
  // Food, Drink & Hygiene
  food: [
    "rations_eaten",
    "coffees_drunk",
    "meals_cooked",
    "showers_taken",
    "spiked_food_eaten",
    // v2, #753
    "coffees_dispensed",
    "cooked_rations_eaten",
    "uncooked_rations_eaten",
    "alien_steaks_eaten",
    "fruits_eaten",
    "alien_fruits_eaten",
    "hybrid_fruits_eaten",
    "organic_waste_eaten",
    "corpses_cooked",
    "express_cooks",
    "items_hyperfrozen",
    "lunchboxes_opened",
    "spoiled_food_eaten",
    "cycles_hungry",
    "super_soap_showers",
    "times_soiled",
  ],
  // Daily Life (v2, #753)
  daily: [
    "arcade_wins",
    "arcade_losses",
    "jukebox_songs_listened",
    "jukebox_checks",
    "things_examined",
    "items_taken",
    "items_dropped",
    "items_hidden",
    "items_found_searching",
    "search_actions",
    "tube_transfers",
    "corpses_jettisoned",
  ],
  // Health & Medical
  health: [
    "hp_lost",
    "hp_healed",
    "heals_given",
    "diseases_treated",
    "surgeries_performed",
    "diseases_caught",
    "injuries_sustained",
    "disorders_gained",
    // v2, #754
    "morale_lost",
    "morale_gained",
    "sanity_lost",
    "deaths_witnessed",
    "self_heals",
    "bandages_used",
    "ultraheals_used",
    "drugs_dispensed",
    "drugs_taken",
    "vaccinations_given",
    "spores_removed",
    "diseases_spread",
    "disorders_calmed",
    "curses_suffered",
    "vomits",
    "sneezes",
    "stomach_rumbles",
    "itches",
    "pyromania_compulsions_resisted",
    "pyromania_fires_lit",
  ],
  // Engineering, Maintenance & Fire
  engineering: [
    "repairs_completed",
    "hull_repaired",
    "fires_extinguished",
    "fires_started",
    "fuel_injected",
    // v2, #755
    "fires_extinguished_by_hand",
    "equipment_built",
    "items_built",
    "blueprints_printed",
    "items_dismantled",
    "scraps_collected",
    "equipment_installed",
    "equipment_uninstalled",
    "patrol_ships_renovated",
    "doors_reinforced",
    "drones_upgraded",
    "fuel_capsules_moved",
    "oxygen_capsules_moved",
    "space_capsules_opened",
    "neron_updates",
    "bios_changes",
    "factory_resets",
    "combustion_checks",
  ],
  // Science, Research, Projects, PILGRED & Botany
  science: [
    "research_progress_added",
    "research_completed",
    "projects_progress_added",
    "projects_completed",
    "pilgred_progress_added",
    "pilgred_repaired",
    "plants_watered",
    // v2, #755
    "research_ap_contributed",
    "projects_ap_contributed",
    "pilgred_ap_contributed",
    "plants_sown",
    "plants_grafted",
    "books_read",
    "skills_picked",
    "skills_reset",
    "apprenticeships_used",
    "genius_activations",
  ],
  // Navigation, Space Combat & Expeditions
  navigation: [
    "planets_scanned",
    "planets_analyzed",
    "sectors_explored",
    "expeditions_joined",
    "hunters_killed",
    "asteroids_destroyed",
    "patrol_takeoffs",
    // v2, #756
    "sectors_revealed",
    "planets_deleted",
    "jumps_triggered",
    "ship_turns",
    "u_turns",
    "eden_computations",
    "patrol_landings",
    "rough_manoeuvres",
    "patrol_ships_destroyed_by_pilot",
    "turret_shots_fired",
    "turret_hits",
    "patrol_shots_fired",
    "patrol_hits",
    "expedition_fights_won",
    "expedition_loot_brought_back",
    "expedition_fruits_brought_back",
    "expedition_artifacts_brought_back",
    "expedition_starmaps_brought_back",
    "expedition_accidents_suffered",
    "expeditions_sabotaged",
  ],
  // Comms, Signals, Merchants & Diplomacy (v2, #757)
  comms: [
    "rebel_bases_decoded",
    "rebel_decode_progress",
    "sol_contacts",
    "xyloph_contacts",
    "signals_contacted",
    "signals_refused",
    "merchant_deals_closed",
    "crew_traded_to_merchants",
    "missions_issued",
    "reports_filed",
    "the_list_printed",
    "documents_torn",
    "post_its_written",
  ],
  // Social, Chat, Leadership & Pets
  social: [
    "chat_messages_total",
    "jokes_told",
    "comforts_given",
    // v2, #757
    "chat_messages_global",
    "chat_messages_room",
    "chat_messages_feature",
    "chat_messages_private",
    "chat_messages_mush",
    "chat_characters_typed",
    "announcements_made",
    "private_channels_created",
    "channel_invites_sent",
    "plans_posted",
    "plan_tasks_completed",
    "chitchats",
    "stts_had",
    "jokes_retold",
    "speeches_given",
    "coups_staged",
    "schrodinger_petted",
    "schrodinger_mush_caresses",
  ],
  // Combat & Security
  combat: ["damage_dealt_to_crew", "humans_killed", "mush_killed", "hostiles_killed"],
  // Mush
  mush: ["spores_extracted", "spores_placed", "conversions", "sabotages", "secret_actions_leaked"],
} as const;

export type StatGroupId = keyof typeof STAT_GROUPS;

/** Per-mind gameplay statistic id (`PlayerState.stats`). */
export type StatId = (typeof STAT_GROUPS)[StatGroupId][number];

/** Multi-player per-mind stats whose ship-wide counterpart is recorded once per event under its own id. */
export const MULTI_PLAYER_STAT_IDS = ["sectors_explored", "expeditions_joined", "stts_had"] as const satisfies readonly StatId[];
export type MultiPlayerStatId = (typeof MULTI_PLAYER_STAT_IDS)[number];

/** Pure ship-wide v1 Core stats (#564), in display order: tracked on `GameState.shipStats`, never on a single player. */
export const PURE_SHIP_STAT_IDS = [
  "total_days",
  "total_cycles",
  "humans_survived",
  "mush_survived",
  "total_deaths",
  "total_conversions",
  "total_mush_cured",
  "hull_lost_total",
  "lowest_hull_reached",
  "lowest_oxygen_reached",
  "lowest_fuel_reached",
  "cycles_at_zero_oxygen",
  "hunters_arrived",
  "hunters_destroyed",
  "hunters_escaped",
  "asteroids_arrived",
  "asteroids_hit",
  "asteroids_escaped",
  "incidents_occurred",
  "jumps_completed",
  "planets_orbited",
  "ship_sectors_explored",
  "expeditions_launched",
  "expeditions_lost_or_stranded",
  "patrol_ships_lost",
  "icarus_lost",
  "fruits_harvested",
  "ship_stts",
] as const;
export type PureShipStatId = (typeof PURE_SHIP_STAT_IDS)[number];

/** Minimum-watermark ship stats where 0 is a meaningful recorded value (unlike additive counters). */
export type ShipMinStatId = Extract<PureShipStatId, "lowest_hull_reached" | "lowest_oxygen_reached" | "lowest_fuel_reached">;

/** Ship-wide gameplay statistic id (`GameState.shipStats`): every single-player per-mind stat plus the pure ship-wide stats. */
export type ShipStatId = Exclude<StatId, MultiPlayerStatId> | PureShipStatId;
