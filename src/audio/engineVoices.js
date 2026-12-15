import { AUDIO, BLOWOFF_CLIPS, ENGINE_LOOPS, ENGINE_MIX } from './audioConfig.js';
import { createLoopVoice, createOneShotVoice } from './voices.js';
import { engineMix } from './crossfade.js';
import { throttleGain } from './engineCues.js';

/**
 * The engine sound for every car. Each car has four loops and a bus. Only the active car's bus is
 * audible, so switching cars is a gain change, not a restart.
 * @param {Map<string, AudioBuffer>} buffers  clip key to decoded buffer (missing ones are silent)
 */
export function createEngineVoices(ctx, destination, buffers) {
  const cars = {};
  for (const [car, steps] of Object.entries(ENGINE_LOOPS)) {
    const bus = ctx.createGain();
    bus.gain.value = 0;
    bus.connect(destination);
    const loops = Object.entries(steps).map(([step, { clip, referenceRpm }]) => ({
      id: step,
      referenceRpm,
      voice: createLoopVoice(ctx, bus, buffers.get(clip) ?? null),
    }));
    const blowoff = createOneShotVoice(ctx, destination, buffers.get(BLOWOFF_CLIPS[car]) ?? null);
    cars[car] = { bus, loops, blowoff };
  }

  return {
    start() {
      for (const car of Object.values(cars)) for (const loop of car.loops) loop.voice.start();
    },
    /** Sets the mix for the active car and silences the others. */
    update({ carId, rpm, throttle }) {
      for (const [id, car] of Object.entries(cars)) {
        if (id !== carId) {
          car.bus.gain.setTargetAtTime(0, ctx.currentTime, AUDIO.smoothingSec);
          continue;
        }
        car.bus.gain.setTargetAtTime(throttleGain(throttle, ENGINE_MIX), ctx.currentTime, AUDIO.smoothingSec);
        for (const { id: step, gain, rate } of engineMix(rpm, car.loops, ENGINE_MIX)) {
          const loop = car.loops.find((l) => l.id === step);
          loop.voice.setGain(gain);
          loop.voice.setRate(rate);
        }
      }
    },
    blowoff(carId, gainValue) {
      cars[carId]?.blowoff.play(gainValue);
    },
  };
}
