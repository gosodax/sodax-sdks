import { defineConfig } from 'tsdown';
import { sharedOptions } from '../../tsdown.base.mts';

export default defineConfig({ ...sharedOptions, entry: 'src/index.ts' });
