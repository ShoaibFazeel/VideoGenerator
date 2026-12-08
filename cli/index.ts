import {readdir, readFile} from 'node:fs/promises';
import path from 'node:path';
import {projectRoot} from '../engine/core/assets.js';
import {createEpisode} from '../tools/createEpisode.js';
import {previewEpisode} from '../tools/previewEpisode.js';
import {renderEpisode} from '../tools/renderEpisode.js';
import {validateEpisode} from '../tools/validateEpisode.js';

const [command, ...args] = process.argv.slice(2);

try {
  switch (command) {
    case 'new':
      await createEpisode(args[0]);
      break;
    case 'validate':
      await validate(args[0]);
      break;
    case 'list':
      await listEpisodes();
      break;
    case 'assets':
      await listAssets();
      break;
    case 'preview': {
      const {id, sceneId} = parseEpisodeAndScene(args);
      await previewEpisode(id, sceneId);
      break;
    }
    case 'render': {
      const {id, sceneId} = parseEpisodeAndScene(args);
      await renderEpisode(id, sceneId);
      break;
    }
    default:
      throw new Error('Usage: npm run video:<new|validate|preview|render|list|assets> -- [EpisodeName] [--scene scene-001]');
  }
} catch (error) {
  console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}

async function validate(id?: string): Promise<void> {
  if (!id) throw new Error('Provide an episode name.');
  const result = await validateEpisode(id);
  if (result.errors.length) {
    console.error(`Episode "${id}" is invalid:`);
    for (const error of result.errors) console.error(`  - ${error}`);
    process.exitCode = 1;
    return;
  }
  console.log(`Episode "${id}" is valid (${result.sceneCount} scenes; all referenced shared and local assets resolve).`);
}

async function listEpisodes(): Promise<void> {
  const episodesDir = path.join(projectRoot, 'episodes');
  const entries = await readdir(episodesDir, {withFileTypes: true});
  const episodes: string[] = [];
  for (const entry of entries.filter((item) => item.isDirectory())) {
    try {
      const config = JSON.parse(await readFile(path.join(episodesDir, entry.name, 'episode.json'), 'utf8')) as {title?: string};
      episodes.push(`${entry.name}${config.title && config.title !== entry.name ? ` — ${config.title}` : ''}`);
    } catch {
      episodes.push(`${entry.name} (missing or invalid episode.json)`);
    }
  }
  console.log(episodes.length ? episodes.join('\n') : 'No episodes yet. Create one with: npm run video:new -- <EpisodeName>');
}

async function listAssets(): Promise<void> {
  const assetRoot = path.join(projectRoot, 'assets');
  const characterRoot = path.join(assetRoot, 'characters');
  const characters = await readdir(characterRoot, {withFileTypes: true});
  console.log('Characters:');
  for (const character of characters.filter((entry) => entry.isDirectory())) {
    try {
      const config = JSON.parse(await readFile(path.join(characterRoot, character.name, 'character.json'), 'utf8')) as {name?: string};
      console.log(`  ${character.name}${config.name ? ` — ${config.name}` : ''}`);
    } catch (error) {
      console.log(`  ${character.name} (missing or invalid character.json: ${error instanceof Error ? error.message : String(error)})`);
    }
  }
  console.log('Shared assets:');
  for (const category of ['backgrounds', 'props', 'audio', 'music', 'fonts']) {
    const files = await listFiles(path.join(assetRoot, category));
    console.log(`  ${category}:`);
    if (files.length === 0) console.log('    (no files yet)');
    else for (const file of files) console.log(`    ${path.posix.join(category, file)}`);
  }
  console.log('Character files:');
  for (const character of characters.filter((entry) => entry.isDirectory())) {
    const files = await listFiles(path.join(characterRoot, character.name));
    for (const file of files) console.log(`  ${path.posix.join('characters', character.name, file)}`);
  }
}

async function listFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, {withFileTypes: true});
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name === '.gitkeep') continue;
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await listFiles(entryPath)).map((file) => `${entry.name}/${file}`));
    else files.push(entry.name);
  }
  return files;
}

function parseEpisodeAndScene(args: string[]): {id: string; sceneId?: string} {
  const id = args.find((item) => !item.startsWith('--'));
  if (!id) throw new Error('Provide an episode name.');
  const sceneIndex = args.indexOf('--scene');
  const sceneId = sceneIndex >= 0 ? args[sceneIndex + 1] : undefined;
  if (sceneIndex >= 0 && !sceneId) throw new Error('--scene requires a scene id, for example --scene scene-001.');
  if (sceneId && !/^[a-zA-Z0-9_-]+$/.test(sceneId)) throw new Error(`Invalid scene id "${sceneId}".`);
  if (args.some((item) => item.startsWith('--') && item !== '--scene')) throw new Error('The only supported option is --scene <scene-id>.');
  return {id, sceneId};
}
