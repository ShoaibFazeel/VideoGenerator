import {interpolate, useCurrentFrame} from 'remotion';
import type {SceneConfig} from '../core/schema.js';

export function useCharacterAnimation(
  action: SceneConfig['characters'][number],
  durationInFrames: number,
): {offsetX: number; offsetY: number; rotation: number; opacity: number} {
  const frame = useCurrentFrame();
  const progress = interpolate(frame, [0, Math.min(durationInFrames, 18)], [0, 1], {
    extrapolateRight: 'clamp',
  });
  let offsetX = 0;
  let offsetY = 0;
  let rotation = 0;
  let opacity = 1;
  if (action.animation === 'slide-in-left') offsetX = interpolate(progress, [0, 1], [-260, 0]);
  if (action.animation === 'slide-in-right') offsetX = interpolate(progress, [0, 1], [260, 0]);
  if (action.animation === 'fade-in') opacity = progress;
  if (action.animation === 'bob') offsetY = Math.sin(frame / 8) * 12;
  if (action.animation === 'wave') {
    offsetY = Math.sin(frame / 7) * 8;
    rotation = Math.sin(frame / 5) * 4;
  }
  return {offsetX, offsetY, rotation, opacity};
}
