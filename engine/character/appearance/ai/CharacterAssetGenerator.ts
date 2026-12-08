import {loadCharacterAssetProvider} from './CharacterAssetProvider.js';
import type {
  AppearanceGenerationRequest,
  CharacterAssetProvider,
  GeneratedCharacterAssets,
} from './CharacterAssetProvider.js';
import {rigPartNames} from '../../CharacterRequest.js';

export class CharacterAssetGenerator {
  constructor(
    private readonly providerLoader: () => Promise<CharacterAssetProvider> = () => loadCharacterAssetProvider(),
  ) {}

  async generate(
    request: AppearanceGenerationRequest,
    providerOverride?: CharacterAssetProvider,
  ): Promise<{
    provider: CharacterAssetProvider;
    assets: GeneratedCharacterAssets;
    generationSettings: Record<string, string | number | boolean>;
  }> {
    const provider = providerOverride ?? await this.providerLoader();
    const generationSettings = provider.generationSettings ?? request.generationSettings ?? {};
    const assets = await provider.generateAppearance({...request, generationSettings});
    if (!assets || typeof assets.svg !== 'string' || (assets.layers !== undefined && (typeof assets.layers !== 'object' || assets.layers === null || Array.isArray(assets.layers)))) {
      throw new Error(`Character asset provider "${provider.id}" returned an invalid generated-asset result`);
    }
    for (const [part, source] of Object.entries(assets.layers ?? {})) {
      if (!rigPartNames.includes(part as typeof rigPartNames[number]) || typeof source !== 'string') {
        throw new Error(`Character asset provider "${provider.id}" returned an invalid layer "${part}"`);
      }
    }
    return {provider, assets, generationSettings};
  }
}
