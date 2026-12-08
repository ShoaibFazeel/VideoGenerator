import {Composition, type CalculateMetadataFunction} from 'remotion';
import type {LoadedEpisode} from '../core/episode.js';
import {EpisodeVideo, type EpisodeVideoProps} from './EpisodeVideo';

const defaultEpisode: LoadedEpisode = {
  config: {
    id: 'preview',
    title: 'Preview',
    description: '',
    fps: 24,
    width: 1280,
    height: 720,
    scenes: [],
    fonts: {},
    output: {codec: 'h264', crf: 20},
  },
  episodeDir: '',
  scenes: [],
  characters: {},
  fontUrls: {},
  timeline: [],
  durationInFrames: 1,
};

const calculateMetadata: CalculateMetadataFunction<EpisodeVideoProps> = ({props}) => ({
  fps: props.episode.config.fps,
  width: props.episode.config.width,
  height: props.episode.config.height,
  durationInFrames: props.episode.durationInFrames,
});

export function RemotionRoot() {
  return (
    <Composition
      id="Episode"
      component={EpisodeVideo}
      defaultProps={{episode: defaultEpisode}}
      durationInFrames={1}
      fps={24}
      width={1280}
      height={720}
      calculateMetadata={calculateMetadata}
    />
  );
}
