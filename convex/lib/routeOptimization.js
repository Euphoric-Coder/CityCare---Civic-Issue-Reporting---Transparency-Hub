import {
  calculateStraightLineDistanceMeters,
  formatDistance,
  parseCoordinates
} from "./location";
import {
  normalizePlanningMode,
  PLANNING_CAPACITY_CONFIG,
  PLANNING_MODES
} from "./taskPriorityConfig";
import {
  compareScoredCandidatesDeterministic,
  scorePlanningCandidate
} from "./taskPriorityEngine";
function estimateApproxTravelMinutesFromMeters(distanceMeters) {
  if (distanceMeters === null || !Number.isFinite(distanceMeters) || distanceMeters <= 0) {
    return 0;
  }
  const effectiveMeters = distanceMeters * PLANNING_CAPACITY_CONFIG.APPROX_ROAD_TIME_FACTOR;
  const speedMetersPerMin = PLANNING_CAPACITY_CONFIG.APPROX_URBAN_SPEED_KMH * 1e3 / 60;
  const rawMinutes = effectiveMeters / speedMetersPerMin;
  return Math.max(PLANNING_CAPACITY_CONFIG.MIN_LEG_TRAVEL_MINUTES, Math.round(rawMinutes));
}
function getLegDistanceMeters(fromCoord, toCoord) {
  if (!fromCoord || !toCoord) return null;
  return calculateStraightLineDistanceMeters(fromCoord, toCoord);
}
function simulateSequenceMetrics(sequence, origin, startTimeMs) {
  let cursorCoord = origin;
  let currentTimeMs = startTimeMs;
  let totalDistanceMeters = 0;
  let totalTravelMinutes = 0;
  let totalWorkMinutes = 0;
  let slaViolationCount = 0;
  let slaViolationPenalty = 0;
  for (const item of sequence) {
    const legMeters = getLegDistanceMeters(cursorCoord, item.coordinates);
    if (legMeters !== null) {
      totalDistanceMeters += legMeters;
    }
    const legMinutes = estimateApproxTravelMinutesFromMeters(legMeters);
    totalTravelMinutes += legMinutes;
    currentTimeMs += legMinutes * 6e4;
    const completionMs = currentTimeMs + item.estimatedWorkMinutes * 6e4;
    totalWorkMinutes += item.estimatedWorkMinutes;
    const deadline = item.candidate.slaDeadline;
    if (typeof deadline === "number" && Number.isFinite(deadline)) {
      if (item.slaState === "breached" || completionMs > deadline) {
        slaViolationCount += 1;
        slaViolationPenalty += item.urgencyTier === 1 ? 8e4 : item.urgencyTier === 2 ? 25e3 : 8e3;
      }
    }
    currentTimeMs = completionMs;
    if (item.coordinates) {
      cursorCoord = item.coordinates;
    }
  }
  return {
    totalDistanceMeters,
    totalTravelMinutes,
    totalWorkMinutes,
    slaViolationCount,
    slaViolationPenalty
  };
}
function preservesUrgencyConstraints(sequence, mode) {
  for (let i = 0; i < sequence.length; i++) {
    const item = sequence[i];
    if (item.candidate.hasActiveVisit && i !== 0) {
      return false;
    }
    if (i > 0) {
      const prev = sequence[i - 1];
      if (item.urgencyTier === 1 && prev.urgencyTier > 1) {
        return false;
      }
      if (mode !== "distance_efficient" && item.urgencyTier < prev.urgencyTier) {
        return false;
      }
    }
  }
  return true;
}
function optimizeFieldWorkRoute(params) {
  const startedAt = Date.now();
  const nowMs = typeof params.nowMs === "number" && Number.isFinite(params.nowMs) ? params.nowMs : startedAt;
  const mode = normalizePlanningMode(params.mode);
  const modeConfig = PLANNING_MODES[mode];
  const validOrigin = params.origin ? parseCoordinates(params.origin.latitude, params.origin.longitude) : null;
  const capacityMinutes = typeof params.workdayCapacityMinutes === "number" && Number.isFinite(params.workdayCapacityMinutes) && params.workdayCapacityMinutes >= 60 ? Math.round(params.workdayCapacityMinutes) : PLANNING_CAPACITY_CONFIG.DEFAULT_NET_CAPACITY_MINUTES;
  const pinnedSet = new Set(params.pinnedIssueIds ?? []);
  const scoredAll = params.candidates.map(
    (candidate) => scorePlanningCandidate(candidate, {
      mode,
      origin: validOrigin,
      nowMs
    })
  ).sort(compareScoredCandidatesDeterministic);
  if (scoredAll.length === 0) {
    return {
      mode,
      stops: [],
      totalStraightLineDistanceMeters: 0,
      totalRoadDistanceMeters: null,
      estimatedTravelMinutes: 0,
      travelEstimateSource: "straight_line_approx",
      estimatedWorkMinutes: 0,
      estimatedTotalMinutes: 0,
      workdayCapacityMinutes: capacityMinutes,
      capacityOverflowMinutes: 0,
      capacityUtilizationPercent: 0,
      projectedSlaViolations: 0,
      twoOptImprovementsApplied: 0,
      executionTimeMs: Math.max(0, Date.now() - startedAt),
      roadDataAvailable: false
    };
  }
  const activeLocked = scoredAll.filter((s) => Boolean(s.candidate.hasActiveVisit));
  const geoPool = scoredAll.filter((s) => !s.candidate.hasActiveVisit && s.hasValidCoordinates);
  const noGeoPool = scoredAll.filter((s) => !s.candidate.hasActiveVisit && !s.hasValidCoordinates);
  const constructedGeo = [];
  const remaining = [...geoPool];
  let cursorCoord = activeLocked[activeLocked.length - 1]?.coordinates ?? validOrigin;
  while (remaining.length > 0) {
    const minRemainingTier = Math.min(...remaining.map((r) => r.urgencyTier));
    const frontier = remaining.filter((item) => {
      if (pinnedSet.has(item.candidate.issueId) && minRemainingTier >= 2) {
        return true;
      }
      if (minRemainingTier === 1) {
        return item.urgencyTier === 1;
      }
      if (mode === "distance_efficient") {
        return true;
      }
      return item.urgencyTier === minRemainingTier;
    });
    const poolToEvaluate = frontier.length > 0 ? frontier : remaining;
    let bestItem = poolToEvaluate[0];
    let bestCost = Number.POSITIVE_INFINITY;
    for (const item of poolToEvaluate) {
      const distMeters = getLegDistanceMeters(cursorCoord, item.coordinates) ?? 3e3;
      const normalizedDist = Math.min(1.5, distMeters / PLANNING_CAPACITY_CONFIG.PROXIMITY_DECAY_METERS);
      const normalizedPriority = item.compositeScore / 100;
      const pinBonus = pinnedSet.has(item.candidate.issueId) ? -0.4 : 0;
      const cost = normalizedDist * modeConfig.routeDistanceBias - normalizedPriority * (1 - modeConfig.routeDistanceBias) + pinBonus;
      if (Math.abs(cost - bestCost) < 1e-6) {
        if (compareScoredCandidatesDeterministic(item, bestItem) < 0) {
          bestItem = item;
          bestCost = cost;
        }
      } else if (cost < bestCost) {
        bestItem = item;
        bestCost = cost;
      }
    }
    constructedGeo.push(bestItem);
    const idx = remaining.findIndex((r) => r.candidate.issueId === bestItem.candidate.issueId);
    if (idx !== -1) {
      remaining.splice(idx, 1);
    }
    if (bestItem.coordinates) {
      cursorCoord = bestItem.coordinates;
    }
  }
  let workingSequence = [...activeLocked, ...constructedGeo];
  let twoOptImprovements = 0;
  const maxIterations = 40;
  if (workingSequence.length >= 4 && mode !== "priority_first") {
    const startIdx = activeLocked.length;
    let baseline = simulateSequenceMetrics(workingSequence, validOrigin, nowMs);
    let baselineObjective = baseline.totalDistanceMeters + baseline.slaViolationPenalty;
    let iterations = 0;
    let improved = true;
    while (improved && iterations < maxIterations) {
      improved = false;
      iterations++;
      for (let i = startIdx; i < workingSequence.length - 1; i++) {
        for (let k = i + 1; k < workingSequence.length; k++) {
          const candidateSeq = [
            ...workingSequence.slice(0, i),
            ...workingSequence.slice(i, k + 1).reverse(),
            ...workingSequence.slice(k + 1)
          ];
          if (!preservesUrgencyConstraints(candidateSeq, mode)) {
            continue;
          }
          const nextMetrics = simulateSequenceMetrics(candidateSeq, validOrigin, nowMs);
          if (nextMetrics.slaViolationCount > baseline.slaViolationCount) {
            continue;
          }
          const nextObjective = nextMetrics.totalDistanceMeters + nextMetrics.slaViolationPenalty;
          if (nextObjective + 25 < baselineObjective) {
            workingSequence = candidateSeq;
            baseline = nextMetrics;
            baselineObjective = nextObjective;
            twoOptImprovements++;
            improved = true;
          }
        }
      }
    }
  }
  const finalOrdered = [...workingSequence];
  for (const noGeo of noGeoPool) {
    let insertAt = finalOrdered.length;
    for (let i = 0; i < finalOrdered.length; i++) {
      if (finalOrdered[i].urgencyTier > noGeo.urgencyTier) {
        insertAt = i;
        break;
      }
    }
    finalOrdered.splice(insertAt, 0, noGeo);
  }
  const googleLegMap = /* @__PURE__ */ new Map();
  for (const est of params.googleLegEstimates ?? []) {
    googleLegMap.set(`${est.fromIssueId}->${est.toIssueId}`, est);
  }
  const stops = [];
  let prevCoord = validOrigin;
  let prevIssueId = "origin";
  let elapsedMinutes = 0;
  let totalStraightLineMeters = 0;
  let totalRoadMeters = 0;
  let allLegsHaveGoogleRoad = (params.googleLegEstimates?.length ?? 0) > 0;
  let totalTravelMinutes = 0;
  let totalWorkMinutes = 0;
  let projectedSlaViolations = 0;
  for (let idx = 0; idx < finalOrdered.length; idx++) {
    const scored = finalOrdered[idx];
    const straightMeters = getLegDistanceMeters(prevCoord, scored.coordinates);
    const googleLeg = googleLegMap.get(`${prevIssueId}->${scored.candidate.issueId}`);
    let legDistanceMeters = straightMeters;
    let legDistanceSource = "straight_line";
    let legTravelMinutes = estimateApproxTravelMinutesFromMeters(straightMeters);
    if (straightMeters !== null) {
      totalStraightLineMeters += Math.round(straightMeters);
    }
    if (googleLeg && Number.isFinite(googleLeg.distanceMeters)) {
      legDistanceMeters = Math.round(googleLeg.distanceMeters);
      legDistanceSource = "google_routes";
      legTravelMinutes = Math.max(1, Math.round(googleLeg.durationMinutes));
      totalRoadMeters += legDistanceMeters;
    } else if (scored.hasValidCoordinates && prevCoord !== null) {
      allLegsHaveGoogleRoad = false;
    }
    elapsedMinutes += legTravelMinutes;
    const estimatedArrivalAt = nowMs + elapsedMinutes * 6e4;
    const estimatedCompletionAt = estimatedArrivalAt + scored.estimatedWorkMinutes * 6e4;
    elapsedMinutes += scored.estimatedWorkMinutes;
    totalTravelMinutes += legTravelMinutes;
    totalWorkMinutes += scored.estimatedWorkMinutes;
    const deadline = scored.candidate.slaDeadline;
    const atSlaRisk = scored.slaState === "breached" || typeof deadline === "number" && Number.isFinite(deadline) && estimatedCompletionAt > deadline;
    if (atSlaRisk) {
      projectedSlaViolations++;
    }
    const exceedsCapacity = elapsedMinutes > capacityMinutes && idx > 0;
    const stopReasons = [...scored.recommendationReasons];
    if (idx > 0 && straightMeters !== null && straightMeters <= 1200 && !stopReasons.some((r) => r.includes("nearby") || r.includes("away") || r.includes("stop"))) {
      const distStr = formatDistance(straightMeters);
      stopReasons.push(
        distStr ? `Efficient next stop (${distStr} from previous)` : "Efficient stop along planned route"
      );
    }
    if (!scored.hasValidCoordinates) {
      stopReasons.push("Coordinates missing \u2014 excluded from spatial route");
    }
    stops.push({
      scored,
      sequenceOrder: idx + 1,
      legDistanceMeters: legDistanceMeters !== null ? Math.round(legDistanceMeters) : null,
      legDistanceSource,
      legTravelMinutes,
      estimatedArrivalAt,
      estimatedCompletionAt,
      atSlaRisk,
      exceedsCapacity,
      recommendationReasons: stopReasons.slice(0, 3)
    });
    if (scored.coordinates) {
      prevCoord = scored.coordinates;
      prevIssueId = scored.candidate.issueId;
    }
  }
  const estimatedTotalMinutes = totalTravelMinutes + totalWorkMinutes;
  const capacityOverflowMinutes = Math.max(0, estimatedTotalMinutes - capacityMinutes);
  const capacityUtilizationPercent = Math.round(estimatedTotalMinutes / capacityMinutes * 100);
  const hasGoogleRoadData = allLegsHaveGoogleRoad && totalRoadMeters > 0;
  return {
    mode,
    stops,
    totalStraightLineDistanceMeters: Math.round(totalStraightLineMeters),
    totalRoadDistanceMeters: hasGoogleRoadData ? Math.round(totalRoadMeters) : null,
    estimatedTravelMinutes: totalTravelMinutes,
    travelEstimateSource: hasGoogleRoadData ? "google_routes" : "straight_line_approx",
    estimatedWorkMinutes: totalWorkMinutes,
    estimatedTotalMinutes,
    workdayCapacityMinutes: capacityMinutes,
    capacityOverflowMinutes,
    capacityUtilizationPercent,
    projectedSlaViolations,
    twoOptImprovementsApplied: twoOptImprovements,
    executionTimeMs: Math.max(0, Date.now() - startedAt),
    roadDataAvailable: hasGoogleRoadData
  };
}
function runPlannerComparisonBenchmark(params) {
  const nowMs = params.nowMs ?? Date.now();
  const mode = params.mode ?? "balanced";
  const capacity = params.workdayCapacityMinutes ?? PLANNING_CAPACITY_CONFIG.DEFAULT_NET_CAPACITY_MINUTES;
  const evaluateFixedList = (strategy, ordered, startedMs) => {
    const sim = simulateSequenceMetrics(ordered, params.origin, nowMs);
    let firstCriticalRank = null;
    let lowestCriticalSeen = -1;
    let criticalBehindLowCount = 0;
    ordered.forEach((item, idx) => {
      const p = String(item.candidate.priority).toLowerCase();
      if (p === "critical") {
        if (firstCriticalRank === null) firstCriticalRank = idx + 1;
        lowestCriticalSeen = Math.max(lowestCriticalSeen, idx);
      }
    });
    if (lowestCriticalSeen > 0) {
      for (let i = 0; i < lowestCriticalSeen; i++) {
        const p = String(ordered[i].candidate.priority).toLowerCase();
        if (p === "low" || p === "medium") {
          criticalBehindLowCount++;
        }
      }
    }
    const totalMins = sim.totalTravelMinutes + sim.totalWorkMinutes;
    return {
      strategy,
      orderedIssueIds: ordered.map((o) => o.candidate.issueId),
      totalStraightLineDistanceMeters: Math.round(sim.totalDistanceMeters),
      estimatedTravelMinutes: sim.totalTravelMinutes,
      projectedSlaViolations: sim.slaViolationCount,
      firstCriticalRank,
      criticalBehindLowCount,
      capacityUtilizationPercent: Math.round(totalMins / capacity * 100),
      executionTimeMs: Math.max(0, Date.now() - startedMs)
    };
  };
  const baseScored = params.candidates.map(
    (c) => scorePlanningCandidate(c, { mode, origin: params.origin, nowMs })
  );
  const t1 = Date.now();
  const m1 = evaluateFixedList("assigned_order", baseScored, t1);
  const t2 = Date.now();
  const priorityOnly = [...baseScored].sort(compareScoredCandidatesDeterministic);
  const m2 = evaluateFixedList("priority_only", priorityOnly, t2);
  const t3 = Date.now();
  const nnPool = [...baseScored];
  const nnSeq = [];
  let cursor = params.origin;
  while (nnPool.length > 0) {
    let bestIdx = 0;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < nnPool.length; i++) {
      const d = getLegDistanceMeters(cursor, nnPool[i].coordinates) ?? Number.POSITIVE_INFINITY;
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    const picked = nnPool.splice(bestIdx, 1)[0];
    nnSeq.push(picked);
    if (picked.coordinates) cursor = picked.coordinates;
  }
  const m3 = evaluateFixedList("nearest_neighbor", nnSeq, t3);
  const v24 = optimizeFieldWorkRoute({
    candidates: params.candidates,
    mode,
    origin: params.origin,
    nowMs,
    workdayCapacityMinutes: capacity
  });
  const m4 = evaluateFixedList(
    "v2_4_optimized",
    v24.stops.map((s) => s.scored),
    Date.now() - v24.executionTimeMs
  );
  m4.executionTimeMs = v24.executionTimeMs;
  return [m1, m2, m3, m4];
}
export {
  estimateApproxTravelMinutesFromMeters,
  optimizeFieldWorkRoute,
  runPlannerComparisonBenchmark
};
