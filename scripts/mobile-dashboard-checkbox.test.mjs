import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const component = readFileSync(new URL("../src/components/developer-dashboard.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("../src/app/partners.css", import.meta.url), "utf8");

test("developer artwork consent reads the checkbox before scheduling its state update", () => {
  const handlerIndex = component.indexOf("const checked = event.currentTarget.checked;");
  const updateIndex = component.indexOf("setRightsConfirmed((current) => ({ ...current, [game.id]: checked }))", handlerIndex);
  assert.notEqual(handlerIndex, -1);
  assert.ok(updateIndex > handlerIndex);
  assert.doesNotMatch(component, /setRightsConfirmed\([^\n]*event\.currentTarget\.checked/);
});

test("developer dashboard consent controls have mobile-sized touch targets", () => {
  assert.match(styles, /\.developer-artwork-rights input \{[^}]*width: 17px; height: 17px;/);
  assert.match(styles, /@media \(max-width: 560px\) \{[\s\S]*?\.developer-artwork-rights \{ width: 100%; min-height: 48px;/);
});
