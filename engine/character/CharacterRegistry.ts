import {readFile, readdir} from 'node:fs/promises';
import path from 'node:path';
import {projectRoot, resolveAsset} from '../core/assets.js';
import {rigPartNames, type RigPartName} from './CharacterRequest.js';
import {validateSvgFile} from './appearance/validateSvg.js';
import {z} from 'zod';

const assetReference = z.string().min(1);
const appearanceVariantSchema = z.object({
  baseImage: assetReference.optional(),
  outfits: z.record(z.string(), assetReference).default({}),
  accessories: z.record(z.string(), assetReference).default({}),
});
const pivotSchema = z.object({
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
});

export const characterDefinitionSchema = z.object({
  id: z.string().min(1).regex(/^[a-zA-Z0-9_-]+$/),
  name: z.string().min(1),
  referenceImage: assetReference,
  defaultExpression: z.string().min(1),
  defaultAngle: z.string().min(1),
  angles: z.record(z.string(), assetReference),
  expressions: z.record(z.string(), assetReference),
  clothing: z.record(z.string(), assetReference).default({}),
  accessories: z.record(z.string(), assetReference).default({}),
  appearances: z.record(z.string(), appearanceVariantSchema).default({}),
  rig: z.object({
    parts: z.partialRecord(z.enum(rigPartNames), assetReference).default({}),
    pivots: z.partialRecord(z.enum(rigPartNames), pivotSchema).default({}),
  }).optional(),
  mouthShapes: z.record(z.string().min(1), assetReference).default({}),
  mouthAnchor: z.object({
    x: z.number().min(0).max(360).default(180),
    y: z.number().min(0).max(520).default(220),
    width: z.number().positive().max(120).default(22),
    height: z.number().positive().max(80).default(16),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#a93f50'),
  }).default({x: 180, y: 220, width: 22, height: 16, color: '#a93f50'}),
  identityDescription: z.string().default(''),
  styleDescription: z.string().default(''),
  voice: z.object({
    description: z.string().default(''),
    language: z.string().default('en'),
  }).optional(),
  animations: z.array(z.string()).default([]),
});

export type CharacterDefinition = z.infer<typeof characterDefinitionSchema>;

export class CharacterRegistry {
  private readonly definitions = new Map<string, CharacterDefinition>();
  private readonly assetRoot: string;

  constructor(assetRoot = path.join(projectRoot, 'assets')) {
    this.assetRoot = assetRoot;
  }

  async load(characterId: string): Promise<CharacterDefinition> {
    if (!/^[a-zA-Z0-9_-]+$/.test(characterId)) {
      throw new Error(`Invalid character ID "${characterId}"`);
    }
    const cached = this.definitions.get(characterId);
    if (cached) return cached;

    const reference = `shared:characters/${characterId}/character.json`;
    const configPath = await resolveAsset(reference, projectRoot);
    let raw: unknown;
    try {
      raw = JSON.parse(await readFile(path.resolve(projectRoot, configPath), 'utf8')) as unknown;
    } catch (error) {
      throw new Error(`Cannot read character "${characterId}" definition: ${error instanceof Error ? error.message : String(error)}`);
    }
    const parsed = characterDefinitionSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(`Invalid character "${characterId}" definition: ${parsed.error.message}`);
    }
    if (parsed.data.id !== characterId) {
      throw new Error(`Character folder "${characterId}" contains definition for "${parsed.data.id}"`);
    }
    if (!parsed.data.angles[parsed.data.defaultAngle]) {
      throw new Error(`Character "${characterId}" default angle "${parsed.data.defaultAngle}" is not defined`);
    }
    if (!parsed.data.expressions[parsed.data.defaultExpression]) {
      throw new Error(`Character "${characterId}" default expression "${parsed.data.defaultExpression}" is not defined`);
    }
    this.definitions.set(characterId, parsed.data);
    return parsed.data;
  }

  async resolveVisual(reference: string, episodeDir: string): Promise<string> {
    const relativePath = await resolveAsset(reference, episodeDir);
    if (path.extname(relativePath).toLowerCase() === '.svg') {
      await validateSvgFile(path.resolve(projectRoot, relativePath));
    }
    return relativePath;
  }

  async validateAllAssets(characterId: string): Promise<{definition: CharacterDefinition; assets: string[]; warnings: string[]}> {
    const definition = await this.load(characterId);
    const references = new Set<string>([definition.referenceImage]);
    Object.values(definition.angles).forEach((value) => references.add(value));
    Object.values(definition.expressions).forEach((value) => references.add(value));
    Object.values(definition.clothing).forEach((value) => references.add(value));
    Object.values(definition.accessories).forEach((value) => references.add(value));
    for (const variant of Object.values(definition.appearances)) {
      if (variant.baseImage) references.add(variant.baseImage);
      Object.values(variant.outfits).forEach((value) => references.add(value));
      Object.values(variant.accessories).forEach((value) => references.add(value));
    }
    Object.values(definition.rig?.parts ?? {}).forEach((value) => references.add(value));
    Object.values(definition.mouthShapes).forEach((value) => references.add(value));

    const resolved = await Promise.all([...references].map((reference) => this.resolveVisual(reference, projectRoot)));
    const warnings: string[] = [];
    const configuredParts = Object.keys(definition.rig?.parts ?? {});
    if (configuredParts.length > 0 && configuredParts.length < rigPartNames.length) {
      warnings.push(`Rig specifies ${configuredParts.length} of ${rigPartNames.length} body parts; whole-character fallback will be used.`);
    }
    if (configuredParts.length === 0) {
      const base = definition.angles[definition.defaultAngle] ?? definition.referenceImage;
      const relativePath = await resolveAsset(base, projectRoot);
      if (path.extname(relativePath).toLowerCase() === '.svg') {
        const svg = await validateSvgFile(path.resolve(projectRoot, relativePath));
        if (svg.declaredParts.length > 0) {
          warnings.push('SVG contains data-part groups but no explicit rig.parts mapping; it will render as a flat image.');
        }
      }
    }
    return {definition, assets: resolved, warnings};
  }

  async list(): Promise<Array<{id: string; name: string}>> {
    const directory = path.join(this.assetRoot, 'characters');
    let entries;
    try {
      entries = await readdir(directory, {withFileTypes: true});
    } catch (error) {
      throw new Error(`Cannot list character library ${directory}: ${error instanceof Error ? error.message : String(error)}`);
    }
    const characters: Array<{id: string; name: string}> = [];
    for (const entry of entries.filter((item) => item.isDirectory())) {
      const definition = await this.load(entry.name);
      characters.push({id: definition.id, name: definition.name});
    }
    return characters.sort((a, b) => a.id.localeCompare(b.id));
  }
}
