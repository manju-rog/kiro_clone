// Placeholder for Zod schemas
import { z } from 'zod';

export const ForgeConfigSchema = z.object({
  version: z.string(),
  workspaceRoot: z.string(),
});
