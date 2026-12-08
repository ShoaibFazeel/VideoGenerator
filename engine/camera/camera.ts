import {interpolate} from 'remotion';
import type {SceneConfig} from '../core/schema.js';

export function getCameraTransform(
  camera: SceneConfig['camera'],
  frame: number,
  durationInFrames: number,
): string {
  if (!camera) return 'translate(0px, 0px) scale(1)';
  const range = [0, Math.max(1, durationInFrames - 1)];
  const scale = interpolate(frame, range, [camera.startScale, camera.endScale]);
  const x = interpolate(frame, range, [camera.startX, camera.endX]);
  const y = interpolate(frame, range, [camera.startY, camera.endY]);
  return `translate(${x}px, ${y}px) scale(${scale})`;
}
