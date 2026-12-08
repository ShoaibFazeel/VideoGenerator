import type {RigPartName} from '../../CharacterRequest.js';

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
    throw new Error('No AI character asset provider is configured. Set CHARACTER_ASSET_PROVIDER_MODULE to a provider module before requesting generation.');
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

import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {projectRoot} from '../../../core/assets.js';

function resolve(moduleReference: string): string {
  return path.isAbsolute(moduleReference) ? moduleReference : path.resolve(projectRoot, moduleReference);
}
