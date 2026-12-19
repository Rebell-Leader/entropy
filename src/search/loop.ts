import type {
  Briefing,
  Candidate,
  CommandResult,
  Controller,
  Envelope,
  Policy,
  Provider,
  RolloutHost,
  RolloutSummary,
  Rule,
  Scenario,
  Settings,
  SimHost,
  WorldState,
} from '../contracts';
import { PolicySchema } from '../contracts';
import { defaultSettings, fork, hash, observe } from '../sim';
import { compareRollouts, rankRollouts } from './rank';
import { mutatePolicy, normalizePolicy } from './mutate';
import { staticCheck } from './static-check';
import { stripComments } from './source';

const ENGINE_VERSION = '0.1.0';

export type SearchLogRecord =
  | {
      type: 'run.start';
      scenarioId: string;
      scenarioVersion: number;
      engineVersion: string;
      seed: number;
      provider: string;
    }
  | { type: 'checkpoint'; tick: number; hash: string; exports: number }
  | { type: 'search.generation'; tick: number; generation: number; candidateIds: string[] }
  | { type: 'provider.error'; tick: number; generation: number; reason: string }
  | { type: 'candidate'; candidate: Candidate }
  | { type: 'reference.evaluated'; exports: number | null; reason: string | null }
  | { type: 'controller.register'; id: string; controller: Controller }
  | {
      type: 'controller.commit';
      tick: number;
      candidateId: string;
      controllerId: string;
      forecastExports: number;
      origin: Candidate['origin'];
    }
  | {
      type: 'controller.commit_rejected';
      tick: number;
      envelope: Envelope;
      result: CommandResult;
    };

export interface CommitInfo {
  controllerId: string;
  candidateId: string;
  envelope: Envelope;
  result: CommandResult;
  confirm: { winner: RolloutSummary; incumbent: RolloutSummary };
  tick: number;
  exportsAtCommit: number;
  horizon: number;
}

export interface SearchLoopOptions {
  scenario: Scenario;
  simHost: SimHost;
  rolloutHost: RolloutHost;
  provider: Provider;
  heuristic: Controller;
  heuristicMode?: 'candidate' | 'reference';
  incumbent?: Controller;
  horizon?: number;
  maxGenerations?: number;
  providerCalls?: number;
  mutations?: number;
  maxAttempts?: number;
  signal?: AbortSignal;
  onLog?: (record: SearchLogRecord) => void;
}

export interface SearchResult {
  status: 'committed' | 'no_improvement' | 'stale' | 'aborted' | 'commit_rejected';
  reason: string | null;
  revision: number;
  attempts: number;
  abortedAttempts: number;
  generations: number;
  improvements: number;
  noImprovementStreak: number;
  candidates: Candidate[];
  incumbent: { controller: Controller; rollout: RolloutSummary } | null;
  best: Candidate | null;
  referenceExports: number | null;
  heuristicExports: number | null;
  commits: CommitInfo[];
  commit: CommitInfo | null;
  commitAttempt: {
    controllerId: string;
    candidateId: string;
    envelope: Envelope;
    result: CommandResult;
  } | null;
  logs: SearchLogRecord[];
}

interface AttemptAbort {
  aborted: true;
}

const ABORT: AttemptAbort = { aborted: true };

function isAttemptAbort(value: unknown): value is AttemptAbort {
  return value === ABORT;
}

