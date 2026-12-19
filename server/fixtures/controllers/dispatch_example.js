// DIAGNOSIS: idle haulers should take the lane with the best cargo per travel tick while avoiding crowded lanes.
// EXPECT: steadier lane flow and fewer low-value dispatches during disruptions.
function decide(obs) {
  return {};
}
function assign(unit, options, obs) {
  var best = null;
  var bestScore = 0;
  for (var i = 0; i < options.length; i++) {
    var option = options[i];
    if (option.unitsOnLane > 3) continue;
    var time = option.toSourceTicks + option.tripTicks;
    if (time <= 0) time = 1;
    var score = option.qty / time;
    if (score > bestScore) {
      bestScore = score;
      best = option.lane;
    }
  }
  return best;
}
