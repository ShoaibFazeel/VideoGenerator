import type {AnimationInstruction, AnimationType, RigPartName} from '../CharacterRequest.js';

export type AnimationFrameInput = {
  frame: number;
  fps: number;
  durationInFrames: number;
  rigged: boolean;
  instructionFinished?: boolean;
  instructionElapsedFrame?: number;
};

export type AnimationValue = {
  offsetX?: number;
  offsetY?: number;
  rotation?: number;
  opacity?: number;
  scale?: number;
  mouthOpen?: number;
  mouthShape?: string;
  partRotations?: Partial<Record<RigPartName, number>>;
};

export type AnimationBehavior = (input: AnimationFrameInput, instruction: AnimationInstruction, localFrame: number, durationInFrames: number) => AnimationValue;
export type AnimationCompositionRule = 'add' | 'replace' | 'multiply';
export type AnimationProperty = 'offsetX' | 'offsetY' | 'rotation' | 'opacity' | 'scale' | 'mouthOpen' | 'mouthShape' | 'partRotations';
export type AnimationRegistration = {
  priority?: number;
  composition?: Partial<Record<AnimationProperty, AnimationCompositionRule>>;
};

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const linear = (value: number) => clamp01(value);
const smooth = (value: number) => {
  const progress = clamp01(value);
  return progress * progress * (3 - 2 * progress);
};
const oscillation = (localFrame: number, duration: number, loop: boolean) =>
  Math.sin((localFrame / Math.max(1, duration)) * Math.PI * (loop ? 2 : 1));

export class AnimationRegistry {
  private readonly behaviors = new Map<AnimationType, {
    behavior: AnimationBehavior;
    priority: number;
    composition: Partial<Record<AnimationProperty, AnimationCompositionRule>>;
  }>();

  register(type: AnimationType, behavior: AnimationBehavior, registration: AnimationRegistration = {}): void {
    if (this.behaviors.has(type)) throw new Error(`Animation "${type}" is already registered`);
    this.behaviors.set(type, {
      behavior,
      priority: registration.priority ?? 0,
      composition: registration.composition ?? {},
    });
  }

  get(type: AnimationType): AnimationBehavior {
    return this.getDefinition(type).behavior;
  }

  getDefinition(type: AnimationType) {
    const definition = this.behaviors.get(type);
    if (!definition) throw new Error(`No animation behavior is registered for "${type}"`);
    return definition;
  }

  list(): AnimationType[] {
    return [...this.behaviors.keys()];
  }
}

export const animationRegistry = new AnimationRegistry();

