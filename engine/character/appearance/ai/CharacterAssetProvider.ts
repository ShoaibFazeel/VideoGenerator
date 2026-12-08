import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {projectRoot} from '../../../core/assets.js';
import type {RigPartName} from '../../CharacterRequest.js';
import {OpenAICharacterAssetProvider} from './OpenAICharacterAssetProvider.js';

export type AppearanceGenerationRequest = {
  characterId: string;
  characterName: string;
  identityDescription: string;
  styleDescription: string;
  role: string;
  outfit?: string;
  accessories: string[];
  prompt: string;
  sourceSvg: string;
  generationSettings?: Record<string, string | number | boolean>;
};

export type GeneratedCharacterAssets = {
  svg: string;
  layers?: Partial<Record<RigPartName, string>>;
};

export interface CharacterAssetProvider {
  readonly id: string;
  readonly model: string;
  readonly generationSettings?: Record<string, string | number | boolean>;
  generateAppearance(request: AppearanceGenerationRequest): Promise<GeneratedCharacterAssets>;
}

export async function loadCharacterAssetProvider(
  moduleReference = process.env.CHARACTER_ASSET_PROVIDER_MODULE,
): Promise<CharacterAssetProvider> {
  if (!moduleReference) {
    if (process.env.OPENAI_API_KEY) return new OpenAICharacterAssetProvider();
    throw new Error('No AI character asset provider is configured. Set OPENAI_API_KEY to use the built-in OpenAI provider or set CHARACTER_ASSET_PROVIDER_MODULE to a custom provider module.');
  }
  const moduleUrl = moduleReference.startsWith('file:')
    ? moduleReference
    : pathToFileURL(resolve(moduleReference)).href;
  let imported: Record<string, unknown>;
  try {
    imported = await import(moduleUrl) as Record<string, unknown>;
  } catch (error) {
    throw new Error(`Cannot load character asset provider "${moduleReference}": ${error instanceof Error ? error.message : String(error)}`);
  }
  const provider = (imported.characterAssetProvider ?? imported.default) as CharacterAssetProvider | undefined;
  if (!provider || typeof provider.generateAppearance !== 'function' || typeof provider.id !== 'string' || typeof provider.model !== 'string') {
    throw new Error(`Provider module "${moduleReference}" must export a CharacterAssetProvider as default or characterAssetProvider.`);
  }
  return provider;
}

function resolve(moduleReference: string): string {
  return path.isAbsolute(moduleReference) ? moduleReference : path.resolve(projectRoot, moduleReference);
}
