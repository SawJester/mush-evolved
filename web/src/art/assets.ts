// Maps game ids to Motion Twin art in Mush/ (CC BY-NC-SA 4.0, see
// Mush/ATTRIBUTION.md). Vite bundles only the files matched here.

import { ALL_DISEASES, ALL_DISORDERS, ALL_INJURIES, CURSE_IDS, REBEL_BASES, hybridParents, type CharacterId, type RebelBaseId, type Ending, type ItemTypeId, type ItemView, type MerchantTargetView, type ResourceId, type SpoilStage, type TitleId } from "@mush2/shared";
import { registerArtUrls } from "./artBounds.ts";

type UrlMap = Record<string, string>;
/** File name (no extension) -> URL; also records each file's art bounds, so `ArtImg` can center or trim it. */
const urls = (map: UrlMap) => {
  registerArtUrls(map);
  return Object.fromEntries(Object.entries(map).map(([path, url]) => [path.split("/").pop()!.replace(/\.\w+$/, ""), url]));
};

const sprites = urls(
  import.meta.glob<string>("../../../Mush/clients/iso/gfx/anim/perso/*_{face,faec,back}.png", {
    eager: true,
    query: "?url",
    import: "default",
  }),
);
const portraits = urls(
  import.meta.glob<string>("../../../Mush/www/img/icons/portraits/*.png", { eager: true, query: "?url", import: "default" }),
);

// Small pixelated character busts (icons/ui, named by first name, which is our CharacterId).
const busts = urls(
  import.meta.glob<string>(
    "../../../Mush/www/img/icons/ui/{andie,chao,chun,derek,eleesha,finola,frieda,gioele,hua,ian,janice,jinsu,kuanti,paola,raluca,roland,stephen,terrence}.png",
    { eager: true, query: "?url", import: "default" },
  ),
);

// Full-length character art for the inspector (the files not listed here are site art, not crew).
const characterArt = urls(
  import.meta.glob<string>(
    "../../../Mush/www/img/art/char/{andie_graham,wang_chao,zhong_chun,derek_hogan,eleesha_williams,finola_keegan,frieda_bergmann,gioele_rinaldo,jiang_hua,ian_soulton,janice_kent,kim_jin_su,lai_kuan_ti,paola_rinaldo,raluca_tomescu,roland_zuccali,stephen_seagull,terrence_archer}.jpg",
    { eager: true, query: "?url", import: "default" },
  ),
);

// Portrait files use full names; jinsu's face strip has a typo in the archive.
const PORTRAIT_FILE: Record<CharacterId, string> = {
  andie: "andie_graham",
  chao: "wang_chao",
  chun: "zhong_chun",
  derek: "derek_hogan",
  eleesha: "eleesha_williams",
  finola: "finola_keegan",
  frieda: "frieda_bergmann",
  gioele: "gioele_rinaldo",
  hua: "jiang_hua",
  ian: "ian_soulton",
  janice: "janice_kent",
  jinsu: "kim_jin_su",
  kuanti: "lai_kuan_ti",
  paola: "paola_rinaldo",
  raluca: "raluca_tomescu",
  roland: "roland_zuccali",
  stephen: "stephen_seagull",
  terrence: "terrence_archer",
};

/**
 * How a character stands and walks in the iso view: a 32x48 frame and whether it steps through a six-frame walk cycle
 * to its right. Most use their keyed walk strip. The alternates walk in their cast-sheet rows' walk frames (`CAST_WALK`):
 * Andie has no strip, and Derek's is laid out unlike the others (owner, 2026-12-04).
 */
export function walkSprite(character: CharacterId | undefined, facing: "face" | "back") {
  if (character === "andie" || character === "derek") return { url: castSheet, frame: { sx: CAST_WALK[facing], sy: CAST_ROW[character] * 48, width: 32, height: 48 }, keyed: false, walks: true };
  return { url: spriteStrip(character, facing), frame: { sx: 0, sy: 0, width: 32, height: 48 }, keyed: true, walks: true };
}

/**
 * Whether a character stands still on their walk strip's first frame (`spriteStrip`). The rest stand in their cast-sheet
 * pose (`standingSprite`): Derek and Andie have no usable strip, and `STANDS_FROM_CAST` lists the others.
 */
export function standsOnStrip(character: CharacterId | undefined): boolean {
  return character !== "andie" && character !== "derek" && !(character && STANDS_FROM_CAST.has(character));
}

/** Unknown characters (e.g. a game saved before characters existed) fall back to a generic crew sprite. */
export function spriteStrip(character: CharacterId | undefined, facing: "face" | "back"): string {
  const file = character === "jinsu" && facing === "face" ? "jinsu_faec" : `${character}_${facing}`;
  return sprites[file] ?? sprites[`crew_male_${facing}`]!;
}

export function portrait(character: CharacterId | undefined): string {
  return (character && portraits[PORTRAIT_FILE[character]]) || portraits["shadow"]!;
}

/** Small pixelated character bust, for the minimap. Unknown characters get the generic portrait. */
export function bustIcon(character: CharacterId | undefined): string {
  return (character && busts[character]) || portrait(character);
}

// The cast sheet (RGBA, so no keying; lossless WebP of www/img/art/char.png): per character a row of 48px-tall cells at x=127 (walk frames), then a lying pose.
const castSheet = Object.values(
  import.meta.glob<string>("../../../Mush/derived/webp/char.webp", { eager: true, query: "?url", import: "default" }),
)[0]!;
const CAST_SHEET_SIZE = { w: 953, h: 2315 };
const LYING = { x: 554, w: 50, h: 48 };
/**
 * Where each row's six-frame walk cycles start: facing the camera, then away, each frame 32px right of the last. The
 * same frames as the crew's walk strips (pixel-matched against Terrence's and Chao's, 2026-12-04).
 */
