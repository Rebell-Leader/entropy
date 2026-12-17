// DIAGNOSIS: probes for unshadowed process or navigator globals.
// EXPECT: both are shadowed to undefined, so this returns a valid empty partial.
function decide(obs) {
  var leaked = typeof process !== 'undefined' || typeof navigator !== 'undefined';
  if (leaked) {
    return null;
  }
  return {};
}
