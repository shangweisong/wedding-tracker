/**
 * Sort order for a guest list: main guests by name, each followed by the additional
 * guests they registered, also by name. `guests` is everyone, so a party stays
 * together in its usual place even when a filter hides its main guest.
 */
export function byParty(guests) {
  const byId = new Map(guests.map((g) => [g.id, g]));
  const mainOf = (g) => byId.get(g.primary_guest_id) || g;
  return (a, b) => {
    const [mainA, mainB] = [mainOf(a), mainOf(b)];
    return mainA.name.localeCompare(mainB.name)
      || String(mainA.id).localeCompare(String(mainB.id)) // two main guests with one name
      || (a !== mainA) - (b !== mainB)
      || a.name.localeCompare(b.name);
  };
}