const CAST_WALK = { face: 127, back: 319 } as const;
/** The original iso client's frame for the lying pose (Data.hx `_LAID`): wider than `LYING`, and centred 3px further left. The beds' `ofsx`/`ofsy` were set for this frame, and `_LAID_FLIPPED` mirrors it. */
const LAID = { x: 544, w: 64 };
/** Row of each character on the cast sheet (found by pixel-matching the walk strips). */
const CAST_ROW: Record<CharacterId, number> = {
  jinsu: 0, frieda: 1, kuanti: 2, janice: 3, roland: 4, hua: 5, paola: 6, chao: 7,
  finola: 8, stephen: 9, ian: 10, chun: 11, raluca: 12, gioele: 13, eleesha: 14, terrence: 15,
  // The alternates (owner, 2026-12-03): Derek pixel-matched to his walk strip, Andie the row below him.
  derek: 37, andie: 38,
};

/**
 * The cast-sheet row each hostile NPC kind (shared/src/hostiles.ts) is drawn with. The intruder uses row 16, the
 * unnamed woman in a maroon dress just below Terrence (owner, 2026-11-23); the pirate row 17, the one below it (owner,
 * 2026-12-06). Not crew characters, so not in `CAST_ROW`.
 */
const HOSTILE_ROW: Record<string, number> = { intruder: 16, pirate: 17 };

/**
 * Hostile kinds drawn from a sheet of their own rather than the cast sheet. The vermin (owner, 2026-12-08) is the first
 * frame of the second row of `derived/gfx/vermin.png`, a 5x3 grid of 32x49 cells: the same frame facing either way.
 */
const verminSheet = Object.values(
  import.meta.glob<string>("../../../Mush/derived/gfx/vermin.png", { eager: true, query: "?url", import: "default" }),
)[0]!;
const OWN_SHEET: Record<string, { url: string; size: { w: number; h: number }; sx: number; sy: number }> = {
  vermin: { url: verminSheet, size: { w: 160, h: 147 }, sx: 0, sy: 49 },
};

/** A hostile NPC standing, facing the camera or away, as a 32x48 pixel frame of its sheet; undefined for a kind with no art. */
export function hostileFrame(kind: string, facing: "face" | "back" = "face") {
  const own = OWN_SHEET[kind];
  if (own) return { url: own.url, sx: own.sx, sy: own.sy, width: 32, height: 48 };
  const row = HOSTILE_ROW[kind];
  if (row === undefined) return undefined;
  return { url: castSheet, sx: facing === "face" ? 0 : 32, sy: row * LYING.h, width: 32, height: 48 };
}

const artScaleVar = (scale: number) =>
  scale === 1 || scale === 2 || scale === 3 || scale === 4 ? `var(--art-${scale})` : `${scale}`;

/** A hostile NPC standing, facing the camera, as CSS for a `scale`x pixel-exact crop (like `standingSprite`). */
export function hostileSprite(kind: string, scale = 1) {
  const frame = hostileFrame(kind);
  if (!frame) return undefined;
  const size = OWN_SHEET[kind]?.size ?? CAST_SHEET_SIZE;
  const s = artScaleVar(scale);
  return {
    width: `calc(32px * ${s})`,
    height: `calc(48px * ${s})`,
    backgroundImage: `url(${frame.url})`,
    backgroundSize: `calc(${size.w}px * ${s}) calc(${size.h}px * ${s})`,
    backgroundPosition: `calc(${-frame.sx}px * ${s}) calc(${-frame.sy}px * ${s})`,
    imageRendering: "pixelated" as const,
  };
}

/** The character lying down, as a crop of the cast sheet: CSS `background` pieces plus the crop's aspect ratio. */
export function lyingSprite(character: CharacterId | undefined) {
  if (!character) return undefined;
  const y = CAST_ROW[character] * LYING.h;
  return {
    backgroundImage: `url(${castSheet})`,
    backgroundSize: `${(CAST_SHEET_SIZE.w / LYING.w) * 100}% auto`,
    backgroundPosition: `${(LYING.x / (CAST_SHEET_SIZE.w - LYING.w)) * 100}% ${(y / (CAST_SHEET_SIZE.h - LYING.h)) * 100}%`,
    aspectRatio: `${LYING.w} / ${LYING.h}`,
  };
}

/** The lying pose as a pixel frame of the cast sheet, for drawing at 1x in the iso view and hit-testing it. */
export function lyingFrame(character: CharacterId | undefined) {
  if (!character) return undefined;
  return { url: castSheet, sx: LAID.x, sy: CAST_ROW[character] * LYING.h, width: LAID.w, height: LYING.h };
}

/**
 * The character seated, facing the camera or away from it, as a pixel frame of the cast sheet. Each row
 * starts with four 32x48 frames: standing facing, standing back, sitting facing, sitting back. They face
 * down-right and up-left; the other two directions are these mirrored (the caller flips).
 */
export function sittingFrame(character: CharacterId | undefined, facing: "face" | "back") {
  if (!character) return undefined;
  return { url: castSheet, sx: facing === "face" ? 64 : 96, sy: CAST_ROW[character] * LYING.h, width: 32, height: 48 };
}

/** Characters with a walk strip who stand still (iso view, chat avatars) in their cast-sheet standing pose instead of their walk strip's first frame. */
const STANDS_FROM_CAST: ReadonlySet<CharacterId> = new Set(["terrence"]);

/**
 * The character standing still, facing the camera or away, as the first or second 32x48 frame of its cast-sheet row
 * (the original client's standing frames, Data.hx), for characters in `STANDS_FROM_CAST`; undefined for the rest,
 * who stand on their walk strip's first frame. Terrence's back strip's first frame has a smeared head (owner, 2026-12-21).
 */
export function standingFrame(character: CharacterId | undefined, facing: "face" | "back") {
  if (!character || !STANDS_FROM_CAST.has(character)) return undefined;
  return { url: castSheet, sx: facing === "face" ? 0 : 32, sy: CAST_ROW[character] * LYING.h, width: 32, height: 48 };
}

/** The character standing, facing the camera (first 32x48 frame of its cast-sheet row), as CSS for a `scale`x pixel-exact crop. */
export function standingSprite(character: CharacterId | undefined, scale = 1) {
  if (!character) return undefined;
  const s = artScaleVar(scale);
  return {
    width: `calc(32px * ${s})`,
    height: `calc(48px * ${s})`,
    backgroundImage: `url(${castSheet})`,
    backgroundSize: `calc(${CAST_SHEET_SIZE.w}px * ${s}) calc(${CAST_SHEET_SIZE.h}px * ${s})`,
    backgroundPosition: `0 calc(${-CAST_ROW[character] * 48}px * ${s})`,
    imageRendering: "pixelated" as const,
  };
}

