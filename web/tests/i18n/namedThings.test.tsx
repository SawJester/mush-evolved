// @vitest-environment jsdom
//
// How a log line writes a thing with a name (#965): "Bob the Banana Plant", with only the name in bold.

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LogText } from "../../src/emotes/LogText.tsx";
import i18n, { loadGameLocale } from "../../src/i18n/index.ts";

type Entry = Parameters<typeof LogText>[0]["entry"];

await loadGameLocale();

const html = async (locale: string, key: string, params: Entry["params"]): Promise<string> => {
  await i18n.changeLanguage(locale);
  return renderToStaticMarkup(<LogText entry={{ key, ...(params && { params }) }} />);
};
const text = async (locale: string, key: string, params: Entry["params"]): Promise<string> =>
  (await html(locale, key, params)).replace(/<[^>]+>/g, "").replaceAll("&#x27;", "'");

const CAT = { item: "body_cat" };
const DALEK = { item: "support_drone", itemName: "Dalek" };
const ROBBIE = { item: "support_drone", itemName: "Robbie", itemSerial: 42 };
const BOB = { item: "tree_pot", itemName: "Bob", itemSpecies: "fruit_banana" };
const ZAP = { item: "customized_blaster", itemName: "Zap" };

describe("a named thing in a log line", () => {
  it.each([
    ["en", CAT, "Chun picked up Schrödinger the Cat."],
    ["en", DALEK, "Chun picked up Dalek the Support Drone."],
    ["en", ROBBIE, "Chun picked up Robbie #42 the Support Drone."],
    ["en", BOB, "Chun picked up Bob the Banana Plant."],
    ["en", ZAP, "Chun picked up Zap the Blaster."],
    ["en", { ...ZAP, item: "rebel_blaster" }, "Chun picked up Zap the Blaster."],
    ["en", { item: "tree_pot", itemName: "Bob" }, "Chun picked up Bob the Hydropot."],
    ["fr", CAT, "Chun a pris : Schrödinger le Chat."],
    ["fr", DALEK, "Chun a pris : Dalek le Drone de soutien."],
    ["fr", BOB, "Chun a pris : Bob le Plant (Banane)."],
    ["fr", ZAP, "Chun a pris : Zap le Blaster."],
    ["es", CAT, "Chun tomó: Schrödinger el Gato."],
    ["es", DALEK, "Chun tomó: Dalek el Dron de apoyo."],
    ["es", BOB, "Chun tomó: Bob la Planta (Plátano)."],
    ["es", ZAP, "Chun tomó: Zap el Bláster."],
  ])("%s: %o", async (locale, item, line) => {
    expect(await text(locale, "pickedUp", { name: "chun", ...item })).toBe(line);
  });

  it("reads as a name, then a kind, in its own lines, its plant's and its fire's", async () => {
    expect(await text("en", "namedPlantMatured", { plant: "Bob", item: "fruit_banana" })).toBe("Bob the Banana Plant has reached maturity! At last!");
    expect(await text("en", "fireKilledPlant", { item: "fruit_banana", itemName: "Bob", itemSpecies: "fruit_banana" })).toBe("The fire killed Bob the Banana Plant... sniff!");
    expect(await text("fr", "plantDied", { item: "fruit_banana", itemName: "Bob", itemSpecies: "fruit_banana" })).toBe("Bob le Plant (Banane) a succombé à sa maladie...");
    expect(await text("en", "catLeft", { room: "COMMAND_CENTER" })).toBe("Schrödinger the Cat left for: Bridge.");
    expect(await text("en", "itemBroken", ROBBIE)).toBe("Robbie #42 the Support Drone has been broken!");
    expect(await text("en", "BLASTER_BREAK_WEAPON", { name: "chun", ...ZAP })).toBe("Click... click... Zap the Blaster has jammed on Chun.");
    expect(await text("fr", "droneRepairedItem", { drone: "Dalek", ...ZAP })).toBe(
      "La dernière tentative de Dalek le Drone de soutien pour réparer Zap le Blaster s'est avérée fructueuse.",
    );
    expect(await text("es", "sabotagedItem", { name: "chun", ...ZAP })).toBe(
      "Qué extraño, Chun anda trasteando con Zap el Bláster, que suelta un hilillo de humo...",
    );
  });

  it("uses the short name the second time", async () => {
    expect(await text("en", "droneUpgraded", { name: "chun", drone: "Dalek", upgrade: "turbo" })).toMatch(/^Chun works poor Dalek the Support Drone over .* Dalek receives the /);
    expect(await text("en", "droneUpgraded", { name: "chun", drone: "Robbie", serial: 42, upgrade: "turbo" })).toMatch(/ Robbie #42 receives the /);
  });

  it("calls a renamed drone by its type when a ninja upgrades it", async () => {
    expect(await text("en", "droneUpgradedUnnamed", { name: "someone", item: "support_drone", upgrade: "turbo" })).toMatch(/^Someone works the poor Support drone over a bit\./);
  });

  it("has only the name in bold, exactly as typed", async () => {
    expect(await html("en", "pickedUp", { name: "chun", ...ZAP, itemName: ":mush: <b>x</b>" })).toBe(
      "<strong>Chun</strong> picked up <strong>:mush: &lt;b&gt;x&lt;/b&gt;</strong> the Blaster.",
    );
  });

  it("leaves things without a name, iTrackies and older entries as they were", async () => {
    expect(await text("en", "pickedUp", { name: "chun", item: "customized_blaster" })).toBe("Chun picked up the Customized Blaster.");
    expect(await text("en", "pickedUp", { name: "chun", item: "support_drone" })).toBe("Chun picked up the Support drone.");
    expect(await text("en", "wateredPlant", { name: "chun", item: "fruit_banana" })).toBe("Chun lovingly waters a Banana plant.");
    expect(await text("en", "wateredNamedPlant", { name: "chun", plant: "Bob" })).toBe("Chun lovingly waters Bob.");
    expect(await text("en", "tubeArrived", { item: "itrackie", owner: "chun" })).toBe("An item has been transported: Chun's iTrackie.");
  });
});
