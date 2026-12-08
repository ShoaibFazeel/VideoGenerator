import {Img, staticFile} from 'remotion';
import type {ResolvedScene} from '../core/episode.js';

export function PropsRenderer({props}: {props: ResolvedScene['props']}) {
  return props.map((prop, index) => (
    <Img key={`${prop.asset}-${index}`} src={staticFile(prop.url)} style={{
      position: 'absolute',
      left: `${prop.x}%`,
      top: `${prop.y}%`,
      width: prop.width,
      height: prop.height,
      objectFit: 'contain',
      transform: `translate(-50%, -50%) rotate(${prop.rotation}deg)`,
    }} />
  ));
}
