import type {EpisodeConfig, SceneConfig} from '../core/schema.js';

export type TimelineItem<T extends SceneConfig = SceneConfig> = {
  scene: T;
  startFrame: number;
  durationInFrames: number;
};

export function createTimeline<T extends SceneConfig>(episode: EpisodeConfig, scenes: T[]): TimelineItem<T>[] {
  let startFrame = 0;
  return scenes.map((scene) => {
    const durationInFrames = Math.max(1, Math.round(scene.durationInSeconds * episode.fps));
    const item = {scene, startFrame, durationInFrames};
    startFrame += durationInFrames;
    return item;
  });
}

export function totalDurationInFrames(timeline: TimelineItem[]): number {
  const last = timeline.at(-1);
  return last ? last.startFrame + last.durationInFrames : 1;
}
