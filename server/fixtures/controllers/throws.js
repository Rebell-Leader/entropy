// DIAGNOSIS: deliberate throw to exercise the X5 smoke test.
// EXPECT: rejected with the thrown message.
function decide(obs) {
  throw 'fixture throws';
}
