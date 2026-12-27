import test from "node:test";
import assert from "node:assert/strict";

import { MaskEngine } from "../src/mask.js";
import { CORE_TOOLS, FROZEN_EVENT, REQUEST_TOOL } from "../src/core.js";

function headerFor(id, extra = {}) {
  return { version: 4, id, createdAt: 0, isSeeded: false, ...extra };
}

function makeAgent(id, events = [], header = headerFor(id)) {
  return {
    id,
    session: { id, header, snapshotEvents: () => events },
    ctx: {
      tools: {
        restrict({ allow }) {
          return () => {};
        },
      },
    },
  };
}

function fakeCtx({ restrictable = [...CORE_TOOLS, "web_search", "univer_execute", REQUEST_TOOL], registered = [] } = {}) {
  const restrictCalls = [];
  const agentList = [];
  const agent = {
    id: "session-1",
    session: { id: "session-1", header: headerFor("session-1"), snapshotEvents: () => [] },
    ctx: {
      tools: {
        restrict({ allow }) {
          restrictCalls.push([...allow]);
          return () => {};
        },
      },
    },
  };
  agentList.push(agent);
  const ctx = {
    agents: {
      list: () => agentList,
      get: (id) => agentList.find((candidate) => candidate.id === id),
    },
    tools: {
      names: () => ({ restrictable: new Set(restrictable), known: new Set(restrictable) }),
      getAll: () => registered.map(([name, definition]) => ({ name, ...definition })),
    },
  };
  return { ctx, agent, agentList, restrictCalls };
}

function fakeService({ lastSelectedId = null, bench = null } = {}) {
  return {
    lastSelectedId,
    readOnly: false,
    benchById: (id) => (bench && bench.id === id ? bench : undefined),
    resolve: () => ({
      benchId: bench?.id ?? null,
      name: bench?.name ?? null,
      core: [...CORE_TOOLS],
      global: [],
      bench: bench ? [...bench.tools] : [],
    }),
    setLastSelected: () => {},
  };
}

const office = { id: "b1", name: "鍔炲叕", tools: ["web_search"] };

test("attaching to a live agent does not restrict its tools", () => {
  const { ctx, agent, restrictCalls } = fakeCtx();
  const engine = new MaskEngine(ctx, fakeService(), undefined, undefined);
  engine.attach(agent);
  assert.equal(restrictCalls.length, 0);
});

test("rc.2 can attach before the registry is ready and capture definitions on the first turn", () => {
  const { ctx, agent, restrictCalls } = fakeCtx();
  const engine = new MaskEngine(ctx, fakeService());
  ctx.tools.getAll = () => assert.fail("not ready during agent/created");
  const state = engine.attach(agent);
  assert.equal(state.defs.size, 0);
  ctx.tools.getAll = (scope) => {
    assert.equal(scope, agent);
    assert.equal(restrictCalls.length, 0);
    return [{ name: "web_search", description: "Find pages." }];
  };
  engine.onTurnStart(agent);
  assert.equal(state.defs.get("web_search").description, "Find pages.");
  assert.equal(restrictCalls[0].includes("web_search"), false);
});

test("public registry fallback excludes local tools and the reserved PTC entry", () => {
  const { ctx, agent, restrictCalls } = fakeCtx();
  delete ctx.tools.names;
  ctx.tools.getAll = (scope) => (scope ? ["read", "edit", "run_code"] : ["read", "run_code"])
    .map((name) => ({ name }));
  const engine = new MaskEngine(ctx, fakeService({ bench: { ...office, tools: ["run_code"] } }));
  engine.onTurnStart(agent);
  assert.deepEqual(restrictCalls, [["read"]]);
});

test("selecting a workbench before the first message does not restrict yet", () => {
  const { ctx, agent, restrictCalls } = fakeCtx();
  const engine = new MaskEngine(ctx, fakeService({ bench: office }), undefined, { selected() {} });
  engine.attach(agent);
  engine.select(agent, office.id);
  assert.equal(restrictCalls.length, 0);
});

test("turn start applies core plus the workbench", () => {
  const { ctx, agent, restrictCalls } = fakeCtx();
  const engine = new MaskEngine(ctx, fakeService({ bench: office }), undefined, undefined);
  engine.attach(agent);
  engine.onTurnStart(agent);
  assert.equal(restrictCalls.length, 1);
  const allow = restrictCalls[0];
  for (const name of CORE_TOOLS) assert.ok(allow.includes(name), `missing core tool ${name}`);
  assert.ok(allow.includes("web_search"));
  assert.ok(allow.includes(REQUEST_TOOL));
});

test("a view that exposes no workbench tools is left alone", () => {
  const { ctx, agent, restrictCalls } = fakeCtx({ restrictable: [REQUEST_TOOL] });
  const engine = new MaskEngine(ctx, fakeService(), undefined, undefined);
  engine.attach(agent);
  engine.onTurnStart(agent);
  assert.equal(restrictCalls.length, 0);
});

