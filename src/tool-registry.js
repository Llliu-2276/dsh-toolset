/**
 * DSH 0.3 separates registry names from the entries visible to an agent.
 * rc.2's restrict() validates against names(scope).restrictable, including
 * preset and conditional entries. This helper is internal to DSH, so fall
 * back to globally inherited entries if that information is unavailable.
 * Never feed agent-local definitions or the PTC entry to restrict().
 */
export function toolNames(tools, agent) {
  if (typeof tools.names === "function") {
    const names = tools.names(agent);
    if (names?.restrictable instanceof Set && names.known instanceof Set) return names;
  }
  const inherited = new Set(tools.getAll().map((tool) => tool.name));
  inherited.delete("run_code");
  return { restrictable: inherited, known: inherited };
}

/** Match the declarations pinned for this step, even if the registry changed. */
export function visibleNames(tools, agent, step) {
  const pinned = step?.agent === agent ? step?.declarations : undefined;
  const entries = pinned ?? tools.getAll(agent);
  return new Set(entries.map((tool) => tool.name));
}
