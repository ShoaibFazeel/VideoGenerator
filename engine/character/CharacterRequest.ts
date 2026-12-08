import {z} from 'zod';

export const animationTypes = [
  'none',
  'fade-in',
  'fade-out',
  'slide-in-left',
  'slide-in-right',
  'slide-out-left',
  'slide-out-right',
  'move',
  'scale',
  'rotate',
  'idle',
  'bob',
  'wave',
  'walk',
  'run',
  'talk',
  'point',
  'think',
] as const;

export const rigPartNames = ['head', 'torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'] as const;

const lipSyncCueSchema = z.object({
  timeSeconds: z.number().nonnegative(),
  shape: z.string().min(1).max(64),
  phoneme: z.string().min(1).max(16).optional(),
  mouthOpen: z.number().min(0).max(1).optional(),
});

const lipSyncTrackSchema = z.object({
  cues: z.array(lipSyncCueSchema).max(10000),
}).superRefine((track, context) => {
  for (let index = 1; index < track.cues.length; index += 1) {
    if (track.cues[index]!.timeSeconds < track.cues[index - 1]!.timeSeconds) {
      context.addIssue({
        code: 'custom',
        path: ['cues', index, 'timeSeconds'],
        message: 'Lip-sync cues must be ordered by nondecreasing audio timestamp.',
      });
    }
  }
});

export const animationInstructionSchema = z.object({
  type: z.enum(animationTypes),
  start: z.number().nonnegative().default(0),
  duration: z.number().positive().max(600).default(1),
  direction: z.enum(['left', 'right', 'up', 'down']).optional(),
  loop: z.boolean().default(false),
  distance: z.number().finite().optional(),
  fromX: z.number().finite().optional(),
  toX: z.number().finite().optional(),
  fromY: z.number().finite().optional(),
  toY: z.number().finite().optional(),
  fromScale: z.number().positive().max(10).optional(),
  toScale: z.number().positive().max(10).optional(),
  fromRotation: z.number().finite().optional(),
  toRotation: z.number().finite().optional(),
  dialogue: z.string().optional(),
  lipSync: lipSyncTrackSchema.optional(),
}).superRefine((instruction, context) => {
  if (instruction.lipSync && instruction.type !== 'talk') {
    context.addIssue({
      code: 'custom',
      path: ['lipSync'],
      message: 'Lip-sync cue tracks are only supported on talk animations.',
    });
  }
});

export const appearanceRequestSchema = z.object({
  role: z.string().min(1).max(64).optional(),
  outfit: z.string().min(1).max(64).optional(),
  accessories: z.array(z.string().min(1).max(64)).default([]),
  prompt: z.string().max(4000).optional(),
  rig: z.enum(['prefer', 'required']).optional(),
});

export const characterRequestSchema = z.object({
  character: z.string().min(1).regex(/^[a-zA-Z0-9_-]+$/),
  appearance: appearanceRequestSchema.optional(),
  expression: z.string().min(1).optional(),
  angle: z.string().min(1).optional(),
  clothing: z.string().min(1).optional(),
  accessories: z.array(z.string().min(1)).default([]),
  animation: z.enum(animationTypes).default('none'),
  animations: z.array(animationInstructionSchema).default([]),
  x: z.number().min(-100).max(200).default(50),
  y: z.number().min(-100).max(200).default(55),
  scale: z.number().positive().max(5).default(1),
});

export type AnimationType = typeof animationTypes[number];
export type RigPartName = typeof rigPartNames[number];
export type AnimationInstruction = z.infer<typeof animationInstructionSchema>;
export type AppearanceRequest = z.infer<typeof appearanceRequestSchema>;
export type CharacterRequest = z.infer<typeof characterRequestSchema>;
export type CharacterRequestInput = z.input<typeof characterRequestSchema>;
