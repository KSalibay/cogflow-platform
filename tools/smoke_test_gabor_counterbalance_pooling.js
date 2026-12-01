#!/usr/bin/env node
/**
 * Smoke tests for the Gabor task scheduling fixes requested by Evelyn & Kelly:
 *   1. Counterbalanced trial generation is exact (not probabilistic) and
 *      consistent across all block types:
 *        - bidirectional-cue blocks get exact left/right target counts
 *        - directional-cue blocks get exact valid/invalid counts
 *        - tilt x distractor combinations are balanced within each target side
 *   2. "Shuffle Everything Together" (pool_across_randomize_groups) interleaves
 *      trials between as well as within blocks, while "Randomize Between
 *      Blocks" keeps each block's trials contiguous.
 *   3. Pooled interleaving with a shared mini-block structure keeps global
 *      break cadence.
 *
 * Run: node tools/smoke_test_gabor_counterbalance_pooling.js
 */

'use strict';

const fs = require('fs');
const path = require('path');

global.window = {
  location: { href: 'http://localhost/' },
  cogflowState: {},
};

const compilerSource = fs.readFileSync(
  path.join(__dirname, '../frontend/interpreter/src/timelineCompiler.js'),
  'utf8'
);
eval(compilerSource);

const { expandTimeline } = global.window.TimelineCompiler;

let passed = 0;
let failed = 0;
const failures = [];

function assert(label, condition, detail = '') {
  if (condition) {
    passed++;
    console.log(`  \u2713  ${label}`);
  } else {
    failed++;
    const msg = detail ? `${label} \u2014 ${detail}` : label;
    failures.push(msg);
    console.error(`  \u2717  ${msg}`);
  }
}

function section(title) {
  console.log(`\n\u2501\u2501\u2501 ${title} \u2501\u2501\u2501`);
}

function makeGaborBlock(label, length, parameterValues = {}, extra = {}) {
  return {
    type: 'block',
    component_type: 'gabor-trial',
    component_label: label,
    length,
    parameter_values: {
      target_location: ['left', 'right'],
      target_tilt_deg: [-45, 45],
      distractor_orientation_deg: [0, 90],
      ...parameterValues,
    },
    ...extra,
  };
}

