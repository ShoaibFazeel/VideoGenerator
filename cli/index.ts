import {readdir, readFile} from 'node:fs/promises';
import path from 'node:path';
import {projectRoot} from '../engine/core/assets.js';
import {createEpisode} from '../tools/createEpisode.js';
import {previewEpisode} from '../tools/previewEpisode.js';
import {renderEpisode} from '../tools/renderEpisode.js';
import {validateEpisode} from '../tools/validateEpisode.js';
import {prepareEpisode} from '../tools/prepareEpisode.js';
import {characterService} from '../engine/character/CharacterService.js';
import {characterRequestSchema} from '../engine/character/CharacterRequest.js';
import {animationRegistry} from '../engine/character/animation/AnimationRegistry.js';

const [command, ...args] = process.argv.slice(2);

try {
  switch (command) {
    case 'new':
      await createEpisode(args[0]);
      break;
    case 'validate':
      await validate(args[0]);
      break;
    case 'prepare':
      await prepare(args);
      break;
    case 'list':
      await listEpisodes();
      break;
    case 'assets':
      await listAssets();
      break;
    case 'characters':
      await listCharacters();
      break;
    case 'animations':
      console.log(animationRegistry.list().join('\n'));
      break;
    case 'character-validate':
      await validateCharacter(args[0]);
      break;
    case 'character-prepare':
      await prepareCharacter(args);
      break;
    case 'appearances':
      await listAppearances(args[0]);
      break;
    case 'appearance-invalidate':
      await invalidateAppearance(args);
      break;
    case 'preview': {
      const {id, sceneId, generate} = parseEpisodeAndScene(args);
      if (generate) await prepareAndReport(id, {sceneId, generateMissing: true});
      await previewEpisode(id, sceneId);
      break;
    }
    case 'render': {
      const {id, sceneId, generate} = parseEpisodeAndScene(args);
      if (generate) await prepareAndReport(id, {sceneId, generateMissing: true});
      await renderEpisode(id, sceneId);
      break;
    }
    default:
      throw new Error('Usage: npm run video:<new|prepare|validate|preview|render|list|assets|characters|animations|character-validate|character-prepare|appearances|appearance-invalidate> -- [arguments]');
  }
} catch (error) {
  console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}

async function prepare(args: string[]): Promise<void> {
  const {id, sceneId, generate} = parseEpisodeAndScene(args);
  await prepareAndReport(id, {sceneId, generateMissing: generate});
}

