import {Sequence, staticFile} from 'remotion';
import type {LoadedEpisode} from '../core/episode.js';
import {EpisodeMusic} from '../audio/AudioTracks';
import {SceneRenderer} from './SceneRenderer';

export type EpisodeVideoProps = {
  episode: LoadedEpisode;
};

export function EpisodeVideo({episode}: EpisodeVideoProps) {
  return (
    <>
      {Object.entries(episode.fontUrls).map(([name, url]) => (
        <style key={name}>{`@font-face { font-family: "${name}"; src: url(${JSON.stringify(staticFile(url))}); font-weight: 400; font-style: normal; }`}</style>
      ))}
      <EpisodeMusic episode={episode} />
      {episode.timeline.map((item) => (
        <Sequence
          key={item.scene.id}
          from={item.startFrame}
          durationInFrames={item.durationInFrames}
          name={item.scene.title}
        >
          <SceneRenderer scene={item.scene} episode={episode} durationInFrames={item.durationInFrames} />
        </Sequence>
      ))}
    </>
  );
}
