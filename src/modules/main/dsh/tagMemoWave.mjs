/**
 * UniStudy — ESM Facade for Unified Local Education-Aware Memory Engine
 *
 * Delegates 100% to `src/modules/main/study/cognitiveRecallEngine.js` (single source of truth)
 * so DSH ESM plugins, FSRS ranking, and benchmark scripts share one unified tokenizer,
 * BM25 index, filler-word gate, and concept co-occurrence graph with zero duplicated logic.
 */

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const engine = require('../study/cognitiveRecallEngine.js');

export const STOPWORDS = engine.STOPWORDS;
export const TAGMEMO_WAVE_DEFAULTS = engine.ENGINE_DEFAULTS;
export const cleanTagList = engine.cleanTagList;
export const tokenizeText = engine.tokenizeText;
export const buildBm25Index = engine.buildBm25Index;
export const evaluateIdfContentGate = engine.evaluateIdfContentGate;
export const scoreBm25 = engine.scoreBm25;
export const buildTagCooccurrenceGraph = engine.buildTagCooccurrenceGraph;
export const propagateTagMemoWave = engine.propagateTagMemoWave;
export const computeItemWaveEnergy = engine.computeItemWaveEnergy;
