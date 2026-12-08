import type {AnimationInstruction, RigPartName} from '../CharacterRequest.js';
import type {AnimationCompositionRule, AnimationFrameInput, AnimationProperty, AnimationValue} from './AnimationRegistry.js';
import {animationRegistry} from './AnimationRegistry';

export type CharacterAnimationOutput = {
  offsetX: number;
  offsetY: number;
  rotation: number;
  opacity: number;
  scale: number;
  mouthOpen: number;
  mouthShape?: string;
  partRotations: Partial<Record<RigPartName, number>>;
};

const defaultComposition: Record<AnimationProperty, AnimationCompositionRule> = {
  offsetX: 'add',
  offsetY: 'add',
  rotation: 'add',
  opacity: 'replace',
  scale: 'replace',
  mouthOpen: 'replace',
  mouthShape: 'replace',
  partRotations: 'add',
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
  const active = instructions.flatMap((instruction, index) => {
    const startFrame = Math.round(instruction.start * input.fps);
    const durationInFrames = Math.max(1, Math.round(instruction.duration * input.fps));
    const absoluteFrame = input.frame - startFrame;
    if (absoluteFrame < 0) return [];
    const finished = absoluteFrame >= durationInFrames;
    const holdFinal = ['fade-in', 'fade-out', 'slide-in-left', 'slide-in-right', 'slide-out-left', 'slide-out-right', 'move', 'scale', 'rotate', 'walk', 'run'].includes(instruction.type);
    if (finished && !holdFinal) return [];
    const localFrame = instruction.loop && !finished
      ? absoluteFrame % durationInFrames
      : Math.min(absoluteFrame, durationInFrames);
    const definition = animationRegistry.getDefinition(instruction.type);
    const behaviorInput = {
      ...input,
      instructionFinished: finished,
      instructionElapsedFrame: Math.min(absoluteFrame, durationInFrames),
    };
    return [{
      index,
      priority: definition.priority,
      composition: definition.composition,
      value: definition.behavior(behaviorInput, instruction, localFrame, durationInFrames),
    }];
  });

  active
    .sort((left, right) => left.priority - right.priority || left.index - right.index)
    .forEach(({composition, value}) => mergeAnimationValue(result, value, composition));
  return result;
}

function mergeAnimationValue(
  result: CharacterAnimationOutput,
  value: AnimationValue,
  composition: Partial<Record<AnimationProperty, AnimationCompositionRule>>,
): void {
  for (const property of ['offsetX', 'offsetY', 'rotation', 'opacity', 'scale', 'mouthOpen'] as const) {
    const incoming = value[property];
    if (incoming === undefined) continue;
    const rule = composition[property] ?? defaultComposition[property];
    result[property] = composeNumber(result[property], incoming, rule);
  }
  if (value.mouthShape !== undefined) {
    const rule = composition.mouthShape ?? defaultComposition.mouthShape;
    if (rule !== 'replace') throw new Error(`Animation mouthShape does not support "${rule}" composition`);
    result.mouthShape = value.mouthShape;
  }
  for (const [part, rotation] of Object.entries(value.partRotations ?? {})) {
    const name = part as RigPartName;
    const rule = composition.partRotations ?? defaultComposition.partRotations;
    result.partRotations[name] = composeNumber(result.partRotations[name] ?? 0, rotation ?? 0, rule);
  }
}

function composeNumber(current: number, incoming: number, rule: AnimationCompositionRule): number {
  switch (rule) {
    case 'add':
      return current + incoming;
    case 'replace':
      return incoming;
    case 'multiply':
      return current * incoming;
  }
}
