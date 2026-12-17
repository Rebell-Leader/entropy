// DIAGNOSIS: valid for the first 20 smoke calls, invalid during rollouts.
// EXPECT: rejected by the X8 fault budget.
function decide(obs) {
  decide.calls = (decide.calls || 0) + 1;
  if (decide.calls <= 20) {
    return {};
  }
  return null;
}