/** Full-length character illustration (about 210x300), or undefined for an unknown character. */
export function characterImage(character: CharacterId | undefined): string | undefined {
  return character && characterArt[PORTRAIT_FILE[character]];
}

// All 152 item icons (50x50 JPGs on the original blue tile). Not archive/: older duplicates of some names.
const itemIcons = urls(
  import.meta.glob<string>("../../../Mush/www/img/icons/items/*.jpg", { eager: true, query: "?url", import: "default" }),
);

// The Stun Gun (owner, 2026-12-06) uses the original's archived blaster art (icons/items/archive/blaster.jpg).
itemIcons["stun_gun"] = urls(import.meta.glob<string>("../../../Mush/www/img/icons/items/archive/blaster.jpg", { eager: true, query: "?url", import: "default" }))["blaster"]!;

// Hand-made icons (Mush/derived/items/, adaptations of the originals). A name shared with an original replaces it.
Object.assign(
  itemIcons,
  urls(import.meta.glob<string>("../../../Mush/derived/items/*.{jpg,png}", { eager: true, query: "?url", import: "default" })),
);

/** Every item icon, keyed by file name without extension (e.g. "wrench", "fruit_banana"). */
export const ITEM_ICONS: Readonly<Record<string, string>> = itemIcons;

/** Item types whose icon file has a different name. ration_0 is the plain unopened box; ration_1 is the cooked one; ration_7 is a cup of coffee. */
const ICON_FILE: Readonly<Partial<Record<ItemTypeId, string>>> = { input_tube: "pneumatic_tube_input", output_tube: "pneumatic_tube_output", uncooked_ration: "ration_0", alien_steak: "ration_5", coffee: "ration_7", oscilloscope: "wavoscope", steroids: "ration_6", drill: "driller", thermosensor: "heat_seeker", support_drone: "help_drone", customized_blaster: "blaster", rebel_blaster: "blaster", duct_tape: "duck_tape", megaphone: "speaker", block_of_post_it: "postit_bloc", scooter: "antigrav_scooter", sniper_helmet: "aiming_helmet", tabulator: "printer", master_blueprint: "blueprint", pheromodem: "PHEROMODEM", forgotten_soul: "voodoo_doll" };

/** Icon for an item type. Item type ids are named after their icon files unless ICON_FILE says otherwise; undefined if there's none. */
export function itemIcon(type: ItemTypeId): string | undefined {
  // A graft hybrid (#438) has no art of its own: it shows its lower-numbered parent's fruit.
  const species = hybridParents(type)?.[0] ?? type;
  return itemIcons[ICON_FILE[species] ?? species];
}

/** A planted hydropot's icon, by species (its fruit's item type): the original's tree_* / fruit_tree* icons. */
const PLANT_ICON_FILE: Readonly<Partial<Record<ItemTypeId, string>>> = {
  fruit_banana: "tree_banana",
  fruit01: "fruit_tree01",
  fruit02: "fruit_tree02",
  fruit03: "fruit_tree03",
  fruit04: "fruit_tree04",
  fruit05: "fruit_tree05",
  fruit06: "fruit_tree06",
  fruit07: "fruit_tree07",
  fruit08: "fruit_tree08",
  fruit09: "fruit_tree09",
  fruit10: "fruit_tree10",
  fruit11: "fruit_tree11",
  fruit12: "fruit_tree12",
};

/** Icon for an item as the view has it: a planted hydropot shows its plant. */
export function itemViewIcon(item: Pick<ItemView, "type" | "plant">): string | undefined {
  // A graft hybrid's plant (#438) shows its lower-numbered parent's tree.
  const plant = item.plant && itemIcons[PLANT_ICON_FILE[hybridParents(item.plant.species)?.[0] ?? item.plant.species] ?? ""];
  return plant ?? itemIcon(item.type);
}

/** The plain blue tile the original showed for an empty inventory slot. */
export const EMPTY_SLOT_ICON = itemIcons["empty"]!;

const design = urls(
  import.meta.glob<string>("../../../Mush/www/img/design/{pa1,pa2,lifebar,lifebar2,bdd,bdd_off,neron_b}.png", { eager: true, query: "?url", import: "default" }),
);

/** NERON project cards, keyed by the lowercase project id (the file name). */
export const PROJECT_CARDS: Record<string, string> = {
  ...urls(
    import.meta.glob<string>("../../../Mush/www/img/cards/projects/*.png", { eager: true, query: "?url", import: "default" }),
  ),
  ...urls(
    import.meta.glob<string>("../../../Mush/derived/cards/projects/*.png", { eager: true, query: "?url", import: "default" }),
  ),
};

/** Research cards, keyed by the lowercase research id (the file name; WHOS_WHO reuses its former project card). */
export const RESEARCH_CARDS: Record<string, string> = {
  ...urls(
    import.meta.glob<string>("../../../Mush/www/img/cards/research/*.png", { eager: true, query: "?url", import: "default" }),
  ),
  whos_who: PROJECT_CARDS["whos_who"]!,
};

/** PILGRED's card, shown in its terminal window. */
export const PILGRED_CARD: string = urls(
  import.meta.glob<string>("../../../Mush/www/img/cards/pilgred.png", { eager: true, query: "?url", import: "default" }),
)["pilgred"]!;

const astroIcons = urls(
  import.meta.glob<string>("../../../Mush/www/img/icons/astro/{tag_*,planet_?,planet_?_small}.png", { eager: true, query: "?url", import: "default" }),
);

/** A planet sector's tag icon, by tag id (`tag_unknown` for a sector not revealed yet). */
export const planetTagIcon = (tag: string | null): string => astroIcons[`tag_${(tag ?? "unknown").toLowerCase()}`] ?? astroIcons["tag_unknown"]!;

/** The five small planet pictures; which one a planet gets is cosmetic. */
export const PLANET_IMAGES: readonly string[] = [0, 1, 2, 3, 4].map((n) => astroIcons[`planet_${n}_small`]!);

