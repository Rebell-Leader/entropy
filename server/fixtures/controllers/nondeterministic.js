// DIAGNOSIS: stateful call counter makes repeated rollouts differ.
// EXPECT: rejected by the X6 determinism check.
function decide(obs) {
  decide.calls = (decide.calls || 0) + 1;
  return {
    lanes: [{ lane: 'cu', weight: decide.calls % 7, minUnits: 0 }],
  };
}
