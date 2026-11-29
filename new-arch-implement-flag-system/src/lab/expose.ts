import { CONFIGS, DEFAULT_SCENE, PHASES, runEquivalence, runPhase, runProfile, runScenario } from './bench';
import { runDomBench } from './dom-bench';
import { SCENARIOS } from './scenarios';

/** Automation hook: `window.__lab` is used by tests/bench/run.mjs (headless Chrome + SwiftShader or a real GPU). */
(window as unknown as { __lab: unknown }).__lab = { CONFIGS, DEFAULT_SCENE, PHASES, SCENARIOS, runPhase, runScenario, runProfile, runEquivalence, runDomBench };
