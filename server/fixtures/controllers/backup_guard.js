// DIAGNOSIS: backup copper mine drains the battery if left on through the night.
// EXPECT: backup mine runs only when the battery is comfortably above the guard threshold.
function decide(obs) {
  var batteryPct = obs.batteryPct;
  var backupEnabled = batteryPct > 60;
  return {
    backup: { enabled: backupEnabled, minBatteryPct: 55 },
  };
}
