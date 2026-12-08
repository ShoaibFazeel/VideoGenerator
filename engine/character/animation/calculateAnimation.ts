import type {AnimationInstruction, RigPartName} from '../CharacterRequest.js';
import type {AnimationFrameInput, AnimationValue} from './AnimationRegistry.js';
import {animationRegistry} from './AnimationRegistry';

export type CharacterAnimationOutput = {
  offsetX: number;
  offsetY: number;
  rotation: number;
  opacity: number;
  scale: number;
  mouthOpen: number;
  partRotations: Partial<Record<RigPartName, number>>;
};

export function calculateCharacterAnimation(
  input: AnimationFrameInput,
  instructions: AnimationInstruction[],
): CharacterAnimationOutput {
  const result: CharacterAnimationOutput = {
    offsetX: 0,
    offsetY: 0,
    rotation: 0,
    opacity: 1,
    scale: 1,
    mouthOpen: 0,
    partRotations: {},
  };
  for (const instruction of instructions) {
    const startFrame = Math.round(instruction.start * input.fps);
    const durationInFrames = Math.max(1, Math.round(instruction.duration * input.fps));
    const absoluteFrame = input.frame - startFrame;
    if (absoluteFrame < 0) continue;
    const finished = absoluteFrame >= durationInFrames;
    const holdFinal = ['fade-in', 'fade-out', 'slide-in-left', 'slide-in-right', 'slide-out-left', 'slide-out-right', 'move', 'scale', 'rotate', 'walk', 'run'].includes(instruction.type);
    if (finished && !holdFinal) continue;
    const localFrame = instruction.loop && !finished
      ? absoluteFrame % durationInFrames
      : Math.min(absoluteFrame, durationInFrames);
    const behavior = animationRegistry.get(instruction.type);
    const value = behavior(input, instruction, localFrame, durationInFrames);
    mergeAnimationValue(result, value);
  }
  return result;
}

function mergeAnimationValue(result: CharacterAnimationOutput, value: AnimationValue): void {
  result.offsetX += value.offsetX ?? 0;
  result.offsetY += value.offsetY ?? 0;
  result.rotation += value.rotation ?? 0;
  result.opacity = Math.min(result.opacity, value.opacity ?? 1);
  result.scale *= value.scale ?? 1;
  result.mouthOpen = Math.max(result.mouthOpen, value.mouthOpen ?? 0);
  for (const [part, rotation] of Object.entries(value.partRotations ?? {})) {
    const name = part as RigPartName;
    result.partRotations[name] = (result.partRotations[name] ?? 0) + (rotation ?? 0);
  }
}
