// DIAGNOSIS: backup-first: central closure starves copper; switch to the eastern backup mine first.
// EXPECT: copper keeps flowing without the river crossing, plate stays prioritized.
function decide(obs) {
  var central = obs.crossings.bridge_central;
  var closed = central !== undefined && !central.open;
  if (!closed) {
    return {
      lanes: [
        { lane: 'cu', weight: 7, minUnits: 1 },
        { lane: 'pl', weight: 6, minUnits: 0 },
        { lane: 'wi', weight: 8, minUnits: 1 },
        { lane: 'ge', weight: 6, minUnits: 0 },
        { lane: 'mo', weight: 9, minUnits: 1 },
        { lane: 'bk', weight: 0, minUnits: 0 },
      ],
    };
  }
  return {
    lanes: [
      { lane: 'cu', weight: 0, minUnits: 0 },
      { lane: 'pl', weight: 10, minUnits: 2 },
      { lane: 'wi', weight: 8, minUnits: 1 },
      { lane: 'ge', weight: 6, minUnits: 0 },
      { lane: 'mo', weight: 9, minUnits: 1 },
      { lane: 'bk', weight: 10, minUnits: 1 },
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
    backup: { enabled: obs.batteryPct > 45, minBatteryPct: 55 },
    routing: 'least_congested',
  };
}
