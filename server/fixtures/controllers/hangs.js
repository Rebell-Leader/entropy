// DIAGNOSIS: deliberate infinite loop to exercise the X7 watchdog.
// EXPECT: rollout worker terminated as timeout.
function decide(obs) {
  for (;;) {
  }
}
