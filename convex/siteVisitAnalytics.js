import { ConvexError, v } from "convex/values";
import { query } from "./_generated/server";
import {
  isLegacySiteVisit,
  isStrictFinalSubmissionOutcome,
  isWorkEligiblePurpose,
  parseLegacyExceptionReasons,
  resolveEffectiveVisitVerification,
  resolveIssueWorkCycle,
  VISIT_OUTCOMES,
  VISIT_OUTCOME_VALUES,
  VISIT_PURPOSES,
  VISIT_PURPOSE_VALUES
} from "./lib/siteVisitConfig";
import { resolveApprovedFieldOfficer, resolveApprovedUnitOfficer, resolveAuthenticatedUser } from "./fieldVisits";
const DAY_MS = 24 * 60 * 60 * 1e3;
const MAX_CUSTOM_RANGE_MS = 366 * DAY_MS;
const MAX_VALID_VISIT_DURATION_MS = 30 * DAY_MS;
const DEFAULT_TIMEZONE_OFFSET_MINUTES = 330;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
const WORK_PURPOSES = /* @__PURE__ */ new Set([
  "start_work",
  "continue_work",
  "rework",
  "emergency_response"
]);
const PRELIMINARY_PURPOSES = /* @__PURE__ */ new Set([
  "site_inspection",
  "resource_assessment",
  "follow_up_inspection"
]);
const FURTHER_WORK_OUTCOMES = /* @__PURE__ */ new Set([
  "partial_work_completed",
  "awaiting_materials",
  "manpower_required",
  "unable_to_proceed",
  "follow_up_required"
]);
const DEPARTMENT_TO_CATEGORY = {
  road: "road",
  roads: "road",
  road_infrastructure: "road",
  road_and_infrastructure: "road",
  electricity: "electricity",
  lighting: "electricity",
  street_lighting: "electricity",
  electricity_lighting: "electricity",
  electricity_and_lighting: "electricity",
  water: "water",
  water_supply: "water",
  sanitation: "sanitation",
  sanitation_hygiene: "sanitation",
  sanitation_and_hygiene: "sanitation",
  drainage: "drainage",
  drainage_sewerage: "drainage",
  drainage_and_sewerage: "drainage",
  solid_waste: "solid_waste",
  waste: "solid_waste",
  solid_waste_management: "solid_waste",
  waste_management: "solid_waste",
  public_health: "public_health",
  health: "public_health",
  other: "other"
};
const DEPARTMENT_LABELS = {
  road: "Road & Infrastructure",
  electricity: "Electricity & Lighting",
  water: "Water Supply",
  sanitation: "Sanitation & Hygiene",
  drainage: "Drainage & Sewerage",
  solid_waste: "Solid Waste Management",
  public_health: "Public Health",
  other: "Other"
};
function normalizeSlug(value) {
  return String(value ?? "").trim().toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/_+/g, "_");
}
function normalizeDepartmentKey(value) {
  const slug = normalizeSlug(value);
  if (!slug) return "other";
  return DEPARTMENT_TO_CATEGORY[slug] ?? slug;
}
function formatDepartmentDisplayLabel(value) {
  const key = normalizeDepartmentKey(value);
  if (DEPARTMENT_LABELS[key]) return DEPARTMENT_LABELS[key];
  const raw = String(value ?? "").trim();
  if (raw) return raw;
  return "Other";
}
function normalizeCityKey(value) {
  return String(value ?? "").trim().toLowerCase();
}
function round1(value) {
  return Math.round(value * 10) / 10;
}
function safeRatePercent(numerator, denominator) {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return null;
  }
  return round1(Math.max(0, Math.min(100, numerator / denominator * 100)));
}
function computeMedian(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}
function computeAverage(values) {
  if (!values.length) return null;
  const total = values.reduce((acc, v2) => acc + v2, 0);
  return Math.round(total / values.length);
}
function getTimezoneLabel(offsetMinutes) {
  if (offsetMinutes === 330) return "Asia/Kolkata (+05:30)";
  if (offsetMinutes === 0) return "UTC";
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutes);
  const hrs = String(Math.floor(abs / 60)).padStart(2, "0");
  const mins = String(abs % 60).padStart(2, "0");
  return `UTC${sign}${hrs}:${mins}`;
}
function toLocalDayKey(timestampMs, offsetMinutes) {
  const shifted = new Date(timestampMs + offsetMinutes * 60 * 1e3);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
function formatDayShortLabel(dayKey) {
  const [y, m, d] = dayKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec"
  ];
  return `${d} ${months[dt.getUTCMonth()] ?? ""}`;
}
function resolveAnalyticsDateWindow(params) {
  const now = typeof params.now === "number" && Number.isFinite(params.now) ? params.now : Date.now();
  const offsetMinutes = typeof params.timezoneOffsetMinutes === "number" && Number.isFinite(params.timezoneOffsetMinutes) && Math.abs(params.timezoneOffsetMinutes) <= 840 ? Math.trunc(params.timezoneOffsetMinutes) : DEFAULT_TIMEZONE_OFFSET_MINUTES;
  const period = params.period ?? "30d";
  if (period === "custom") {
    const start = params.customStartMs;
    const end = params.customEndMs;
    if (typeof start !== "number" || !Number.isFinite(start) || typeof end !== "number" || !Number.isFinite(end)) {
      throw new ConvexError("Custom date range requires valid start and end timestamps.");
    }
    if (end < start) {
      throw new ConvexError(
        "Custom date range end timestamp cannot be earlier than start timestamp."
      );
    }
    if (end - start > MAX_CUSTOM_RANGE_MS) {
      throw new ConvexError("Custom date range cannot exceed 366 days.");
    }
    return {
      period,
      start,
      end,
      isAllTime: false,
      timezoneOffsetMinutes: offsetMinutes,
      timezone: getTimezoneLabel(offsetMinutes)
    };
  }
  if (period === "today") {
    const offsetMs = offsetMinutes * 60 * 1e3;
    const shiftedNow = new Date(now + offsetMs);
    const localMidnightUtc = Date.UTC(shiftedNow.getUTCFullYear(), shiftedNow.getUTCMonth(), shiftedNow.getUTCDate()) - offsetMs;
    return {
      period,
      start: localMidnightUtc,
      end: now,
      isAllTime: false,
      timezoneOffsetMinutes: offsetMinutes,
      timezone: getTimezoneLabel(offsetMinutes)
    };
  }
  if (period === "all") {
    return {
      period,
      start: 0,
      end: now,
      isAllTime: true,
      timezoneOffsetMinutes: offsetMinutes,
      timezone: getTimezoneLabel(offsetMinutes)
    };
  }
  const days = period === "7d" ? 7 : period === "90d" ? 90 : 30;
  return {
    period: period === "7d" || period === "90d" ? period : "30d",
    start: Math.max(0, now - days * DAY_MS),
    end: now,
    isAllTime: false,
    timezoneOffsetMinutes: offsetMinutes,
    timezone: getTimezoneLabel(offsetMinutes)
  };
}
function getValidatedVisitDurationMs(visit) {
  if (visit?.status !== "completed") {
    return { valid: false, durationMs: null };
  }
  const checkIn = visit.checkInTime;
  const checkOut = visit.checkOutTime;
  const hasTimestamps = typeof checkIn === "number" && Number.isFinite(checkIn) && typeof checkOut === "number" && Number.isFinite(checkOut);
  if (hasTimestamps) {
    const diff = checkOut - checkIn;
    if (diff < 0 || diff > MAX_VALID_VISIT_DURATION_MS) {
      return { valid: false, durationMs: null };
    }
    if (typeof visit.duration === "number" && (!Number.isFinite(visit.duration) || visit.duration < 0)) {
      return { valid: false, durationMs: null };
    }
    return { valid: true, durationMs: diff };
  }
  if (typeof visit.duration === "number" && Number.isFinite(visit.duration) && visit.duration >= 0 && visit.duration <= MAX_VALID_VISIT_DURATION_MS) {
    return { valid: true, durationMs: visit.duration };
  }
  return { valid: false, durationMs: null };
}
function attributeVisitPurposeDurations(visit, validDurationMs) {
  const finalPurpose = typeof visit.visitPurpose === "string" && visit.visitPurpose.trim() ? visit.visitPurpose.trim() : typeof visit.initialVisitPurpose === "string" && visit.initialVisitPurpose.trim() ? visit.initialVisitPurpose.trim() : "legacy_not_recorded";
  const history = Array.isArray(visit.purposeHistory) ? visit.purposeHistory : [];
  const checkIn = typeof visit.checkInTime === "number" ? visit.checkInTime : null;
  const checkOut = typeof visit.checkOutTime === "number" ? visit.checkOutTime : null;
  if (history.length > 0 && checkIn !== null && checkOut !== null && checkOut >= checkIn && checkOut - checkIn === validDurationMs) {
    const sorted = [...history].filter((entry) => typeof entry?.changedAt === "number" && Number.isFinite(entry.changedAt)).sort((a, b) => a.changedAt - b.changedAt);
    if (sorted.length > 0) {
      const segments = [];
      let cursor = checkIn;
      let activePurpose = sorted[0].previousPurpose || visit.initialVisitPurpose || "legacy_not_recorded";
      for (const entry of sorted) {
        const clamped = Math.min(checkOut, Math.max(cursor, entry.changedAt));
        const delta = clamped - cursor;
        if (delta > 0) {
          segments.push({ purpose: activePurpose, durationMs: delta });
        }
        cursor = clamped;
        activePurpose = entry.newPurpose || activePurpose;
      }
      const trailing = checkOut - cursor;
      if (trailing > 0) {
        segments.push({
          purpose: visit.visitPurpose || activePurpose,
          durationMs: trailing
        });
      }
      if (segments.length > 0) {
        return { segments, usedTransitionIntervals: true };
      }
    }
  }
  return {
    segments: [{ purpose: finalPurpose, durationMs: validDurationMs }],
    usedTransitionIntervals: false
  };
}
function getEffectiveVerificationBucket(effective) {
  if (!effective.requiresExceptionReview) {
    return effective.rawVerificationStatus === "verified" ? "gps_verified" : "unknown";
  }
  if (effective.hasAmbiguousLegacyReview) {
    return "unknown";
  }
  if (effective.aggregateReviewStatus === "approved") {
    return "approved_exception";
  }
  if (effective.aggregateReviewStatus === "pending") {
    return "pending_exception";
  }
  if (effective.aggregateReviewStatus === "rejected") {
    return "rejected_exception";
  }
  return "unknown";
}
function sanitizeExceptionReasonCategory(rawReason) {
  if (!rawReason) return null;
  const parsed = parseLegacyExceptionReasons(rawReason);
  const sample = parsed.checkInReason || parsed.checkOutReason || rawReason;
  const cleaned = String(sample).replace(/^(check-in|check-out|arrival|departure)\s*:\s*/i, "").trim();
  if (!cleaned) return null;
  const lower = cleaned.toLowerCase();
  if (lower.includes("mock")) return "Mocked GPS detected";
  if (lower.includes("outside") || lower.includes("500") || lower.includes("radius")) {
    return "Outside permitted radius";
  }
  if (lower.includes("signal") || lower.includes("gps unavailable")) {
    return "GPS signal unavailable";
  }
  if (lower.includes("incorrect") || lower.includes("wrong location")) {
    return "Incorrect reported issue location";
  }
  if (lower.includes("restricted") || lower.includes("access")) {
    return "Restricted site access";
  }
  if (lower.includes("large") || lower.includes("area") || lower.includes("span")) {
    return "Issue spans large area";
  }
  if (lower.includes("nearby") || lower.includes("authorized")) {
    return "Working at nearby authorized location";
  }
  return "Other documented exception";
}
function resolveVisitWorkCycleNumber(visit, issue) {
  if (typeof visit?.workCycle === "number" && Number.isFinite(visit.workCycle) && visit.workCycle >= 1) {
    return Math.trunc(visit.workCycle);
  }
  if (issue) {
    const issueCycle = resolveIssueWorkCycle(issue);
    if (issueCycle === 1 && !visit?.visitPurpose && !visit?.initialVisitPurpose && isLegacySiteVisit(visit)) {
      return null;
    }
    return issueCycle;
  }
  return null;
}
function isVisitCompletedInRange(visit, start, end) {
  if (visit?.status !== "completed") return false;
  const ts = typeof visit.checkOutTime === "number" ? visit.checkOutTime : null;
  if (ts === null) return false;
  return ts >= start && ts <= end;
}
function isVisitStartedInRange(visit, start, end) {
  const ts = visit?.checkInTime;
  return typeof ts === "number" && ts >= start && ts <= end;
}
function isVisitCancelledInRange(visit, start, end) {
  if (visit?.status !== "cancelled") return false;
  const ts = typeof visit.checkOutTime === "number" ? visit.checkOutTime : typeof visit.updatedAt === "number" ? visit.updatedAt : visit.checkInTime;
  return typeof ts === "number" && ts >= start && ts <= end;
}
function matchesAnalyticsFilters(visit, issue, officer, effective, filters) {
  if (filters.city && filters.city !== "all") {
    const issueCity = normalizeCityKey(issue?.city ?? officer?.city);
    if (issueCity !== normalizeCityKey(filters.city)) return false;
  }
  if (filters.department && filters.department !== "all") {
    const deptKey = normalizeDepartmentKey(
      issue?.department ?? issue?.category ?? officer?.department
    );
    if (deptKey !== normalizeDepartmentKey(filters.department)) return false;
  }
  if (filters.category && filters.category !== "all") {
    const cat = normalizeSlug(issue?.category);
    if (cat !== normalizeSlug(filters.category)) return false;
  }
  if (filters.fieldOfficerId && String(visit.fieldOfficerId) !== String(filters.fieldOfficerId)) {
    return false;
  }
  if (filters.visitPurpose && filters.visitPurpose !== "all") {
    const finalPurpose = visit.visitPurpose ?? visit.initialVisitPurpose ?? "legacy_not_recorded";
    if (finalPurpose !== filters.visitPurpose) return false;
  }
  if (filters.visitOutcome && filters.visitOutcome !== "all") {
    if (visit.status === "cancelled") return false;
    const outcome = visit.visitOutcome ?? (visit.status === "completed" ? "outcome_not_recorded" : null);
    if (outcome !== filters.visitOutcome) return false;
  }
  if (filters.verificationStatus && filters.verificationStatus !== "all") {
    const bucket = getEffectiveVerificationBucket(effective);
    if (bucket !== filters.verificationStatus) return false;
  }
  if (typeof filters.workCycle === "number" && Number.isFinite(filters.workCycle)) {
    const cycle = resolveVisitWorkCycleNumber(visit, issue);
    if (cycle !== Math.trunc(filters.workCycle)) return false;
  }
  return true;
}
function aggregateSiteVisitAnalytics(params) {
  const {
    visits,
    issueMap,
    officerMap,
    scopedIssuesForResolutionCheck = [],
    resolvedIssueVisitCountsByIssueId,
    window,
    filters,
    now,
    includeDepartmentBreakdown = false,
    includeCityBreakdown = false
  } = params;
  const { start, end, timezoneOffsetMinutes, timezone } = window;
  const offsetMs = timezoneOffsetMinutes * 60 * 1e3;
  const todayLocalDay = toLocalDayKey(now, timezoneOffsetMinutes);
  const uniqueVisitsMap = /* @__PURE__ */ new Map();
  for (const visit of visits) {
    if (visit?._id) {
      uniqueVisitsMap.set(String(visit._id), visit);
    }
  }
  const allScopedVisits = Array.from(uniqueVisitsMap.values());
  const filteredEntries = [];
  for (const visit of allScopedVisits) {
    const issue = issueMap.get(String(visit.issueId)) ?? null;
    const officer = officerMap.get(String(visit.fieldOfficerId)) ?? null;
    const effective = resolveEffectiveVisitVerification(visit);
    if (!matchesAnalyticsFilters(visit, issue, officer, effective, filters)) {
      continue;
    }
    filteredEntries.push({ visit, issue, officer, effective });
  }
  let visitsStartedInPeriod = 0;
  let completedVisitsInPeriod = 0;
  let cancelledVisitsInPeriod = 0;
  let activeVisitsNow = 0;
  let activeStartedInPeriod = 0;
  let activeCarriedOver = 0;
  let visitsToday = 0;
  const visitedIssueIdsInPeriod = /* @__PURE__ */ new Set();
  const nonCancelledIssueVisitCounts = /* @__PURE__ */ new Map();
  let totalCompletedDurationMs = 0;
  const completedDurations = [];
  let workPurposeDurationMs = 0;
  let preliminaryDurationMs = 0;
  let inspectionDurationMs = 0;
  let resourceAssessmentDurationMs = 0;
  let reworkPurposeDurationMs = 0;
  let otherPurposeDurationMs = 0;
  let unrecordedPurposeDurationMs = 0;
  const inspectionVisitDurations = [];
  const assessmentVisitDurations = [];
  const workVisitDurations = [];
  const reworkVisitDurations = [];
  const initialPurposeCounts = /* @__PURE__ */ new Map();
  const finalPurposeCounts = /* @__PURE__ */ new Map();
  const purposeDurationMap = /* @__PURE__ */ new Map();
  let visitsWithPurposeChange = 0;
  const transitionCounts = /* @__PURE__ */ new Map();
  const outcomeCounts = /* @__PURE__ */ new Map();
  let gpsVerifiedCompleted = 0;
  let approvedExceptionCompleted = 0;
  let pendingExceptionCompleted = 0;
  let rejectedExceptionCompleted = 0;
  let unknownVerificationCompleted = 0;
  let arrivalExceptionRequests = 0;
  let departureExceptionRequests = 0;
  let approvedArrivalExceptions = 0;
  let approvedDepartureExceptions = 0;
  let pendingArrivalReviews = 0;
  let pendingDepartureReviews = 0;
  let rejectedArrivalReviews = 0;
  let rejectedDepartureReviews = 0;
  let ambiguousLegacyReviews = 0;
  let totalExceptionVisitsInPeriod = 0;
  const reviewResponseDurationsMs = [];
  const exceptionReasonCounts = /* @__PURE__ */ new Map();
  const trendMap = /* @__PURE__ */ new Map();
  const ensureTrendBucket = (ts) => {
    const key = toLocalDayKey(ts, timezoneOffsetMinutes);
    let bucket = trendMap.get(key);
    if (!bucket) {
      bucket = {
        date: key,
        label: formatDayShortLabel(key),
        visitsStarted: 0,
        visitsCompleted: 0,
        exceptionRequests: 0,
        workCompletedOutcomes: 0,
        reworkVisits: 0
      };
      trendMap.set(key, bucket);
    }
    return bucket;
  };
  const officerAggMap = /* @__PURE__ */ new Map();
  const deptAggMap = /* @__PURE__ */ new Map();
  const cityAggMap = /* @__PURE__ */ new Map();
  let legacyVisitsCount = 0;
  let missingPurposeCount = 0;
  let missingOutcomeCount = 0;
  let unknownVerificationCount = 0;
  let invalidDurationCount = 0;
  let missingHistoricalClassificationCount = 0;
  const cycleGroups = /* @__PURE__ */ new Map();
  const ensureOfficerAgg = (officerId, officer, visit, issue) => {
    let entry = officerAggMap.get(officerId);
    if (!entry) {
      entry = {
        fieldOfficerId: officerId,
        fullName: officer?.fullName || "Unknown Officer",
        department: normalizeDepartmentKey(
          officer?.department ?? issue?.department ?? issue?.category
        ),
        departmentLabel: formatDepartmentDisplayLabel(
          officer?.department ?? issue?.department ?? issue?.category
        ),
        city: officer?.city || issue?.city || "Unknown",
        totalVisits: 0,
        completedVisits: 0,
        completedWorkVisits: 0,
        activeVisits: 0,
        totalDurationMs: 0,
        workPurposeDurationMs: 0,
        gpsVerifiedVisits: 0,
        approvedExceptionVisits: 0,
        pendingExceptionsCount: 0,
        rejectedExceptionVisits: 0,
        unknownVerificationVisits: 0
      };
      officerAggMap.set(officerId, entry);
    }
    return entry;
  };
  const ensureDeptAgg = (deptKey, label) => {
    let entry = deptAggMap.get(deptKey);
    if (!entry) {
      entry = {
        department: deptKey,
        label,
        totalVisits: 0,
        completedVisits: 0,
        workCompletedOutcomes: 0,
        totalDurationMs: 0,
        validDurationCount: 0,
        workPurposeDurationMs: 0,
        gpsVerifiedVisits: 0,
        approvedExceptionVisits: 0,
        unknownVerificationVisits: 0,
        pendingExceptions: 0,
        cycleKeys: /* @__PURE__ */ new Set()
      };
      deptAggMap.set(deptKey, entry);
    }
    return entry;
  };
  const ensureCityAgg = (cityName) => {
    const key = normalizeCityKey(cityName) || "unknown";
    let entry = cityAggMap.get(key);
    if (!entry) {
      entry = {
        cityKey: key,
        city: cityName || "Unknown",
        totalVisits: 0,
        completedVisits: 0,
        activeOfficerIds: /* @__PURE__ */ new Set(),
        gpsVerifiedVisits: 0,
        approvedExceptionVisits: 0,
        unknownVerificationVisits: 0,
        pendingExceptions: 0,
        cycleKeys: /* @__PURE__ */ new Set()
      };
      cityAggMap.set(key, entry);
    }
    return entry;
  };
  for (const { visit, issue, officer, effective } of filteredEntries) {
    const startedInPeriod = isVisitStartedInRange(visit, start, end);
    const completedInPeriod = isVisitCompletedInRange(visit, start, end);
    const cancelledInPeriod = isVisitCancelledInRange(visit, start, end);
    const isActive = visit.status === "active";
    if (!startedInPeriod && !completedInPeriod && !cancelledInPeriod && !isActive) {
      continue;
    }
    const issueIdStr = String(visit.issueId);
    const officerIdStr = String(visit.fieldOfficerId);
    const deptKey = normalizeDepartmentKey(
      issue?.department ?? issue?.category ?? officer?.department
    );
    const deptLabel = formatDepartmentDisplayLabel(
      issue?.department ?? issue?.category ?? officer?.department
    );
    const cityName = issue?.city || officer?.city || "Unknown";
    const officerAgg = ensureOfficerAgg(officerIdStr, officer, visit, issue);
    const deptAgg = includeDepartmentBreakdown ? ensureDeptAgg(deptKey, deptLabel) : null;
    const cityAgg = includeCityBreakdown ? ensureCityAgg(cityName) : null;
    if (issue && (startedInPeriod || completedInPeriod)) {
      missingHistoricalClassificationCount += 1;
    }
    if (isLegacySiteVisit(visit) && (startedInPeriod || completedInPeriod || cancelledInPeriod)) {
      legacyVisitsCount += 1;
    }
    if (isActive) {
      activeVisitsNow += 1;
      officerAgg.activeVisits += 1;
      if (startedInPeriod) {
        activeStartedInPeriod += 1;
      } else {
        activeCarriedOver += 1;
      }
    }
    if (typeof visit.checkInTime === "number") {
      const checkInLocalDay = toLocalDayKey(visit.checkInTime, timezoneOffsetMinutes);
      if (checkInLocalDay === todayLocalDay) {
        visitsToday += 1;
      }
    }
    if (startedInPeriod) {
      visitsStartedInPeriod += 1;
      visitedIssueIdsInPeriod.add(issueIdStr);
      if (visit.status !== "cancelled") {
        nonCancelledIssueVisitCounts.set(
          issueIdStr,
          (nonCancelledIssueVisitCounts.get(issueIdStr) ?? 0) + 1
        );
      }
      officerAgg.totalVisits += 1;
      if (deptAgg) deptAgg.totalVisits += 1;
      if (cityAgg) {
        cityAgg.totalVisits += 1;
        cityAgg.activeOfficerIds.add(officerIdStr);
      }
      const startBucket = ensureTrendBucket(visit.checkInTime);
      startBucket.visitsStarted += 1;
      const finalPurposeForStart = visit.visitPurpose ?? visit.initialVisitPurpose ?? "legacy_not_recorded";
      const initPurpose = visit.initialVisitPurpose ?? visit.visitPurpose ?? "legacy_not_recorded";
      initialPurposeCounts.set(initPurpose, (initialPurposeCounts.get(initPurpose) ?? 0) + 1);
      finalPurposeCounts.set(
        finalPurposeForStart,
        (finalPurposeCounts.get(finalPurposeForStart) ?? 0) + 1
      );
      if (!visit.visitPurpose && !visit.initialVisitPurpose) {
        missingPurposeCount += 1;
      }
      const history = Array.isArray(visit.purposeHistory) ? visit.purposeHistory : [];
      if (history.length > 0) {
        visitsWithPurposeChange += 1;
        for (const entry of history) {
          const transitionKey = `${entry.previousPurpose || "unknown"}->${entry.newPurpose || "unknown"}`;
          transitionCounts.set(transitionKey, (transitionCounts.get(transitionKey) ?? 0) + 1);
        }
      }
      if (finalPurposeForStart === "rework") {
        startBucket.reworkVisits += 1;
      }
    }
    if (cancelledInPeriod) {
      cancelledVisitsInPeriod += 1;
      visitedIssueIdsInPeriod.add(issueIdStr);
    }
    if (visit.status !== "cancelled" && (startedInPeriod || completedInPeriod)) {
      const cycleNum = resolveVisitWorkCycleNumber(visit, issue);
      const cycleKey = `${issueIdStr}::${cycleNum === null ? "unknown" : cycleNum}`;
      let cg = cycleGroups.get(cycleKey);
      if (!cg) {
        cg = { issueId: issueIdStr, issue, workCycle: cycleNum, visits: [] };
        cycleGroups.set(cycleKey, cg);
      }
      cg.visits.push({ visit, effective });
      if (deptAgg) deptAgg.cycleKeys.add(cycleKey);
      if (cityAgg) cityAgg.cycleKeys.add(cycleKey);
    }
    if (completedInPeriod) {
      completedVisitsInPeriod += 1;
      visitedIssueIdsInPeriod.add(issueIdStr);
      if (!startedInPeriod) {
        nonCancelledIssueVisitCounts.set(
          issueIdStr,
          (nonCancelledIssueVisitCounts.get(issueIdStr) ?? 0) + 1
        );
      }
      officerAgg.completedVisits += 1;
      if (deptAgg) deptAgg.completedVisits += 1;
      if (cityAgg) {
        cityAgg.completedVisits += 1;
        cityAgg.activeOfficerIds.add(officerIdStr);
      }
      const completeBucket = ensureTrendBucket(visit.checkOutTime);
      completeBucket.visitsCompleted += 1;
      const finalPurpose = visit.visitPurpose ?? visit.initialVisitPurpose ?? "legacy_not_recorded";
      if (isWorkEligiblePurpose(finalPurpose)) {
        officerAgg.completedWorkVisits += 1;
      }
      const outcomeKey = visit.visitOutcome ?? "outcome_not_recorded";
      outcomeCounts.set(outcomeKey, (outcomeCounts.get(outcomeKey) ?? 0) + 1);
      if (!visit.visitOutcome) {
        missingOutcomeCount += 1;
      }
      if (outcomeKey === "work_completed") {
        completeBucket.workCompletedOutcomes += 1;
        if (deptAgg) deptAgg.workCompletedOutcomes += 1;
      }
      const vBucket = getEffectiveVerificationBucket(effective);
      if (vBucket === "gps_verified") {
        gpsVerifiedCompleted += 1;
        officerAgg.gpsVerifiedVisits += 1;
        if (deptAgg) deptAgg.gpsVerifiedVisits += 1;
        if (cityAgg) cityAgg.gpsVerifiedVisits += 1;
      } else if (vBucket === "approved_exception") {
        approvedExceptionCompleted += 1;
        officerAgg.approvedExceptionVisits += 1;
        if (deptAgg) deptAgg.approvedExceptionVisits += 1;
        if (cityAgg) cityAgg.approvedExceptionVisits += 1;
      } else if (vBucket === "pending_exception") {
        pendingExceptionCompleted += 1;
      } else if (vBucket === "rejected_exception") {
        rejectedExceptionCompleted += 1;
        officerAgg.rejectedExceptionVisits += 1;
      } else {
        unknownVerificationCompleted += 1;
        unknownVerificationCount += 1;
        officerAgg.unknownVerificationVisits += 1;
        if (deptAgg) deptAgg.unknownVerificationVisits += 1;
        if (cityAgg) cityAgg.unknownVerificationVisits += 1;
      }
      const durResult = getValidatedVisitDurationMs(visit);
      if (durResult.valid && durResult.durationMs !== null) {
        const durMs = durResult.durationMs;
        totalCompletedDurationMs += durMs;
        completedDurations.push(durMs);
        officerAgg.totalDurationMs += durMs;
        if (deptAgg) {
          deptAgg.totalDurationMs += durMs;
          deptAgg.validDurationCount += 1;
        }
        const attributed = attributeVisitPurposeDurations(visit, durMs);
        let visitWorkMs = 0;
        let visitInspectionMs = 0;
        let visitAssessmentMs = 0;
        let visitReworkMs = 0;
        for (const seg of attributed.segments) {
          purposeDurationMap.set(
            seg.purpose,
            (purposeDurationMap.get(seg.purpose) ?? 0) + seg.durationMs
          );
          if (WORK_PURPOSES.has(seg.purpose)) {
            workPurposeDurationMs += seg.durationMs;
            visitWorkMs += seg.durationMs;
            officerAgg.workPurposeDurationMs += seg.durationMs;
            if (deptAgg) deptAgg.workPurposeDurationMs += seg.durationMs;
          } else if (PRELIMINARY_PURPOSES.has(seg.purpose)) {
            preliminaryDurationMs += seg.durationMs;
          }
          if (seg.purpose === "site_inspection" || seg.purpose === "follow_up_inspection") {
            inspectionDurationMs += seg.durationMs;
            visitInspectionMs += seg.durationMs;
          } else if (seg.purpose === "resource_assessment") {
            resourceAssessmentDurationMs += seg.durationMs;
            visitAssessmentMs += seg.durationMs;
          } else if (seg.purpose === "other") {
            otherPurposeDurationMs += seg.durationMs;
          } else if (seg.purpose === "legacy_not_recorded") {
            unrecordedPurposeDurationMs += seg.durationMs;
          }
          if (seg.purpose === "rework") {
            reworkPurposeDurationMs += seg.durationMs;
            visitReworkMs += seg.durationMs;
          }
        }
        if (visitInspectionMs > 0) inspectionVisitDurations.push(visitInspectionMs);
        if (visitAssessmentMs > 0) assessmentVisitDurations.push(visitAssessmentMs);
        if (visitWorkMs > 0) workVisitDurations.push(visitWorkMs);
        if (visitReworkMs > 0) reworkVisitDurations.push(visitReworkMs);
      } else {
        invalidDurationCount += 1;
      }
    }
    const checkInInRange = startedInPeriod || completedInPeriod;
    if (checkInInRange && effective.requiresExceptionReview) {
      totalExceptionVisitsInPeriod += 1;
      const reqTrendTs = visit.checkInExceptionReview?.requestedAt ?? visit.checkInTime;
      if (typeof reqTrendTs === "number" && reqTrendTs >= start && reqTrendTs <= end) {
        ensureTrendBucket(reqTrendTs).exceptionRequests += 1;
      }
      if (effective.hasPendingReview) {
        officerAgg.pendingExceptionsCount += 1;
        if (deptAgg) deptAgg.pendingExceptions += 1;
        if (cityAgg) cityAgg.pendingExceptions += 1;
      }
      if (effective.hasAmbiguousLegacyReview) {
        ambiguousLegacyReviews += 1;
      } else {
        if (effective.hasCheckInException) {
          arrivalExceptionRequests += 1;
          if (effective.checkInStatus === "approved") approvedArrivalExceptions += 1;
          else if (effective.checkInStatus === "rejected") rejectedArrivalReviews += 1;
          else if (effective.checkInStatus === "pending") pendingArrivalReviews += 1;
        }
        if (effective.hasCheckOutException) {
          departureExceptionRequests += 1;
          if (effective.checkOutStatus === "approved") approvedDepartureExceptions += 1;
          else if (effective.checkOutStatus === "rejected") rejectedDepartureReviews += 1;
          else if (effective.checkOutStatus === "pending") pendingDepartureReviews += 1;
        }
      }
      for (const phaseReview of [visit.checkInExceptionReview, visit.checkOutExceptionReview]) {
        if (phaseReview && (phaseReview.status === "approved" || phaseReview.status === "rejected") && typeof phaseReview.requestedAt === "number" && typeof phaseReview.reviewedAt === "number" && phaseReview.reviewedAt >= phaseReview.requestedAt && phaseReview.reviewedAt >= start && phaseReview.reviewedAt <= end) {
          reviewResponseDurationsMs.push(phaseReview.reviewedAt - phaseReview.requestedAt);
        }
      }
      const reasonCat = sanitizeExceptionReasonCategory(
        effective.checkInReason || effective.checkOutReason || visit.exceptionReason
      ) ?? "Other documented exception";
      exceptionReasonCounts.set(reasonCat, (exceptionReasonCounts.get(reasonCat) ?? 0) + 1);
    }
  }
  let issuesWithMultipleVisits = 0;
  for (const cnt of nonCancelledIssueVisitCounts.values()) {
    if (cnt >= 2) {
      issuesWithMultipleVisits += 1;
    }
  }
  const resolvedIssuesInPeriod = scopedIssuesForResolutionCheck.filter((issue) => {
    const status = String(issue?.status ?? "").toLowerCase().trim();
    if (status !== "resolved" && status !== "closed") return false;
    const resTs = issue?.closedAt ?? issue?.resolvedAt;
    if (typeof resTs !== "number") return false;
    return resTs >= start && resTs <= end;
  });
  const visitsByIssueId = /* @__PURE__ */ new Map();
  for (const visit of allScopedVisits) {
    if (visit.status === "cancelled") continue;
    const key = String(visit.issueId);
    const list = visitsByIssueId.get(key) ?? [];
    list.push(visit);
    visitsByIssueId.set(key, list);
  }
  let resolvedIssuesWithNoRecordedVisits = 0;
  let totalVisitsAcrossResolvedIssues = 0;
  for (const resIssue of resolvedIssuesInPeriod) {
    const idStr = String(resIssue._id);
    const countForIssue = resolvedIssueVisitCountsByIssueId?.has(idStr) ? resolvedIssueVisitCountsByIssueId.get(idStr) ?? 0 : (visitsByIssueId.get(idStr) ?? []).length;
    totalVisitsAcrossResolvedIssues += countForIssue;
    if (countForIssue === 0) {
      resolvedIssuesWithNoRecordedVisits += 1;
    }
  }
  const averageVisitsPerResolvedIssue = resolvedIssuesInPeriod.length > 0 ? round1(totalVisitsAcrossResolvedIssues / resolvedIssuesInPeriod.length) : null;
  let cyclesTotal = 0;
  let cyclesWithEligibleWorkVisit = 0;
  let cyclesWithCompletedWorkVisit = 0;
  let cyclesAwaitingCheckout = 0;
  let cyclesAwaitingLocationReview = 0;
  let cyclesRequiringFurtherWork = 0;
  let cyclesReadyForSubmission = 0;
  let cyclesPreliminaryOnly = 0;
  let cyclesExceptionRejected = 0;
  let cyclesUnknownLegacy = 0;
  let reworkCycles = 0;
  const cycleComplianceByKey = /* @__PURE__ */ new Map();
  for (const [cycleKey, group] of cycleGroups.entries()) {
    cyclesTotal += 1;
    const isReworkCycle = group.workCycle !== null && group.workCycle > 1 || group.visits.some(
      (v2) => v2.visit.visitPurpose === "rework" || v2.visit.initialVisitPurpose === "rework" || String(group.issue?.status ?? "").toLowerCase().includes("rework")
    );
    if (isReworkCycle) reworkCycles += 1;
    const allLegacyMissing = group.visits.every(
      (v2) => !v2.visit.visitPurpose && !v2.visit.initialVisitPurpose && isLegacySiteVisit(v2.visit)
    );
    if (allLegacyMissing || group.workCycle === null) {
      cyclesUnknownLegacy += 1;
      cycleComplianceByKey.set(cycleKey, null);
      continue;
    }
    const active = group.visits.find((v2) => v2.visit.status === "active");
    const completed = group.visits.filter((v2) => v2.visit.status === "completed");
    const eligibleWorkVisits = group.visits.filter(
      (v2) => v2.visit.status !== "cancelled" && isWorkEligiblePurpose(v2.visit.visitPurpose)
    );
    const completedEligibleWork = completed.filter(
      (v2) => isWorkEligiblePurpose(v2.visit.visitPurpose)
    );
    if (eligibleWorkVisits.length > 0) cyclesWithEligibleWorkVisit += 1;
    if (completedEligibleWork.length > 0) cyclesWithCompletedWorkVisit += 1;
    const hasRejected = completedEligibleWork.some((v2) => v2.effective.hasRejectedReview);
    const hasPendingReview = group.visits.some((v2) => v2.visit.status !== "cancelled" && v2.effective.hasPendingReview) || Boolean(active?.effective.hasPendingReview);
    const qualifyingCompleted = completedEligibleWork.find(
      (v2) => isStrictFinalSubmissionOutcome(v2.visit) && !v2.effective.hasPendingReview && !v2.effective.hasRejectedReview && !v2.effective.hasAmbiguousLegacyReview && v2.effective.isCompliantForVisit
    );
    if (qualifyingCompleted) {
      cyclesReadyForSubmission += 1;
      cycleComplianceByKey.set(cycleKey, true);
    } else if (hasRejected) {
      cyclesExceptionRejected += 1;
      cycleComplianceByKey.set(cycleKey, false);
    } else if (hasPendingReview) {
      cyclesAwaitingLocationReview += 1;
      cycleComplianceByKey.set(cycleKey, false);
    } else if (active) {
      cyclesAwaitingCheckout += 1;
      cycleComplianceByKey.set(cycleKey, false);
    } else if (completedEligibleWork.some(
      (v2) => FURTHER_WORK_OUTCOMES.has(String(v2.visit.visitOutcome ?? ""))
    )) {
      cyclesRequiringFurtherWork += 1;
      cycleComplianceByKey.set(cycleKey, false);
    } else {
      cyclesPreliminaryOnly += 1;
      cycleComplianceByKey.set(cycleKey, false);
    }
  }
  const evaluableCyclesCount = cyclesTotal - cyclesUnknownLegacy;
  const workCycleComplianceRate = safeRatePercent(cyclesReadyForSubmission, evaluableCyclesCount);
  const knownVerificationDenominator = completedVisitsInPeriod - unknownVerificationCompleted;
  const gpsVerificationRate = safeRatePercent(gpsVerifiedCompleted, knownVerificationDenominator);
  const approvedExceptionRate = safeRatePercent(
    approvedExceptionCompleted,
    knownVerificationDenominator
  );
  const locationComplianceRate = safeRatePercent(
    gpsVerifiedCompleted + approvedExceptionCompleted,
    knownVerificationDenominator
  );
  const purposeEntries = [];
  const allPurposeKeys = Array.from(
    /* @__PURE__ */ new Set([...VISIT_PURPOSE_VALUES, "legacy_not_recorded", ...finalPurposeCounts.keys()])
  );
  for (const key of allPurposeKeys) {
    const fCount = finalPurposeCounts.get(key) ?? 0;
    const iCount = initialPurposeCounts.get(key) ?? 0;
    const dMs = purposeDurationMap.get(key) ?? 0;
    if (key === "legacy_not_recorded" && fCount === 0 && iCount === 0 && dMs === 0) {
      continue;
    }
    const def = VISIT_PURPOSES[key];
    purposeEntries.push({
      purpose: key,
      label: key === "legacy_not_recorded" ? "Purpose Not Recorded" : def?.label ?? key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
      initialCount: iCount,
      finalCount: fCount,
      percentage: safeRatePercent(fCount, visitsStartedInPeriod),
      durationMs: dMs,
      isWorkPurpose: WORK_PURPOSES.has(key)
    });
  }
  purposeEntries.sort((a, b) => b.finalCount - a.finalCount || b.durationMs - a.durationMs);
  const commonTransitions = Array.from(transitionCounts.entries()).map(([key, count]) => {
    const [fromPurpose, toPurpose] = key.split("->");
    const fromLabel = VISIT_PURPOSES[fromPurpose]?.label ?? fromPurpose;
    const toLabel = VISIT_PURPOSES[toPurpose]?.label ?? toPurpose;
    return {
      fromPurpose,
      toPurpose,
      label: `${fromLabel} -> ${toLabel}`,
      count
    };
  }).sort((a, b) => b.count - a.count).slice(0, 6);
  const outcomeEntries = [];
  const allOutcomeKeys = Array.from(
    /* @__PURE__ */ new Set([...VISIT_OUTCOME_VALUES, "outcome_not_recorded", ...outcomeCounts.keys()])
  );
  for (const key of allOutcomeKeys) {
    const count = outcomeCounts.get(key) ?? 0;
    if (key === "outcome_not_recorded" && count === 0) continue;
    const def = VISIT_OUTCOMES[key];
    outcomeEntries.push({
      outcome: key,
      label: key === "outcome_not_recorded" ? "Outcome Not Recorded" : def?.label ?? key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
      count,
      percentage: safeRatePercent(count, completedVisitsInPeriod)
    });
  }
  outcomeEntries.sort((a, b) => b.count - a.count);
  const activityTrend = Array.from(trendMap.values()).sort((a, b) => a.date.localeCompare(b.date));
  const weeklyActivity = (() => {
    const days = [];
    const perDayWorkMins = /* @__PURE__ */ new Map();
    for (const { visit } of filteredEntries) {
      if (!isVisitCompletedInRange(visit, now - 7 * DAY_MS, now)) continue;
      const dur = getValidatedVisitDurationMs(visit);
      if (!dur.valid || dur.durationMs === null) continue;
      const key = toLocalDayKey(visit.checkOutTime, timezoneOffsetMinutes);
      let workMs = 0;
      for (const seg of attributeVisitPurposeDurations(visit, dur.durationMs).segments) {
        if (WORK_PURPOSES.has(seg.purpose)) workMs += seg.durationMs;
      }
      perDayWorkMins.set(key, (perDayWorkMins.get(key) ?? 0) + Math.round(workMs / 6e4));
    }
    const weekdayChars = ["S", "M", "T", "W", "T", "F", "S"];
    for (let i = 6; i >= 0; i -= 1) {
      const ts = now - i * DAY_MS;
      const key = toLocalDayKey(ts, timezoneOffsetMinutes);
      const dt = new Date(ts + offsetMs);
      const bucket = trendMap.get(key);
      days.push({
        date: key,
        dayShort: weekdayChars[dt.getUTCDay()] ?? "D",
        visitsStarted: bucket?.visitsStarted ?? 0,
        visitsCompleted: bucket?.visitsCompleted ?? 0,
        workPurposeMinutes: perDayWorkMins.get(key) ?? 0
      });
    }
    return days;
  })();
  const exceptionSummary = {
    totalExceptionVisits: totalExceptionVisitsInPeriod,
    exceptionRequestRate: safeRatePercent(totalExceptionVisitsInPeriod, visitsStartedInPeriod),
    arrivalExceptionRequests,
    departureExceptionRequests,
    approvedArrivalExceptions,
    approvedDepartureExceptions,
    pendingArrivalReviews,
    pendingDepartureReviews,
    rejectedArrivalReviews,
    rejectedDepartureReviews,
    pendingReviewsTotal: pendingArrivalReviews + pendingDepartureReviews,
    approvedReviewsTotal: approvedArrivalExceptions + approvedDepartureExceptions,
    rejectedReviewsTotal: rejectedArrivalReviews + rejectedDepartureReviews,
    ambiguousLegacyReviews,
    averageReviewResponseMs: computeAverage(reviewResponseDurationsMs),
    medianReviewResponseMs: computeMedian(reviewResponseDurationsMs),
    reviewResponseSampleCount: reviewResponseDurationsMs.length,
    topReasons: Array.from(exceptionReasonCounts.entries()).map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count).slice(0, 6)
  };
  const allOfficerRows = Array.from(officerAggMap.values()).map((o) => {
    const known = o.completedVisits - o.unknownVerificationVisits;
    return {
      fieldOfficerId: o.fieldOfficerId,
      fullName: o.fullName,
      department: o.department,
      departmentLabel: o.departmentLabel,
      city: o.city,
      totalVisits: o.totalVisits,
      completedVisits: o.completedVisits,
      completedWorkVisits: o.completedWorkVisits,
      activeVisits: o.activeVisits,
      totalDurationMs: o.totalDurationMs,
      workPurposeDurationMs: o.workPurposeDurationMs,
      gpsVerifiedVisits: o.gpsVerifiedVisits,
      approvedExceptionVisits: o.approvedExceptionVisits,
      pendingExceptionsCount: o.pendingExceptionsCount,
      rejectedExceptionVisits: o.rejectedExceptionVisits,
      gpsVerificationRate: safeRatePercent(o.gpsVerifiedVisits, known),
      locationComplianceRate: safeRatePercent(
        o.gpsVerifiedVisits + o.approvedExceptionVisits,
        known
      )
    };
  }).sort((a, b) => b.totalVisits - a.totalVisits || a.fullName.localeCompare(b.fullName));
  const officerPage = Math.max(1, params.officerPage ?? 1);
  const officerPageSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, params.officerPageSize ?? DEFAULT_PAGE_SIZE)
  );
  const officerStart = (officerPage - 1) * officerPageSize;
  const paginatedOfficers = allOfficerRows.slice(officerStart, officerStart + officerPageSize);
  const departmentBreakdown = includeDepartmentBreakdown ? Array.from(deptAggMap.values()).map((d) => {
    const known = d.completedVisits - d.unknownVerificationVisits;
    let evalCycles = 0;
    let compliantCycles = 0;
    for (const ck of d.cycleKeys) {
      const status = cycleComplianceByKey.get(ck);
      if (status !== null && status !== void 0) {
        evalCycles += 1;
        if (status === true) compliantCycles += 1;
      }
    }
    return {
      department: d.department,
      label: d.label,
      totalVisits: d.totalVisits,
      completedVisits: d.completedVisits,
      workCompletedOutcomes: d.workCompletedOutcomes,
      averageDurationMs: d.validDurationCount > 0 ? Math.round(d.totalDurationMs / d.validDurationCount) : null,
      workPurposeDurationMs: d.workPurposeDurationMs,
      gpsVerificationRate: safeRatePercent(d.gpsVerifiedVisits, known),
      locationComplianceRate: safeRatePercent(
        d.gpsVerifiedVisits + d.approvedExceptionVisits,
        known
      ),
      pendingExceptions: d.pendingExceptions,
      workCycleComplianceRate: safeRatePercent(compliantCycles, evalCycles),
      totalCycles: d.cycleKeys.size
    };
  }).sort((a, b) => b.totalVisits - a.totalVisits) : [];
  const allCityRows = includeCityBreakdown ? Array.from(cityAggMap.values()).map((c) => {
    const known = c.completedVisits - c.unknownVerificationVisits;
    let evalCycles = 0;
    let compliantCycles = 0;
    for (const ck of c.cycleKeys) {
      const status = cycleComplianceByKey.get(ck);
      if (status !== null && status !== void 0) {
        evalCycles += 1;
        if (status === true) compliantCycles += 1;
      }
    }
    return {
      city: c.city,
      totalVisits: c.totalVisits,
      completedVisits: c.completedVisits,
      activeOfficersCount: c.activeOfficerIds.size,
      gpsVerificationRate: safeRatePercent(c.gpsVerifiedVisits, known),
      locationComplianceRate: safeRatePercent(
        c.gpsVerifiedVisits + c.approvedExceptionVisits,
        known
      ),
      pendingExceptions: c.pendingExceptions,
      workCycleComplianceRate: safeRatePercent(compliantCycles, evalCycles),
      totalCycles: c.cycleKeys.size
    };
  }).sort((a, b) => b.totalVisits - a.totalVisits || a.city.localeCompare(b.city)) : [];
  const cityPage = Math.max(1, params.cityPage ?? 1);
  const cityPageSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, params.cityPageSize ?? DEFAULT_PAGE_SIZE)
  );
  const cityStart = (cityPage - 1) * cityPageSize;
  const paginatedCities = allCityRows.slice(cityStart, cityStart + cityPageSize);
  return {
    period: {
      key: window.period,
      start,
      end,
      isAllTime: window.isAllTime,
      timezone,
      timezoneOffsetMinutes
    },
    summary: {
      totalVisits: visitsStartedInPeriod,
      visitsStartedInPeriod,
      completedVisits: completedVisitsInPeriod,
      activeVisits: activeVisitsNow,
      activeStartedInPeriod,
      activeCarriedOver,
      cancelledVisits: cancelledVisitsInPeriod,
      visitsToday,
      distinctIssues: visitedIssueIdsInPeriod.size,
      issuesWithMultipleVisits,
      resolvedIssuesInPeriod: resolvedIssuesInPeriod.length,
      resolvedIssuesWithNoRecordedVisits,
      averageVisitsPerResolvedIssue,
      activeOfficersCount: officerAggMap.size,
      totalDurationMs: totalCompletedDurationMs,
      averageDurationMs: computeAverage(completedDurations),
      medianDurationMs: computeMedian(completedDurations),
      validDurationVisitCount: completedDurations.length,
      workPurposeDurationMs,
      preliminaryDurationMs,
      inspectionDurationMs,
      resourceAssessmentDurationMs,
      reworkPurposeDurationMs,
      otherPurposeDurationMs,
      unrecordedPurposeDurationMs,
      averageInspectionDurationMs: computeAverage(inspectionVisitDurations),
      averageAssessmentDurationMs: computeAverage(assessmentVisitDurations),
      averageWorkVisitDurationMs: computeAverage(workVisitDurations),
      averageReworkVisitDurationMs: computeAverage(reworkVisitDurations),
      gpsVerifiedVisits: gpsVerifiedCompleted,
      approvedExceptionVisits: approvedExceptionCompleted,
      pendingExceptionVisits: pendingExceptionCompleted,
      rejectedExceptionVisits: rejectedExceptionCompleted,
      unknownVerificationVisits: unknownVerificationCompleted,
      knownVerificationDenominator,
      gpsVerificationRate,
      approvedExceptionRate,
      locationComplianceRate,
      completedWorkVisits: officerAggMap.size ? allOfficerRows.reduce((s, r) => s + r.completedWorkVisits, 0) : 0,
      workCompletedOutcomes: outcomeCounts.get("work_completed") ?? 0,
      partialWorkCompletedOutcomes: outcomeCounts.get("partial_work_completed") ?? 0,
      awaitingMaterialsOutcomes: outcomeCounts.get("awaiting_materials") ?? 0,
      manpowerRequiredOutcomes: outcomeCounts.get("manpower_required") ?? 0,
      unableToProceedOutcomes: outcomeCounts.get("unable_to_proceed") ?? 0,
      followUpRequiredOutcomes: outcomeCounts.get("follow_up_required") ?? 0,
      inspectionCompletedOutcomes: outcomeCounts.get("inspection_completed") ?? 0,
      assessmentCompletedOutcomes: outcomeCounts.get("assessment_completed") ?? 0
    },
    purposeDistribution: {
      basis: "final_purpose",
      totalVisitsCounted: visitsStartedInPeriod,
      visitsWithPurposeChange,
      items: purposeEntries,
      commonTransitions
    },
    outcomeDistribution: {
      totalCompletedVisitsCounted: completedVisitsInPeriod,
      cancelledVisitsExcluded: cancelledVisitsInPeriod,
      items: outcomeEntries
    },
    activityTrend,
    weeklyActivity,
    exceptionSummary,
    workCycleSummary: {
      totalDistinctCycles: cyclesTotal,
      evaluableCycles: evaluableCyclesCount,
      cyclesWithEligibleWorkVisit,
      cyclesWithCompletedWorkVisit,
      cyclesAwaitingCheckout,
      cyclesAwaitingLocationReview,
      cyclesRequiringFurtherWork,
      cyclesReadyForSubmission,
      cyclesPreliminaryOnly,
      cyclesExceptionRejected,
      cyclesUnknownLegacy,
      reworkCycles,
      complianceRate: workCycleComplianceRate
    },
    dataQuality: {
      legacyVisitsCount,
      missingPurposeCount,
      missingOutcomeCount,
      unknownVerificationCount,
      invalidDurationCount,
      missingHistoricalClassificationCount,
      ambiguousLegacyReviews
    },
    departmentBreakdown,
    cityBreakdown: paginatedCities,
    cityPagination: {
      page: cityPage,
      pageSize: cityPageSize,
      total: allCityRows.length,
      totalPages: Math.max(1, Math.ceil(allCityRows.length / cityPageSize))
    },
    officerBreakdown: paginatedOfficers,
    officerPagination: {
      page: officerPage,
      pageSize: officerPageSize,
      total: allOfficerRows.length,
      totalPages: Math.max(1, Math.ceil(allOfficerRows.length / officerPageSize))
    }
  };
}
async function fetchBoundedVisitsForOfficer(ctx, fieldOfficerId, start, end, isAllTime) {
  if (isAllTime) {
    return await ctx.db.query("fieldVisits").withIndex("by_officer_check_in_time", (q) => q.eq("fieldOfficerId", fieldOfficerId)).collect();
  }
  const [started, active, recentTailCompleted] = await Promise.all([
    ctx.db.query("fieldVisits").withIndex(
      "by_officer_check_in_time",
      (q) => q.eq("fieldOfficerId", fieldOfficerId).gte("checkInTime", start).lte("checkInTime", end)
    ).collect(),
    ctx.db.query("fieldVisits").withIndex(
      "by_officer_status",
      (q) => q.eq("fieldOfficerId", fieldOfficerId).eq("status", "active")
    ).collect(),
    // Bounded 30-day lookback (matching MAX_VALID_VISIT_DURATION_MS) for visits checked in prior to `start` and checked out within [start, end]
    ctx.db.query("fieldVisits").withIndex(
      "by_officer_check_in_time",
      (q) => q.eq("fieldOfficerId", fieldOfficerId).gte("checkInTime", Math.max(0, start - MAX_VALID_VISIT_DURATION_MS)).lt("checkInTime", start)
    ).collect()
  ]);
  return [...started, ...active, ...recentTailCompleted];
}
async function fetchBoundedVisitsSystemWide(ctx, start, end, isAllTime) {
  if (isAllTime) {
    return await ctx.db.query("fieldVisits").withIndex("by_check_in_time").collect();
  }
  const [started, active, completedInRange] = await Promise.all([
    ctx.db.query("fieldVisits").withIndex(
      "by_check_in_time",
      (q) => q.gte("checkInTime", start).lte("checkInTime", end)
    ).collect(),
    ctx.db.query("fieldVisits").withIndex("by_status_check_out_time", (q) => q.eq("status", "active")).collect(),
    ctx.db.query("fieldVisits").withIndex(
      "by_status_check_out_time",
      (q) => q.eq("status", "completed").gte("checkOutTime", start).lte("checkOutTime", end)
    ).collect()
  ]);
  return [...started, ...active, ...completedInRange];
}
async function batchLoadIssuesAndOfficers(ctx, visits, extraIssues = [], extraOfficers = []) {
  const issueMap = /* @__PURE__ */ new Map();
  for (const iss of extraIssues) {
    if (iss?._id) issueMap.set(String(iss._id), iss);
  }
  const officerMap = /* @__PURE__ */ new Map();
  for (const off of extraOfficers) {
    if (off?._id) officerMap.set(String(off._id), off);
  }
  const missingIssueIds = Array.from(
    new Set(visits.map((v2) => v2?.issueId).filter((id) => id && !issueMap.has(String(id))))
  );
  const missingOfficerIds = Array.from(
    new Set(visits.map((v2) => v2?.fieldOfficerId).filter((id) => id && !officerMap.has(String(id))))
  );
  const [fetchedIssues, fetchedOfficers] = await Promise.all([
    Promise.all(missingIssueIds.map((id) => ctx.db.get(id))),
    Promise.all(missingOfficerIds.map((id) => ctx.db.get(id)))
  ]);
  for (const iss of fetchedIssues) {
    if (iss?._id) issueMap.set(String(iss._id), iss);
  }
  for (const off of fetchedOfficers) {
    if (off?._id) officerMap.set(String(off._id), off);
  }
  return { issueMap, officerMap };
}
function resolveUnitOfficerJurisdiction(unitOfficer, allCityOfficers) {
  const assignedIds = new Set(
    (unitOfficer.assignedFieldOfficers ?? []).map((id) => String(id))
  );
  const uoDept = normalizeDepartmentKey(unitOfficer.department);
  const uoCity = normalizeCityKey(unitOfficer.city);
  return allCityOfficers.filter((fo) => {
    if (fo.accountApproved === false) return false;
    if (assignedIds.has(String(fo._id))) return true;
    if (fo.reportingUnitOfficerId && String(fo.reportingUnitOfficerId) === String(unitOfficer._id)) {
      return true;
    }
    return normalizeCityKey(fo.city) === uoCity && normalizeDepartmentKey(fo.department) === uoDept;
  });
}
async function resolveAuthenticatedCityAdmin(ctx, cityAdminUserId) {
  const identity = await ctx.auth?.getUserIdentity?.();
  if (identity && (!identity.subject || identity.subject !== String(cityAdminUserId))) {
    throw new ConvexError("Unauthorized: session identity mismatch.");
  }
  const user = await ctx.db.get(cityAdminUserId);
  if (!user || user.role !== "city_admin") {
    throw new ConvexError("Unauthorized: City Admin access is required.");
  }
  const profile = await ctx.db.query("cityAdmins").withIndex("by_user", (q) => q.eq("userId", cityAdminUserId)).unique();
  if (!profile) {
    throw new ConvexError("City Admin profile not found.");
  }
  return { user, profile, city: profile.city, state: profile.state };
}
async function resolveAuthenticatedSystemAdmin(ctx, adminUserId) {
  const identity = await ctx.auth?.getUserIdentity?.();
  if (identity && (!identity.subject || identity.subject !== String(adminUserId))) {
    throw new ConvexError("Unauthorized: session identity mismatch.");
  }
  const user = await ctx.db.get(adminUserId);
  if (!user || user.role !== "admin") {
    throw new ConvexError("Unauthorized: System Admin access is required.");
  }
  return { user };
}
async function computeResolvedIssueVisitCounts(ctx, issues, start, end, filterOfficerId) {
  const resolvedInPeriod = issues.filter((issue) => {
    const status = String(issue?.status ?? "").toLowerCase().trim();
    if (status !== "resolved" && status !== "closed") return false;
    const resTs = issue?.closedAt ?? issue?.resolvedAt;
    return typeof resTs === "number" && resTs >= start && resTs <= end;
  });
  const counts = /* @__PURE__ */ new Map();
  const batches = await Promise.all(
    resolvedInPeriod.map(
      (issue) => ctx.db.query("fieldVisits").withIndex("by_issue", (q) => q.eq("issueId", issue._id)).collect()
    )
  );
  for (let i = 0; i < resolvedInPeriod.length; i += 1) {
    const validVisits = batches[i].filter(
      (v2) => v2.status !== "cancelled" && (!filterOfficerId || String(v2.fieldOfficerId) === String(filterOfficerId))
    );
    counts.set(String(resolvedInPeriod[i]._id), validVisits.length);
  }
  return counts;
}
function escapeCsvCell(value) {
  const raw = value === null || value === void 0 ? "" : String(value);
  const needsFormulaGuard = /^[=+\-@\t\r]/.test(raw);
  const safe = needsFormulaGuard ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}
