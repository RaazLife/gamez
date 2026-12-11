import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

const eventHandlerComponents = [
  "game-engagement.tsx",
  "developer-dashboard.tsx",
  "admin-directories.tsx",
  "admin-dashboard.tsx",
  "player-account-page.tsx",
  "developer-account-page.tsx",
];

function readsEventCurrentTarget(node) {
  if (
    ts.isPropertyAccessExpression(node)
    && node.name.text === "currentTarget"
    && ts.isIdentifier(node.expression)
    && node.expression.text === "event"
  ) {
    return true;
  }
  return ts.forEachChild(node, readsEventCurrentTarget);
}

test("form state updaters do not read a synthetic event after its handler returns", () => {
  for (const component of eventHandlerComponents) {
    const source = readFileSync(new URL(`../src/components/${component}`, import.meta.url), "utf8");
    const sourceFile = ts.createSourceFile(component, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const violations = [];

    function visit(node) {
      if (
        ts.isCallExpression(node)
        && ts.isIdentifier(node.expression)
        && node.expression.text.startsWith("set")
        && node.arguments.length > 0
        && ts.isArrowFunction(node.arguments[0])
        && readsEventCurrentTarget(node.arguments[0].body)
      ) {
        violations.push(node);
      }
      ts.forEachChild(node, visit);
    }

    visit(sourceFile);
    assert.equal(
      violations.length,
      0,
      `${component} should capture currentTarget values before scheduling an updater`,
    );
  }
});