async function prepareAndReport(
  id: string,
  options: {sceneId?: string; generateMissing?: boolean},
): Promise<void> {
  const result = await prepareEpisode(id, options);
  console.log(`Episode "${id}" is prepared (${result.sceneCount} scene(s), ${result.characterCount} character action(s); ${options.generateMissing ? 'generation enabled' : 'manual/cache reuse only'}).`);
  for (const character of result.characters) {
    console.log(`  ${character.sceneId}: ${character.characterId}${character.role ? ` / ${character.role}` : ''} — ${character.rigMode}, ${character.source}`);
    for (const warning of character.warnings) console.warn(`    Warning: ${warning}`);
  }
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

async function listCharacters(): Promise<void> {
  const characters = await characterService.listCharacters();
  console.log(characters.length ? characters.map(({id, name}) => `${id} — ${name}`).join('\n') : 'No characters registered.');
}

async function validateCharacter(characterId?: string): Promise<void> {
  if (!characterId) throw new Error('Provide a character ID.');
  const result = await characterService.validateCharacter(characterId);
  console.log(`Character "${characterId}" is valid (${result.assets.length} assets checked).`);
  for (const warning of result.warnings) console.warn(`Warning: ${warning}`);
}

async function prepareCharacter(args: string[]): Promise<void> {
  const characterId = args[0];
  if (!characterId) throw new Error('Provide a character ID.');
  const options = parseCharacterOptions(args.slice(1));
  if (!options.role) throw new Error('character-prepare requires --role <role>.');
  const request = characterRequestSchema.parse({
    character: characterId,
    appearance: {
      role: options.role,
      outfit: options.outfit,
      accessories: options.accessories,
      prompt: options.prompt,
      rig: options.requireRig ? 'required' : undefined,
    },
    expression: options.expression,
    animations: [],
  });
  const prepared = await characterService.prepare(request, {episodeDir: projectRoot, sceneDurationInSeconds: 1}, {
    generateIfMissing: options.generate,
    regenerate: options.force,
  });
  console.log(`Prepared ${characterId} / ${options.role} (${prepared.rigMode}${prepared.cacheKey ? `, cache ${prepared.cacheKey}` : ', manual assets'}).`);
  for (const warning of prepared.compatibilityWarnings) console.warn(`Warning: ${warning}`);
}

async function listAppearances(characterId?: string): Promise<void> {
  const appearances = await characterService.listGeneratedAppearances(characterId);
  if (appearances.length === 0) {
    console.log('No generated appearances found.');
    return;
  }
  for (const appearance of appearances) {
    console.log(`${appearance.characterId}/${appearance.role} ${appearance.cacheKey} (${appearance.provider}/${appearance.model}, ${appearance.createdAt}, ${appearance.rigMode})`);
  }
}

async function invalidateAppearance(args: string[]): Promise<void> {
  const characterId = args[0];
  const cacheKey = args[1];
  if (!characterId || !cacheKey) throw new Error('Usage: video:appearance-invalidate -- <characterId> <cacheKey>');
  await characterService.invalidateAppearance(characterId, cacheKey);
  console.log(`Removed cached appearance ${cacheKey} for "${characterId}".`);
}

function parseCharacterOptions(args: string[]): {
  role?: string;
  outfit?: string;
  accessories: string[];
  expression?: string;
  prompt?: string;
  generate: boolean;
  force: boolean;
  requireRig: boolean;
} {
  const result: ReturnType<typeof parseCharacterOptions> = {accessories: [], generate: false, force: false, requireRig: false};
  for (let index = 0; index < args.length; index += 1) {
    const option = args[index];
    if (option === '--generate') result.generate = true;
    else if (option === '--require-rig') result.requireRig = true;
    else if (option === '--force') {
      result.force = true;
      result.generate = true;
    } else if (['--role', '--outfit', '--accessory', '--expression', '--prompt'].includes(option)) {
      const value = args[index + 1];
      if (!value || value.startsWith('--')) throw new Error(`${option} requires a value.`);
      index += 1;
      if (option === '--role') result.role = value;
      if (option === '--outfit') result.outfit = value;
      if (option === '--accessory') result.accessories.push(value);
      if (option === '--expression') result.expression = value;
      if (option === '--prompt') result.prompt = value;
    } else {
      throw new Error(`Unknown character option "${option}".`);
    }
  }
  return result;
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

function parseEpisodeAndScene(args: string[]): {id: string; sceneId?: string; generate: boolean} {
  const id = args[0];
  if (!id) throw new Error('Provide an episode name.');
  if (id.startsWith('--')) throw new Error('Provide the episode name before command options.');
  let sceneId: string | undefined;
  let generate = false;
  for (let index = 1; index < args.length; index += 1) {
    const option = args[index];
    if (option === '--generate') {
      generate = true;
    } else if (option === '--scene') {
      const value = args[index + 1];
      if (!value || value.startsWith('--')) throw new Error('--scene requires a scene id, for example --scene scene-001.');
      if (sceneId) throw new Error('Only one --scene option may be provided.');
      sceneId = value;
      index += 1;
    } else {
      throw new Error(`Unknown option "${option}". Supported options are --scene <scene-id> and --generate.`);
    }
  }
  if (sceneId && !/^[a-zA-Z0-9_-]+$/.test(sceneId)) throw new Error(`Invalid scene id "${sceneId}".`);
  return {id, sceneId, generate};
}