const getFieldOfficerVisitAnalytics = query({
  args: {
    userId: v.id("users"),
    period: v.optional(
      v.union(
        v.literal("today"),
        v.literal("7d"),
        v.literal("30d"),
        v.literal("90d"),
        v.literal("all")
      )
    ),
    timezoneOffsetMinutes: v.optional(v.number())
  },
  handler: async (ctx, args) => {
    const { officer } = await resolveApprovedFieldOfficer(ctx, args.userId);
    const now = Date.now();
    const window = resolveAnalyticsDateWindow({
      period: args.period ?? "30d",
      now,
      timezoneOffsetMinutes: args.timezoneOffsetMinutes
    });
    const fetchStart = Math.min(window.start, Math.max(0, now - 7 * DAY_MS));
    const rawVisits = await fetchBoundedVisitsForOfficer(
      ctx,
      officer._id,
      fetchStart,
      window.end,
      window.isAllTime
    );
    const assignedIssues = await ctx.db.query("issues").withIndex("by_assigned_field_officer", (q) => q.eq("assignedFieldOfficer", args.userId)).collect();
    const [{ issueMap, officerMap }, resolvedIssueVisitCountsByIssueId] = await Promise.all([
      batchLoadIssuesAndOfficers(ctx, rawVisits, assignedIssues, [officer]),
      computeResolvedIssueVisitCounts(ctx, assignedIssues, window.start, window.end, officer._id)
    ]);
    const aggregated = aggregateSiteVisitAnalytics({
      visits: rawVisits,
      issueMap,
      officerMap,
      scopedIssuesForResolutionCheck: assignedIssues,
      resolvedIssueVisitCountsByIssueId,
      window,
      filters: {},
      now,
      includeDepartmentBreakdown: false,
      includeCityBreakdown: false
    });
    return {
      scope: {
        role: "field_officer",
        officerId: officer._id,
        fullName: officer.fullName,
        department: normalizeDepartmentKey(officer.department),
        departmentLabel: formatDepartmentDisplayLabel(officer.department),
        city: officer.city
      },
      ...aggregated
    };
  }
});
const getUnitOfficerVisitAnalytics = query({
  args: {
    userId: v.id("users"),
    period: v.optional(
      v.union(v.literal("7d"), v.literal("30d"), v.literal("90d"), v.literal("all"))
    ),
    fieldOfficerId: v.optional(v.id("fieldOfficers")),
    visitPurpose: v.optional(v.string()),
    visitOutcome: v.optional(v.string()),
    verificationStatus: v.optional(v.string()),
    timezoneOffsetMinutes: v.optional(v.number())
  },
  handler: async (ctx, args) => {
    const { officer: unitOfficer } = await resolveApprovedUnitOfficer(ctx, args.userId);
    const now = Date.now();
    const window = resolveAnalyticsDateWindow({
      period: args.period ?? "30d",
      now,
      timezoneOffsetMinutes: args.timezoneOffsetMinutes
    });
    const [cityOfficers, cityIssues] = await Promise.all([
      ctx.db.query("fieldOfficers").withIndex("by_city", (q) => q.eq("city", unitOfficer.city)).collect(),
      ctx.db.query("issues").withIndex("by_city", (q) => q.eq("city", unitOfficer.city)).collect()
    ]);
    const authorizedOfficers = resolveUnitOfficerJurisdiction(unitOfficer, cityOfficers);
    const authorizedOfficerMap = new Map(
      authorizedOfficers.map((fo) => [String(fo._id), fo])
    );
    if (args.fieldOfficerId && !authorizedOfficerMap.has(String(args.fieldOfficerId))) {
      throw new ConvexError("Unauthorized: requested Field Officer is outside your jurisdiction.");
    }
    const uoDept = normalizeDepartmentKey(unitOfficer.department);
    const jurisdictionIssues = cityIssues.filter((issue) => {
      if (issue.assignedUnitOfficer && String(issue.assignedUnitOfficer) === String(args.userId)) {
        return true;
      }
      return normalizeDepartmentKey(issue.department ?? issue.category) === uoDept;
    });
    const targetOfficers = args.fieldOfficerId ? [authorizedOfficerMap.get(String(args.fieldOfficerId))] : authorizedOfficers;
    const visitBatches = await Promise.all(
      targetOfficers.map(
        (fo) => fetchBoundedVisitsForOfficer(ctx, fo._id, window.start, window.end, window.isAllTime)
      )
    );
    const rawVisits = visitBatches.flat();
    const [{ issueMap, officerMap }, resolvedIssueVisitCountsByIssueId] = await Promise.all([
      batchLoadIssuesAndOfficers(ctx, rawVisits, jurisdictionIssues, authorizedOfficers),
      computeResolvedIssueVisitCounts(
        ctx,
        jurisdictionIssues,
        window.start,
        window.end,
        args.fieldOfficerId
      )
    ]);
    const jurisdictionIssueIds = new Set(jurisdictionIssues.map((i) => String(i._id)));
    const scopedVisits = rawVisits.filter((visit) => {
      if (jurisdictionIssueIds.has(String(visit.issueId))) return true;
      const iss = issueMap.get(String(visit.issueId));
      return iss && normalizeCityKey(iss.city) === normalizeCityKey(unitOfficer.city) && normalizeDepartmentKey(iss.department ?? iss.category) === uoDept;
    });
    const aggregated = aggregateSiteVisitAnalytics({
      visits: scopedVisits,
      issueMap,
      officerMap,
      scopedIssuesForResolutionCheck: jurisdictionIssues,
      resolvedIssueVisitCountsByIssueId,
      window,
      filters: {
        fieldOfficerId: args.fieldOfficerId ? String(args.fieldOfficerId) : void 0,
        visitPurpose: args.visitPurpose,
        visitOutcome: args.visitOutcome,
        verificationStatus: args.verificationStatus
      },
      now,
      includeDepartmentBreakdown: false,
      includeCityBreakdown: false,
      officerPage: 1,
      officerPageSize: 50
    });
    return {
      scope: {
        role: "unit_officer",
        unitOfficerId: unitOfficer._id,
        fullName: unitOfficer.fullName,
        department: uoDept,
        departmentLabel: formatDepartmentDisplayLabel(unitOfficer.department),
        city: unitOfficer.city,
        authorizedOfficerCount: authorizedOfficers.length
      },
      availableFilters: {
        officers: authorizedOfficers.map((fo) => ({
          fieldOfficerId: fo._id,
          fullName: fo.fullName
        }))
      },
      ...aggregated
    };
  }
});
const getCitySiteVisitAnalytics = query({
  args: {
    cityAdminUserId: v.id("users"),
    period: v.optional(
      v.union(
        v.literal("7d"),
        v.literal("30d"),
        v.literal("90d"),
        v.literal("all"),
        v.literal("custom")
      )
    ),
    customStartMs: v.optional(v.number()),
    customEndMs: v.optional(v.number()),
    department: v.optional(v.string()),
    category: v.optional(v.string()),
    fieldOfficerId: v.optional(v.id("fieldOfficers")),
    visitPurpose: v.optional(v.string()),
    visitOutcome: v.optional(v.string()),
    verificationStatus: v.optional(v.string()),
    workCycle: v.optional(v.number()),
    officerPage: v.optional(v.number()),
    officerPageSize: v.optional(v.number()),
    timezoneOffsetMinutes: v.optional(v.number())
  },
  handler: async (ctx, args) => {
    const { city, state } = await resolveAuthenticatedCityAdmin(ctx, args.cityAdminUserId);
    const now = Date.now();
    const window = resolveAnalyticsDateWindow({
      period: args.period ?? "30d",
      customStartMs: args.customStartMs,
      customEndMs: args.customEndMs,
      now,
      timezoneOffsetMinutes: args.timezoneOffsetMinutes
    });
    const [cityOfficers, cityIssues] = await Promise.all([
      ctx.db.query("fieldOfficers").withIndex("by_city", (q) => q.eq("city", city)).collect(),
      ctx.db.query("issues").withIndex("by_city", (q) => q.eq("city", city)).collect()
    ]);
    const cityOfficerMap = new Map(
      cityOfficers.map((fo) => [String(fo._id), fo])
    );
    if (args.fieldOfficerId && !cityOfficerMap.has(String(args.fieldOfficerId))) {
      throw new ConvexError("Unauthorized: officer is outside your city jurisdiction.");
    }
    const targetOfficers = args.fieldOfficerId ? [cityOfficerMap.get(String(args.fieldOfficerId))] : cityOfficers;
    const visitBatches = await Promise.all(
      targetOfficers.map(
        (fo) => fetchBoundedVisitsForOfficer(ctx, fo._id, window.start, window.end, window.isAllTime)
      )
    );
    const rawVisits = visitBatches.flat();
    const { issueMap, officerMap } = await batchLoadIssuesAndOfficers(
      ctx,
      rawVisits,
      cityIssues,
      cityOfficers
    );
    const cityKey = normalizeCityKey(city);
    const cityScopedVisits = rawVisits.filter((visit) => {
      const iss = issueMap.get(String(visit.issueId));
      const fo = officerMap.get(String(visit.fieldOfficerId));
      return normalizeCityKey(iss?.city ?? fo?.city) === cityKey;
    });
    const filteredIssuesForRes = cityIssues.filter((iss) => {
      if (args.department && args.department !== "all") {
        if (normalizeDepartmentKey(iss.department ?? iss.category) !== normalizeDepartmentKey(args.department)) {
          return false;
        }
      }
      if (args.category && args.category !== "all") {
        if (normalizeSlug(iss.category) !== normalizeSlug(args.category)) return false;
      }
      if (args.fieldOfficerId) {
        const fo = cityOfficerMap.get(String(args.fieldOfficerId));
        if (!fo || String(iss.assignedFieldOfficer) !== String(fo.userId)) return false;
      }
      return true;
    });
    const resolvedIssueVisitCountsByIssueId = await computeResolvedIssueVisitCounts(
      ctx,
      filteredIssuesForRes,
      window.start,
      window.end,
      args.fieldOfficerId
    );
    const aggregated = aggregateSiteVisitAnalytics({
      visits: cityScopedVisits,
      issueMap,
      officerMap,
      scopedIssuesForResolutionCheck: filteredIssuesForRes,
      resolvedIssueVisitCountsByIssueId,
      window,
      filters: {
        city,
        department: args.department,
        category: args.category,
        fieldOfficerId: args.fieldOfficerId ? String(args.fieldOfficerId) : void 0,
        visitPurpose: args.visitPurpose,
        visitOutcome: args.visitOutcome,
        verificationStatus: args.verificationStatus,
        workCycle: args.workCycle
      },
      now,
      includeDepartmentBreakdown: true,
      includeCityBreakdown: false,
      officerPage: args.officerPage,
      officerPageSize: args.officerPageSize
    });
    const deptSet = /* @__PURE__ */ new Map();
    const categorySet = /* @__PURE__ */ new Set();
    for (const iss of cityIssues) {
      const dk = normalizeDepartmentKey(iss.department ?? iss.category);
      if (!deptSet.has(dk)) {
        deptSet.set(dk, formatDepartmentDisplayLabel(iss.department ?? iss.category));
      }
      if (iss.category) categorySet.add(String(iss.category).trim());
    }
    for (const fo of cityOfficers) {
      const dk = normalizeDepartmentKey(fo.department);
      if (!deptSet.has(dk)) {
        deptSet.set(dk, formatDepartmentDisplayLabel(fo.department));
      }
    }
    return {
      scope: {
        role: "city_admin",
        city,
        state
      },
      availableFilters: {
        departments: Array.from(deptSet.entries()).map(([key, label]) => ({ key, label })).sort((a, b) => a.label.localeCompare(b.label)),
        categories: Array.from(categorySet).sort(),
        officers: cityOfficers.filter((fo) => fo.accountApproved !== false).map((fo) => ({
          fieldOfficerId: fo._id,
          fullName: fo.fullName,
          department: normalizeDepartmentKey(fo.department)
        })).sort((a, b) => a.fullName.localeCompare(b.fullName))
      },
      ...aggregated
    };
  }
});
const getSystemSiteVisitAnalytics = query({
  args: {
    adminUserId: v.id("users"),
    period: v.optional(
      v.union(
        v.literal("7d"),
        v.literal("30d"),
        v.literal("90d"),
        v.literal("all"),
        v.literal("custom")
      )
    ),
    customStartMs: v.optional(v.number()),
    customEndMs: v.optional(v.number()),
    city: v.optional(v.string()),
    department: v.optional(v.string()),
    category: v.optional(v.string()),
    visitPurpose: v.optional(v.string()),
    visitOutcome: v.optional(v.string()),
    verificationStatus: v.optional(v.string()),
    workCycle: v.optional(v.number()),
    cityPage: v.optional(v.number()),
    cityPageSize: v.optional(v.number()),
    officerPage: v.optional(v.number()),
    officerPageSize: v.optional(v.number()),
    timezoneOffsetMinutes: v.optional(v.number())
  },
  handler: async (ctx, args) => {
    await resolveAuthenticatedSystemAdmin(ctx, args.adminUserId);
    const now = Date.now();
    const window = resolveAnalyticsDateWindow({
      period: args.period ?? "30d",
      customStartMs: args.customStartMs,
      customEndMs: args.customEndMs,
      now,
      timezoneOffsetMinutes: args.timezoneOffsetMinutes
    });
    const rawVisits = await fetchBoundedVisitsSystemWide(
      ctx,
      window.start,
      window.end,
      window.isAllTime
    );
    const [allOfficers, scopedIssues] = await Promise.all([
      ctx.db.query("fieldOfficers").collect(),
      args.city && args.city !== "all" ? ctx.db.query("issues").withIndex("by_city", (q) => q.eq("city", args.city)).collect() : ctx.db.query("issues").collect()
    ]);
    const { issueMap, officerMap } = await batchLoadIssuesAndOfficers(
      ctx,
      rawVisits,
      scopedIssues,
      allOfficers
    );
    const filteredIssuesForRes = scopedIssues.filter((iss) => {
      if (args.city && args.city !== "all") {
        if (normalizeCityKey(iss.city) !== normalizeCityKey(args.city)) return false;
      }
      if (args.department && args.department !== "all") {
        if (normalizeDepartmentKey(iss.department ?? iss.category) !== normalizeDepartmentKey(args.department)) {
          return false;
        }
      }
      if (args.category && args.category !== "all") {
        if (normalizeSlug(iss.category) !== normalizeSlug(args.category)) return false;
      }
      return true;
    });
    const resolvedIssueVisitCountsByIssueId = await computeResolvedIssueVisitCounts(
      ctx,
      filteredIssuesForRes,
      window.start,
      window.end
    );
    const aggregated = aggregateSiteVisitAnalytics({
      visits: rawVisits,
      issueMap,
      officerMap,
      scopedIssuesForResolutionCheck: filteredIssuesForRes,
      resolvedIssueVisitCountsByIssueId,
      window,
      filters: {
        city: args.city,
        department: args.department,
        category: args.category,
        visitPurpose: args.visitPurpose,
        visitOutcome: args.visitOutcome,
        verificationStatus: args.verificationStatus,
        workCycle: args.workCycle
      },
      now,
      includeDepartmentBreakdown: true,
      includeCityBreakdown: true,
      cityPage: args.cityPage,
      cityPageSize: args.cityPageSize,
      officerPage: args.officerPage,
      officerPageSize: args.officerPageSize
    });
    const citySet = /* @__PURE__ */ new Set();
    const deptSet = /* @__PURE__ */ new Map();
    const categorySet = /* @__PURE__ */ new Set();
    for (const iss of scopedIssues) {
      if (iss.city) citySet.add(String(iss.city).trim());
      const dk = normalizeDepartmentKey(iss.department ?? iss.category);
      if (!deptSet.has(dk)) {
        deptSet.set(dk, formatDepartmentDisplayLabel(iss.department ?? iss.category));
      }
      if (iss.category) categorySet.add(String(iss.category).trim());
    }
    for (const fo of allOfficers) {
      if (fo.city) citySet.add(String(fo.city).trim());
      const dk = normalizeDepartmentKey(fo.department);
      if (!deptSet.has(dk)) {
        deptSet.set(dk, formatDepartmentDisplayLabel(fo.department));
      }
    }
    return {
      scope: {
        role: "admin"
      },
      availableFilters: {
        cities: Array.from(citySet).sort(),
        departments: Array.from(deptSet.entries()).map(([key, label]) => ({ key, label })).sort((a, b) => a.label.localeCompare(b.label)),
        categories: Array.from(categorySet).sort()
      },
      ...aggregated
    };
  }
});
const getSiteVisitAnalyticsExportData = query({
  args: {
    requesterUserId: v.id("users"),
    exportType: v.union(
      v.literal("department_summary"),
      v.literal("city_summary"),
      v.literal("officer_summary"),
      v.literal("purpose_distribution"),
      v.literal("exception_summary"),
      v.literal("work_cycle_summary")
    ),
    period: v.optional(
      v.union(
        v.literal("7d"),
        v.literal("30d"),
        v.literal("90d"),
        v.literal("all"),
        v.literal("custom")
      )
    ),
    customStartMs: v.optional(v.number()),
    customEndMs: v.optional(v.number()),
    city: v.optional(v.string()),
    department: v.optional(v.string()),
    category: v.optional(v.string()),
    fieldOfficerId: v.optional(v.id("fieldOfficers")),
    visitPurpose: v.optional(v.string()),
    visitOutcome: v.optional(v.string()),
    verificationStatus: v.optional(v.string()),
    workCycle: v.optional(v.number()),
    timezoneOffsetMinutes: v.optional(v.number())
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth?.getUserIdentity?.();
    if (identity && (!identity.subject || identity.subject !== String(args.requesterUserId))) {
      throw new ConvexError("Unauthorized: session identity mismatch.");
    }
    const user = await ctx.db.get(args.requesterUserId);
    if (!user || user.role !== "city_admin" && user.role !== "admin") {
      throw new ConvexError(
        "Unauthorized: City Admin or System Admin access is required for exports."
      );
    }
    const now = Date.now();
    const window = resolveAnalyticsDateWindow({
      period: args.period ?? "30d",
      customStartMs: args.customStartMs,
      customEndMs: args.customEndMs,
      now,
      timezoneOffsetMinutes: args.timezoneOffsetMinutes
    });
    let scopedCity = args.city;
    let officers = [];
    let issues = [];
    if (user.role === "city_admin") {
      const { city } = await resolveAuthenticatedCityAdmin(ctx, args.requesterUserId);
      scopedCity = city;
      const [cityOfficers, cityIssues] = await Promise.all([
        ctx.db.query("fieldOfficers").withIndex("by_city", (q) => q.eq("city", city)).collect(),
        ctx.db.query("issues").withIndex("by_city", (q) => q.eq("city", city)).collect()
      ]);
      officers = cityOfficers;
      issues = cityIssues;
      if (args.fieldOfficerId && !officers.some((o) => String(o._id) === String(args.fieldOfficerId))) {
        throw new ConvexError("Unauthorized: officer is outside your city jurisdiction.");
      }
      if (args.exportType === "city_summary") {
        throw new ConvexError(
          "Unauthorized: cross-city summary export requires System Admin role."
        );
      }
    } else {
      const [allOfficers, scopedIssues] = await Promise.all([
        ctx.db.query("fieldOfficers").collect(),
        scopedCity && scopedCity !== "all" ? ctx.db.query("issues").withIndex("by_city", (q) => q.eq("city", scopedCity)).collect() : ctx.db.query("issues").collect()
      ]);
      officers = allOfficers;
      issues = scopedIssues;
    }
    const rawVisits = user.role === "city_admin" ? (await Promise.all(
      officers.map(
        (fo) => fetchBoundedVisitsForOfficer(
          ctx,
          fo._id,
          window.start,
          window.end,
          window.isAllTime
        )
      )
    )).flat() : await fetchBoundedVisitsSystemWide(ctx, window.start, window.end, window.isAllTime);
    const { issueMap, officerMap } = await batchLoadIssuesAndOfficers(
      ctx,
      rawVisits,
      issues,
      officers
    );
    const filteredIssuesForExport = issues.filter((iss) => {
      if (scopedCity && scopedCity !== "all") {
        if (normalizeCityKey(iss.city) !== normalizeCityKey(scopedCity)) return false;
      }
      if (args.department && args.department !== "all") {
        if (normalizeDepartmentKey(iss.department ?? iss.category) !== normalizeDepartmentKey(args.department)) {
          return false;
        }
      }
      if (args.category && args.category !== "all") {
        if (normalizeSlug(iss.category) !== normalizeSlug(args.category)) return false;
      }
      if (args.fieldOfficerId) {
        const fo = officerMap.get(String(args.fieldOfficerId));
        if (!fo || String(iss.assignedFieldOfficer) !== String(fo.userId)) return false;
      }
      return true;
    });
    const resolvedIssueVisitCountsByIssueId = await computeResolvedIssueVisitCounts(
      ctx,
      filteredIssuesForExport,
      window.start,
      window.end,
      args.fieldOfficerId
    );
    const analytics = aggregateSiteVisitAnalytics({
      visits: rawVisits,
      issueMap,
      officerMap,
      scopedIssuesForResolutionCheck: filteredIssuesForExport,
      resolvedIssueVisitCountsByIssueId,
      window,
      filters: {
        city: scopedCity,
        department: args.department,
        category: args.category,
        fieldOfficerId: args.fieldOfficerId ? String(args.fieldOfficerId) : void 0,
        visitPurpose: args.visitPurpose,
        visitOutcome: args.visitOutcome,
        verificationStatus: args.verificationStatus,
        workCycle: args.workCycle
      },
      now,
      includeDepartmentBreakdown: true,
      includeCityBreakdown: user.role === "admin",
      cityPage: 1,
      cityPageSize: MAX_PAGE_SIZE,
      officerPage: 1,
      officerPageSize: MAX_PAGE_SIZE
    });
    const fmtMin = (ms) => ms === null ? "N/A" : String(Math.round(ms / 6e4));
    const fmtRate = (rate) => rate === null ? "N/A" : `${rate}%`;
    let headers = [];
    let rows = [];
    if (args.exportType === "department_summary") {
      headers = [
        "Department",
        "Total Visits",
        "Completed Visits",
        "Work Completed Outcomes",
        "Average Visit Duration (min)",
        "Work-Purpose Duration (min)",
        "GPS Verification Rate",
        "Location Compliance Rate",
        "Pending Exceptions",
        "Work Cycle Compliance"
      ];
      rows = analytics.departmentBreakdown.map((d) => [
        d.label,
        String(d.totalVisits),
        String(d.completedVisits),
        String(d.workCompletedOutcomes),
        fmtMin(d.averageDurationMs),
        fmtMin(d.workPurposeDurationMs),
        fmtRate(d.gpsVerificationRate),
        fmtRate(d.locationComplianceRate),
        String(d.pendingExceptions),
        fmtRate(d.workCycleComplianceRate)
      ]);
    } else if (args.exportType === "city_summary") {
      headers = [
        "City",
        "Total Visits",
        "Completed Visits",
        "Active Officers",
        "GPS Verification Rate",
        "Location Compliance Rate",
        "Pending Exceptions",
        "Work Cycle Compliance"
      ];
      rows = analytics.cityBreakdown.map((c) => [
        c.city,
        String(c.totalVisits),
        String(c.completedVisits),
        String(c.activeOfficersCount),
        fmtRate(c.gpsVerificationRate),
        fmtRate(c.locationComplianceRate),
        String(c.pendingExceptions),
        fmtRate(c.workCycleComplianceRate)
      ]);
    } else if (args.exportType === "officer_summary") {
      headers = [
        "Officer Name",
        "Department",
        "City",
        "Total Visits",
        "Completed Visits",
        "Completed Work Visits",
        "Total Duration (min)",
        "Work-Purpose Duration (min)",
        "GPS Verified Visits",
        "Approved Exception Visits",
        "Pending Exceptions"
      ];
      rows = analytics.officerBreakdown.map((o) => [
        o.fullName,
        o.departmentLabel,
        o.city,
        String(o.totalVisits),
        String(o.completedVisits),
        String(o.completedWorkVisits),
        fmtMin(o.totalDurationMs),
        fmtMin(o.workPurposeDurationMs),
        String(o.gpsVerifiedVisits),
        String(o.approvedExceptionVisits),
        String(o.pendingExceptionsCount)
      ]);
    } else if (args.exportType === "purpose_distribution") {
      headers = ["Visit Purpose", "Initial Count", "Final Count", "Percentage", "Duration (min)"];
      rows = analytics.purposeDistribution.items.map((p) => [
        p.label,
        String(p.initialCount),
        String(p.finalCount),
        fmtRate(p.percentage),
        fmtMin(p.durationMs)
      ]);
    } else if (args.exportType === "exception_summary") {
      headers = ["Metric", "Value"];
      const es = analytics.exceptionSummary;
      rows = [
        ["Total Exception Visits", String(es.totalExceptionVisits)],
        ["Exception Request Rate", fmtRate(es.exceptionRequestRate)],
        ["Arrival Exception Requests", String(es.arrivalExceptionRequests)],
        ["Departure Exception Requests", String(es.departureExceptionRequests)],
        ["Approved Arrival Exceptions", String(es.approvedArrivalExceptions)],
        ["Approved Departure Exceptions", String(es.approvedDepartureExceptions)],
        ["Pending Arrival Reviews", String(es.pendingArrivalReviews)],
        ["Pending Departure Reviews", String(es.pendingDepartureReviews)],
        ["Rejected Arrival Reviews", String(es.rejectedArrivalReviews)],
        ["Rejected Departure Reviews", String(es.rejectedDepartureReviews)],
        ["Ambiguous Legacy Reviews", String(es.ambiguousLegacyReviews)],
        ["Average Review Response (min)", fmtMin(es.averageReviewResponseMs)],
        ["Median Review Response (min)", fmtMin(es.medianReviewResponseMs)]
      ];
    } else {
      headers = ["Work Cycle Metric", "Count / Rate"];
      const wc = analytics.workCycleSummary;
      rows = [
        ["Total Distinct Cycles", String(wc.totalDistinctCycles)],
        ["Evaluable Cycles", String(wc.evaluableCycles)],
        ["With Eligible Work Visit", String(wc.cyclesWithEligibleWorkVisit)],
        ["Completed Work Visits", String(wc.cyclesWithCompletedWorkVisit)],
        ["Ready for Submission / Compliant", String(wc.cyclesReadyForSubmission)],
        ["Awaiting Check-Out", String(wc.cyclesAwaitingCheckout)],
        ["Awaiting Location Review", String(wc.cyclesAwaitingLocationReview)],
        ["Further Work Required", String(wc.cyclesRequiringFurtherWork)],
        ["Preliminary Only", String(wc.cyclesPreliminaryOnly)],
        ["Exception Rejected", String(wc.cyclesExceptionRejected)],
        ["Unknown Legacy Cycles", String(wc.cyclesUnknownLegacy)],
        ["Rework Cycles", String(wc.reworkCycles)],
        ["Work Cycle Compliance Rate", fmtRate(wc.complianceRate)]
      ];
    }
    const csvContent = [
      headers.map(escapeCsvCell).join(","),
      ...rows.map((row) => row.map(escapeCsvCell).join(","))
    ].join("\n");
    return {
      filename: `CityCare_SiteVisit_${args.exportType}_${new Date(now).toISOString().slice(0, 10)}.csv`,
      rowCount: rows.length,
      csvContent
    };
  }
});
function aggregateChecklistAnalytics(params) {
  const nonSuperseded = params.checklists.filter((c) => c.status !== "superseded");
  const totalChecklists = nonSuperseded.length;
  let draftCount = 0;
  let approvedCount = 0;
  let inProgressCount = 0;
  let submittedCount = 0;
  let verifiedCount = 0;
  let reworkChecklistCount = 0;
  let aiAssistedCount = 0;
  let templateOnlyCount = 0;
  let manualCount = 0;
  let aiFallbackCount = 0;
  let totalTasks = 0;
  let mandatoryTasks = 0;
  let completedMandatoryTasks = 0;
  let blockedTasksCount = 0;
  let naRequestedCount = 0;
  let naApprovedCount = 0;
  let postApprovalAmendmentCount = 0;
  let itemsRequiringPhotoEvidence = 0;
  let photoEvidenceSatisfiedCount = 0;
  let missingMandatoryPhotoItems = 0;
  let totalItemPhotoAttachments = 0;
  let evidenceRelatedReworkCount = 0;
  const blockedReasonMap = /* @__PURE__ */ new Map();
  const categoryStats = /* @__PURE__ */ new Map();
  for (const c of nonSuperseded) {
    if (c.status === "draft") draftCount += 1;
    else if (c.status === "approved") approvedCount += 1;
    else if (c.status === "in_progress") inProgressCount += 1;
    else if (c.status === "submitted") submittedCount += 1;
    else if (c.status === "verified") verifiedCount += 1;
    else if (c.status === "rework_required") reworkChecklistCount += 1;
    if (c.generationSource === "ai_plus_template") aiAssistedCount += 1;
    else if (c.generationSource === "unit_officer_manual") manualCount += 1;
    else templateOnlyCount += 1;
    if (c.aiFallbackUsed) aiFallbackCount += 1;
    if (Array.isArray(c.amendmentHistory)) {
      postApprovalAmendmentCount += c.amendmentHistory.length;
    }
    const issue = params.issueMap.get(String(c.issueId));
    const catKey = String(c.category ?? issue?.category ?? "other");
    const catEntry = categoryStats.get(catKey) ?? {
      category: catKey,
      checklistCount: 0,
      mandatory: 0,
      completedMandatory: 0,
      blocked: 0
    };
    catEntry.checklistCount += 1;
    if (c.status === "rework_required") {
      const rReasons = Array.isArray(issue?.reworkReasons) ? issue.reworkReasons : [];
      if (rReasons.some((r) => {
        const low = String(r).toLowerCase();
        return low.includes("photo") || low.includes("evidence") || low.includes("location");
      })) {
        evidenceRelatedReworkCount += 1;
      }
    }
    for (const item of c.items ?? []) {
      totalTasks += 1;
      const isNaApproved = item.status === "not_applicable" && item.notApplicableReviewStatus === "approved";
      const isCompleted = item.status === "completed" || isNaApproved;
      const requiresPhoto = item.evidenceRequirement === "before_photo" || item.evidenceRequirement === "after_photo" || item.evidenceRequirement === "both";
      const attachedCount = Array.isArray(item.attachments) ? item.attachments.length : (/* @__PURE__ */ new Set([
        ...item.linkedEvidenceStorageIds ?? [],
        ...item.linkedBeforeStorageIds ?? [],
        ...item.linkedAfterStorageIds ?? []
      ])).size;
      totalItemPhotoAttachments += attachedCount;
      if (requiresPhoto) {
        itemsRequiringPhotoEvidence += 1;
        const minReq = Math.max(1, Number(item.minPhotos ?? 1));
        if (attachedCount >= minReq || isNaApproved) {
          photoEvidenceSatisfiedCount += 1;
        } else if (item.required) {
          missingMandatoryPhotoItems += 1;
        }
      }
      if (item.required) {
        mandatoryTasks += 1;
        catEntry.mandatory += 1;
        if (isCompleted) {
          completedMandatoryTasks += 1;
          catEntry.completedMandatory += 1;
        }
      }
      if (item.status === "blocked") {
        blockedTasksCount += 1;
        catEntry.blocked += 1;
        const code = String(item.blockedReasonCode || "other");
        blockedReasonMap.set(code, (blockedReasonMap.get(code) ?? 0) + 1);
      }
      if (item.status === "not_applicable") {
        naRequestedCount += 1;
        if (isNaApproved) naApprovedCount += 1;
      }
    }
    categoryStats.set(catKey, catEntry);
  }
  const activeEvidenceRows = (params.checklistEvidenceRows ?? []).filter(
    (e) => e.status === "active"
  );
  const newUploadsCount = activeEvidenceRows.filter((e) => !e.isReusedReference).length;
  const reusedEvidenceCount = activeEvidenceRows.filter((e) => Boolean(e.isReusedReference)).length;
  const cameraUploadsCount = activeEvidenceRows.filter((e) => e.evidenceSource === "camera").length;
  const galleryUploadsCount = activeEvidenceRows.filter((e) => e.evidenceSource === "gallery").length;
  const evidenceComplianceRate = itemsRequiringPhotoEvidence > 0 ? Math.round(photoEvidenceSatisfiedCount / itemsRequiringPhotoEvidence * 100) : null;
  const avgPhotosPerChecklist = totalChecklists > 0 ? Math.round(Math.max(totalItemPhotoAttachments, activeEvidenceRows.length) / totalChecklists * 10) / 10 : 0;
  const aiAdoptionRate = totalChecklists > 0 ? Math.round(aiAssistedCount / totalChecklists * 100) : null;
  const mandatoryCompletionRate = mandatoryTasks > 0 ? Math.round(completedMandatoryTasks / mandatoryTasks * 100) : null;
  return {
    summary: {
      totalChecklists,
      draftCount,
      approvedCount,
      inProgressCount,
      submittedCount,
      verifiedCount,
      reworkChecklistCount,
      aiAssistedCount,
      templateOnlyCount,
      manualCount,
      aiFallbackCount,
      aiAdoptionRate,
      totalTasks,
      mandatoryTasks,
      completedMandatoryTasks,
      mandatoryCompletionRate,
      blockedTasksCount,
      naRequestedCount,
      naApprovedCount,
      postApprovalAmendmentCount,
      itemsRequiringPhotoEvidence,
      photoEvidenceSatisfiedCount,
      evidenceComplianceRate,
      missingMandatoryPhotoItems,
      avgPhotosPerChecklist,
      newUploadsCount,
      reusedEvidenceCount,
      cameraUploadsCount,
      galleryUploadsCount,
      evidenceRelatedReworkCount
    },
    topBlockedReasons: Array.from(blockedReasonMap.entries()).map(([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count).slice(0, 6),
    categoryBreakdown: Array.from(categoryStats.values()).map((entry) => ({
      category: entry.category,
      checklistCount: entry.checklistCount,
      mandatoryCompletionRate: entry.mandatory > 0 ? Math.round(entry.completedMandatory / entry.mandatory * 100) : null,
      blockedCount: entry.blocked
    })).sort((a, b) => b.checklistCount - a.checklistCount)
  };
}
const getChecklistAnalytics = query({
  args: {
    userId: v.id("users"),
    city: v.optional(v.string()),
    category: v.optional(v.string()),
    period: v.optional(
      v.union(v.literal("today"), v.literal("7d"), v.literal("30d"), v.literal("90d"), v.literal("all"))
    )
  },
  handler: async (ctx, args) => {
    const user = await resolveAuthenticatedUser(ctx, args.userId);
    const now = Date.now();
    const window = resolveAnalyticsDateWindow({
      period: args.period ?? "30d",
      now
    });
    let scopedIssues = [];
    if (user.role === "field_officer") {
      await resolveApprovedFieldOfficer(ctx, args.userId);
      scopedIssues = await ctx.db.query("issues").withIndex("by_assigned_field_officer", (q) => q.eq("assignedFieldOfficer", user._id)).collect();
    } else if (user.role === "unit_officer") {
      const { officer } = await resolveApprovedUnitOfficer(ctx, args.userId);
      const cityIssues = await ctx.db.query("issues").withIndex("by_city", (q) => q.eq("city", officer.city)).collect();
      const deptKey = normalizeDepartmentKey(officer.department);
      scopedIssues = cityIssues.filter(
        (iss) => String(iss.assignedUnitOfficer) === String(officer.userId) || normalizeDepartmentKey(iss.department ?? iss.category) === deptKey
      );
    } else if (user.role === "city_admin") {
      const { city } = await resolveAuthenticatedCityAdmin(ctx, args.userId);
      scopedIssues = await ctx.db.query("issues").withIndex("by_city", (q) => q.eq("city", city)).collect();
    } else if (user.role === "admin") {
      scopedIssues = args.city && args.city !== "all" ? await ctx.db.query("issues").withIndex("by_city", (q) => q.eq("city", args.city)).collect() : await ctx.db.query("issues").collect();
    } else {
      throw new ConvexError("Unauthorized to view Work Checklist analytics.");
    }
    if (args.category && args.category !== "all") {
      scopedIssues = scopedIssues.filter(
        (iss) => normalizeSlug(iss.category) === normalizeSlug(args.category)
      );
    }
    const issueMap = new Map(scopedIssues.map((i) => [String(i._id), i]));
    let checklists = [];
    if (scopedIssues.length <= 200) {
      const perIssue = await Promise.all(
        scopedIssues.map(
          (iss) => ctx.db.query("issueChecklists").withIndex("by_issue", (q) => q.eq("issueId", iss._id)).collect()
        )
      );
      checklists = perIssue.flat();
    } else {
      const allChecklists = await ctx.db.query("issueChecklists").collect();
      checklists = allChecklists.filter((c) => issueMap.has(String(c.issueId)));
    }
    const filteredByWindow = window.isAllTime ? checklists : checklists.filter(
      (c) => (c.createdAt ?? 0) >= window.start && (c.createdAt ?? 0) <= window.end
    );
    const checklistIdSet = new Set(filteredByWindow.map((c) => String(c._id)));
    let checklistEvidenceRows = [];
    if (scopedIssues.length <= 200) {
      const perIssueEv = await Promise.all(
        scopedIssues.map(
          (iss) => ctx.db.query("checklistEvidence").withIndex("by_issue", (q) => q.eq("issueId", iss._id)).collect()
        )
      );
      checklistEvidenceRows = perIssueEv.flat().filter((e) => checklistIdSet.has(String(e.checklistId)));
    } else {
      const allEv = await ctx.db.query("checklistEvidence").collect();
      checklistEvidenceRows = allEv.filter((e) => checklistIdSet.has(String(e.checklistId)));
    }
    return aggregateChecklistAnalytics({
      checklists: filteredByWindow,
      issueMap,
      checklistEvidenceRows
    });
  }
});
export {
  aggregateChecklistAnalytics,
  aggregateSiteVisitAnalytics,
  attributeVisitPurposeDurations,
  formatDepartmentDisplayLabel,
  getChecklistAnalytics,
  getCitySiteVisitAnalytics,
  getFieldOfficerVisitAnalytics,
  getSiteVisitAnalyticsExportData,
  getSystemSiteVisitAnalytics,
  getUnitOfficerVisitAnalytics,
  normalizeDepartmentKey,
  resolveAnalyticsDateWindow,
  resolveAuthenticatedCityAdmin,
  resolveAuthenticatedSystemAdmin
};
