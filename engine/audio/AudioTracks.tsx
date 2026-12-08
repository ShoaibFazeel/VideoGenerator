import {Audio, Sequence, staticFile} from 'remotion';
import type {LoadedEpisode, ResolvedScene} from '../core/episode.js';

export function EpisodeMusic({episode}: {episode: LoadedEpisode}) {
  return episode.musicUrl
    ? <Audio src={staticFile(episode.musicUrl)} volume={0.14} loop />
    : null;
}

export function SceneNarration({scene}: {scene: ResolvedScene}) {
  return scene.narrationAudioUrl
    ? <Audio src={staticFile(scene.narrationAudioUrl)} />
    : null;
}

export function SceneSoundEffects({scene, fps, durationInFrames}: {
  scene: ResolvedScene;
  fps: number;
  durationInFrames: number;
}) {
  return scene.soundEffects.map((effect, index) => {
    const from = Math.round(effect.startInSeconds * fps);
    return (
      <Sequence key={`${effect.asset}-${index}`} from={from} durationInFrames={Math.max(1, durationInFrames - from)}>
        <Audio src={staticFile(effect.url)} volume={effect.volume} />
      </Sequence>
    );
  });
}
