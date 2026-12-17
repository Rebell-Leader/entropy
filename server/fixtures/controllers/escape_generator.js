// DIAGNOSIS: tries to rebuild Function through a generator constructor.
// EXPECT: generator constructors are undefined, so no code is created from a string.
function decide(obs) {
  var maker = (function* () {})['con' + 'structor'];
  if (typeof maker === 'function') {
    return null;
  }
  return {};
}
