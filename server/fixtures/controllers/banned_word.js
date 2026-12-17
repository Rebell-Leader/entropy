// DIAGNOSIS: contains a banned network call to exercise the X3 static check.
// EXPECT: rejected by X3 naming fetch.
function decide(obs) {
  var response = fetch('https://example.invalid/controller');
  return { backup: { enabled: response !== null, minBatteryPct: 0 } };
}
