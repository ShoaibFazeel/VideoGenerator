import {loadEpisode} from '../engine/core/episode.js';
import {resolveAsset} from '../engine/core/assets.js';

export async function validateEpisode(episodeId: string): Promise<{errors: string[]; sceneCount: number}> {
  try {
    const episode = await loadEpisode(episodeId);
    if (episode.config.narrationScript) {
      await resolveAsset(episode.config.narrationScript, episode.episodeDir);
    }
    return {errors: [], sceneCount: episode.scenes.length};
  } catch (error) {
    return {
      errors: [error instanceof Error ? error.message : String(error)],
      sceneCount: 0,
    };
  }
}
