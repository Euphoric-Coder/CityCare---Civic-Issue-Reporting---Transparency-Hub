import { calculateStraightLineDistanceMeters, formatDistance, parseCoordinates } from "./location";
import {
  BLOCKING_VISIT_OUTCOMES,
  normalizeIssuePriorityKey,
  normalizeIssueStatusKey,
  normalizePlanningMode,
  PLANNING_CAPACITY_CONFIG,
  PLANNING_MODES
} from "./taskPriorityConfig";
import {
  estimateIssueWorkDuration
} from "./workDurationEstimator";
function evaluateSlaUrgency(slaDeadline, slaBreachedFlag, nowMs) {
  const validDeadline = typeof slaDeadline === "number" && Number.isFinite(slaDeadline) ? slaDeadline : null;
  if (validDeadline === null) {
    if (slaBreachedFlag === true) {
      return {
        slaState: "breached",
        slaMinutesRemaining: -60,
        overdueMinutes: 60,
        slaUrgencyScore: 95
      };
    }
    return {
      slaState: "no_deadline",
      slaMinutesRemaining: null,
      overdueMinutes: 0,
      slaUrgencyScore: 25
    };
  }
  const diffMs = validDeadline - nowMs;
  const diffMinutes = Math.round(diffMs / 6e4);
  if (diffMs < 0 || slaBreachedFlag === true) {
    const overdueMinutes = Math.max(1, Math.round(Math.abs(Math.min(0, diffMs)) / 6e4));
    const overdueBonus = Math.min(8, Math.round(overdueMinutes / 180));
    return {
      slaState: "breached",
      slaMinutesRemaining: diffMinutes,
      overdueMinutes,
      slaUrgencyScore: Math.min(100, 92 + overdueBonus)
    };
  }
  const hoursRemaining = diffMs / (60 * 60 * 1e3);
  if (hoursRemaining <= 3) {
    return {
      slaState: "critical_soon",
      slaMinutesRemaining: diffMinutes,
      overdueMinutes: 0,
      slaUrgencyScore: 90
    };
  }
  if (hoursRemaining <= 12) {
    const ratio = (12 - hoursRemaining) / 9;
    return {
      slaState: "due_soon",
      slaMinutesRemaining: diffMinutes,
      overdueMinutes: 0,
      slaUrgencyScore: Math.round(68 + ratio * 18)
    };
  }
  if (hoursRemaining <= 36) {
    const ratio = (36 - hoursRemaining) / 24;
    return {
      slaState: "at_risk",
      slaMinutesRemaining: diffMinutes,
      overdueMinutes: 0,
      slaUrgencyScore: Math.round(42 + ratio * 24)
    };
  }
  const daysRemaining = hoursRemaining / 24;
  const base = Math.max(12, Math.round(40 - Math.min(28, daysRemaining * 4)));
  return {
    slaState: "on_track",
    slaMinutesRemaining: diffMinutes,
    overdueMinutes: 0,
    slaUrgencyScore: base
  };
}
function computeExistingPriorityScore(priorityKey) {
  switch (priorityKey) {
    case "critical":
      return 100;
    case "high":
      return 72;
    case "medium":
      return 44;
    case "low":
    default:
      return 16;
  }
}
function computeIssueSeverityScore(candidate, priorityKey) {
  let score = priorityKey === "critical" ? 55 : priorityKey === "high" ? 38 : priorityKey === "medium" ? 22 : 10;
  const esc = candidate.escalation;
  if (esc && esc.resolved !== true) {
    const escCat = String(esc.category ?? "").toLowerCase();
    if (escCat === "emergency_response" || escCat === "public_safety_risk") {
      score += 38;
    } else if (escCat === "environmental_risk" || escCat === "repeat_failure" || escCat === "sla_breach") {
      score += 28;
    } else {
      score += 18;
    }
    const escPri = String(esc.priority ?? "").toLowerCase();
    if (escPri === "critical") score += 15;
    else if (escPri === "high") score += 8;
  }
  if (candidate.escalatedToAdmin) {
    score += 12;
  }
  if (candidate.isReopened || (candidate.reopenCount ?? 0) > 0) {
    score += 15;
  }
  if (candidate.unitOfficerPriorityHint) {
    score += 18;
  }
  const cat = String(candidate.category ?? "").toLowerCase();
  if (cat.includes("water") || cat.includes("electr") || cat.includes("drain")) {
    score += 8;
  } else if (cat.includes("road") || cat.includes("public_health")) {
    score += 6;
  }
  return Math.max(0, Math.min(100, Math.round(score)));
}
function computeReworkUrgencyScore(candidate, statusKey) {
  if (statusKey === "rework_required" || statusKey === "rework_requested") {
    return 95;
  }
  if (candidate.isReopened || statusKey === "reopened") {
    return 75;
  }
  if (statusKey === "in_progress" || candidate.hasActiveVisit) {
    return 52;
  }
  return 10;
}
function computeIssueAgeScore(createdAt, nowMs) {
  if (!Number.isFinite(createdAt) || createdAt <= 0 || createdAt > nowMs) {
    return 10;
  }
  const ageDays = (nowMs - createdAt) / (24 * 60 * 60 * 1e3);
  return Math.min(100, Math.max(10, Math.round(10 + ageDays / 14 * 90)));
}
function computeProximityScore(distanceMeters) {
  if (distanceMeters === null || !Number.isFinite(distanceMeters) || distanceMeters < 0) {
    return 35;
  }
  const decay = PLANNING_CAPACITY_CONFIG.PROXIMITY_DECAY_METERS;
  const normalized = Math.max(0, 1 - distanceMeters / decay);
  return Math.round(normalized * 100);
}
function detectBlockedCandidate(candidate) {
  const statusKey = normalizeIssueStatusKey(candidate.status);
  if (candidate.hasActiveVisit) {
    return { isBlocked: false, blockedReason: null };
  }
  if (statusKey === "rework_required" || statusKey === "rework_requested") {
    if (candidate.hasBlockedChecklistItem) {
      return {
        isBlocked: true,
        blockedReason: "Checklist item flagged as blocked during rework."
      };
    }
    return { isBlocked: false, blockedReason: null };
  }
  const outcome = String(candidate.latestCycleVisitOutcome ?? "").trim().toLowerCase();
  if (BLOCKING_VISIT_OUTCOMES.includes(outcome)) {
    const label = outcome === "awaiting_materials" ? "Awaiting materials or equipment" : outcome === "manpower_required" ? "Additional manpower required" : "Site visit marked unable to proceed";
    return { isBlocked: true, blockedReason: label };
  }
  if (candidate.hasBlockedChecklistItem) {
    return {
      isBlocked: true,
      blockedReason: "Mandatory checklist step marked as blocked."
    };
  }
  if (candidate.isConfirmedResourceBlocker) {
    const prio = normalizeIssuePriorityKey(candidate.priority);
    const isUrgentEmergency = prio === "critical" || Boolean(candidate.slaBreached);
    if (!isUrgentEmergency) {
      return {
        isBlocked: true,
        blockedReason: candidate.resourceBlockerReason || "Essential material or equipment shortage confirmed."
      };
    }
  }
  return { isBlocked: false, blockedReason: null };
}
function buildRecommendationReasons(params) {
  const reasons = [];
  if (params.isBlocked && params.blockedReason) {
    reasons.push(params.blockedReason);
    return reasons;
  }
  if (params.candidate.isConfirmedResourceBlocker && params.candidate.resourceBlockerReason) {
    reasons.push(`Resource alert (escalated): ${params.candidate.resourceBlockerReason}`);
  }
  if (params.candidate.hasActiveVisit) {
    reasons.push("Active checked-in site visit in progress");
  }
  if (params.slaState === "breached") {
    const hrs = Math.max(1, Math.round(params.overdueMinutes / 60));
    reasons.push(`SLA overdue by ${hrs}h`);
  } else if (params.slaState === "critical_soon" && params.slaMinutesRemaining !== null) {
    const hrs = Math.max(1, Math.ceil(params.slaMinutesRemaining / 60));
    reasons.push(`SLA deadline in under ${hrs}h`);
  } else if (params.slaState === "due_soon" && params.slaMinutesRemaining !== null) {
    const hrs = Math.max(1, Math.round(params.slaMinutesRemaining / 60));
    reasons.push(`SLA deadline approaching (${hrs}h left)`);
  }
  if (params.priorityKey === "critical") {
    reasons.push("Critical issue requires priority action");
  } else if (params.priorityKey === "high" && reasons.length < 3) {
    reasons.push("High-priority civic task");
  }
  if (params.candidate.unitOfficerPriorityHint) {
    reasons.push("Prioritized by Unit Officer instruction");
  }
  if (params.isRework) {
    reasons.push("Rework requires immediate attention");
  } else if (params.isInProgress && !params.candidate.hasActiveVisit) {
    reasons.push("Previously started work");
  }
  if (params.distanceMeters !== null && params.distanceMeters <= 1500) {
    const distLabel = formatDistance(params.distanceMeters);
    reasons.push(distLabel ? `Located ${distLabel} away (straight-line)` : "Near current origin");
  }
  if (reasons.length === 0) {
    const ageDays = Math.floor(
      Math.max(0, Date.now() - params.candidate.createdAt) / (24 * 60 * 60 * 1e3)
    );
    if (ageDays >= 5) {
      reasons.push(`Open for ${ageDays} days`);
    } else {
      reasons.push("Scheduled in actionable daily queue");
    }
  }
  return reasons.slice(0, 3);
}
function scorePlanningCandidate(candidate, options = {}) {
  const nowMs = typeof options.nowMs === "number" && Number.isFinite(options.nowMs) ? options.nowMs : Date.now();
  const mode = normalizePlanningMode(options.mode);
  const weights = PLANNING_MODES[mode].weights;
  const coords = parseCoordinates(candidate.latitude, candidate.longitude);
  const validOrigin = options.origin ? parseCoordinates(options.origin.latitude, options.origin.longitude) : null;
  const distanceMeters = coords && validOrigin ? calculateStraightLineDistanceMeters(validOrigin, coords) : null;
  const statusKey = normalizeIssueStatusKey(candidate.status);
  const priorityKey = normalizeIssuePriorityKey(candidate.priority);
  const isRework = statusKey === "rework_required" || statusKey === "rework_requested";
  const isInProgress = statusKey === "in_progress" || Boolean(candidate.hasActiveVisit);
  const slaEval = evaluateSlaUrgency(candidate.slaDeadline, candidate.slaBreached, nowMs);
  const existingPriority = computeExistingPriorityScore(priorityKey);
  const issueSeverity = computeIssueSeverityScore(candidate, priorityKey);
  const geographicalProximity = computeProximityScore(distanceMeters);
  const reworkUrgency = computeReworkUrgencyScore(candidate, statusKey);
  const issueAge = computeIssueAgeScore(candidate.createdAt, nowMs);
  const weightedScore = slaEval.slaUrgencyScore * weights.slaUrgency + issueSeverity * weights.issueSeverity + geographicalProximity * weights.geographicalProximity + existingPriority * weights.existingPriority + reworkUrgency * weights.reworkUrgency + issueAge * weights.issueAge;
  const compositeScore = Math.max(
    0,
    Math.min(100, Math.round((weightedScore + (candidate.unitOfficerPriorityHint ? 8 : 0)) * 10) / 10)
  );
  const hasCriticalEsc = candidate.escalation?.resolved !== true && String(candidate.escalation?.priority ?? "").toLowerCase() === "critical";
  let urgencyTier = 3;
  if (candidate.hasActiveVisit || priorityKey === "critical" || hasCriticalEsc || slaEval.slaState === "breached" || slaEval.slaState === "critical_soon") {
    urgencyTier = 1;
  } else if (priorityKey === "high" || isRework || slaEval.slaState === "due_soon" || Boolean(candidate.unitOfficerPriorityHint)) {
    urgencyTier = 2;
  }
  const isCriticalProtected = urgencyTier === 1;
  const blockedInfo = detectBlockedCandidate(candidate);
  const duration = estimateIssueWorkDuration({
    category: candidate.category,
    priority: candidate.priority,
    status: candidate.status,
    checklistTotalCount: candidate.checklistTotalCount,
    checklistCompletedCount: candidate.checklistCompletedCount,
    hasActiveVisit: candidate.hasActiveVisit,
    priorWorkVisitsCount: candidate.priorWorkVisitsCount,
    comparableHistoricalWorkDurationsMinutes: candidate.comparableHistoricalWorkDurationsMinutes,
    manualEstimatedWorkMinutes: candidate.manualEstimatedWorkMinutes,
    unitOfficerEstimatedMinutes: candidate.unitOfficerEstimatedMinutes
  });
  const recommendationReasons = buildRecommendationReasons({
    candidate,
    slaState: slaEval.slaState,
    slaMinutesRemaining: slaEval.slaMinutesRemaining,
    overdueMinutes: slaEval.overdueMinutes,
    priorityKey,
    isRework,
    isInProgress,
    distanceMeters,
    isBlocked: blockedInfo.isBlocked,
    blockedReason: blockedInfo.blockedReason
  });
  return {
    candidate,
    coordinates: coords,
    hasValidCoordinates: coords !== null,
    straightLineFromOriginMeters: distanceMeters,
    slaState: slaEval.slaState,
    slaMinutesRemaining: slaEval.slaMinutesRemaining,
    overdueMinutes: slaEval.overdueMinutes,
    urgencyTier,
    isCriticalProtected,
    isBlocked: blockedInfo.isBlocked,
    blockedReason: blockedInfo.blockedReason,
    isRework,
    isInProgress,
    factorBreakdown: {
      slaUrgency: slaEval.slaUrgencyScore,
      issueSeverity,
      geographicalProximity,
      existingPriority,
      reworkUrgency,
      issueAge
    },
    compositeScore,
    estimatedInspectionMinutes: duration.estimatedInspectionMinutes,
    estimatedRepairMinutes: duration.estimatedRepairMinutes,
    estimatedWorkMinutes: duration.estimatedWorkMinutes,
    durationConfidence: duration.confidence,
    durationBasisLabel: duration.basisLabel,
    recommendationReasons
  };
}
function compareScoredCandidatesDeterministic(a, b) {
  if (Boolean(a.candidate.hasActiveVisit) !== Boolean(b.candidate.hasActiveVisit)) {
    return a.candidate.hasActiveVisit ? -1 : 1;
  }
  if (a.urgencyTier !== b.urgencyTier) {
    return a.urgencyTier - b.urgencyTier;
  }
  if (Math.abs(a.compositeScore - b.compositeScore) > 0.01) {
    return b.compositeScore - a.compositeScore;
  }
  const aSla = typeof a.candidate.slaDeadline === "number" && Number.isFinite(a.candidate.slaDeadline) ? a.candidate.slaDeadline : Number.POSITIVE_INFINITY;
  const bSla = typeof b.candidate.slaDeadline === "number" && Number.isFinite(b.candidate.slaDeadline) ? b.candidate.slaDeadline : Number.POSITIVE_INFINITY;
  if (aSla !== bSla) {
    return aSla - bSla;
  }
  if (a.candidate.createdAt !== b.candidate.createdAt) {
    return a.candidate.createdAt - b.candidate.createdAt;
  }
  const codeCmp = String(a.candidate.issueCode).localeCompare(String(b.candidate.issueCode));
  if (codeCmp !== 0) return codeCmp;
  return String(a.candidate.issueId).localeCompare(String(b.candidate.issueId));
}
export {
  compareScoredCandidatesDeterministic,
  detectBlockedCandidate,
  evaluateSlaUrgency,
  scorePlanningCandidate
};