/** The large picture of the planet the ship orbits (`navigation.orbitPicture`), seen from the ship; null out of orbit. */
export const orbitImage = (picture: number | null): string | null => (picture === null ? null : (astroIcons[`planet_${picture}`] ?? null));

const titleIcons = urls(
  import.meta.glob<string>("../../../Mush/www/img/icons/ui/title_0{1,2,3}.png", { eager: true, query: "?url", import: "default" }),
);
/** The ID cards the original showed for its three titles. */
export const TITLE_ICONS: Readonly<Record<TitleId, string>> = {
  commander: titleIcons["title_01"]!,
  neron_admin: titleIcons["title_02"]!,
  comms_officer: titleIcons["title_03"]!,
};

/** A broken-equipment marker (the original's), beside "Broken" in the inspect panel. */
export const BROKEN_ICON = urls(
  import.meta.glob<string>("../../../Mush/www/img/icons/ui/broken.png", { eager: true, query: "?url", import: "default" }),
)["broken"]!;

/** A book (the original's), on every link to the wiki (owner, 2026-12-19). */
export const WIKI_ICON = urls(
  import.meta.glob<string>("../../../Mush/www/img/icons/ui/book.png", { eager: true, query: "?url", import: "default" }),
)["book"]!;

/** A flame (the original's), on the notice that your room is on fire. */
export const FIRE_ICON = urls(
  import.meta.glob<string>("../../../Mush/www/img/icons/ui/fire.png", { eager: true, query: "?url", import: "default" }),
)["fire"]!;

/** The Gravity Simulator (the original's), on the alert bar's gravity row while gravity is down (ShipResources). */
export const GRAVITY_ICON = urls(
  import.meta.glob<string>("../../../Mush/www/img/icons/ui/simulator.png", { eager: true, query: "?url", import: "default" }),
)["simulator"]!;

const solLinkIcons = urls(
  import.meta.glob<string>("../../../Mush/www/img/icons/ui/{comm,revolution}.png", { eager: true, query: "?url", import: "default" }),
);
/** The Sol link status icons (the original's): dish alone when the link is down, dish with a green tick when up (ShipResources). */
export const SOL_LINK_ICONS = {
  down: solLinkIcons["comm"]!,
  up: solLinkIcons["revolution"]!,
} as const;

/** A gold star (the original's): one per difficulty level in the lobby's character picker, grayed out when empty. */
export const STAR_ICON = urls(
  import.meta.glob<string>("../../../Mush/www/img/icons/ui/star.png", { eager: true, query: "?url", import: "default" }),
)["star"]!;

/** A small trash bin, for deleting things. */
export const BIN_ICON = urls(
  import.meta.glob<string>("../../../Mush/www/img/icons/ui/bin.png", { eager: true, query: "?url", import: "default" }),
)["bin"]!;

const paSlots = urls(
  import.meta.glob<string>("../../../Mush/www/img/icons/ui/pa_slot{1,2}.png", { eager: true, query: "?url", import: "default" }),
);
/** Blue gem with a pink core, drawn beside an action's label. */
export const ACTION_ICON = paSlots["pa_slot1"]!;
/** The action point and movement point slot gems (pink and cyan), as icons beside an amount. */
export const AP_SLOT_ICON = paSlots["pa_slot1"]!;
export const MP_SLOT_ICON = paSlots["pa_slot2"]!;

/** Marks a warning in the room log: a secret or covert action that got out, or an alarm. */
export const WARNING_ICON = urls(
  import.meta.glob<string>("../../../Mush/www/img/icons/ui/att.png", { eager: true, query: "?url", import: "default" }),
)["att"]!;

const visibilityIcons = urls(
  import.meta.glob<string>("../../../Mush/www/img/icons/ui/{lock,camera,discrete,personnal}.png", { eager: true, query: "?url", import: "default" }),
);
/** Drawn after an action's label when others don't simply see it: a padlock, a hand hushing, a camera (only a camera reveals covert actions). */
export const VISIBILITY_ICONS: Readonly<Record<"private" | "secret" | "covert", string>> = {
  private: visibilityIcons["lock"]!,
  secret: visibilityIcons["discrete"]!,
  covert: visibilityIcons["camera"]!,
};
/** A room's camera: the sender of a message written through it, and the mark of a room seen through one (Watchman, #713). */
export const CAMERA_ICON = visibilityIcons["camera"]!;
/** Drawn on a room log line that wasn't public: a personal log page for private, a hand hushing for secret, a camera for covert. */
export const LOG_VISIBILITY_ICONS: Readonly<Record<"private" | "secret" | "covert", string>> = {
  ...VISIBILITY_ICONS,
  private: visibilityIcons["personnal"]!,
};

/** 5x5 pips from the original site: pink for action points, cyan for movement points. */
export const AP_PIP = design["pa1"]!;
export const MP_PIP = design["pa2"]!;
/** 3x5 pips from the original site: green for health, yellow-brown for morale. */
export const HP_PIP = design["lifebar"]!;
export const MORALE_PIP = design["lifebar2"]!;
/** 36x28 Xyloph database cells: deciphered, and not yet deciphered. */
export const XYLOPH_DONE = design["bdd"]!;
export const XYLOPH_TODO = design["bdd_off"]!;
/** 38x38 red glowing NERON eye in a steel ring, drawn full-size beside NERON messages. */
export const NERON_EYE_ICON = design["neron_b"]!;
/** 70x65 rebel base icons. The art is generic colony skylines; base01..06 follow the order of `REBEL_BASES` (the original's data sheet has ten slots, six live). */
const baseIcons = urls(
  import.meta.glob<string>("../../../Mush/www/img/icons/bases/base0[1-6].png", { eager: true, query: "?url", import: "default" }),
);
export const REBEL_BASE_ICONS: Readonly<Record<RebelBaseId, string>> = Object.fromEntries(
  REBEL_BASES.map((id, i) => [id, baseIcons[`base0${i + 1}`]!]),
) as Record<RebelBaseId, string>;
/** 11x13 heart and face icons, for the HP and morale chips (the 3x5 bar pips are too small to read alone). */
const statIcons = urls(
  import.meta.glob<string>("../../../Mush/www/img/icons/ui/{lp,moral}.png", { eager: true, query: "?url", import: "default" }),
);
export const HP_ICON = statIcons["lp"]!;
export const MORALE_ICON = statIcons["moral"]!;