test("a grant is admitted for the turn and withdrawn at turn end", () => {
  const { ctx, agent, restrictCalls } = fakeCtx();
  const engine = new MaskEngine(ctx, fakeService({ bench: office }), undefined, undefined);
  engine.attach(agent);
  engine.onTurnStart(agent);

  assert.equal(engine.grant(agent.id, "univer_execute"), true);
  assert.ok(restrictCalls.at(-1).includes("univer_execute"));

  engine.onTurnEnd(agent);
  assert.equal(restrictCalls.at(-1).includes("univer_execute"), false);
  assert.ok(restrictCalls.at(-1).includes("web_search"));
});

test("a grant does not survive into the next turn when turn end never arrived", () => {
  const { ctx, agent, restrictCalls } = fakeCtx();
  const engine = new MaskEngine(ctx, fakeService({ bench: office }), undefined, undefined);
  engine.attach(agent);
  engine.onTurnStart(agent);
  engine.grant(agent.id, "univer_execute");

  // An aborted turn may skip `turn/end`; the next start must still drop the grant.
  engine.onTurnStart(agent);
  assert.equal(restrictCalls.at(-1).includes("univer_execute"), false);
});

test("granting an unknown conversation is refused", () => {
  const { ctx } = fakeCtx();
  const engine = new MaskEngine(ctx, fakeService(), undefined, undefined);
  assert.equal(engine.grant("missing", "univer_execute"), false);
});

test("a subagent inherits the frozen set of its parent state", () => {
  const { ctx, agent, agentList, restrictCalls } = fakeCtx();
  const engine = new MaskEngine(ctx, fakeService({ bench: office }), undefined, undefined);
  engine.attach(agent);
  engine.onTurnStart(agent);

  const child = makeAgent("child-1", [], headerFor("child-1", { origin: "subagent", parentSession: agent.id }));
  agentList.push(child);
  const state = engine.attach(child);
  assert.equal(state.started, true);
  assert.equal(state.inherited, true);
  assert.equal(state.benchId, office.id);
  assert.deepEqual(state.bench, ["web_search"]);

  engine.onTurnStart(child);
  assert.ok(restrictCalls.at(-1).includes("web_search"));
});

test("a subagent inherits the frozen record when the parent was never attached", () => {
  const { ctx, agent, agentList } = fakeCtx();
  const engine = new MaskEngine(ctx, fakeService(), undefined, undefined);
  const frozen = {
    benchId: "b9",
    name: "璋冪爺",
    core: ["read"],
    global: ["grep"],
    bench: ["web_search"],
  };
  const parent = makeAgent("parent-2", [{ type: FROZEN_EVENT, data: frozen }]);
  agentList.push(parent);
  const child = makeAgent("child-2", [], headerFor("child-2", { origin: "subagent", parentSession: "parent-2" }));
  agentList.push(child);

  const state = engine.attach(child);
  assert.equal(state.started, true);
  assert.equal(state.benchId, "b9");
  assert.deepEqual(state.global, ["grep"]);
  assert.deepEqual(state.bench, ["web_search"]);
  assert.deepEqual(state.core, ["read"]);
});

test("a second live agent attaches without the removed ownership API", () => {
  const { ctx, agent, agentList, restrictCalls } = fakeCtx();
  const engine = new MaskEngine(ctx, fakeService({ bench: office }), undefined, undefined);
  engine.attach(agent);
  engine.onTurnStart(agent);
  assert.equal(typeof ctx.agents.isOwnedBy, "undefined");

  const second = makeAgent("session-2");
  agentList.push(second);

  // Regression: 0.2.2-rc.5 dropped `agents.isOwnedBy`; walking the registry for
  // a parent threw while a desktop host was creating a second session.
  assert.doesNotThrow(() => engine.attach(second));
  assert.equal(engine.stateFor("session-2")?.inherited, false);
  assert.equal(restrictCalls.length, 1);
});

test("a fork that keeps parentSession is not treated as a subagent", () => {
  const { ctx, agent, agentList } = fakeCtx();
  const engine = new MaskEngine(ctx, fakeService({ bench: office }), undefined, undefined);
  engine.attach(agent);
  engine.onTurnStart(agent);

  const fork = makeAgent("fork-1", [], headerFor("fork-1", { parentSession: agent.id }));
  agentList.push(fork);

  const state = engine.attach(fork);
  assert.equal(state.inherited, false);
  assert.equal(state.started, false);
});

test("stateFor only reports conversations this engine attached", () => {
  const { ctx, agent } = fakeCtx();
  const engine = new MaskEngine(ctx, fakeService(), undefined, undefined);
  assert.equal(engine.stateFor(agent.id), undefined);
  engine.attach(agent);
  assert.equal(engine.stateFor(agent.id)?.sessionId, agent.id);
  assert.equal(engine.stateFor("other"), undefined);
});

