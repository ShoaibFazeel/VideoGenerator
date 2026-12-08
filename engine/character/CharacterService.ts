import type {CharacterPreparationContext, CharacterPreparationOptions, PreparedCharacter} from './CharacterContext.js';
import {characterRequestSchema, type CharacterRequestInput} from './CharacterRequest.js';
import {CharacterFactory} from './CharacterFactory.js';
import {CharacterRegistry} from './CharacterRegistry.js';
import {projectRoot} from '../core/assets.js';

export class CharacterService {
  private readonly defaultContext: CharacterPreparationContext = {
    episodeDir: projectRoot,
    sceneDurationInSeconds: 1,
    fps: 30,
  };

  constructor(
    private readonly factory = new CharacterFactory(),
    private readonly registry = new CharacterRegistry(),
  ) {}

  async prepare(
    request: CharacterRequestInput,
    context: CharacterPreparationContext = this.defaultContext,
    options: CharacterPreparationOptions = {},
  ): Promise<PreparedCharacter> {
    const parsedRequest = characterRequestSchema.parse(request);
    return this.factory.prepare(parsedRequest, context, options);
  }

  async prepareMany(
    requests: CharacterRequestInput[],
    context: CharacterPreparationContext = this.defaultContext,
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
