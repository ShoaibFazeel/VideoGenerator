import {Img, staticFile} from 'remotion';

export function BackgroundRenderer({src}: {src: string}) {
  return <Img src={staticFile(src)} style={{width: '100%', height: '100%', objectFit: 'cover'}} />;
}
