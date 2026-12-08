import type {AnimationInstruction, AnimationType, RigPartName} from '../CharacterRequest.js';

export type AnimationFrameInput = {
  frame: number;
  fps: number;
  durationInFrames: number;
  rigged: boolean;
};

export type AnimationValue = {
  offsetX?: number;
  offsetY?: number;
  rotation?: number;
  opacity?: number;
  scale?: number;
  mouthOpen?: number;
  partRotations?: Partial<Record<RigPartName, number>>;
};

export type AnimationBehavior = (input: AnimationFrameInput, instruction: AnimationInstruction, localFrame: number, durationInFrames: number) => AnimationValue;

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const linear = (value: number) => clamp01(value);
const smooth = (value: number) => {
  const progress = clamp01(value);
  return progress * progress * (3 - 2 * progress);
};
const oscillation = (localFrame: number, duration: number, loop: boolean) =>
  Math.sin((localFrame / Math.max(1, duration)) * Math.PI * (loop ? 2 : 1));

export class AnimationRegistry {
  private readonly behaviors = new Map<AnimationType, AnimationBehavior>();

  register(type: AnimationType, behavior: AnimationBehavior): void {
    if (this.behaviors.has(type)) throw new Error(`Animation "${type}" is already registered`);
    this.behaviors.set(type, behavior);
  }

  get(type: AnimationType): AnimationBehavior {
    const behavior = this.behaviors.get(type);
    if (!behavior) throw new Error(`No animation behavior is registered for "${type}"`);
    return behavior;
  }

  list(): AnimationType[] {
    return [...this.behaviors.keys()];
  }
}

export const animationRegistry = new AnimationRegistry();

animationRegistry.register('none', () => ({}));
animationRegistry.register('fade-in', (_input, _instruction, localFrame, duration) => ({opacity: smooth(localFrame / duration)}));
animationRegistry.register('fade-out', (_input, _instruction, localFrame, duration) => ({opacity: 1 - smooth(localFrame / duration)}));
animationRegistry.register('slide-in-left', (_input, _instruction, localFrame, duration) => ({offsetX: -360 * (1 - smooth(localFrame / duration))}));
animationRegistry.register('slide-in-right', (_input, _instruction, localFrame, duration) => ({offsetX: 360 * (1 - smooth(localFrame / duration))}));
animationRegistry.register('slide-out-left', (_input, _instruction, localFrame, duration) => ({offsetX: -360 * smooth(localFrame / duration)}));
animationRegistry.register('slide-out-right', (_input, _instruction, localFrame, duration) => ({offsetX: 360 * smooth(localFrame / duration)}));
animationRegistry.register('move', (_input, instruction, localFrame, duration) => {
  const progress = linear(localFrame / duration);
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
});
animationRegistry.register('scale', (_input, instruction, localFrame, duration) => {
  const progress = smooth(localFrame / duration);
  const from = instruction.fromScale ?? 1;
  const to = instruction.toScale ?? 1.2;
  return {scale: from + (to - from) * progress};
});
animationRegistry.register('rotate', (_input, instruction, localFrame, duration) => {
  const progress = linear(localFrame / duration);
  const from = instruction.fromRotation ?? 0;
  const to = instruction.toRotation ?? (instruction.direction === 'left' ? -360 : 360);
  return {rotation: from + (to - from) * progress};
});
animationRegistry.register('idle', (input, instruction, localFrame, duration) => ({
  scale: 1 + Math.sin((localFrame / Math.max(1, duration)) * Math.PI * 2) * 0.012,
}));
animationRegistry.register('bob', (input, instruction, localFrame, duration) => ({
  offsetY: Math.sin((localFrame / Math.max(1, duration)) * Math.PI * 2) * (instruction.distance ?? 12),
}));
animationRegistry.register('wave', (input, instruction, localFrame, duration) => {
  const swing = oscillation(localFrame, duration, instruction.loop);
  return input.rigged
    ? {partRotations: {rightArm: -55 + swing * 30}}
    : {rotation: swing * 5};
});
animationRegistry.register('walk', (input, instruction, localFrame, duration) => {
  const phase = instruction.loop
    ? (localFrame / Math.max(1, duration)) * Math.PI * 2
    : (input.frame / 7);
  const direction = instruction.direction === 'left' ? -1 : 1;
  const progress = linear(localFrame / duration);
  return {
    offsetX: direction * (instruction.distance ?? 180) * progress,
    offsetY: Math.abs(Math.sin(phase)) * -5,
    partRotations: input.rigged ? {
      leftLeg: Math.sin(phase) * 28,
      rightLeg: -Math.sin(phase) * 28,
      leftArm: -Math.sin(phase) * 18,
      rightArm: Math.sin(phase) * 18,
    } : undefined,
  };
});
animationRegistry.register('run', (input, instruction, localFrame, duration) => {
  const phase = instruction.loop
    ? (localFrame / Math.max(1, duration)) * Math.PI * 2
    : (input.frame / 4);
  const direction = instruction.direction === 'left' ? -1 : 1;
  return {
    offsetX: direction * (instruction.distance ?? 300) * linear(localFrame / duration),
    offsetY: -Math.abs(Math.sin(phase)) * 12,
    partRotations: input.rigged ? {
      leftLeg: Math.sin(phase) * 42,
      rightLeg: -Math.sin(phase) * 42,
      leftArm: -Math.sin(phase) * 30,
      rightArm: Math.sin(phase) * 30,
    } : undefined,
  };
});
animationRegistry.register('talk', (input, instruction, localFrame, duration) => ({
  mouthOpen: (Math.sin((localFrame / Math.max(1, duration)) * Math.PI * (instruction.loop ? 8 : 2)) + 1) / 2,
}));
animationRegistry.register('point', (input, instruction, localFrame, duration) => input.rigged
  ? {partRotations: {rightArm: -90 + smooth(localFrame / duration) * 8}}
  : {rotation: -2});
animationRegistry.register('think', (input, instruction, localFrame, duration) => ({
  partRotations: input.rigged ? {head: Math.sin((localFrame / Math.max(1, duration)) * Math.PI * 2) * 4} : undefined,
  offsetY: Math.sin((localFrame / Math.max(1, duration)) * Math.PI * 2) * 2,
}));