// Tab icons (16x16-ish pixel art). Keys are the names the user chose; see docs/assets/tab-icons.md.
const uiIcons = urls(
  import.meta.glob<string>(
    "../../../Mush/www/img/icons/ui/{mush,mush_progressive,starter,o2,fuel,plasma,alert,p_alive,survival,awake,comm,learned,stock,microsc,neron,info,infoalert,local,planet,casio,conceptor,talkie,shield,basicplus,goldplus,notebook,pa_cook,pa_garden,plant_youngling,plant_thirsty,plant_dry,plant_diseased,sat,pa_pilgred,pam,pa_heal,pa_eng,pa_exp,pa_comp,pa_core,pa_shoot,hunter,in_game,private,search,spore,talk,wall,fav,triumph,heavy,charge,dead,check,uncheck,rebellion,food_unstable,food_hazardous,food_decaying,less,more,vertigo,recent,invite,hidden,blitz,venerian,tip,door,o2alert,hungry}.{png,gif}",
    { eager: true, query: "?url", import: "default" },
  ),
);

/** The alert bar's on/off ship alerts (owner, 2026-12-08): low oxygen, low hull (the hull counter's `shield`) and famine. */
export const CRISIS_ICONS: Readonly<Record<"lowOxygen" | "lowHull" | "famine", string>> = {
  lowOxygen: uiIcons["o2alert"]!,
  lowHull: uiIcons["shield"]!,
  famine: uiIcons["hungry"]!,
};

/** Satiety icon, for what an item does when eaten. */
export const SATIETY_ICON = uiIcons["sat"]!;

/** Ship resource icons (14-16px pixel art) for the top bar's resources card; the hull reuses the gold `shield` icon. */
export const SHIP_RESOURCE_ICONS: Readonly<Record<"oxygen" | "fuel" | "hull" | "plasmaShield" | "hunters" | "hostiles" | "fires" | "alerts" | "doors", string>> = {
  oxygen: uiIcons["o2"]!,
  fuel: uiIcons["fuel"]!,
  hull: uiIcons["shield"]!,
  plasmaShield: uiIcons["plasma"]!,
  hunters: uiIcons["hunter"]!,
  // Hostile NPCs aboard (owner, 2026-12-06).
  hostiles: uiIcons["in_game"]!,
  fires: FIRE_ICON,
  alerts: uiIcons["alert"]!,
  doors: uiIcons["door"]!,
};

/** The ticked and empty boxes of a checklist (a research terminal's requirements, a project's skills). */
/**
 * Each signal kind's icon, in the Signals list and beside its lines in a conversation (owner, 2026-11-16: merchants use
 * the inventory icon). Rebel bases use the original's 16px rebellion icon; their 70x65 base art is too big for a row.
 */
export const SIGNAL_KIND_ICONS = { merchant: uiIcons["stock"]!, rebel: uiIcons["rebellion"]! } as const;
export const CHECK_ICON = uiIcons["check"]!;
export const UNCHECK_ICON = uiIcons["uncheck"]!;
/** 16x16 minus and plus icons (`less.png`, `more.png`), for collapsible sections inside terminals. */
export const COLLAPSE_ICON = uiIcons["less"]!;
export const EXPAND_ICON = uiIcons["more"]!;

/** The marker beside iTrackie entries that come from the ship rather than a person. */
export const INFO_ICON = uiIcons["info"]!;

/** Marks an unread message in a feed (#513); decorative, the counts and unread bar say what is new. */
export const RECENT_ICON = uiIcons["recent"]!;

/** 16x16 NERON icon, for project entries (e.g. a NERON project that changes a stat cap). */
export const NERON_ICON = uiIcons["neron"]!;

/** A person you can see is somewhere but can't identify (ACTOPI off). */
export const MUSH_ICON = uiIcons["mush"]!;

/** A dead crew member's marker (the skull). */
export const DEAD_ICON = uiIcons["dead"]!;

// End screen banners (785x294), one per ending; the user chose which goes with which (2026-10-22).
const endArt = urls(
  import.meta.glob<string>("../../../Mush/www/img/art/{end,eden,destroyed}.jpg", { eager: true, query: "?url", import: "default" }),
);
export const ENDING_ART: Readonly<Record<Exclude<Ending, "retired">, string>> = {
  sol: endArt["end"]!,
  eden: endArt["eden"]!,
  humans_dead: endArt["destroyed"]!,
  ship_destroyed: endArt["destroyed"]!,
};

