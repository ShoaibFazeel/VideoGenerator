import type {CharacterPreparationContext, CharacterPreparationOptions, PreparedCharacter} from './CharacterContext.js';
import type {CharacterRequest} from './CharacterRequest.js';
import {CharacterFactory} from './CharacterFactory.js';
import {CharacterRegistry} from './CharacterRegistry.js';

export class CharacterService {
  constructor(
    private readonly factory = new CharacterFactory(),
    private readonly registry = new CharacterRegistry(),
  ) {}

  async prepare(
    request: CharacterRequest,
    context: CharacterPreparationContext,
    options: CharacterPreparationOptions = {},
  ): Promise<PreparedCharacter> {
    return this.factory.prepare(request, context, options);
  }

  async prepareMany(
    requests: CharacterRequest[],
    context: CharacterPreparationContext,
    options: CharacterPreparationOptions = {},
  ): Promise<PreparedCharacter[]> {
    return Promise.all(requests.map((request) => this.prepare(request, context, options)));
  }

  async listCharacters() {
    return this.registry.list();
  }

  async validateCharacter(characterId: string) {
    return this.registry.validateAllAssets(characterId);
  }

  async listGeneratedAppearances(characterId?: string) {
    return this.factory.listGeneratedAppearances(characterId);
  }

  async invalidateAppearance(characterId: string, cacheKey: string): Promise<void> {
    await this.factory.invalidateAppearance(characterId, cacheKey);
  }
}

export const characterService = new CharacterService();
