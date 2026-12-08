import {useCurrentFrame} from 'remotion';
import type {PreparedCharacter} from '../character/CharacterContext.js';
import {calculateCharacterAnimation} from '../character/animation/calculateAnimation';

export function useCharacterAnimation(
  character: PreparedCharacter,
  fps: number,
  durationInFrames: number,
): ReturnType<typeof calculateCharacterAnimation> {
  const frame = useCurrentFrame();
  return calculateCharacterAnimation(
    {frame, fps, durationInFrames, rigged: character.rigMode === 'rigged'},
    character.animations,
  );
}