animationRegistry.register('none', () => ({}));
animationRegistry.register('fade-in', (_input, _instruction, localFrame, duration) => ({opacity: smooth(localFrame / duration)}), {
  priority: 10,
  composition: {opacity: 'replace'},
});
animationRegistry.register('fade-out', (_input, _instruction, localFrame, duration) => ({opacity: 1 - smooth(localFrame / duration)}), {
  priority: 10,
  composition: {opacity: 'replace'},
});
animationRegistry.register('slide-in-left', (_input, _instruction, localFrame, duration) => ({offsetX: -360 * (1 - smooth(localFrame / duration))}), {
  priority: 10,
  composition: {offsetX: 'add'},
});
animationRegistry.register('slide-in-right', (_input, _instruction, localFrame, duration) => ({offsetX: 360 * (1 - smooth(localFrame / duration))}), {
  priority: 10,
  composition: {offsetX: 'add'},
});
animationRegistry.register('slide-out-left', (_input, _instruction, localFrame, duration) => ({offsetX: -360 * smooth(localFrame / duration)}), {
  priority: 10,
  composition: {offsetX: 'add'},
});
animationRegistry.register('slide-out-right', (_input, _instruction, localFrame, duration) => ({offsetX: 360 * smooth(localFrame / duration)}), {
  priority: 10,
  composition: {offsetX: 'add'},
});
animationRegistry.register('move', (input, instruction, localFrame, duration) => {
  const progress = linear((input.instructionElapsedFrame ?? localFrame) / duration);
  const distance = instruction.distance ?? 240;
  const direction = instruction.direction === 'left' ? -1 : instruction.direction === 'up' ? 0 : 1;
  return {
    offsetX: instruction.fromX !== undefined || instruction.toX !== undefined
      ? (instruction.fromX ?? 0) + ((instruction.toX ?? instruction.fromX ?? 0) - (instruction.fromX ?? 0)) * progress
      : instruction.direction === 'up' || instruction.direction === 'down' ? 0 : direction * distance * progress,
    offsetY: instruction.fromY !== undefined || instruction.toY !== undefined
      ? (instruction.fromY ?? 0) + ((instruction.toY ?? instruction.fromY ?? 0) - (instruction.fromY ?? 0)) * progress
      : instruction.direction === 'up' ? -distance * progress : instruction.direction === 'down' ? distance * progress : 0,
  };
}, {priority: 20, composition: {offsetX: 'add', offsetY: 'add'}});
animationRegistry.register('scale', (_input, instruction, localFrame, duration) => {
  const progress = smooth(localFrame / duration);
  const from = instruction.fromScale ?? 1;
  const to = instruction.toScale ?? 1.2;
  return {scale: from + (to - from) * progress};
}, {priority: 20, composition: {scale: 'replace'}});
animationRegistry.register('rotate', (_input, instruction, localFrame, duration) => {
  const progress = linear(localFrame / duration);
  const from = instruction.fromRotation ?? 0;
  const to = instruction.toRotation ?? (instruction.direction === 'left' ? -360 : 360);
  return {rotation: from + (to - from) * progress};
}, {priority: 20, composition: {rotation: 'replace'}});
animationRegistry.register('idle', (_input, _instruction, localFrame, duration) => ({
  scale: 1 + Math.sin((localFrame / Math.max(1, duration)) * Math.PI * 2) * 0.012,
}), {priority: 0, composition: {scale: 'multiply'}});
animationRegistry.register('bob', (_input, instruction, localFrame, duration) => ({
  offsetY: Math.sin((localFrame / Math.max(1, duration)) * Math.PI * 2) * (instruction.distance ?? 12),
}), {composition: {offsetY: 'add'}});
animationRegistry.register('wave', (input, instruction, localFrame, duration) => {
  const swing = oscillation(localFrame, duration, instruction.loop);
  return input.rigged
    ? {partRotations: {rightArm: -55 + swing * 30}}
    : {rotation: swing * 5};
}, {composition: {partRotations: 'add', rotation: 'add'}});
animationRegistry.register('walk', (input, instruction, localFrame, duration) => {
  const phase = instruction.loop ? (localFrame / Math.max(1, duration)) * Math.PI * 2 : localFrame / 7;
  const direction = instruction.direction === 'left' ? -1 : 1;
  const progress = linear((input.instructionElapsedFrame ?? localFrame) / duration);
  const gaitActive = !input.instructionFinished;
  return {
    offsetX: direction * (instruction.distance ?? 180) * progress,
    offsetY: gaitActive ? Math.abs(Math.sin(phase)) * -5 : 0,
    partRotations: input.rigged && gaitActive ? {
      leftLeg: Math.sin(phase) * 28,
      rightLeg: -Math.sin(phase) * 28,
      leftArm: -Math.sin(phase) * 18,
      rightArm: Math.sin(phase) * 18,
    } : undefined,
  };
}, {priority: 10, composition: {offsetX: 'add', offsetY: 'add', partRotations: 'add'}});
animationRegistry.register('run', (input, instruction, localFrame, duration) => {
  const phase = instruction.loop ? (localFrame / Math.max(1, duration)) * Math.PI * 2 : localFrame / 4;
  const direction = instruction.direction === 'left' ? -1 : 1;
  const gaitActive = !input.instructionFinished;
  return {
    offsetX: direction * (instruction.distance ?? 300) * linear((input.instructionElapsedFrame ?? localFrame) / duration),
    offsetY: gaitActive ? -Math.abs(Math.sin(phase)) * 12 : 0,
    partRotations: input.rigged && gaitActive ? {
      leftLeg: Math.sin(phase) * 42,
      rightLeg: -Math.sin(phase) * 42,
      leftArm: -Math.sin(phase) * 30,
      rightArm: Math.sin(phase) * 30,
    } : undefined,
  };
}, {priority: 10, composition: {offsetX: 'add', offsetY: 'add', partRotations: 'add'}});
animationRegistry.register('talk', (input, instruction, localFrame, duration) => {
  if (instruction.lipSync) {
    const timeSeconds = localFrame / input.fps;
    let activeCue = instruction.lipSync.cues[0];
    for (const cue of instruction.lipSync.cues) {
      if (cue.timeSeconds > timeSeconds) break;
      activeCue = cue;
    }
    if (!activeCue || activeCue.timeSeconds > timeSeconds) return {mouthOpen: 0, mouthShape: 'rest'};
    return {
      mouthShape: activeCue.shape,
      mouthOpen: activeCue.mouthOpen ?? defaultVisemeOpening(activeCue.shape),
    };
  }
  return {
    mouthOpen: (Math.sin((localFrame / Math.max(1, duration)) * Math.PI * (instruction.loop ? 8 : 2)) + 1) / 2,
  };
}, {composition: {mouthOpen: 'replace', mouthShape: 'replace'}});
animationRegistry.register('point', (input, instruction, localFrame, duration) => input.rigged
  ? {partRotations: {rightArm: -90 + smooth(localFrame / duration) * 8}}
  : {rotation: -2}, {composition: {partRotations: 'add', rotation: 'add'}});
animationRegistry.register('think', (input, instruction, localFrame, duration) => ({
  partRotations: input.rigged ? {head: Math.sin((localFrame / Math.max(1, duration)) * Math.PI * 2) * 4} : undefined,
  offsetY: Math.sin((localFrame / Math.max(1, duration)) * Math.PI * 2) * 2,
}), {composition: {partRotations: 'add', offsetY: 'add'}});

function defaultVisemeOpening(shape: string): number {
  if (/^(rest|sil|m|b|p|closed)$/i.test(shape)) return 0;
  if (/^(a|aa|ah)$/i.test(shape)) return 1;
  if (/^(o|oh)$/i.test(shape)) return 0.8;
  if (/^(e|eh|i|ee)$/i.test(shape)) return 0.6;
  if (/^(u|oo)$/i.test(shape)) return 0.45;
  return 0.65;
}
