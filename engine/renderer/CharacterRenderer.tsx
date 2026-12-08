import {Img, staticFile} from 'remotion';
import {useCharacterAnimation} from '../animation/useCharacterAnimation';
import type {ResolvedCharacter} from '../core/episode.js';
import type {SceneConfig} from '../core/schema.js';

type Props = {
  action: SceneConfig['characters'][number];
  character: ResolvedCharacter;
  durationInFrames: number;
};

export function CharacterRenderer({action, character, durationInFrames}: Props) {
  const {offsetX, offsetY, rotation, opacity} = useCharacterAnimation(action, durationInFrames);
  const angleImage = character.resolvedAngles[action.angle ?? character.defaultAngle]
    ?? character.resolvedReferenceImage;
  const expressionImage = character.resolvedExpressions[action.expression ?? character.defaultExpression];
  const clothing = action.clothing ? character.resolvedClothing[action.clothing] : undefined;

  return (
    <div style={{
      position: 'absolute',
      left: `${action.x}%`,
      top: `${action.y}%`,
      width: 360,
      height: 520,
      transform: `translate(-50%, -50%) translate(${offsetX}px, ${offsetY}px) scale(${action.scale}) rotate(${rotation}deg)`,
      transformOrigin: '50% 70%',
      opacity,
    }}>
      <Img src={staticFile(angleImage)} style={{position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain'}} />
      {expressionImage ? <Img src={staticFile(expressionImage)} style={{position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain'}} /> : null}
      {clothing ? <Img src={staticFile(clothing)} style={{position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain'}} /> : null}
    </div>
  );
}
