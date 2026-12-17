const TASK_PLANNER_ALGORITHM_VERSION = "v2.4.0";
const PLANNING_MODES = {
  balanced: {
    mode: "balanced",
    label: "Balanced",
    shortLabel: "Balanced",
    description: "Balances SLA urgency, severity, and travel efficiency across stops.",
    weights: {
      slaUrgency: 0.35,
      issueSeverity: 0.25,
      geographicalProximity: 0.15,
      existingPriority: 0.1,
      reworkUrgency: 0.1,
      issueAge: 0.05
    },
    routeDistanceBias: 0.52
  },
  priority_first: {
    mode: "priority_first",
    label: "Priority First",
    shortLabel: "Priority First",
    description: "Strict urgency-first order for critical issues and imminent SLA deadlines.",
    weights: {
      slaUrgency: 0.42,
      issueSeverity: 0.28,
      geographicalProximity: 0.05,
      existingPriority: 0.1,
      reworkUrgency: 0.1,
      issueAge: 0.05
    },
    routeDistanceBias: 0.18
  },
  distance_efficient: {
    mode: "distance_efficient",
    label: "Distance Efficient",
    shortLabel: "Distance Efficient",
    description: "Minimizes travel distance between stops while still protecting critical & overdue tasks.",
    weights: {
      slaUrgency: 0.24,
      issueSeverity: 0.16,
      geographicalProximity: 0.4,
      existingPriority: 0.08,
      reworkUrgency: 0.08,
      issueAge: 0.04
    },
    routeDistanceBias: 0.8
  }
};
const PLANNING_CAPACITY_CONFIG = {
  DEFAULT_TIMEZONE: "Asia/Kolkata",
  DEFAULT_TIMEZONE_OFFSET_MINUTES: 330,
  DEFAULT_WORKDAY_TOTAL_MINUTES: 480,
  // 8 hours shift
  DEFAULT_BREAK_MINUTES: 30,
  DEFAULT_NET_CAPACITY_MINUTES: 450,
  // 7.5 hours net field work + transit
  MIN_CAPACITY_MINUTES: 120,
  MAX_CAPACITY_MINUTES: 720,
  /**
   * Approximate straight-line urban fallback speed used ONLY when Google Routes API
   * driving estimates are unavailable.
   */
  APPROX_URBAN_SPEED_KMH: 22,
  /**
   * Tortuosity multiplier applied only for travel-time fallback approximation (not shown as road distance).
   */
  APPROX_ROAD_TIME_FACTOR: 1.28,
  MIN_LEG_TRAVEL_MINUTES: 3,
  PROXIMITY_DECAY_METERS: 12e3
  // 12 km reference horizon for normalized proximity score
};
const GOOGLE_ROUTING_CONFIG = {
  MAX_ROUTE_CANDIDATES: 10,
  REQUEST_TIMEOUT_MS: 8e3,
  CACHE_TTL_MS: 15 * 60 * 1e3,
  RECALC_MIN_DISTANCE_DELTA_METERS: 400
};
const ACTIONABLE_PLANNING_STATUSES = [
  "assigned",
  "in_progress",
  "rework_required",
  "rework_requested",
  "reopened",
  "escalated"
];
const BLOCKING_VISIT_OUTCOMES = [
  "awaiting_materials",
  "manpower_required",
  "unable_to_proceed"
];
const TERMINAL_ISSUE_STATUSES = [
  "resolved",
  "closed",
  "rejected",
  "withdrawn"
];
const AWAITING_VERIFICATION_STATUSES = [
  "pending_uo_verification",
  "submitted_for_review"
];
const CATEGORY_DURATION_DEFAULTS = {
  road: { inspectionMinutes: 15, repairMinutes: 55, label: "Road & Infrastructure" },
  electricity: { inspectionMinutes: 15, repairMinutes: 40, label: "Electricity & Lighting" },
  water: { inspectionMinutes: 20, repairMinutes: 60, label: "Water Supply" },
  drainage: { inspectionMinutes: 20, repairMinutes: 55, label: "Drainage & Sewerage" },
  sanitation: { inspectionMinutes: 12, repairMinutes: 35, label: "Sanitation & Hygiene" },
  solid_waste: { inspectionMinutes: 10, repairMinutes: 30, label: "Solid Waste Management" },
  public_health: { inspectionMinutes: 15, repairMinutes: 35, label: "Public Health" },
  other: { inspectionMinutes: 15, repairMinutes: 45, label: "General Civic Issue" }
};
const PRIORITY_DURATION_MULTIPLIERS = {
  critical: 1.35,
  urgent: 1.35,
  emergency: 1.35,
  high: 1.18,
  medium: 1,
  low: 0.85
};
function normalizePlanningMode(mode) {
  if (mode === "priority_first" || mode === "distance_efficient" || mode === "balanced") {
    return mode;
  }
  return "balanced";
}
function normalizeIssueStatusKey(status) {
  return String(status ?? "").trim().toLowerCase();
}
function normalizeIssuePriorityKey(priority) {
  const p = String(priority ?? "").trim().toLowerCase();
  if (p === "critical" || p === "urgent" || p === "emergency") return "critical";
  if (p === "high") return "high";
  if (p === "low") return "low";
  return "medium";
}
function normalizeCategoryBaselineKey(category) {
  const slug = String(category ?? "").trim().toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (!slug) return "other";
  if (slug.includes("road") || slug.includes("pothole") || slug.includes("asphalt")) return "road";
  if (slug.includes("electr") || slug.includes("light")) return "electricity";
  if (slug.includes("water") || slug.includes("pipe")) return "water";
  if (slug.includes("drain") || slug.includes("sewer") || slug.includes("manhole")) return "drainage";
  if (slug.includes("sanit") || slug.includes("toilet")) return "sanitation";
  if (slug.includes("waste") || slug.includes("garbage")) return "solid_waste";
  if (slug.includes("health") || slug.includes("mosquito")) return "public_health";
  return CATEGORY_DURATION_DEFAULTS[slug] ? slug : "other";
}
function isActionableStatus(status) {
  return ACTIONABLE_PLANNING_STATUSES.includes(
    normalizeIssueStatusKey(status)
  );
}
function isTerminalIssueStatus(status) {
  return TERMINAL_ISSUE_STATUSES.includes(normalizeIssueStatusKey(status));
}
function isAwaitingVerificationStatus(status) {
  return AWAITING_VERIFICATION_STATUSES.includes(
    normalizeIssueStatusKey(status)
  );
}
export {
  ACTIONABLE_PLANNING_STATUSES,
  AWAITING_VERIFICATION_STATUSES,
  BLOCKING_VISIT_OUTCOMES,
  CATEGORY_DURATION_DEFAULTS,
  GOOGLE_ROUTING_CONFIG,
  PLANNING_CAPACITY_CONFIG,
  PLANNING_MODES,
  PRIORITY_DURATION_MULTIPLIERS,
  TASK_PLANNER_ALGORITHM_VERSION,
  TERMINAL_ISSUE_STATUSES,
  isActionableStatus,
  isAwaitingVerificationStatus,
  isTerminalIssueStatus,
  normalizeCategoryBaselineKey,
  normalizeIssuePriorityKey,
  normalizeIssueStatusKey,
  normalizePlanningMode
};
