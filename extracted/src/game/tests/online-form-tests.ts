import assert from "node:assert/strict";
import {
  creationIssues,
  connectionFailure,
  OnlineRequestError,
} from "../online/client";
let count = 0;
const test = (name: string, fn: () => void) => {
  fn();
  count++;
  console.log(`✅ ${name}`);
};
const valid = {
  name: "Alice",
  tableName: "Table",
  privateTable: false,
  password: "",
  connected: true,
  busy: false,
};
test("Valid authenticated public creation is enabled", () =>
  assert.deepEqual(creationIssues(valid), []));
test("Missing/whitespace name and table name have specific reasons", () => {
  const issues = creationIssues({ ...valid, name: "  ", tableName: "  " });
  assert.equal(issues.length, 2);
  assert(issues.some((i) => i.includes("nom de joueur")));
  assert(issues.some((i) => i.includes("nom de la table")));
});
test("Name alone cannot enable creation; length limits match server", () => {
  assert.equal(creationIssues({ ...valid, tableName: "" }).length, 1);
  assert.equal(
    creationIssues({
      ...valid,
      name: "x".repeat(31),
      tableName: "x".repeat(61),
    }).length,
    2,
  );
});
test("Private table password validates independently", () => {
  for (const password of ["", "short", "x".repeat(129)])
    assert.equal(
      creationIssues({ ...valid, privateTable: true, password }).length,
      1,
    );
  assert.deepEqual(
    creationIssues({ ...valid, privateTable: true, password: "password8" }),
    [],
  );
});
test("Complete form still blocks disconnected/pending server", () => {
  assert(
    creationIssues({ ...valid, connected: false })[0].includes("authentifiée"),
  );
  assert(
    creationIssues({ ...valid, busy: true })[0].includes(
      "requête est en cours",
    ),
  );
});
test("401 explains the expired session and offers an explicit recovery", () => {
  const message = connectionFailure(
    new OnlineRequestError("Session requise. (HTTP 401)", 401),
  );
  assert(message.includes("session"));
  assert(message.includes("Reconnecter"));
  assert(message.includes("401"));
  assert.equal(
    connectionFailure(
      new OnlineRequestError("Serveur indisponible (HTTP 503)", 503),
    ),
    "Serveur indisponible (HTTP 503)",
  );
});
console.log(`Online form: ${count} tests passed`);