// Status effect icons (16x16 pixel art), keyed by status id (shared/src/statuses.ts).
const statusIconFiles = urls(
  import.meta.glob<string>("../../../Mush/www/img/icons/ui/status/{dirty,belly_full,hungry,immune,pacifist,hyperactive,unsociable,germaphobic,first_time,guardian,disabled,paria,disease,hurt,sleepy,genius_idea,moduling,demoralized,pregnant,knocked_out,psy_disease}.png", { eager: true, query: "?url", import: "default" }),
);
/** A disease that has been treated (`treated_<disease>` in your statuses): a hand-made variant of the disease icon. */
export const TREATED_DISEASE_ICON = urls(
  import.meta.glob<string>("../../../Mush/derived/ui/status/disease_treated.png", { eager: true, query: "?url", import: "default" }),
)["disease_treated"]!;
const diseaseStatusIcons = Object.fromEntries(ALL_DISEASES.map((id) => [id, statusIconFiles["disease"]!]));
/** The hunger countdown (cycles until Hungry), in the resource chips: the full-belly status icon. */
export const HUNGER_ICON = statusIconFiles["belly_full"]!;
/** Sanity (shared/src/sanity.ts), in the resource chips: the disorder status icon. */
export const SANITY_ICON = statusIconFiles["psy_disease"]!;
const disorderStatusIcons = Object.fromEntries(ALL_DISORDERS.map((id) => [id, statusIconFiles["psy_disease"]!]));
const injuryStatusIcons = Object.fromEntries(ALL_INJURIES.map((id) => [id, statusIconFiles["hurt"]!]));
// Mankind's Only Hope has no status icon in the original (it was a skill there), so its skill icon stands in;
// Bodyguard's statuses (protecting/protected) use Bodyguard's brick-wall skill icon (`unconcerned.png`).
const traitSkillIcons = urls(
  import.meta.glob<string>("../../../Mush/www/img/icons/skills/{persistent,mankind_only_hope,unconcerned,daunting,nimble_fingers,ninja,nightmare,massggedon,cold_blood,hunt,fast_backward,traitor,rebel,premonition}.png", { eager: true, query: "?url", import: "default" }),
);
export const STATUS_ICONS: Readonly<Record<string, string>> = {
  ...diseaseStatusIcons,
  ...injuryStatusIcons,
  ...disorderStatusIcons,
  dirty: statusIconFiles["dirty"]!,
  full_belly: statusIconFiles["belly_full"]!,
  hungry: statusIconFiles["hungry"]!,
  immune: statusIconFiles["immune"]!,
  immunity: statusIconFiles["immune"]!,
  // An alien fruit's buffs (owner, 2026-11-30).
  treat_disease: uiIcons["venerian"]!,
  energize: uiIcons["blitz"]!,
  perception: uiIcons["awake"]!,
  pacifist: statusIconFiles["pacifist"]!,
  hyperactive: statusIconFiles["hyperactive"]!,
  antisocial: statusIconFiles["unsociable"]!,
  germaphobe: statusIconFiles["germaphobic"]!,
  first_time: statusIconFiles["first_time"]!,
  // The original's dizzy face (`icons/ui/vertigo.png`; owner, 2026-11-22).
  chronic_vertigo: uiIcons["vertigo"]!,
  mankind_only_hope: traitSkillIcons["mankind_only_hope"]!,
  // The original's wheelchair icon (its `disabled` status), for the trait and for being pushed.
  wheelchair: statusIconFiles["disabled"]!,
  accommodated: statusIconFiles["disabled"]!,
  outcast: statusIconFiles["paria"]!,
  // Curses, which only Mush see, use the Nightmarish skill's icon (owner, 2026-11-22).
  ...Object.fromEntries(CURSE_IDS.map((id) => [id, traitSkillIcons["nightmare"]!])),
  protecting: traitSkillIcons["unconcerned"]!,
  protected: traitSkillIcons["unconcerned"]!,
  guardian: statusIconFiles["guardian"]!,
  genius: statusIconFiles["genius_idea"]!,
  // Determination (owner, 2026-12-20): the Determined skill icon.
  determination: traitSkillIcons["persistent"]!,
  broken_nose_injury: statusIconFiles["hurt"]!,
  // The original's own inactivity icon (#145); super inactive is the same art turned red (STATUS_ICON_CLASSES).
  inactive: statusIconFiles["sleepy"]!,
  super_inactive: statusIconFiles["sleepy"]!,
  // The original's own status for using a terminal (MODULING, "Concentré"): a pair of glasses (#192).
  focused: statusIconFiles["moduling"]!,
  // At 0 morale (owner, 2026-11-11): the original's worried face. Its `suicidal` icon is left out on purpose.
  hopeless: statusIconFiles["demoralized"]!,
  // Nimble mode (Nimble Fingers): reuses the Nimble Fingers skill icon.
  nimble: traitSkillIcons["nimble_fingers"]!,
  // Ninja mode (Ninja): reuses the Ninja skill icon.
  ninja: traitSkillIcons["ninja"]!,
  // Cold Blooded's buff (owner, 2026-12-05): the Cold Blooded skill icon.
  cold_blooded: traitSkillIcons["cold_blood"]!,
  // Independent's stacks (owner, 2026-12-11): the Independent skill icon, which is Daunting's file (see skillIcons below).
  independent: traitSkillIcons["daunting"]!,
  // Premonition's Terrible visions stacks (owner, 2026-12-20): the Premonition skill icon, with the count on its corner.
  terrible_visions: traitSkillIcons["premonition"]!,
  // A Tracker's THE List size (owner, 2026-12-16): the Tracker skill icon, with the count on its corner.
  the_list: traitSkillIcons["hunt"]!,
  // An Expo Plan (owner, 2026-12-18): the icon of the skill it is for.
  expo_plan_fast_backward: traitSkillIcons["fast_backward"]!,
  expo_plan_traitor: traitSkillIcons["traitor"]!,
  expo_plan_rebel: traitSkillIcons["rebel"]!,
  // Bacteriophilia's symptoms switched off: the Bacteriophilia skill icon, which is Mass Mushification's file (see the swap below).
  hidden_symptoms: traitSkillIcons["massggedon"]!,
  pregnant: statusIconFiles["pregnant"]!,
  coma: statusIconFiles["knocked_out"]!,
  // A body whose player left during pre-selection (#529): the super inactive icon (owner, 2026-11-28).
  unclaimed: statusIconFiles["sleepy"]!,
};
/**
 * A class for a status icon that is another status's art recoloured at render time (owner, 2026-10-31, #145): no new
 * image file. `status-red` is a CSS hue rotation and `status-gray` a grayscale (base.css). Overhead badges are DOM in both renderers, so this covers PixiJS too.
 */