export async function runSearchLoop(options: SearchLoopOptions): Promise<SearchResult> {
  const { scenario, simHost, rolloutHost, provider, signal } = options;
  const horizon = options.horizon ?? 2400;
  const maxGenerations = Math.max(1, options.maxGenerations ?? 3);
  const providerCalls = Math.max(1, options.providerCalls ?? 3);
  const mutationCount = Math.max(0, options.mutations ?? 8);
  const maxAttempts = Math.max(1, options.maxAttempts ?? 5);
  const heuristicMode = options.heuristicMode ?? 'candidate';
  const logs: SearchLogRecord[] = [];
  const log = (record: SearchLogRecord): void => {
    logs.push(record);
    options.onLog?.(record);
  };

  let abortedAttempts = 0;

  if (signal?.aborted) {
    return emptyResult('aborted', 'cancelled', 0, 0, abortedAttempts, logs);
  }

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const live0 = await simHost.snapshot();
    const s0 = fork(live0);
    const rev0 = s0.revision;
    if (attempt === 1) {
      log({
        type: 'run.start',
        scenarioId: scenario.id,
        scenarioVersion: scenario.version,
        engineVersion: ENGINE_VERSION,
        seed: s0.rng,
        provider: provider.id,
      });
    }
    log({ type: 'checkpoint', tick: s0.tick, hash: hash(s0), exports: s0.exports });

    const attemptAbort = new AbortController();
    let revisionChanged = false;
    const onExternalAbort = (): void => {
      attemptAbort.abort();
    };
    if (signal !== undefined) {
      if (signal.aborted) attemptAbort.abort();
      else signal.addEventListener('abort', onExternalAbort, { once: true });
    }
    const unsubscribe = simHost.onState((state) => {
      if (state.revision !== rev0) {
        revisionChanged = true;
        attemptAbort.abort();
      }
    });

    try {
      const ensureRevision = async (): Promise<WorldState> => {
        if (revisionChanged || attemptAbort.signal.aborted) throw ABORT;
        const live = await simHost.snapshot();
        if (live.revision !== rev0) {
          revisionChanged = true;
          attemptAbort.abort();
          throw ABORT;
        }
        return live;
      };

      let incumbentController = options.incumbent ?? defaultPolicyController(scenario);
      const initialIncumbent = await rolloutHost.evaluate({
        snapshot: s0,
        controller: incumbentController,
        horizon,
      });
      await ensureRevision();
      if (!initialIncumbent.ok) {
        throw new Error(`incumbent rollout rejected: ${initialIncumbent.reason}`);
      }
      let incumbentRollout = initialIncumbent.summary;

      const referenceController = defaultPolicyController(scenario);
      let referenceExports = incumbentRollout.exports;
      if (
        controllerKey(referenceController, scenario) !==
        controllerKey(incumbentController, scenario)
      ) {
        const referenceOutcome = await rolloutHost.evaluate({
          snapshot: s0,
          controller: referenceController,
          horizon,
        });
        await ensureRevision();
        if (referenceOutcome.ok) referenceExports = referenceOutcome.summary.exports;
      }

      let heuristicExports: number | null = null;
      if (heuristicMode === 'reference') {
        const heuristicOutcome = await rolloutHost.evaluate({
          snapshot: fork(s0),
          controller: options.heuristic,
          horizon,
        });
        await ensureRevision();
        if (heuristicOutcome.ok) {
          heuristicExports = heuristicOutcome.summary.exports;
          log({ type: 'reference.evaluated', exports: heuristicExports, reason: null });
        } else {
          log({ type: 'reference.evaluated', exports: null, reason: heuristicOutcome.reason });
        }
      }

      const incumbentCandidate: Candidate = {
        id: `incumbent-${rev0}`,
        generation: 0,
        origin: 'incumbent',
        parentId: null,
        controller: incumbentController,
        faults: initialIncumbent.faults,
        status: 'evaluated',
        invalidReason: null,
        rollout: incumbentRollout,
        diagnosis: null,
        expect: null,
        call: null,
      };
      logCandidate(incumbentCandidate, log);
      const allCandidates: Candidate[] = [incumbentCandidate];
      const rejected: { name: string; reason: string }[] = [];
      const seenKeys = new Set<string>();
      const commits: CommitInfo[] = [];
      let noImprovementStreak = 0;
      let bestValidCandidate: Candidate | null = null;
      let lastCommittedCandidate: Candidate | null = null;
      let lastCommitAttempt: SearchResult['commitAttempt'] = null;
      let completedGenerations = 0;

      for (let generation = 1; generation <= maxGenerations; generation++) {
        await ensureRevision();
        const generationSnapshot = fork(await simHost.snapshot());
        completedGenerations = generation;

        const incumbentGeneration = await rolloutHost.evaluate({
          snapshot: generationSnapshot,
          controller: incumbentController,
          horizon,
        });
        await ensureRevision();
        if (!incumbentGeneration.ok) {
          throw new Error(`incumbent rollout rejected: ${incumbentGeneration.reason}`);
        }
        incumbentRollout = incumbentGeneration.summary;

        const briefing = buildBriefing(
          scenario,
          generationSnapshot,
          horizon,
          incumbentController,
          incumbentRollout,
          bestValidCandidate,
          rejected,
          referenceExports,
        );

        const providerPromises: Promise<Awaited<ReturnType<Provider['propose']>>>[] = [];
        for (let k = 0; k < providerCalls; k++) {
          providerPromises.push(
            Promise.resolve().then(() => provider.propose(briefing, 1, attemptAbort.signal)),
          );
        }
        const settled = await Promise.allSettled(providerPromises);
        await ensureRevision();
        const proposeResults: Awaited<ReturnType<Provider['propose']>>[] = [];
        let providerReason: string | null = null;
        for (let i = 0; i < settled.length; i++) {
          const entry = settled[i]!;
          if (entry.status === 'fulfilled') {
            proposeResults.push(entry.value);
          } else if (providerReason === null) {
            providerReason = message(entry.reason);
          }
        }
        if (providerReason !== null) {
          log({
            type: 'provider.error',
            tick: generationSnapshot.tick,
            generation,
            reason: providerReason,
          });
        }

        const generated: Candidate[] = [];
        for (let callIndex = 0; callIndex < proposeResults.length; callIndex++) {
          const result = proposeResults[callIndex]!;
          for (
            let proposalIndex = 0;
            proposalIndex < result.proposals.length;
            proposalIndex++
          ) {
            const proposal = result.proposals[proposalIndex]!;
            const controller: Controller = { kind: 'code', code: proposal.code };
            const key = controllerKey(controller, scenario);
            const candidate: Candidate = {
              id: `g${generation}-model-${callIndex}-${proposalIndex}`,
              generation,
              origin: 'model',
              parentId: bestValidCandidate?.id ?? null,
              controller,
              faults: 0,
              status: 'pending',
              invalidReason: null,
              rollout: null,
              diagnosis: proposal.diagnosis,
              expect: proposal.expect,
              call: {
                model: result.model,
                ttftMs: result.ttftMs,
                latencyMs: result.latencyMs,
                promptTokens: result.usage.prompt,
                cachedTokens: result.usage.cached,
                completionTokens: result.usage.completion,
              },
            };
            if (seenKeys.has(key)) {
              candidate.status = 'stale';
              generated.push(candidate);
              allCandidates.push(candidate);
              logCandidate(candidate, log);
              continue;
            }
            seenKeys.add(key);
            generated.push(candidate);
            logCandidate(candidate, log);
          }
        }

        const policyParents: {
          id: string | null;
          controller: Controller & { kind: 'policy' };
        }[] = [];
        if (incumbentController.kind === 'policy') {
          policyParents.push({ id: incumbentCandidate.id, controller: incumbentController });
        }
        if (bestValidCandidate !== null && bestValidCandidate.controller.kind === 'policy') {
          const bestKey = controllerKey(bestValidCandidate.controller, scenario);
          if (
            policyParents.every(
              (parent) => controllerKey(parent.controller, scenario) !== bestKey,
            )
          ) {
            policyParents.push({
              id: bestValidCandidate.id,
              controller: bestValidCandidate.controller,
            });
          }
        }
        if (providerReason !== null && policyParents.length === 0) {
          policyParents.push({ id: null, controller: defaultPolicyController(scenario) });
        }
        for (let i = 0; i < mutationCount && policyParents.length > 0; i++) {
          const parent = policyParents[i % policyParents.length]!;
          const seed =
            (generationSnapshot.tick * 31 +
              rev0 * 17 +
              attempt * 53 +
              generation * 101 +
              i * 7 +
              1) >>>
            0;
          const policy = mutatePolicy(parent.controller.policy, scenario, seed);
          const controller: Controller = { kind: 'policy', policy };
          const key = controllerKey(controller, scenario);
          const candidate: Candidate = {
            id: `g${generation}-mut-${i}`,
            generation,
            origin: 'mutation',
            parentId: parent.id,
            controller,
            faults: 0,
            status: 'pending',
            invalidReason: null,
            rollout: null,
            diagnosis: null,
            expect: null,
            call: null,
          };
          if (seenKeys.has(key)) {
            candidate.status = 'stale';
            generated.push(candidate);
            allCandidates.push(candidate);
            logCandidate(candidate, log);
            continue;
          }
          seenKeys.add(key);
          generated.push(candidate);
          logCandidate(candidate, log);
        }

        if (heuristicMode === 'candidate') {
          const heuristicController = options.heuristic;
          const heuristicKey = controllerKey(heuristicController, scenario);
          const heuristicCandidate: Candidate = {
            id: `g${generation}-heuristic`,
            generation,
            origin: 'heuristic',
            parentId: null,
            controller: heuristicController,
            faults: 0,
            status: 'pending',
            invalidReason: null,
            rollout: null,
            diagnosis: null,
            expect: null,
            call: null,
          };
          if (seenKeys.has(heuristicKey)) {
            heuristicCandidate.status = 'stale';
            generated.push(heuristicCandidate);
            allCandidates.push(heuristicCandidate);
            logCandidate(heuristicCandidate, log);
          } else {
            seenKeys.add(heuristicKey);
            generated.push(heuristicCandidate);
            logCandidate(heuristicCandidate, log);
          }
        }

        log({
          type: 'search.generation',
          tick: generationSnapshot.tick,
          generation,
          candidateIds: generated.map((candidate) => candidate.id),
        });

        const toEvaluate: Candidate[] = [];
        for (const candidate of generated) {
          if (candidate.status === 'stale') continue;
          const invalid = validateController(candidate.controller, scenario);
          if (invalid !== null) {
            candidate.status = 'invalid';
            candidate.invalidReason = invalid;
            rejected.push({ name: candidate.id, reason: invalid });
            allCandidates.push(candidate);
            logCandidate(candidate, log);
          } else {
            toEvaluate.push(candidate);
          }
        }

        const evaluated = await Promise.all(
          toEvaluate.map(async (candidate) => {
            try {
              const outcome = await rolloutHost.evaluate({
                snapshot: generationSnapshot,
                controller: candidate.controller,
                horizon,
              });
              return { candidate, outcome };
            } catch (error) {
              return {
                candidate,
                outcome: { ok: false as const, reason: `rollout error: ${message(error)}` },
              };
            }
          }),
        );
        await ensureRevision();

        const generationCandidates: Candidate[] = [];
        for (const entry of evaluated) {
          const candidate = entry.candidate;
          const outcome = entry.outcome;
          if (!outcome.ok) {
            candidate.status = 'invalid';
            candidate.invalidReason = outcome.reason;
            rejected.push({ name: candidate.id, reason: outcome.reason });
          } else {
            candidate.status = 'evaluated';
            candidate.rollout = outcome.summary;
            candidate.faults = outcome.faults;
          }
          generationCandidates.push(candidate);
          allCandidates.push(candidate);
          logCandidate(candidate, log);
        }

        const valid = generationCandidates.filter(
          (candidate) => candidate.rollout !== null && candidate.status === 'evaluated',
        );
        const generationBest =
          valid.length > 0
            ? rankRollouts(
                valid.map((candidate) => ({ candidate, rollout: candidate.rollout! })),
              )[0]!.candidate
            : null;
        if (
          generationBest !== null &&
          generationBest.rollout !== null &&
          (bestValidCandidate === null ||
            bestValidCandidate.rollout === null ||
            compareRollouts(generationBest.rollout, bestValidCandidate.rollout) < 0)
        ) {
          bestValidCandidate = generationBest;
        }
        if (generationBest === null) {
          noImprovementStreak += 1;
          if (noImprovementStreak >= 2 || generation >= maxGenerations) break;
          continue;
        }

        const confirmSnapshot = fork(await simHost.snapshot());
        const winnerConfirm = await rolloutHost.evaluate({
          snapshot: confirmSnapshot,
          controller: generationBest.controller,
          horizon,
        });
        const incumbentConfirm = await rolloutHost.evaluate({
          snapshot: confirmSnapshot,
          controller: incumbentController,
          horizon,
        });
        await ensureRevision();
        if (!winnerConfirm.ok || !incumbentConfirm.ok) {
          let confirmReason = 'confirm rollout rejected';
          if (!winnerConfirm.ok) confirmReason = winnerConfirm.reason;
          else if (!incumbentConfirm.ok) confirmReason = incumbentConfirm.reason;
          generationBest.status = 'invalid';
          generationBest.invalidReason = confirmReason;
          markOtherCandidates(generationCandidates, generationBest);
          logCandidates(generationCandidates, log);
          noImprovementStreak += 1;
          if (noImprovementStreak >= 2 || generation >= maxGenerations) break;
          continue;
        }

        if (winnerConfirm.summary.exports < incumbentConfirm.summary.exports + 1) {
          generationBest.status =
            winnerConfirm.summary.exports === incumbentConfirm.summary.exports
              ? 'tie'
              : 'worse';
          markOtherCandidates(generationCandidates, generationBest);
          logCandidates(generationCandidates, log);
          noImprovementStreak += 1;
          if (noImprovementStreak >= 2 || generation >= maxGenerations) break;
          continue;
        }

        const controllerId = `ctrl_${rev0}_${s0.tick}_${attempt}_${generation}_${generationBest.id}`;
        const registration = await simHost.register(controllerId, generationBest.controller);
        await ensureRevision();
        if (!registration.ok) {
          generationBest.status = 'invalid';
          generationBest.invalidReason = registration.reason;
          markOtherCandidates(generationCandidates, generationBest);
          logCandidates(generationCandidates, log);
          return buildResult(
            'commit_rejected',
            registration.reason,
            rev0,
            attempt,
            abortedAttempts,
            completedGenerations,
            commits,
            noImprovementStreak,
            allCandidates,
            incumbentController,
            incumbentRollout,
            lastCommittedCandidate ?? generationBest,
            referenceExports,
            heuristicExports,
            lastCommitAttempt,
            logs,
          );
        }
        log({
          type: 'controller.register',
          id: controllerId,
          controller: generationBest.controller,
        });

        const envelope: Envelope = {
          id: `commit_${rev0}_${s0.tick}_${attempt}_${generation}_${generationBest.id}`,
          expectedRevision: rev0,
          cmd: {
            kind: 'set_controller',
            controllerId,
            candidateId: generationBest.id,
          },
        };
        const commitResult = await simHost.command(envelope);
        const commitAttempt = {
          controllerId,
          candidateId: generationBest.id,
          envelope,
          result: commitResult,
        };
        lastCommitAttempt = commitAttempt;
        if (!commitResult.ok) {
          if (commitResult.reason === 'stale_revision') generationBest.status = 'stale';
          markOtherCandidates(generationCandidates, generationBest);
          logCandidates(generationCandidates, log);
          log({
            type: 'controller.commit_rejected',
            tick: confirmSnapshot.tick,
            envelope,
            result: commitResult,
          });
          return buildResult(
            commitResult.reason === 'stale_revision' ? 'stale' : 'commit_rejected',
            commitResult.reason,
            rev0,
            attempt,
            abortedAttempts,
            completedGenerations,
            commits,
            noImprovementStreak,
            allCandidates,
            incumbentController,
            incumbentRollout,
            lastCommittedCandidate ?? generationBest,
            referenceExports,
            heuristicExports,
            commitAttempt,
            logs,
          );
        }

        generationBest.status = 'winner';
        markOtherCandidates(generationCandidates, generationBest);
        logCandidates(generationCandidates, log);
        incumbentController = generationBest.controller;
        const commitInfo: CommitInfo = {
          controllerId,
          candidateId: generationBest.id,
          envelope,
          result: commitResult,
          confirm: { winner: winnerConfirm.summary, incumbent: incumbentConfirm.summary },
          tick: confirmSnapshot.tick,
          exportsAtCommit: confirmSnapshot.exports,
          horizon,
        };
        commits.push(commitInfo);
        lastCommittedCandidate = generationBest;
        log({
          type: 'controller.commit',
          tick: confirmSnapshot.tick,
          candidateId: generationBest.id,
          controllerId,
          forecastExports: winnerConfirm.summary.exports,
          origin: generationBest.origin,
        });
        incumbentRollout = winnerConfirm.summary;
        if (
          bestValidCandidate === null ||
          bestValidCandidate.rollout === null ||
          compareRollouts(winnerConfirm.summary, bestValidCandidate.rollout) < 0
        ) {
          bestValidCandidate = generationBest;
        }
        noImprovementStreak = 0;
        if (generation >= maxGenerations) break;
      }

      return buildResult(
        commits.length > 0 ? 'committed' : 'no_improvement',
        null,
        rev0,
        attempt,
        abortedAttempts,
        completedGenerations,
        commits,
        noImprovementStreak,
        allCandidates,
        incumbentController,
        incumbentRollout,
        lastCommittedCandidate ?? bestValidCandidate,
        referenceExports,
        heuristicExports,
        lastCommitAttempt,
        logs,
      );
    } catch (error) {
      if (isAttemptAbort(error) || revisionChanged || attemptAbort.signal.aborted) {
        if (signal?.aborted) {
          return emptyResult('aborted', 'cancelled', rev0, attempt, abortedAttempts, logs);
        }
        abortedAttempts += 1;
        continue;
      }
      throw error;
    } finally {
      unsubscribe();
      if (signal !== undefined) signal.removeEventListener('abort', onExternalAbort);
    }
  }

  return emptyResult('aborted', 'revision_changed', 0, maxAttempts, abortedAttempts, logs);
}

