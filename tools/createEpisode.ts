import {access, mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {getEpisodeDirectory} from '../engine/core/episode.js';
import {projectRoot} from '../engine/core/assets.js';

export async function createEpisode(id?: string): Promise<void> {
  if (!id || !/^[a-zA-Z0-9_-]+$/.test(id)) {
    throw new Error('Provide an episode name using letters, numbers, underscores, and hyphens.');
  }
  const episodeDir = getEpisodeDirectory(id);
  let exists = false;
  try {
    await access(episodeDir);
    exists = true;
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
  }
  if (exists) throw new Error(`Episode "${id}" already exists at ${episodeDir}; refusing to overwrite its files.`);

  const directories = ['script', 'scenes', 'narration', 'assets', 'config', 'output'];
  for (const directory of directories) {
    await mkdir(path.join(episodeDir, directory), {recursive: true});
  }

  const episode = {
    id,
    title: id,
    description: 'An editable episode created with the ThinkVerse framework.',
    fps: 24,
    width: 1280,
    height: 720,
    scenes: ['scenes/scene-001.json', 'scenes/scene-002.json', 'scenes/scene-003.json'],
    narrationScript: 'narration/voiceover.md',
    output: {codec: 'h264', crf: 20},
  };
  await writeJson(path.join(episodeDir, 'episode.json'), episode);
  await writeFile(path.join(episodeDir, 'config', '.gitkeep'), '', 'utf8');
  await writeFile(path.join(episodeDir, 'assets', '.gitkeep'), '', 'utf8');
  await writeFile(path.join(episodeDir, 'script', 'script.md'), `# ${id}\n\nReplace this editable outline with your narration or dialogue.\n`, 'utf8');
  await writeFile(path.join(episodeDir, 'narration', 'voiceover.md'), `# ${id} voiceover\n\nReplace this with the narration text for your episode.\n`, 'utf8');

  const starterScenes = [
    {id: 'scene-001', title: 'Opening', dialogue: 'Hello! Welcome to your new episode.'},
    {id: 'scene-002', title: 'Middle', dialogue: 'Edit this scene, its assets, and its timing in JSON.'},
    {id: 'scene-003', title: 'Closing', dialogue: 'Thanks for watching!'},
  ];
  for (const [index, item] of starterScenes.entries()) {
    await writeJson(path.join(episodeDir, 'scenes', `${item.id}.json`), {
      id: item.id,
      title: item.title,
      durationInSeconds: 6,
      background: 'shared:backgrounds/gradient.svg',
      transition: {type: 'fade', durationInSeconds: 0.6},
      characters: [{
        character: 'guide',
        x: 50,
        y: 54,
        scale: 0.8,
        expression: index === 1 ? 'happy' : 'neutral',
        animation: index === 0 ? 'wave' : 'bob',
      }],
      props: [],
      dialogue: {speaker: 'Guide', text: item.dialogue},
    });
  }

  console.log(`Created episode "${id}" at ${path.relative(projectRoot, episodeDir)}.`);
  console.log(`Next: npm run video:validate -- ${id}`);
}

async function writeJson(filePath: string, contents: unknown): Promise<void> {
  await writeFile(filePath, `${JSON.stringify(contents, null, 2)}\n`, 'utf8');
}
