// DIAGNOSIS: central bridge closure or queue starves the river lanes; shift haulers to plates, wire, gear, modules and the eastern backup mine.
// EXPECT: at least half of the closure export loss recovered without draining the battery.
function decide(obs) {
  var central = obs.crossings.bridge_central;
  var south = obs.crossings.bridge_south;
  var centralBlocked = !central || !central.open || central.queue >= 2;
  var southBlocked = south && south.queue >= 4;
  var batteryOk = obs.batteryPct > 45;

  return {
    lanes: [
      { lane: 'cu', weight: centralBlocked ? 4 : 7, minUnits: centralBlocked ? 0 : 1 },
      { lane: 'pl', weight: centralBlocked ? 10 : 6, minUnits: centralBlocked ? 2 : 0 },
      { lane: 'wi', weight: 8, minUnits: 1 },
      { lane: 'ge', weight: 6, minUnits: 0 },
      { lane: 'mo', weight: 9, minUnits: 1 },
      { lane: 'bk', weight: centralBlocked ? 8 : 0, minUnits: centralBlocked ? 1 : 0 },
    ],
    powerOrder: [
      'assembly',
      'mill',
      'refinery',
      'smelter',
      'mine_copper',
      'mine_iron',
      'mine_backup',
      'dock',
    ],
    backup: { enabled: centralBlocked && batteryOk, minBatteryPct: 55 },
    routing: centralBlocked ? 'least_congested' : 'shortest',
    avoid: southBlocked ? ['bridge_south'] : [],
  };
}