function emptyResult(
  status: SearchResult['status'],
  reason: string | null,
  revision: number,
  attempts: number,
  abortedAttempts: number,
  logs: SearchLogRecord[],
): SearchResult {
  return {
    status,
    reason,
    revision,
    attempts,
    abortedAttempts,
    generations: 0,
    improvements: 0,
    noImprovementStreak: 0,
    candidates: [],
    incumbent: null,
    best: null,
    referenceExports: null,
    heuristicExports: null,
    commits: [],
    commit: null,
    commitAttempt: null,
    logs,
  };
}

function buildResult(
  status: SearchResult['status'],
  reason: string | null,
  revision: number,
  attempts: number,
  abortedAttempts: number,
  generations: number,
  commits: CommitInfo[],
  noImprovementStreak: number,
  candidates: Candidate[],
  incumbentController: Controller,
  incumbentRollout: RolloutSummary,
  best: Candidate | null,
  referenceExports: number,
  heuristicExports: number | null,
  commitAttempt: SearchResult['commitAttempt'],
  logs: SearchLogRecord[],
): SearchResult {
  return {
    status,
    reason,
    revision,
    attempts,
    abortedAttempts,
    generations,
    improvements: commits.length,
    noImprovementStreak,
    candidates,
    incumbent: { controller: incumbentController, rollout: incumbentRollout },
    best,
    referenceExports,
    heuristicExports,
    commits,
    commit: commits.length > 0 ? commits[commits.length - 1]! : null,
    commitAttempt,
    logs,
  };
}

