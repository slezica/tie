// Terminal block font at DPR 1 (TIE_SCALE=1): the `terminal-glyphs` checks, default and one other config.
import { CONFIGS, glyphChecks } from './terminal-glyphs.mjs'

export const env = { TIE_SCALE: '1' }
export default (ctx, h) => glyphChecks(ctx, h, CONFIGS.slice(0, 2))
