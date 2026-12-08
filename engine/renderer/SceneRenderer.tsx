import {useCurrentFrame} from 'remotion';
import type {LoadedEpisode, ResolvedScene} from '../core/episode.js';
import {SceneNarration, SceneSoundEffects} from '../audio/AudioTracks';
import {getCameraTransform} from '../camera/camera';
import {CharacterRenderer} from './CharacterRenderer';
import {BackgroundRenderer} from './BackgroundRenderer';
import {PropsRenderer} from './PropsRenderer';
import {TransitionOverlay} from '../transitions/TransitionOverlay';

type Props = {
  scene: ResolvedScene;
  episode: LoadedEpisode;
  durationInFrames: number;
};

export function SceneRenderer({scene, episode, durationInFrames}: Props) {
  const frame = useCurrentFrame();

  return (
    <div style={{position: 'absolute', inset: 0, overflow: 'hidden', backgroundColor: '#111827'}}>
      <div style={{
        position: 'absolute',
        inset: -24,
        transform: getCameraTransform(scene.camera, frame, durationInFrames),
        transformOrigin: '50% 50%',
      }}>
        <BackgroundRenderer src={scene.backgroundUrl} />
        <PropsRenderer props={scene.props} />
        {scene.characters.map((action) => {
          const character = episode.characters[action.character];
          return character ? (
            <CharacterRenderer key={action.character} action={action} character={character} durationInFrames={durationInFrames} />
          ) : null;
        })}
      </div>
      {scene.dialogue ? (
        <div style={{
          position: 'absolute',
          left: '50%',
          bottom: 62,
          transform: 'translateX(-50%)',
          width: 'min(900px, 82%)',
          padding: '22px 30px',
          borderRadius: 24,
          background: 'rgba(255,255,255,0.94)',
          color: '#18243a',
          fontFamily: scene.fontFamily ?? 'Arial, sans-serif',
          fontSize: 32,
          textAlign: 'center',
          boxShadow: '0 12px 35px rgba(0,0,0,.2)',
        }}>
          <div style={{fontSize: 19, fontWeight: 700, color: '#5d4bd7', marginBottom: 8}}>{scene.dialogue.speaker}</div>
          {scene.dialogue.text}
        </div>
      ) : null}
      <SceneNarration scene={scene} />
      <SceneSoundEffects scene={scene} fps={episode.config.fps} durationInFrames={durationInFrames} />
      <TransitionOverlay scene={scene} fps={episode.config.fps} durationInFrames={durationInFrames} />
    </div>
  );
}
