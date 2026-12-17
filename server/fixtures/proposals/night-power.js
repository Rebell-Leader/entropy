// DIAGNOSIS: night-power: a closure plus night power shortages stall assembly before the mills.
// EXPECT: keep the export chain powered first and use the backup mine only while the battery is high.
function decide(obs) {
  var central = obs.crossings.bridge_central;
  var closed = central !== undefined && !central.open;
  var batteryOk = obs.batteryPct > 60;
  if (!closed) {
    return {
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
      backup: { enabled: false, minBatteryPct: 0 },
    };
  }
  return {
    lanes: [
      { lane: 'cu', weight: 4, minUnits: 0 },
      { lane: 'pl', weight: 10, minUnits: 2 },
      { lane: 'wi', weight: 9, minUnits: 1 },
      { lane: 'ge', weight: 7, minUnits: 0 },
      { lane: 'mo', weight: 10, minUnits: 1 },
      { lane: 'bk', weight: 9, minUnits: 1 },
    ],
    powerOrder: [
      'assembly',
      'mill',
      'refinery',
      'smelter',
      'mine_backup',
      'mine_copper',
      'mine_iron',
      'dock',
    ],
    backup: { enabled: batteryOk, minBatteryPct: 60 },
    routing: 'least_congested',
  };
}
