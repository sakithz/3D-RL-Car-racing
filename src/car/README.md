# Part 4 · Car physics

Use one car at a time. Run `npm run dev` and open the local URL for the parked R34. Use `?car=g63` for the G63, `?overview` for the original viewer or `?plane` for the flat surface. The car stays parked until throttle or reverse is pressed. Releasing the pedals applies gentle braking. Grass and gravel are drivable. Going beyond the recovery limit or tipping over returns the car to its last checkpoint. Release the pedals before driving again.

Press I to toggle the driver’s seat in either vehicle. Drag to orbit the moving car, scroll to zoom, and press F to resume the chase camera. Select either car while driving to switch models without restarting the lap. Run `npm run car:measure` from the repository root to rebuild [car-measurements.json](../../assets/processed/car-measurements.json). Run `npm test` for the flat-plane tests and the Spa straight. The Spa tests use the committed collision model.

## Dimensions in metres

| Model | Length | Width | Height | Wheelbase | Front / rear track | Tyre radius front / rear | Lowest body clearance |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| R34 | 4.975 | 1.950 | 1.268 | 2.665 | 1.560 / 1.600 | 0.347 / 0.348 | 0.027 |
| G63 | 4.939 | 2.241 | 2.129 | 2.890 | 1.691 / 1.691 | 0.468 / 0.468 | 0.219 |

Wheelbases are assumed calibration targets for the modified models. All other dimensions come from transformed mesh bounds at that scale. Tyre centres use bounding box midpoints. The JSON includes individual tyre widths, wheel offsets and alignment transforms. The R34 uses its rigid bind geometry rotated −90° about X. The G63 uses its existing orientation. Recheck wheel mesh names and indices if replacing either file.

The Rapier chassis is a simplified box with full dimensions of 94% of visual width, 96% of length and height minus the larger of 0.14 m or measured clearance. The controller uses four suspension rays. Mass, centre of mass, grip, braking, steering and springs are simulation settings in [vehicle.js](../physics/vehicle.js). The R34 uses 1550 kg and a 0.42 m centre height. The G63 uses 2550 kg and 0.64 m.

## Integration

Initialize Rapier once, create a world with gravity −9.81 m/s² along Y, and add the road collider. Use the shared 1/60 s step. Spawn coordinates are the ground point between axles. Yaw is in radians from +Z toward +X.

```js
import { createVehicle } from './physics/vehicle.js';
import { loadCarModel } from './car/model.js';

const car = createVehicle(world, 'r34', spawn); // or 'g63'
const view = await loadCarModel(car);
scene.add(view.root);

// Each fixed tick, before the shared world step
car.update({ steering, throttle, brake });
world.step();
view.sync();
```

Steering ranges from −1 left to +1 right. Throttle ranges from −1 reverse to +1 forward. Brake ranges from 0 to 1 and overrides throttle. Call `car.reset()` for the original pose or pass a new ground pose. Headless users can omit the view. The Spa test uses the processed road mesh in metres. It verifies the opening straight, not a complete lap.

## Supplied assets

The original files under `assets/cars/` retain their embedded credits. Both specify noncommercial licenses. Review the source terms before distribution.

- [2002 Nissan Skyline GT-R34 LB Silhouette](https://sketchfab.com/3d-models/2002-nissan-skyline-gt-r34-lb-silhouette-e53f1d3d9c6042aeaf9846035111a4cd) by OUTPISTON · [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)
- [Mercedes-Benz G63 AMG BRABUS G700 (The Rocket)](https://sketchfab.com/3d-models/mercedes-benz-g63-amg-brabus-g700-the-rocket-a53e0e45b4b64dc6a65f4eeb016f01f2) by Echoo · [CC BY-NC-ND 4.0](https://creativecommons.org/licenses/by-nc-nd/4.0/)

## Handling and rendering

The front wheels use Ackermann steering. Front brake share is 60% on the R34 and 64% on the G63. Drag area is set to 0.72 and 1.38 square metres respectively. These are game tuning assumptions. The controller applies drag at the centre of mass using horizontal speed.

The driving view interpolates the chassis and wheels between fixed physics steps. The camera and sun shadow map follow the rendered vehicle. The chase camera smooths heading while keeping the car at a constant distance.


## Surface grip and damage

Each tyre reads its own Rapier contact. Grass and gravel leave short-lived trails as older tracks are overwritten. Spa has no separate soil label. The gravel group includes loose run-off. Kerbs have slightly less grip than asphalt. Grass and gravel reduce acceleration, braking and cornering grip and increase rolling resistance. Steering input ramps up gradually and maximum lock decreases with speed.

The HUD shows the current surfaces and damage per vehicle. Impacts use the velocity component into the contact surface, so glancing blows count less. Solid walls, guardrails, tyre barriers, tree boundaries and hard chassis landings have separate severity factors. Damage reduces available engine force by up to 60%. It persists through vehicle changes and ordinary resets during the session. Press **Shift+R** to repair the current car and reset to its checkpoint. The impact point and direction drive local dents and creases in the visible bodywork. Harder impacts deform a wider area. A normal reset keeps the dents and Shift+R restores the original panels. The wheels, steering wheel and rigid collision box keep their original geometry. Reloading starts a fresh session.

A starting-light gantry spans the start/finish line on Spa. Its five red lamps come on one by one, hold, then turn green to release the car; the car is held while they are red, though throttle and brake together still revs the engine on the grid. The gantry lights stay green briefly and then switch off. Always-on cyan and magenta neon strips run down the gantry posts, keeping the start line lit in colour between countdowns. The flat test plane has no gantry or countdown.

Exhaust backfire flames burst from each car's exhaust ports on a high-rev lift-off or an upshift under full throttle: the R34 spits a tighter blue-cored flame from its twin rear tips, while the G63 throws a larger warm burst from its side exits. Smoke and flames share the same exhaust port data and are cleared when switching cars or resetting to a checkpoint.
