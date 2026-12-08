import {interpolate, useCurrentFrame} from 'remotion';
import type {ResolvedScene} from '../core/episode.js';

type Props = {
  scene: ResolvedScene;
  fps: number;
  durationInFrames: number;
};

export function TransitionOverlay({scene, fps, durationInFrames}: Props) {
  const frame = useCurrentFrame();
  const transitionFrames = Math.min(
    Math.floor((scene.transition?.durationInSeconds ?? 0) * fps),
    Math.floor(durationInFrames / 2),
  );
  if (!transitionFrames) return null;

  const fadeIn = interpolate(frame, [0, transitionFrames], [1, 0], {extrapolateRight: 'clamp'});
  const fadeOut = interpolate(frame, [durationInFrames - transitionFrames, durationInFrames], [0, 1], {extrapolateLeft: 'clamp'});
  const isWipe = scene.transition?.type === 'wipe';
  const cover = Math.max(fadeIn, fadeOut);
  return (
    <div style={{
      position: 'absolute',
      top: 0,
      bottom: 0,
      left: isWipe ? `${(1 - cover) * 100}%` : 0,
      width: isWipe ? `${cover * 100}%` : '100%',
      opacity: isWipe ? 1 : Math.max(fadeIn, fadeOut),
      background: isWipe ? 'linear-gradient(90deg, #121b36, #7d59ed, #e1b5ff)' : '#080d1a',
      pointerEvents: 'none',
    }} />
  );
}
