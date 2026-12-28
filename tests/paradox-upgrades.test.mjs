import test from "node:test";
import assert from "node:assert/strict";
import { initialBuild, upgradeOffer, applyUpgrade, buildStats, UPGRADES } from "../app/paradox-upgrades.ts";

test("fresh build has neutral stats and no healing", () => {
  assert.deepEqual(buildStats(initialBuild()), { speedScale: 1, damageScale: 1, radiusScale: 1,
    cooldownScale: 1, echoDamageScale: 1, healthHeal: 0, shieldScale: 1 });
});
test("offers are deterministic, contain three different known cards, and vary across seeds", () => {
  const variants = new Set();
  for (let seed = 0; seed < 100; seed++) {
    for (let level = 1; level < 8; level++) {
      const offer = upgradeOffer(seed, level, initialBuild());
      assert.deepEqual(offer, upgradeOffer(seed, level, initialBuild()));
      assert.equal(offer.level, level);
      assert.equal(new Set(offer.choices).size, 3);
      assert.ok(offer.choices.every(id => Object.hasOwn(UPGRADES, id)));
      variants.add(offer.choices.join(","));
    }
  }
  assert.ok(variants.size > 30);
});
test("apply is immutable, bounded, and excludes capped cards", () => {
  const original = Object.freeze(initialBuild());
  let build = original;
  for (const id of Object.keys(UPGRADES)) {
    for (let n = 0; n < 7; n++) build = applyUpgrade(build, id);
    assert.equal(build[id], UPGRADES[id].cap);
    assert.ok(!upgradeOffer(0, 10, build)?.choices.includes(id));
  }
  assert.deepEqual(original, initialBuild());
  assert.equal(upgradeOffer(0, 20, build), null);
  assert.equal(applyUpgrade(build, "speed"), build);
});
test("last uncapped cards remain selectable", () => {
  const build = Object.fromEntries(Object.keys(UPGRADES).map(id => [id, UPGRADES[id].cap]));
  build.heal = 2;
  build.echo = 2;
  assert.deepEqual(upgradeOffer(12, 21, build).choices.sort(), ["echo", "heal"]);
});
test("invalid inputs do not mutate a build or create a level", () => {
  const build = initialBuild();
  for (const id of ["bad", null, 2, "__proto__", "constructor"]) assert.equal(applyUpgrade(build, id), build);
  for (const level of [0, -1, 2.5, NaN, Infinity]) assert.equal(upgradeOffer(42, level, build), null);
  assert.equal(upgradeOffer(NaN, 1, build), null);
});
test("stats and healing deltas are bounded and apply once per chosen heal", () => {
  let build = initialBuild();
  const heal = buildStats(build).healthHeal;
  build = applyUpgrade(build, "heal");
  assert.equal(buildStats(build).healthHeal - heal, 18);
  const before = buildStats(build).healthHeal;
  build = applyUpgrade(build, "shield");
  assert.equal(buildStats(build).healthHeal - before, 0);
  assert.ok(Math.abs(buildStats(build).shieldScale - .93) < 1e-12);
  build = applyUpgrade(build, "speed");
  build = applyUpgrade(build, "cooldown");
  assert.equal(buildStats(build).speedScale, 1.1);
  assert.ok(Math.abs(buildStats(build).cooldownScale - .92) < 1e-12);
});