function logCandidate(candidate: Candidate, log: (record: SearchLogRecord) => void): void {
  log({ type: 'candidate', candidate: structuredClone(candidate) });
}

function logCandidates(
  candidates: Candidate[],
  log: (record: SearchLogRecord) => void,
): void {
  for (let i = 0; i < candidates.length; i++) {
    logCandidate(candidates[i]!, log);
  }
}

function markOtherCandidates(candidates: Candidate[], winner: Candidate): void {
  for (const candidate of candidates) {
    if (candidate === winner) continue;
    if (candidate.status !== 'evaluated' || candidate.rollout === null) continue;
    if (winner.rollout !== null && candidate.rollout.exports === winner.rollout.exports) {
      candidate.status = 'tie';
    } else {
      candidate.status = 'worse';
    }
  }
}

function defaultPolicyController(
  scenario: Scenario,
): Controller & { kind: 'policy' } {
  const policy: Policy = {
    v: 1,
    name: 'default',
    base: defaultSettings(scenario),
    rules: [],
  };
  return { kind: 'policy', policy };
}

function buildBriefing(
  scenario: Scenario,
  state: WorldState,
  horizon: number,
  incumbentController: Controller,
  incumbentRollout: RolloutSummary,
  best: Candidate | null,
  rejected: { name: string; reason: string }[],
  referenceExports: number,
): Briefing {
  const obs = observe(scenario, state);
  const sensors: Record<string, number> = {
    battery_pct: obs.batteryPct,
    is_day: obs.isDay ? 1 : 0,
    idle_units: obs.idleUnits,
  };
  for (let c = 0; c < scenario.crossings.length; c++) {
    const id = scenario.crossings[c]!.id;
    const crossing = obs.crossings[id];
    sensors[`open.${id}`] = crossing?.open ? 1 : 0;
    sensors[`queue.${id}`] = crossing?.queue ?? 0;
  }
  for (let m = 0; m < scenario.machines.length; m++) {
    const machine = scenario.machines[m]!;
    const observed = obs.machines[machine.id];
    for (let i = 0; i < machine.inputs.length; i++) {
      const item = machine.inputs[i]!.item;
      sensors[`in.${machine.id}.${item}`] = observed?.in[item] ?? 0;
    }
    for (let i = 0; i < machine.outputs.length; i++) {
      const item = machine.outputs[i]!.item;
      sensors[`out.${machine.id}.${item}`] = observed?.out[item] ?? 0;
    }
  }
  return {
    scenarioId: scenario.id,
    tick: state.tick,
    horizonTicks: horizon,
    activeEffects: obs.effects,
    sensors,
    referenceExports,
    incumbent: { controller: incumbentController, rollout: incumbentRollout },
    best:
      best !== null && best.rollout !== null
        ? { controller: best.controller, rollout: best.rollout }
        : null,
    rejected: rejected.slice(-3),
  };
}