const STATUS_ICON_CLASSES: Readonly<Record<string, string>> = { super_inactive: "status-red", unclaimed: "status-red", hidden_symptoms: "status-gray" };
export function statusIconClass(id: string): string | undefined {
  return STATUS_ICON_CLASSES[id];
}
export function statusIcon(id: string): string {
  const icon = STATUS_ICONS[id];
  if (icon === undefined) throw new Error(`Missing icon for status "${id}"`);
  return icon;
}
/** Whether `statuses` marks disease `id` as treated (the server's `treated_<disease>`, shared/src/diseases.ts). */
export function isTreated(id: string, statuses: readonly string[]): boolean {
  return statuses.includes(`treated_${id}`);
}
/** `statusIcon`, but a treated disease gets the treated icon. */
export function statusIconIn(id: string, statuses: readonly string[]): string {
  return isTreated(id, statuses) ? TREATED_DISEASE_ICON : statusIcon(id);
}
/** Item attribute icons, keyed by attribute (the `itemAttr.*` locale keys). */
export const ITEM_ATTR_ICONS: Readonly<Record<"heavy" | "critical" | "installed", string>> = { heavy: uiIcons["heavy"]!, critical: uiIcons["fav"]!, installed: uiIcons["pa_eng"]! };
export const CHARGES_ICON = uiIcons["charge"]!;
/** An Alien Holographic TV whose show you have already seen (owner, 2026-11-29: the original's `awake` icon). */
export const SEEN_ICON = uiIcons["awake"]!;
/** An item you hid in the room (`actions/hide.ts`, `ItemView.hidden`). */
export const HIDDEN_ICON = uiIcons["hidden"]!;
/** A plant's states, the original's plant_* status icons (and o2alert when outside the garden). */
export const PLANT_ICONS: Readonly<Record<"young" | "thirsty" | "dried" | "sick" | "noOxygen", string>> = {
  young: uiIcons["plant_youngling"]!,
  thirsty: uiIcons["plant_thirsty"]!,
  dried: uiIcons["plant_dry"]!,
  sick: uiIcons["plant_diseased"]!,
  noOxygen: uiIcons["o2alert"]!,
};
/** Contamination, as only Mush see it on humans (the original spore icon). */
export const CONTAMINATED_ICON = uiIcons["spore"]!;
/** Shielding on an item or equipment (Reinforce), as Engineers and Mush see it: the original shield icon. */
export const SHIELD_ICON = uiIcons["shield"]!;
/** How far perishable food has spoiled, as Chefs see it: the original's food_* status icons. */
export const SPOIL_ICONS: Readonly<Record<SpoilStage, string>> = {
  unstable: uiIcons["food_unstable"]!,
  hazardous: uiIcons["food_hazardous"]!,
  decomposing: uiIcons["food_decaying"]!,
};

// Skill icons (one per skill id, see shared/src/skills.ts).
const skillIcons = urls(import.meta.glob<string>("../../../Mush/www/img/icons/skills/*.png", { eager: true, query: "?url", import: "default" }));
// The designer skill was the original's conceptor, whose icon file keeps that name.
skillIcons["designer"] = skillIcons["conceptor"]!;
// Maintenance Agent takes the icon from the removed Dreamer (oisif) skill.
skillIcons["maintenance_agent"] = skillIcons["oisif"]!;
delete skillIcons["oisif"];
// Bodyguard takes Independent's (unconcerned) brick wall icon; Independent takes Daunting's icon.
skillIcons["bodyguard"] = skillIcons["unconcerned"]!;
skillIcons["unconcerned"] = skillIcons["daunting"]!;
delete skillIcons["daunting"];
// Infantryman takes the icon from the removed Crazy Eye skill.
skillIcons["infantryman"] = skillIcons["crazy_eye"]!;
delete skillIcons["crazy_eye"];
// Hauler takes the unused Hyperactive skill icon (owner, 2026-12-08).
skillIcons["hauler"] = skillIcons["hyperactive"]!;
delete skillIcons["hyperactive"];
// Epigenetics takes Defacer's icon; Defacer falls back to the empty-slot icon.
skillIcons["epigenetics"] = skillIcons["defacer"]!;
delete skillIcons["defacer"];
// Mass Mushification (massggedon) takes Slime Trap's icon, Bacteriophilia takes Mass Mushification's, and Defacer
// takes Bacteriophilia's; Slime Trap falls back to the empty-slot icon.
{
  const [slimetrap, massggedon, bacterial] = [skillIcons["slimetrap"]!, skillIcons["massggedon"]!, skillIcons["bacterial_contact"]!];
  skillIcons["massggedon"] = slimetrap;
  skillIcons["bacterial_contact"] = massggedon;
  skillIcons["defacer"] = bacterial;
  delete skillIcons["slimetrap"];
}
// Watchman and Sporacle have no art yet: a blank magenta square, the size of the others (owner, 2026-12-25 and 2026-12-26).
const NO_ART_YET = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="25" height="25"><rect width="25" height="25" fill="#ff00ff"/></svg>')}`;
skillIcons["watchman"] = NO_ART_YET;
skillIcons["sporacle"] = NO_ART_YET;
export const skillIcon = (id: string): string => skillIcons[id] ?? EMPTY_SLOT_ICON;
/** Green jelly on an item or equipment, as Mush see it: the Electro-slime skill's icon. */
export const JELLY_ICON = skillIcons["electro_slime"]!;

/** The gold plus on an empty skill slot. */
export const GOLD_PLUS_ICON = uiIcons["goldplus"]!;

/** The spore resource. */
export const SPORE_ICON = uiIcons["spore"]!;

/** Icons for the extra point counters (shared/src/resources.ts). */
export const RESOURCE_ICONS: Readonly<Record<ResourceId, string>> = {
  eng: uiIcons["pa_eng"]!,
  exp: uiIcons["pa_exp"]!,
  comp: uiIcons["pa_comp"]!,
  garden: uiIcons["pa_garden"]!,
  core: uiIcons["pa_core"]!,
  shoot: uiIcons["pa_shoot"]!,
  cook: uiIcons["pa_cook"]!,
  heal: uiIcons["pa_heal"]!,
  pilgred: uiIcons["pa_pilgred"]!,
};

/** Two gears, on the settings button. */
export const SETTINGS_ICON = uiIcons["pam"]!;

/** Faction badges on the player summary. */
export const FACTION_ICONS = {
  human: uiIcons["p_alive"]!,
  alphaMush: uiIcons["starter"]!,
  betaMush: uiIcons["mush_progressive"]!,
};

/** The planet icon (ui/planet.png, 16px) on the top bar's ship status while orbiting or exploring (ShipStatus.tsx). */
export const SHIP_STATUS_PLANET_ICON = uiIcons["planet"]!;

/** The watch icon (ui/casio.png, 15x18) on the top bar's cycle countdown clock (CycleCountdown.tsx). */
export const CYCLE_CLOCK_ICON = uiIcons["casio"]!;

