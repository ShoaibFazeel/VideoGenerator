import type {AnimationInstruction, AppearanceRequest, CharacterRequest, RigPartName} from './CharacterRequest.js';

export type CharacterPreparationContext = {
  episodeDir: string;
  sceneDurationInSeconds: number;
  fps?: number;
};

export type PreparedCharacter = {
  characterId: string;
  displayName: string;
  angle: string;
  position: {x: number; y: number; scale: number};
  appearance: {role?: string; outfit?: string; accessories: string[]};
  expression: string;
  referenceImage: string;
  baseImage: string;
  expressionImage?: string;
  outfitLayers: string[];
  accessoryLayers: string[];
  rigParts: Partial<Record<RigPartName, string>>;
  rigPivots: Partial<Record<RigPartName, {x: number; y: number}>>;
  mouthAnchor: {x: number; y: number; width: number; height: number; color: string};
  mouthShapes: Record<string, string>;
  rigMode: 'rigged' | 'flat';
  animations: AnimationInstruction[];
  compatibilityWarnings: string[];
  cacheKey?: string;
};

export type CharacterPreparationOptions = {
  generationPolicy?: 'reuse' | 'generate-if-missing' | 'regenerate';
  generateIfMissing?: boolean;
  regenerate?: boolean;
  prompt?: string;
  provider?: import('./appearance/ai/CharacterAssetProvider.js').CharacterAssetProvider;
};

export type PreparedAppearance = {
  baseImage?: string;
  outfitLayers: string[];
  accessoryLayers: string[];
  cacheKey?: string;
  generated?: boolean;
};

export type CharacterActionRequest = CharacterRequest;
export type Appearance = AppearanceRequest;