function controllerKey(controller: Controller, scenario: Scenario): string {
  if (controller.kind === 'policy') {
    return `policy:${JSON.stringify(normalizePolicy(controller.policy, scenario))}`;
  }
  return `code:${stripComments(controller.code)}`;
}

function validateController(controller: Controller, scenario: Scenario): string | null {
  if (controller.kind === 'code') {
    if (typeof controller.code !== 'string') return 'code must be a string';
    const check = staticCheck(controller.code);
    return check.ok ? null : check.reason;
  }
  if (controller.kind === 'policy') {
    return validatePolicy(controller.policy, scenario);
  }
  return 'unknown controller kind';
}

function validatePolicy(policy: Policy, scenario: Scenario): string | null {
  const parsed = PolicySchema.safeParse(policy);
  if (!parsed.success) return 'policy schema invalid';
  const sensors = scenarioSensors(scenario);
  const laneIds = scenario.lanes.map((lane) => lane.id);
  const machineIds = scenario.machines.map((machine) => machine.id);
  const crossingIds = scenario.crossings.map((crossing) => crossing.id);

  const lanesError = validateLaneList(policy.base.lanes, laneIds);
  if (lanesError !== null) return `base ${lanesError}`;
  if (minUnitsSum(policy.base.lanes) > scenario.fleet.haulers) {
    return 'base minUnits exceeds fleet';
  }
  if (duplicateOrUnknown(policy.base.powerOrder, machineIds) !== null) {
    return 'base powerOrder invalid';
  }
  if (duplicateOrUnknown(policy.base.avoid, crossingIds) !== null) {
    return 'base avoid invalid';
  }
  if (policy.rules.length > scenario.limits.maxRules) {
    return 'too many rules';
  }
  for (let r = 0; r < policy.rules.length; r++) {
    const rule = policy.rules[r]!;
    if (rule.when.length < 1 || rule.when.length > scenario.limits.maxConds) {
      return `rule ${r} condition count invalid`;
    }
    for (const cond of rule.when) {
      if (sensors.indexOf(cond.sensor) < 0) return `rule ${r} unknown sensor ${cond.sensor}`;
    }
    if (rule.set.lanes !== undefined) {
      const error = validateLaneList(rule.set.lanes, laneIds);
      if (error !== null) return `rule ${r} ${error}`;
      const effective = policy.base.lanes.map((lane) => ({ ...lane }));
      for (const override of rule.set.lanes) {
        const existing = effective.find((lane) => lane.lane === override.lane);
        if (existing === undefined) effective.push({ ...override });
        else existing.minUnits = override.minUnits;
      }
      if (minUnitsSum(effective) > scenario.fleet.haulers) {
        return `rule ${r} minUnits exceeds fleet`;
      }
    }
    if (
      rule.set.powerOrder !== undefined &&
      duplicateOrUnknown(rule.set.powerOrder, machineIds) !== null
    ) {
      return `rule ${r} powerOrder invalid`;
    }
    if (
      rule.set.avoid !== undefined &&
      duplicateOrUnknown(rule.set.avoid, crossingIds) !== null
    ) {
      return `rule ${r} avoid invalid`;
    }
  }
  return null;
}