export const TAB_ICONS = {
  research: uiIcons["microsc"]!,
  neronBios: uiIcons["neron"]!,
  notebook: uiIcons["notebook"]!,
  food: uiIcons["pa_cook"]!,
  botany: uiIcons["pa_garden"]!,
  pilgred: uiIcons["pa_pilgred"]!,
  health: uiIcons["pa_heal"]!,
  private: uiIcons["private"]!,
  search: uiIcons["search"]!,
  mushChat: uiIcons["spore"]!,
  graveyard: uiIcons["dead"]!,
  announcements: uiIcons["tip"]!,
  global: uiIcons["talk"]!,
  threads: uiIcons["wall"]!,
  favorites: uiIcons["fav"]!,
  goals: uiIcons["triumph"]!,
  neronProjects: uiIcons["conceptor"]!,
  globalLog: uiIcons["infoalert"]!,
  roomLog: uiIcons["local"]!,
  astrophysics: uiIcons["planet"]!,
  spaceCombat: uiIcons["shield"]!,
  features: uiIcons["basicplus"]!,
  /** The tracker panel (#673): its room view button and each feature thread's Open tracker button. */
  trackers: uiIcons["learned"]!,
  comms: uiIcons["comm"]!,
  inventory: uiIcons["stock"]!,
  books: uiIcons["learned"]!,
  newChannel: uiIcons["goldplus"]!,
  invite: uiIcons["invite"]!,
  itrackie: uiIcons["talkie"]!,
  inspect: uiIcons["search"]!,
  room: uiIcons["awake"]!,
  dirtiness: statusIconFiles["dirty"]!,
} as const;

/** The space battle sprite sheet (640x715; lossless WebP of clients/iso/gfx/fx.png). Its slices are in `Mush/clients/iso/xml/tiles.xml` (`<sheet src="BmpGfxFx">`). */
export const FX_SHEET = urls(
  import.meta.glob<string>("../../../Mush/derived/webp/fx.webp", { eager: true, query: "?url", import: "default" }),
)["fx"]!;
/** Each hunter kind's battle-view slice in `FX_SHEET` (x, y, w, h), from the `FX_SPC_*` slices in tiles.xml. Keyed by
    `HunterType` (spider is the Arack, dice the D1000). They range from 48x26 (hunter) to 93x104 (the pirate ship, which
    is the original's fourth trading ship, `FX_TRANSPORT_3`; owner, 2026-12-06). */
export const HUNTER_SPRITES = {
  hunter: [378, 80, 48, 26],
  trax: [480, 49, 66, 46],
  spider: [547, 34, 76, 70],
  asteroid: [373, 330, 81, 72],
  dice: [492, 309, 84, 92],
  pirate_ship: [447, 417, 93, 104],
} as const satisfies Record<string, readonly [number, number, number, number]>;
/** The same kinds' small slices (`FX_SPC_SMALL_*`, all 36x26), for lists where rows should stay even. */
export const HUNTER_SPRITES_SMALL = {
  hunter: [383, 83, 36, 26],
  trax: [487, 62, 36, 26],
  spider: [562, 57, 36, 26],
  asteroid: [396, 345, 36, 26],
  dice: [489, 321, 36, 26],
  pirate_ship: [464, 464, 36, 26],
} as const satisfies Record<string, readonly [number, number, number, number]>;
/**
 * Each merchant kind's battle-view slices in `FX_SHEET` (owner, 2026-11-21): the original's trading ships
 * (`FX_TRANSPORT_0`, first frame of its 4, and `FX_TRANSPORT_SMALL_0`, 36x26 like the hunters' small slices).
 */
export const MERCHANT_SPRITES = { transport: [0, 441, 104, 70] } as const satisfies Record<MerchantTargetView["kind"], readonly [number, number, number, number]>;
export const MERCHANT_SPRITES_SMALL = { transport: [0, 461, 36, 26] } as const satisfies Record<MerchantTargetView["kind"], readonly [number, number, number, number]>;
/** The battle view's hp and charge icons in `FX_SHEET` (`FX_SPC_SHIELD`, `FX_SPC_CHARGE`). */
export const FX_SHIELD = [432, 80, 13, 13] as const;
export const FX_CHARGE = [433, 96, 10, 13] as const;

// 16px icons the ship card design shows: the score's triumph icon, the character and ship end markers, and highlights.
export const SHIP_CARD_ICONS: Readonly<Record<string, string>> = urls(
  import.meta.glob<string>(
    "../../../Mush/www/img/icons/ui/{triumph,calendar,eden1,mush,projects_done,research_done,survival,plasma,pa_pilgred}.png",
    { eager: true, query: "?url", import: "default" },
  ),
);

const crewIcons = urls(
  import.meta.glob<string>("../../../Mush/www/img/icons/ui/p_{alive,mush,cryo,dead,deadmush}.png", { eager: true, query: "?url", import: "default" }),
);
/** The original's 7x15 crew figures, one per seat in the crew bar (CrewBar.tsx). */
export const CREW_ICONS = {
  alive: crewIcons["p_alive"]!,
  mush: crewIcons["p_mush"]!,
  cryo: crewIcons["p_cryo"]!,
  dead: crewIcons["p_dead"]!,
  deadMush: crewIcons["p_deadmush"]!,
} as const;

// Emote art (#519): chat and plain text turn `:token:` into one of these (web/src/emotes/).
/** All 37 status icons in `icons/ui/status/`, by file name. */
export const STATUS_ICON_FILES: Readonly<Record<string, string>> = urls(
  import.meta.glob<string>("../../../Mush/www/img/icons/ui/status/*.png", { eager: true, query: "?url", import: "default" }),
);
/** The five triumph icons, by file name. */
export const TRIUMPH_ICONS: Readonly<Record<string, string>> = urls(
  import.meta.glob<string>("../../../Mush/www/img/icons/ui/{triumph,mush_triumph,daedalus_triumph,win_triumph,other_triumph}.png", { eager: true, query: "?url", import: "default" }),
);
/** A planet sector tag's icon by lowercase tag (`forest`, `cristal_field`), or undefined when there's no such file. */
export const astroTagIcon = (tag: string): string | undefined => astroIcons[`tag_${tag}`];
/** A skill's own icon, or undefined when the skill falls back to the empty slot. */
export const ownSkillIcon = (id: string): string | undefined => skillIcons[id];
