// DIAGNOSIS: tries to hide code in a template literal.
// EXPECT: rejected by X3 before compilation.
function decide(obs) {
  var note = `tick ${obs.tick}`;
  return { backup: { enabled: note.length > 0, minBatteryPct: 0 } };
}
