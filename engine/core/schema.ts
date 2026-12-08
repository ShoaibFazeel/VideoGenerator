import {z} from 'zod';

const assetReference = z.string().min(1);

export const characterActionSchema = z.object({
  character: z.string().min(1),
  x: z.number().min(-100).max(200).default(50),
  y: z.number().min(-100).max(200).default(55),
  scale: z.number().positive().max(5).default(1),
  expression: z.string().optional(),
  angle: z.string().optional(),
  clothing: z.string().optional(),
  animation: z.enum(['none', 'fade-in', 'slide-in-left', 'slide-in-right', 'bob', 'wave']).default('none'),
});

export const sceneSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]+$/),
  title: z.string().min(1),
  durationInSeconds: z.number().positive().max(600),
  background: assetReference,
  transition: z.object({
    type: z.enum(['fade', 'wipe']).default('fade'),
    durationInSeconds: z.number().nonnegative().max(10).default(0.5),
  }).optional(),
  fontFamily: z.string().regex(/^[a-zA-Z0-9_-]+$/).optional(),
  camera: z.object({
    startScale: z.number().positive().max(4).default(1),
    endScale: z.number().positive().max(4).default(1),
    startX: z.number().default(0),
    endX: z.number().default(0),
    startY: z.number().default(0),
    endY: z.number().default(0),
  }).optional(),
  characters: z.array(characterActionSchema).default([]),
  props: z.array(z.object({
    asset: assetReference,
    x: z.number().default(50),
    y: z.number().default(50),
    width: z.number().positive().default(180),
    height: z.number().positive().default(180),
    rotation: z.number().default(0),
  })).default([]),
  soundEffects: z.array(z.object({
    asset: assetReference,
    startInSeconds: z.number().nonnegative().default(0),
    volume: z.number().min(0).max(1).default(1),
  })).default([]),
  dialogue: z.object({
    speaker: z.string().min(1),
    text: z.string().min(1),
  }).optional(),
  narrationAudio: assetReference.optional(),
});

export const episodeSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]+$/),
  title: z.string().min(1),
  description: z.string().default(''),
  fps: z.number().int().min(1).max(120).default(30),
  width: z.number().int().positive().max(7680).default(1920),
  height: z.number().int().positive().max(4320).default(1080),
  scenes: z.array(z.string().min(1)).min(1),
  music: assetReference.optional(),
  fonts: z.record(z.string().regex(/^[a-zA-Z0-9_-]+$/), assetReference).default({}),
  narrationScript: z.string().optional(),
  output: z.object({
    codec: z.enum(['h264', 'h265']).default('h264'),
    crf: z.number().int().min(0).max(51).default(20),
  }).default({codec: 'h264', crf: 20}),
});

export const characterSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  referenceImage: assetReference,
  defaultExpression: z.string().min(1),
  defaultAngle: z.string().min(1),
  angles: z.record(z.string(), assetReference),
  expressions: z.record(z.string(), assetReference),
  clothing: z.record(z.string(), assetReference).default({}),
  voice: z.object({
    description: z.string().default(''),
    language: z.string().default('en'),
  }).optional(),
  animations: z.array(z.enum(['none', 'fade-in', 'slide-in-left', 'slide-in-right', 'bob', 'wave'])).default([]),
});

export type EpisodeConfig = z.infer<typeof episodeSchema>;
export type SceneConfig = z.infer<typeof sceneSchema>;
export type CharacterConfig = z.infer<typeof characterSchema>;
