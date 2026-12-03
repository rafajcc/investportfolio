#!/usr/bin/env node
/**
 * The Cloudflare Vite plugin emits `dist/worker/.dev.vars` so that `vite preview`
 * can load local secrets. That file must never reach a deployment artifact.
 *
 * This script removes it immediately before `wrangler deploy`. It is a no-op when
 * the file does not exist (for example in CI, where `.dev.vars` is absent).
 */
import { rm } from 'node:fs/promises';
import path from 'node:path';

const target = path.join(process.cwd(), 'dist', 'worker', '.dev.vars');
await rm(target, { force: true });
console.log(`Removed ${path.relative(process.cwd(), target)} from the deploy output.`);
