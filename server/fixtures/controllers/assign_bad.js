// DIAGNOSIS: assign returns a lane id that is not in the eligible options after the smoke snapshot.
// EXPECT: rejected by the X8 fault budget for assign faults.
function decide(obs) {
  return {};
}
function assign(unit, options, obs) {
  if (obs.tick > 2400) return 'not_a_lane';
  return options.length > 0 ? options[0].lane : null;
}
