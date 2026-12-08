import {Img, staticFile} from 'remotion';
import {useCharacterAnimation} from '../animation/useCharacterAnimation';
import type {PreparedCharacter} from '../character/CharacterContext.js';
import type {RigPartName} from '../character/CharacterRequest.js';

type Props = {
  character: PreparedCharacter;
  fps: number;
  durationInFrames: number;
};

const rigOrder: RigPartName[] = ['leftLeg', 'rightLeg', 'torso', 'leftArm', 'rightArm', 'head'];
const defaultPivots: Record<RigPartName, {x: number; y: number}> = {
  head: {x: 50, y: 33},
  torso: {x: 50, y: 57},
  leftArm: {x: 27, y: 55},
  rightArm: {x: 73, y: 55},
  leftLeg: {x: 42, y: 80},
  rightLeg: {x: 58, y: 80},
};

export function CharacterRenderer({character, fps, durationInFrames}: Props) {
  const animation = useCharacterAnimation(character, fps, durationInFrames);
  const imageStyle = {position: 'absolute' as const, inset: 0, width: '100%', height: '100%', objectFit: 'contain' as const};

  return (
    <div style={{
      position: 'absolute',
      left: `${character.position.x}%`,
      top: `${character.position.y}%`,
      width: 360,
      height: 520,
      transform: `translate(-50%, -50%) translate(${animation.offsetX}px, ${animation.offsetY}px) scale(${character.position.scale * animation.scale}) rotate(${animation.rotation}deg)`,
      transformOrigin: '50% 70%',
      opacity: animation.opacity,
    }}>
      {character.rigMode === 'rigged'
        ? rigOrder.slice(0, 3).map((part) => renderRigPart(character, part, animation.partRotations[part], imageStyle))
        : <Img src={staticFile(character.baseImage)} style={imageStyle} />}
      {character.outfitLayers.map((layer, index) => (
        <Img key={`outfit-${index}`} src={staticFile(layer)} style={imageStyle} />
      ))}
      {character.rigMode === 'rigged'
        ? rigOrder.slice(3).map((part) => renderRigPart(character, part, animation.partRotations[part], imageStyle))
        : null}
      {character.expressionImage
        ? <Img src={staticFile(character.expressionImage)} style={imageStyle} />
        : null}
      {animation.mouthShape && character.mouthShapes[animation.mouthShape]
        ? <Img src={staticFile(character.mouthShapes[animation.mouthShape]!)} style={imageStyle} />
        : animation.mouthOpen > 0
        ? <svg viewBox="0 0 360 520" style={imageStyle} aria-hidden>
            <ellipse
              cx={character.mouthAnchor.x}
              cy={character.mouthAnchor.y}
              rx={character.mouthAnchor.width / 2}
              ry={Math.max(1, character.mouthAnchor.height * animation.mouthOpen / 2)}
              fill={character.mouthAnchor.color}
            />
          </svg>
        : null}
      {character.accessoryLayers.map((layer, index) => (
        <Img key={`accessory-${index}`} src={staticFile(layer)} style={imageStyle} />
      ))}
    </div>
  );
}

function renderRigPart(
  character: PreparedCharacter,
  part: RigPartName,
  rotation: number | undefined,
  imageStyle: React.CSSProperties,
) {
  const source = character.rigParts[part];
  if (!source) return null;
  const pivot = character.rigPivots[part] ?? defaultPivots[part];
  return (
    <Img
      key={part}
      src={staticFile(source)}
      style={{
        ...imageStyle,
        transform: `rotate(${rotation ?? 0}deg)`,
        transformOrigin: `${pivot.x}% ${pivot.y}%`,
      }}
    />
  );
}
