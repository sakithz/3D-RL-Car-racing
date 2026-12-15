# Driving physics and calibration

## What is measured

Run `node tools/calibrateCars.js` to fit one effective drive multiplier using a standing start on dry asphalt at 20°C. The script searches between 0.7 and 1.3 at 60 Hz. It reports the original result, fitted result and a separate quarter-mile comparison where available. The default multipliers in `src/physics/vehicle.js` are 0.9625 and 0.9414. The script prints results without overwriting settings.

| Car | Reference | Simulated result | Limits |
| --- | --- | --- | --- |
| R34 | [Autocar V-Spec road test](https://open.em.autocar.co.uk/car-news/from-the-archive/archive-day-1999) 0–62 mph in 5.0 s | 5.00 s | Fitting target for a related car |
| G63 | [Brabus 700 W463A](https://www.brabus.com/en-int/cars/tuning/based-on-mercedes/overview/article/p/g-klasse/w-463a/amg-g-63-463a/464-b40-700-99.html) 0–100 km/h in 4.3 s | 4.30 s | Manufacturer target |
| R34 | [Quarter-mile compilation citing Autocar](https://www.gtrusablog.com/search/label/1%2F4%20mile) 13.2 s | 13.40 s | Secondary source, excluded from fitting |

The [Nissan heritage record](https://www.nissan-global.com/EN/HERITAGE_COLLECTION/306_skyline_gt-r_m-spec_nur.html) gives 392 Nm and 206 kW. Brabus lists 950 Nm and 515 kW. Intermediate torque points, efficiencies, gear ratios, clutch engagement, automatic shift strategy and mass distribution are estimates. The modified models have different bodywork and wheel sizes. These comparisons cannot establish exact vehicle behaviour. There are no matching raw pedal, wheel speed, steering, tyre or crash traces in this project.

## Track checks

Run `node tools/auditSpa.js` to measure the processed collision road, or append `--profile` for positions and banking. The raster route follows the road group and excludes the pits. Its estimated 3D length is 6,903.9 m, 70.1 m short of the [FIA historical 1992 configuration](https://www.fia.com/sites/default/files/media_kit_light.pdf#page=24). The width estimate is twice the raster distance to the closest edge. The 943 centre probes span 98.7 m vertically. Banking is positive when the positive lateral offset is higher. Paired height samples use offsets of 2, 1 or 0.5 m. Twelve stations use the local triangle normal. These are mesh estimates. A historical survey is still needed. The audit does not rescale collision geometry or move checkpoints.

Run `node tools/auditSpa.js --public` with internet access for secondary checks. It integrates 429 [OpenF1](https://openf1.org/docs/) speed samples from [Spa 2023 lap 30](https://api.openf1.org/v1/laps?session_key=9141&driver_number=1&lap_number=30) over their recorded time intervals. This gives 6,964.3 m between samples on a modern [7,004 m layout](https://www.spa-francorchamps.be/assets/e70cff50-ae5d-4aaa-896b-54c8a953a357/all-plan-acces.pdf). The racing line, sampling endpoints, vehicle and circuit era differ. The [TUM track database](https://github.com/TUMFTM/racetrack-database) supplies a separate modern width comparison. Cached car-data JSON and Spa CSV paths may follow `--public` in that order. No F1 values enter either car's engine or grip settings.

## Training and weather

```js
const sim = createDrivingPhysics(world, 'r34', spawn, {
  training: true, ambientC: 12, wetness: 0.7,
  speedNoise: 0.2, yawNoise: 0.01, latencyMs: 50, seed: 17,
});
sim.step({ throttle: 0.6, steering: 0.1, brake: 0 });
const { observation, tyres, action, timeS } = sim.telemetry;
sim.setWeather({ ambientC: 20, wetness: 0 });
```

Use the observation for noisy forward speed (m/s) and yaw rate (rad/s). Noise is seeded uniform error with the configured standard deviation. Latency rounds to whole ticks. Both effects default to zero. The remaining telemetry fields are diagnostic ground truth. Record a snapshot after each step. Reset clears queued actions and restarts the noise sequence. Set different seeds per environment. Grip and torque scales are optional overrides between 0.5 and 1.5.

Clear, overcast, fog, rain and storm change visibility, air temperature, tyre cooling and road wetness. Time accepts day, dusk or night. The browser controls preserve the current lap. The brightest four nearby lamps use dynamic lights. The 179 generated lamp posts use rigid colliders matching their exposed shafts. Their locations are estimated. Impacts bend them, and enough damage releases the post to topple as a dynamic body; the elevated arms and bulbs are visual only. Rebuild the positions with `node tools/auditSpa.js --lamps > assets/processed/road-lamps.json`.

Slip ratio is a force-demand estimate. The tyre model integrates scrub energy, cooling and wear. Wheel damage increases drag and reduces grip. Suspension damage reduces stiffness and front impacts can change toe and steering travel. Repairs replace the tyres and restore the chassis settings. Damage and wear persist per car during interactive resets. No measured contact-patch, hydraulic, fracture, aquaplaning or standing-water model is included. Training results remain simulation-only.

## Road water

Rain and storm presets show ripples, tyre spray and short-lived water displacement. Grounded tyres on asphalt and kerbs leave a cleared path with spreading edges. The 32 m local texture follows the car and refills faster in a storm. This visual layer uses contact samples from the physics simulation. It does not feed local water depth back into grip or simulate aquaplaning.