function countBy(trials, keyFn) {
  const counts = new Map();
  for (const t of trials) {
    const k = keyFn(t);
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  return counts;
}

function gaborTrials(tl) {
  return tl.filter((t) => t && t.type === 'gabor-trial');
}

function labelTransitions(trials) {
  let transitions = 0;
  for (let i = 1; i < trials.length; i++) {
    if (trials[i]._source_component_label !== trials[i - 1]._source_component_label) transitions++;
  }
  return transitions;
}

// ---------------------------------------------------------------------------
section('1. Bidirectional-cue blocks: exact left/right target counts');
// ---------------------------------------------------------------------------
{
  // No explicit target_left_probability: counts must still be exactly balanced.
  const tl = expandTimeline([
    makeGaborBlock('B1', 20, { spatial_cue: ['both'] }),
    makeGaborBlock('B2', 20, { spatial_cue: ['both'] }),
    makeGaborBlock('B3', 20, { spatial_cue: ['both'] }),
  ], {});

  const perBlock = new Map();
  for (const t of gaborTrials(tl)) {
    const label = t._source_component_label;
    if (!perBlock.has(label)) perBlock.set(label, []);
    perBlock.get(label).push(t);
  }

  for (const [label, trials] of perBlock.entries()) {
    const counts = countBy(trials, (t) => t.target_location);
    assert(
      `Block ${label} (no explicit probability): exactly 10 left / 10 right`,
      counts.get('left') === 10 && counts.get('right') === 10,
      `got left=${counts.get('left')}, right=${counts.get('right')}`
    );
  }
}

{
  // Explicit target_left_probability of 0.5 on a 20-trial block.
  const tl = expandTimeline([
    makeGaborBlock('B1', 20, { spatial_cue: ['both'], target_left_probability: 0.5 }),
  ], {});
  const counts = countBy(gaborTrials(tl), (t) => t.target_location);
  assert(
    'Explicit p=0.5, 20 trials: exactly 10 left / 10 right',
    counts.get('left') === 10 && counts.get('right') === 10,
    `got left=${counts.get('left')}, right=${counts.get('right')}`
  );
}

{
  // Fractional per-block counts (p=0.5, 5 trials) must balance across
  // repeated same-signature blocks: 2 or 3 per block, 10 in total.
  const blocks = [1, 2, 3, 4].map((i) => makeGaborBlock(`F${i}`, 5, {
    spatial_cue: ['both'],
    target_left_probability: 0.5,
  }));
  const tl = expandTimeline(blocks, {});
  const trials = gaborTrials(tl);
  const totalLeft = trials.filter((t) => t.target_location === 'left').length;
  assert(
    'Fractional split (4 x 5 trials, p=0.5): 10 left in total',
    totalLeft === 10,
    `got ${totalLeft}`
  );
}

// ---------------------------------------------------------------------------
section('2. Directional-cue blocks: exact valid/invalid counts');
// ---------------------------------------------------------------------------
{
  const tl = expandTimeline([
    makeGaborBlock('D1', 100, {
      spatial_cue: ['left'],
      spatial_cue_validity_probability: 0.8,
      spatial_cue_target_mode: 'couple_target_to_cue',
    }),
  ], {});
  const trials = gaborTrials(tl);
  const valid = trials.filter((t) => t.spatial_cue_valid === true).length;
  const targetLeft = trials.filter((t) => t.target_location === 'left').length;
  assert(
    'Left cue, p(valid)=0.8, 100 trials: exactly 80 valid / 20 invalid',
    valid === 80,
    `got ${valid} valid`
  );
  assert(
    'Left cue, p(valid)=0.8, 100 trials: target on cued side exactly 80 times',
    targetLeft === 80,
    `got ${targetLeft}`
  );
}

{
  // Smaller blocks (below the old 24-trial refill chunk) must also be exact.
  const tl = expandTimeline([
    makeGaborBlock('D2', 20, {
      spatial_cue: ['right'],
      spatial_cue_validity_probability: 0.8,
      spatial_cue_target_mode: 'couple_target_to_cue',
    }),
  ], {});
  const trials = gaborTrials(tl);
  const valid = trials.filter((t) => t.spatial_cue_valid === true).length;
  assert(
    'Right cue, p(valid)=0.8, 20 trials: exactly 16 valid / 4 invalid',
    valid === 16,
    `got ${valid} valid`
  );
}

// ---------------------------------------------------------------------------
section('3. Tilt x distractor combinations balanced within target side');
// ---------------------------------------------------------------------------
{
  // 16 trials, p=0.5 -> 8 per side -> 4 combos x 2 exactly.
  const tl = expandTimeline([
    makeGaborBlock('T1', 16, { spatial_cue: ['both'], target_left_probability: 0.5 }),
  ], {});
  const trials = gaborTrials(tl);
  let exact = true;
  let detail = '';
  for (const side of ['left', 'right']) {
    const sideTrials = trials.filter((t) => t.target_location === side);
    const comboCounts = countBy(sideTrials, (t) => `${t.target_tilt_deg}|${t.distractor_orientation_deg}`);
    if (comboCounts.size !== 4 || [...comboCounts.values()].some((c) => c !== 2)) {
      exact = false;
      detail += `${side}: ${JSON.stringify([...comboCounts.entries()])} `;
    }
  }
  assert('16 trials, p=0.5: each tilt x distractor combo appears exactly twice per side', exact, detail);
}

// ---------------------------------------------------------------------------
section('4. Value-coupled blocks: exact counts, consistent with cue coupling');
// ---------------------------------------------------------------------------
{
  // Bidirectional cue with identical value cues on both sides: the target side
  // is ambiguous, so it must be exactly balanced (10/10), not a coin flip.
  const tl = expandTimeline([
    makeGaborBlock('V1', 20, {
      target_location: ['left'],
      spatial_cue: ['both'],
      left_value: ['low'],
      right_value: ['low'],
      value_target_value: 'low',
      spatial_cue_validity_probability: 1,
      spatial_cue_target_mode: 'couple_target_to_cue',
    }),
  ], {});
  const counts = countBy(gaborTrials(tl), (t) => t.target_location);
  assert(
    'Bidirectional cue + symmetric value cues: exactly 10 left / 10 right',
    counts.get('left') === 10 && counts.get('right') === 10,
    `got left=${counts.get('left')}, right=${counts.get('right')}`
  );
}

{
  // Bidirectional cue with asymmetric value cues: target follows the value side
  // deterministically.
  const tl = expandTimeline([
    makeGaborBlock('V2', 20, {
      target_location: ['left'],
      spatial_cue: ['both'],
      left_value: ['low'],
      right_value: ['high'],
      value_target_value: 'high',
      spatial_cue_validity_probability: 1,
      spatial_cue_target_mode: 'couple_target_to_cue',
    }),
  ], {});
  const counts = countBy(gaborTrials(tl), (t) => t.target_location);
  assert(
    'Bidirectional cue + asymmetric value cues: target always on value side',
    (counts.get('right') || 0) === 20,
    `got right=${counts.get('right')}`
  );
}

{
  // Directional cue blocks keep cue-validity coupling even when value cues are
  // symmetric: an invalid-left-cue block must put every target on the right.
  const tl = expandTimeline([
    makeGaborBlock('V3', 20, {
      target_location: ['left'],
      spatial_cue: ['left'],
      left_value: ['low'],
      right_value: ['low'],
      value_target_value: 'low',
      spatial_cue_validity_probability: 0,
      spatial_cue_target_mode: 'couple_target_to_cue',
    }),
  ], {});
  const counts = countBy(gaborTrials(tl), (t) => t.target_location);
  assert(
    'Directional invalid-cue block + symmetric value cues: all 20 targets opposite the cue',
    (counts.get('right') || 0) === 20,
    `got right=${counts.get('right')}`
  );
}

// ---------------------------------------------------------------------------
section('5. "Shuffle Everything Together" interleaves trials across blocks');
// ---------------------------------------------------------------------------
{
  const tl = expandTimeline([
    {
      type: 'randomize-group',
      randomizable_across_markers: true,
      pool_across_randomize_groups: true,
      items: [
        makeGaborBlock('A', 20, { spatial_cue: ['left'] }),
        makeGaborBlock('B', 20, { spatial_cue: ['right'] }),
        makeGaborBlock('C', 20, { spatial_cue: ['both'] }),
      ],
    },
  ], {});

  const trials = gaborTrials(tl);
  const counts = countBy(trials, (t) => t._source_component_label);
  assert(
    'Pooled: all 60 trials kept (20 per block)',
    trials.length === 60 && counts.get('A') === 20 && counts.get('B') === 20 && counts.get('C') === 20,
    `total=${trials.length}, counts=${JSON.stringify([...counts.entries()])}`
  );

  const transitions = labelTransitions(trials);
  assert(
    'Pooled: trials interleave between blocks (block-label transitions >> block count)',
    transitions >= 10,
    `got ${transitions} transitions`
  );
}

{
  // Two adjacent opted-in sibling groups pool together.
  const group = (label1, label2) => ({
    type: 'randomize-group',
    randomizable_across_markers: true,
    pool_across_randomize_groups: true,
    items: [
      makeGaborBlock(label1, 15, { spatial_cue: ['left'] }),
      makeGaborBlock(label2, 15, { spatial_cue: ['right'] }),
    ],
  });
  const tl = expandTimeline([group('A', 'B'), group('C', 'D')], {});
  const trials = gaborTrials(tl);
  const firstHalfLabels = new Set(trials.slice(0, 30).map((t) => t._source_component_label));
  assert(
    'Pooled siblings: trials from both groups mix in the first half',
    trials.length === 60 && firstHalfLabels.size > 2,
    `labels in first half: ${JSON.stringify([...firstHalfLabels])}`
  );
}

{
  // Regression: without explicit opt-in, each block's trials stay contiguous.
  const tl = expandTimeline([
    {
      type: 'randomize-group',
      randomizable_across_markers: true,
      items: [
        makeGaborBlock('A', 20, { spatial_cue: ['left'] }),
        makeGaborBlock('B', 20, { spatial_cue: ['right'] }),
        makeGaborBlock('C', 20, { spatial_cue: ['both'] }),
      ],
    },
  ], {});
  const trials = gaborTrials(tl);
  const transitions = labelTransitions(trials);
  assert(
    'No opt-in ("Randomize Between Blocks"): blocks stay contiguous (2 transitions)',
    trials.length === 60 && transitions === 2,
    `got ${transitions} transitions`
  );
}

// ---------------------------------------------------------------------------
section('6. Pooled interleaving with shared mini-block break structure');
// ---------------------------------------------------------------------------
{
  const mb = {
    enabled: true,
    break_every_n_trials: 18,
    break_message: 'Take a short break.',
    break_escape_keys: 'space',
    force_wait_for_break: false,
    counterbalance_conditions: false,
  };
  const tl = expandTimeline([
    {
      type: 'randomize-group',
      randomizable_across_markers: true,
      pool_across_randomize_groups: true,
      items: [
        makeGaborBlock('A', 20, { spatial_cue: ['left'] }, { miniblock_structure: mb }),
        makeGaborBlock('B', 20, { spatial_cue: ['right'] }, { miniblock_structure: mb }),
        makeGaborBlock('C', 20, { spatial_cue: ['both'] }, { miniblock_structure: mb }),
      ],
    },
  ], {});

  const trials = gaborTrials(tl);
  const breaks = tl.filter((t) => t && t._auto_inserted_miniblock_break === true);

  assert('Shared mini-block: all 60 trials kept', trials.length === 60, `got ${trials.length}`);
  assert('Shared mini-block: 3 breaks for 60 trials every 18', breaks.length === 3, `got ${breaks.length}`);

  const spans = [];
  let sinceBreak = 0;
  for (const node of tl) {
    if (node && node._auto_inserted_miniblock_break === true) {
      spans.push(sinceBreak);
      sinceBreak = 0;
    } else if (node && node.type === 'gabor-trial') {
      sinceBreak += 1;
    }
  }
  assert(
    'Shared mini-block: breaks every 18 generated trials globally',
    spans.length === 3 && spans.every((s) => s === 18),
    `spans=${JSON.stringify(spans)}`
  );

  const transitions = labelTransitions(trials);
  assert(
    'Shared mini-block: trials still interleave between blocks',
    transitions >= 10,
    `got ${transitions} transitions`
  );
}

// ---------------------------------------------------------------------------
console.log('\n' + '\u2500'.repeat(56));
console.log(`  Result: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log('\nFailed assertions:');
  for (const f of failures) console.error(`  \u2717  ${f}`);
  process.exit(1);
}
process.exit(0);