function validateLaneList(lanes: Settings['lanes'], laneIds: string[]): string | null {
  const seen: string[] = [];
  for (const lane of lanes) {
    if (laneIds.indexOf(lane.lane) < 0) return `unknown lane ${lane.lane}`;
    if (seen.indexOf(lane.lane) >= 0) return `duplicate lane ${lane.lane}`;
    seen.push(lane.lane);
  }
  return null;
}

function duplicateOrUnknown(values: string[], allowed: string[]): string | null {
  const seen: string[] = [];
  for (const value of values) {
    if (allowed.indexOf(value) < 0) return value;
    if (seen.indexOf(value) >= 0) return value;
    seen.push(value);
  }
  return null;
}

function minUnitsSum(lanes: Settings['lanes']): number {
  let sum = 0;
  for (let i = 0; i < lanes.length; i++) sum += lanes[i]!.minUnits;
  return sum;
}

function scenarioSensors(scenario: Scenario): string[] {
  const sensors = ['battery_pct', 'is_day', 'idle_units'];
  for (let c = 0; c < scenario.crossings.length; c++) {
    const id = scenario.crossings[c]!.id;
    sensors.push(`open.${id}`, `queue.${id}`);
  }
  for (let m = 0; m < scenario.machines.length; m++) {
    const machine = scenario.machines[m]!;
    for (let i = 0; i < machine.inputs.length; i++) {
      sensors.push(`in.${machine.id}.${machine.inputs[i]!.item}`);
    }
    for (let i = 0; i < machine.outputs.length; i++) {
      sensors.push(`out.${machine.id}.${machine.outputs[i]!.item}`);
    }
  }
  return sensors;
}

function message(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
