// DIAGNOSIS: south-meter: the south bridge becomes the only route and queues grow after a central closure.
// EXPECT: meter south-bridge load and keep plate and backup copper moving.
function decide(obs) {
  var central = obs.crossings.bridge_central;
  var south = obs.crossings.bridge_south;
  var closed = central !== undefined && !central.open;
  var southQueue = south === undefined ? 0 : south.queue;
  if (!closed) {
    return {
      routing: southQueue >= 3 ? 'least_congested' : 'shortest',
      avoid: southQueue >= 3 ? ['bridge_south'] : [],
    };
  }
  return {
    lanes: [
      { lane: 'cu', weight: southQueue >= 4 ? 2 : 5, minUnits: 0 },
      { lane: 'pl', weight: 9, minUnits: 2 },
      { lane: 'wi', weight: 8, minUnits: 1 },
      { lane: 'ge', weight: 7, minUnits: 0 },
      { lane: 'mo', weight: 9, minUnits: 1 },
      { lane: 'bk', weight: 8, minUnits: 1 },
    ],
    backup: { enabled: obs.batteryPct > 50, minBatteryPct: 55 },
    routing: 'least_congested',
    avoid: southQueue >= 6 ? ['bridge_south'] : [],
  };
}
