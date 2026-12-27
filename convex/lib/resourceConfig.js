const RESOURCE_TYPE_VALUES = [
  "consumable_material",
  "reusable_equipment",
  "manpower",
  "vehicle"
];
const RESOURCE_CATEGORY_VALUES = [
  "electrical",
  "road_civil",
  "plumbing_water",
  "drainage_sewer",
  "sanitation_cleaning",
  "safety_gear",
  "heavy_machinery",
  "skilled_labour",
  "transport_vehicle",
  "other"
];
const RESOURCE_UNIT_VALUES = [
  "pieces",
  "kilograms",
  "litres",
  "metres",
  "sets",
  "bags",
  "workers",
  "vehicles",
  "hours",
  "units"
];
const RESOURCE_CONDITION_VALUES = [
  "operational",
  "needs_maintenance",
  "damaged",
  "lost",
  "retired"
];
const RESOURCE_AVAILABILITY_STATUS_VALUES = [
  "available",
  "low_stock",
  "out_of_stock",
  "allocated",
  "maintenance",
  "unavailable",
  "archived"
];
const RESOURCE_SOURCE_TYPE_VALUES = [
  "catalogue_linked",
  "alternative_linked",
  "externally_sourced",
  "custom_awaiting_sourcing"
];
const EXTERNAL_SOURCING_STATUS_VALUES = [
  "not_applicable",
  "awaiting_sourcing",
  "confirmed",
  "rejected"
];
const SHORTAGE_ESCALATION_STATUS_VALUES = [
  "draft",
  "escalated_to_city_admin",
  "under_review",
  "replenishment_pending",
  "alternative_proposed",
  "partially_addressed",
  "resolved",
  "rejected",
  "cancelled",
  // Legacy V2.5 aliases preserved for backward-compatibility
  "open",
  "in_review",
  "dismissed"
];
const PARTIAL_APPROVAL_REASONS = [
  "Insufficient inventory",
  "Limited equipment availability",
  "Immediate operational requirement",
  "Remaining stock expected later",
  "Alternative resource available",
  "Other reason"
];
const RESOURCE_REQUEST_STATUS_VALUES = [
  "draft",
  "pending_approval",
  "partially_approved",
  "approved",
  "rejected",
  "awaiting_availability",
  "partially_issued",
  "issued",
  "received",
  "in_use",
  "completed",
  "cancelled"
];
const RESOURCE_READINESS_VALUES = [
  "not_requested",
  "resources_ready",
  "partially_available",
  "awaiting_approval",
  "awaiting_collection",
  "additional_resources_required",
  "awaiting_materials",
  "shortage_escalated",
  "awaiting_external_resources",
  "resources_available_again",
  "equipment_unavailable",
  "manpower_requested"
];
const RESOURCE_POLICY = {
  MAX_ITEMS_PER_REQUEST: 15,
  MIN_QUANTITY: 1,
  MAX_QUANTITY: 1e4,
  MIN_JUSTIFICATION_LENGTH: 5,
  MAX_JUSTIFICATION_LENGTH: 500,
  MIN_REJECTION_REASON_LENGTH: 5,
  MIN_ADJUSTMENT_REASON_LENGTH: 5,
  MIN_DISCREPANCY_REASON_LENGTH: 5,
  MAX_AI_SUGGESTIONS: 8,
  AI_SUGGESTION_COOLDOWN_MS: 15e3,
  RETURN_OVERDUE_DEFAULT_HOURS: 48
};
const RESOURCE_TYPE_LABELS = {
  consumable_material: "Consumable Material",
  reusable_equipment: "Tools & Equipment",
  manpower: "Manpower",
  vehicle: "Vehicle"
};
const RESOURCE_CATEGORY_LABELS = {
  electrical: "Electrical & Streetlighting",
  road_civil: "Road & Civil Works",
  plumbing_water: "Water & Plumbing",
  drainage_sewer: "Drainage & Sewerage",
  sanitation_cleaning: "Sanitation & Cleaning",
  safety_gear: "Safety & Traffic Gear",
  heavy_machinery: "Tools & Machinery",
  skilled_labour: "Skilled Manpower",
  transport_vehicle: "Fleet & Vehicles",
  other: "General / Other"
};
const RESOURCE_UNIT_LABELS = {
  pieces: "pcs",
  kilograms: "kg",
  litres: "L",
  metres: "m",
  sets: "sets",
  bags: "bags",
  workers: "workers",
  vehicles: "vehicles",
  hours: "hrs",
  units: "units"
};
const RESOURCE_CONDITION_LABELS = {
  operational: "Operational",
  needs_maintenance: "Needs Maintenance",
  damaged: "Damaged",
  lost: "Lost / Missing",
  retired: "Retired"
};
const RESOURCE_AVAILABILITY_LABELS = {
  available: "Available",
  low_stock: "Low Stock",
  out_of_stock: "Out of Stock",
  allocated: "Fully Allocated",
  maintenance: "In Maintenance",
  unavailable: "Unavailable",
  archived: "Archived"
};
const RESOURCE_REQUEST_STATUS_LABELS = {
  draft: "Draft",
  pending_approval: "Pending Approval",
  partially_approved: "Partially Approved",
  approved: "Approved",
  rejected: "Rejected",
  awaiting_availability: "Awaiting Availability",
  partially_issued: "Partially Issued",
  issued: "Issued \u2014 Ready for Collection",
  received: "Received by Officer",
  in_use: "In Use on Site",
  completed: "Completed & Reconciled",
  cancelled: "Cancelled"
};
const RESOURCE_READINESS_LABELS = {
  not_requested: "No Resources Requested",
  resources_ready: "Resources Ready",
  partially_available: "Partially Available",
  awaiting_approval: "Awaiting Approval",
  awaiting_collection: "Awaiting Collection",
  additional_resources_required: "Additional Resources Required",
  awaiting_materials: "Awaiting Materials",
  shortage_escalated: "Shortage Escalated",
  awaiting_external_resources: "Awaiting External Resources",
  resources_available_again: "Resources Available Again",
  equipment_unavailable: "Equipment Unavailable",
  manpower_requested: "Manpower Requested"
};
const RESOURCE_SOURCE_TYPE_LABELS = {
  catalogue_linked: "Catalogue Inventory",
  alternative_linked: "Alternative Inventory",
  externally_sourced: "Externally Sourced",
  custom_awaiting_sourcing: "Custom \u2014 Awaiting Sourcing"
};
const SHORTAGE_ESCALATION_STATUS_LABELS = {
  draft: "Draft",
  escalated_to_city_admin: "Escalated to City Admin",
  under_review: "Under Review",
  replenishment_pending: "Replenishment Pending",
  alternative_proposed: "Alternative Proposed",
  partially_addressed: "Partially Addressed",
  resolved: "Resolved",
  rejected: "Rejected",
  cancelled: "Cancelled",
  open: "Escalated to City Admin",
  in_review: "Under Review",
  dismissed: "Rejected"
};
function normalizeShortageEscalationStatus(status) {
  const s = String(status ?? "escalated_to_city_admin").trim().toLowerCase();
  if (s === "open") return "escalated_to_city_admin";
  if (s === "in_review") return "under_review";
  if (s === "dismissed") return "rejected";
  if (SHORTAGE_ESCALATION_STATUS_VALUES.includes(s)) {
    return s;
  }
  return "escalated_to_city_admin";
}
function isActiveShortageEscalationStatus(status) {
  const norm = normalizeShortageEscalationStatus(status);
  return ![
    "resolved",
    "rejected",
    "cancelled",
    "dismissed"
  ].includes(norm);
}
function getShortageEscalationStatusLabel(status) {
  const norm = normalizeShortageEscalationStatus(status);
  return SHORTAGE_ESCALATION_STATUS_LABELS[norm] ?? "Escalated to City Admin";
}
function getResourceSourceTypeLabel(sourceType) {
  return RESOURCE_SOURCE_TYPE_LABELS[sourceType] ?? "Catalogue Inventory";
}
const ALLOWED_ESCALATION_STATUS_TRANSITIONS = {
  draft: ["escalated_to_city_admin", "cancelled"],
  escalated_to_city_admin: [
    "escalated_to_city_admin",
    "under_review",
    "replenishment_pending",
    "alternative_proposed",
    "partially_addressed",
    "resolved",
    "rejected",
    "cancelled"
  ],
  under_review: [
    "under_review",
    "replenishment_pending",
    "alternative_proposed",
    "partially_addressed",
    "resolved",
    "rejected",
    "cancelled"
  ],
  replenishment_pending: [
    "replenishment_pending",
    "under_review",
    "alternative_proposed",
    "partially_addressed",
    "resolved",
    "rejected",
    "cancelled"
  ],
  alternative_proposed: [
    "alternative_proposed",
    "under_review",
    "replenishment_pending",
    "partially_addressed",
    "resolved",
    "rejected",
    "cancelled"
  ],
  partially_addressed: [
    "partially_addressed",
    "under_review",
    "replenishment_pending",
    "alternative_proposed",
    "resolved",
    "rejected",
    "cancelled"
  ],
  resolved: [],
  rejected: [],
  cancelled: [],
  open: [
    "under_review",
    "replenishment_pending",
    "alternative_proposed",
    "partially_addressed",
    "resolved",
    "rejected",
    "cancelled"
  ],
  in_review: [
    "replenishment_pending",
    "alternative_proposed",
    "partially_addressed",
    "resolved",
    "rejected",
    "cancelled"
  ],
  dismissed: []
};
function canTransitionShortageEscalationStatus(fromStatus, toStatus) {
  const fromNorm = normalizeShortageEscalationStatus(fromStatus);
  const toNorm = normalizeShortageEscalationStatus(toStatus);
  const allowed = ALLOWED_ESCALATION_STATUS_TRANSITIONS[fromNorm];
  if (!allowed) return false;
  return allowed.includes(toNorm);
}
function isConsumableResourceType(type) {
  return type === "consumable_material";
}
function isReusableOrFleetType(type) {
  return type === "reusable_equipment" || type === "vehicle";
}
function isManpowerType(type) {
  return type === "manpower";
}
function getResourceTypeLabel(type) {
  return RESOURCE_TYPE_LABELS[type] ?? "Municipal Resource";
}
function getResourceCategoryLabel(cat) {
  return RESOURCE_CATEGORY_LABELS[cat] ?? "General / Other";
}
function getUnitLabel(unit) {
  return RESOURCE_UNIT_LABELS[unit] ?? String(unit || "units");
}
function getResourceConditionLabel(condition) {
  return RESOURCE_CONDITION_LABELS[condition] ?? "Operational";
}
function getResourceAvailabilityLabel(status) {
  return RESOURCE_AVAILABILITY_LABELS[status] ?? "Available";
}
function getResourceRequestStatusLabel(status) {
  return RESOURCE_REQUEST_STATUS_LABELS[status] ?? "Pending";
}
function getResourceReadinessLabel(status) {
  return RESOURCE_READINESS_LABELS[status] ?? "Resources Ready";
}
function computeInventoryAvailabilityStatus(params) {
  if (params.isArchived) return "archived";
  if (params.operationalCondition === "damaged" || params.operationalCondition === "lost" || params.operationalCondition === "retired") {
    return "unavailable";
  }
  if (params.operationalCondition === "needs_maintenance") {
    return "maintenance";
  }
  if (params.availableQuantity <= 0) {
    if (!isConsumableResourceType(params.resourceType) && (params.reservedQuantity > 0 || params.issuedQuantity > 0)) {
      return "allocated";
    }
    return isConsumableResourceType(params.resourceType) ? "out_of_stock" : "unavailable";
  }
  if (isConsumableResourceType(params.resourceType) && params.minStockThreshold > 0 && params.availableQuantity <= params.minStockThreshold) {
    return "low_stock";
  }
  return "available";
}
const ALLOWED_REQUEST_STATUS_TRANSITIONS = {
  draft: ["pending_approval", "cancelled"],
  pending_approval: [
    "pending_approval",
    "partially_approved",
    "approved",
    "rejected",
    "awaiting_availability",
    "cancelled"
  ],
  partially_approved: [
    "partially_approved",
    "approved",
    "awaiting_availability",
    "partially_issued",
    "issued",
    "rejected",
    "cancelled"
  ],
  approved: ["approved", "partially_approved", "awaiting_availability", "partially_issued", "issued", "cancelled"],
  rejected: [],
  awaiting_availability: [
    "awaiting_availability",
    "partially_approved",
    "approved",
    "partially_issued",
    "issued",
    "rejected",
    "cancelled"
  ],
  partially_issued: [
    "partially_approved",
    "approved",
    "awaiting_availability",
    "partially_issued",
    "issued",
    "received",
    "in_use",
    "completed",
    "cancelled"
  ],
  issued: ["issued", "received", "in_use", "completed", "cancelled"],
  received: ["received", "partially_approved", "approved", "in_use", "partially_issued", "issued", "completed", "cancelled"],
  in_use: ["in_use", "partially_approved", "approved", "partially_issued", "issued", "completed"],
  completed: ["completed"],
  cancelled: []
};
function resolveLineItemSourceType(item) {
  if (item?.sourceType && RESOURCE_SOURCE_TYPE_VALUES.includes(item.sourceType)) {
    return item.sourceType;
  }
  if (item?.alternativeInventoryId && !item?.inventoryId) {
    return "alternative_linked";
  }
  if (item?.inventoryId) {
    return item?.alternativeInventoryId && String(item.alternativeInventoryId) === String(item.inventoryId) ? "alternative_linked" : "catalogue_linked";
  }
  if (item?.externalSourcingStatus === "confirmed") {
    return "externally_sourced";
  }
  return "custom_awaiting_sourcing";
}
function isLineItemSupplyConfirmed(item) {
  const sourceType = resolveLineItemSourceType(item);
  if (sourceType === "catalogue_linked" || sourceType === "alternative_linked") {
    return Boolean(item?.inventoryId || item?.alternativeInventoryId);
  }
  if (sourceType === "externally_sourced") {
    return item?.externalSourcingStatus === "confirmed" && (item?.confirmedExternalQuantity ?? 0) > 0;
  }
  return false;
}
function computeLineItemQuantities(item) {
  const requestedQuantity = Math.max(0, Number(item?.requestedQuantity ?? 0));
  const approvedQuantity = Math.max(0, Math.min(requestedQuantity, Number(item?.approvedQuantity ?? 0)));
  const remainingUnapprovedQuantity = Math.max(0, requestedQuantity - approvedQuantity);
  const issuedQuantity = Math.max(0, Math.min(approvedQuantity, Number(item?.issuedQuantity ?? 0)));
  const reservedQuantity = Math.max(0, Number(item?.reservedQuantity ?? 0));
  const unreservedApprovedQuantity = Math.max(0, approvedQuantity - reservedQuantity - issuedQuantity);
  const unissuedApprovedQuantity = Math.max(0, approvedQuantity - issuedQuantity);
  const reservedReadyToIssueQuantity = Math.min(reservedQuantity, unissuedApprovedQuantity);
  const receivedQuantity = Math.max(0, Math.min(issuedQuantity, Number(item?.receivedQuantity ?? 0)));
  const pendingReceiptQuantity = Math.max(0, issuedQuantity - receivedQuantity);
  const consumedQuantity = Math.max(0, Number(item?.consumedQuantity ?? 0));
  const damagedQuantity = Math.max(0, Number(item?.damagedQuantity ?? 0));
  const returnedQuantity = Math.max(0, Number(item?.returnedQuantity ?? 0));
  const pendingReturnQuantity = Math.max(0, Number(item?.pendingReturnQuantity ?? 0));
  const accountedQuantity = consumedQuantity + damagedQuantity + returnedQuantity;
  const returnableInPossessionQuantity = Math.max(
    0,
    receivedQuantity - accountedQuantity - pendingReturnQuantity
  );
  const outstandingUnreconciledIssuedQuantity = Math.max(0, issuedQuantity - accountedQuantity);
  const outstandingFulfilmentQuantity = Math.max(0, requestedQuantity - issuedQuantity);
  const sourceType = resolveLineItemSourceType(item);
  const isSupplyConfirmed = isLineItemSupplyConfirmed(item);
  const confirmedExternalQuantity = Math.max(0, Number(item?.confirmedExternalQuantity ?? 0));
  return {
    requestedQuantity,
    approvedQuantity,
    remainingUnapprovedQuantity,
    reservedQuantity,
    unreservedApprovedQuantity,
    issuedQuantity,
    reservedReadyToIssueQuantity,
    unissuedApprovedQuantity,
    receivedQuantity,
    pendingReceiptQuantity,
    consumedQuantity,
    damagedQuantity,
    returnedQuantity,
    pendingReturnQuantity,
    accountedQuantity,
    returnableInPossessionQuantity,
    outstandingUnreconciledIssuedQuantity,
    outstandingFulfilmentQuantity,
    sourceType,
    isSupplyConfirmed,
    confirmedExternalQuantity
  };
}
function validatePositiveUnitQuantity(quantity, unit, label = "Quantity") {
  const num = Number(quantity);
  if (!Number.isFinite(num) || num <= 0) {
    return { valid: false, normalized: 0, error: `${label} must be a positive number.` };
  }
  const normalized = Math.round(num);
  if (Math.abs(num - normalized) > 1e-6) {
    return {
      valid: false,
      normalized: 0,
      error: `${label} (${unit}) must be a whole number without fractional parts.`
    };
  }
  if (normalized > RESOURCE_POLICY.MAX_QUANTITY) {
    return {
      valid: false,
      normalized: 0,
      error: `${label} exceeds the maximum allowed per line item (${RESOURCE_POLICY.MAX_QUANTITY}).`
    };
  }
  return { valid: true, normalized };
}
function canTransitionResourceRequestStatus(fromStatus, toStatus) {
  const allowed = ALLOWED_REQUEST_STATUS_TRANSITIONS[fromStatus];
  if (!allowed) return false;
  return allowed.includes(toStatus);
}
function deriveRequestStatusFromItems(currentStatus, items) {
  if (currentStatus === "draft" || currentStatus === "cancelled" || currentStatus === "rejected") {
    return currentStatus;
  }
  if (!items || items.length === 0) return currentStatus;
  const activeItems = items.filter((i) => i.itemStatus !== "cancelled" && i.itemStatus !== "rejected");
  if (activeItems.length === 0) {
    return items.every((i) => i.itemStatus === "cancelled") ? "cancelled" : "rejected";
  }
  const anyPending = activeItems.some((i) => i.itemStatus === "pending_approval");
  const anyAwaitingAvail = activeItems.some(
    (i) => i.itemStatus === "awaiting_availability" || i.awaitingQuantity > 0
  );
  const totalApproved = activeItems.reduce((s, i) => s + (i.approvedQuantity ?? 0), 0);
  const totalRequested = activeItems.reduce((s, i) => s + (i.requestedQuantity ?? 0), 0);
  const totalIssued = activeItems.reduce((s, i) => s + (i.issuedQuantity ?? 0), 0);
  const totalReceived = activeItems.reduce((s, i) => s + (i.receivedQuantity ?? 0), 0);
  const allReconciled = totalIssued > 0 && !anyPending && !anyAwaitingAvail && activeItems.every((i) => {
    if (i.approvedQuantity <= 0) return true;
    if (i.issuedQuantity < i.approvedQuantity) return false;
    if ((i.pendingReturnQuantity ?? 0) > 0) return false;
    if (isConsumableResourceType(i.resourceType)) {
      const accounted = (i.consumedQuantity ?? 0) + (i.returnedQuantity ?? 0) + (i.damagedQuantity ?? 0);
      return accounted >= i.issuedQuantity && (i.unusedQuantity ?? 0) <= 0;
    }
    const returnedOrLost = (i.returnedQuantity ?? 0) + (i.damagedQuantity ?? 0);
    return returnedOrLost >= i.issuedQuantity;
  });
  if (allReconciled) return "completed";
  const anyInUse = activeItems.some(
    (i) => i.itemStatus === "in_use" || (i.consumedQuantity ?? 0) > 0 || (i.pendingReturnQuantity ?? 0) > 0
  );
  if (anyInUse && !anyAwaitingAvail && totalIssued >= totalApproved) {
    return "in_use";
  }
  if (totalIssued > 0 && (totalIssued < totalApproved || anyAwaitingAvail || anyPending)) {
    return "partially_issued";
  }
  if (totalIssued >= totalApproved && totalApproved > 0 && !anyAwaitingAvail && !anyPending) {
    if (totalReceived >= totalIssued) {
      return anyInUse ? "in_use" : "received";
    }
    if (totalReceived > 0) {
      return "in_use";
    }
    return "issued";
  }
  if (anyPending && totalApproved === 0) {
    return "pending_approval";
  }
  if (anyPending && totalApproved > 0) {
    return "partially_approved";
  }
  if (anyAwaitingAvail && totalApproved === 0) {
    return "awaiting_availability";
  }
  if (totalApproved > 0 && (totalApproved < totalRequested || anyAwaitingAvail)) {
    return "partially_approved";
  }
  if (totalApproved > 0) {
    return "approved";
  }
  return currentStatus;
}
const BASELINE_RECOMMENDATIONS = {
  electricity: [
    {
      suggestionKey: "elec_led_streetlight",
      resourceName: "Replacement LED Streetlight Fixture",
      resourceType: "consumable_material",
      resourceCategory: "electrical",
      suggestedQuantity: 1,
      unit: "pieces",
      rationale: "Standard replacement fixture for faulty or burned-out streetlighting.",
      checklistKeyword: "streetlight",
      source: "category_baseline",
      isAdvisory: true
    },
    {
      suggestionKey: "elec_cable",
      resourceName: "Armoured Electrical Cable",
      resourceType: "consumable_material",
      resourceCategory: "electrical",
      suggestedQuantity: 10,
      unit: "metres",
      rationale: "Wiring replacement for damaged overhead or underground feeder segments.",
      checklistKeyword: "wiring",
      source: "category_baseline",
      isAdvisory: true
    },
    {
      suggestionKey: "elec_insulation_tape",
      resourceName: "High-Voltage Insulation Tape & Connectors",
      resourceType: "consumable_material",
      resourceCategory: "electrical",
      suggestedQuantity: 2,
      unit: "sets",
      rationale: "Weatherproof termination and joint insulation.",
      source: "category_baseline",
      isAdvisory: true
    },
    {
      suggestionKey: "elec_testing_kit",
      resourceName: "Electrical Repair & Multimeter Testing Kit",
      resourceType: "reusable_equipment",
      resourceCategory: "electrical",
      suggestedQuantity: 1,
      unit: "sets",
      rationale: "Voltage lockout testing and fault isolation before repair.",
      source: "category_baseline",
      isAdvisory: true
    },
    {
      suggestionKey: "elec_ladder",
      resourceName: "Insulated Fibreglass Extension Ladder",
      resourceType: "reusable_equipment",
      resourceCategory: "heavy_machinery",
      suggestedQuantity: 1,
      unit: "pieces",
      rationale: "Safe elevated pole access for luminaire mounting.",
      source: "category_baseline",
      isAdvisory: true
    },
    {
      suggestionKey: "elec_electrician",
      resourceName: "Licensed Municipal Electrician",
      resourceType: "manpower",
      resourceCategory: "skilled_labour",
      suggestedQuantity: 1,
      unit: "workers",
      rationale: "Certified electrical specialist assistance for energized line servicing.",
      source: "category_baseline",
      isAdvisory: true
    }
  ],
  road: [
    {
      suggestionKey: "road_asphalt",
      resourceName: "Cold-Mix Asphalt Patching Material",
      resourceType: "consumable_material",
      resourceCategory: "road_civil",
      suggestedQuantity: 3,
      unit: "bags",
      rationale: "Primary bitumen aggregate mix for pothole and carriageway restoration.",
      checklistKeyword: "pothole",
      source: "category_baseline",
      isAdvisory: true
    },
    {
      suggestionKey: "road_aggregate",
      resourceName: "Crushed Stone Sub-Base Aggregate",
      resourceType: "consumable_material",
      resourceCategory: "road_civil",
      suggestedQuantity: 50,
      unit: "kilograms",
      rationale: "Compacted base fill beneath surface asphalt course.",
      source: "category_baseline",
      isAdvisory: true
    },
    {
      suggestionKey: "road_compactor",
      resourceName: "Plate Compactor / Tamper Equipment",
      resourceType: "reusable_equipment",
      resourceCategory: "heavy_machinery",
      suggestedQuantity: 1,
      unit: "pieces",
      rationale: "Ensures dense surface compaction and prevents early raveling.",
      source: "category_baseline",
      isAdvisory: true
    },
    {
      suggestionKey: "road_cones",
      resourceName: "Reflective Traffic Safety Cones & Barricades",
      resourceType: "reusable_equipment",
      resourceCategory: "safety_gear",
      suggestedQuantity: 6,
      unit: "pieces",
      rationale: "Mandatory perimeter traffic diversion during road work.",
      source: "category_baseline",
      isAdvisory: true
    },
    {
      suggestionKey: "road_workers",
      resourceName: "Road Maintenance Crew",
      resourceType: "manpower",
      resourceCategory: "skilled_labour",
      suggestedQuantity: 2,
      unit: "workers",
      rationale: "On-site clearing, filling, and compaction manpower.",
      source: "category_baseline",
      isAdvisory: true
    }
  ],
  drainage: [
    {
      suggestionKey: "drain_gloves",
      resourceName: "Heavy-Duty Protective Safety Gloves & PPE Kit",
      resourceType: "reusable_equipment",
      resourceCategory: "safety_gear",
      suggestedQuantity: 2,
      unit: "sets",
      rationale: "Biohazard protection during storm drain desilting and blockage clearance.",
      source: "category_baseline",
      isAdvisory: true
    },
    {
      suggestionKey: "drain_desilting_kit",
      resourceName: "Drain Cleaning Rod & Desilting Equipment",
      resourceType: "reusable_equipment",
      resourceCategory: "drainage_sewer",
      suggestedQuantity: 1,
      unit: "sets",
      rationale: "Mechanical rodding to clear underground culvert obstructions.",
      checklistKeyword: "drain",
      source: "category_baseline",
      isAdvisory: true
    },
    {
      suggestionKey: "drain_pipe",
      resourceName: "RCC / HDPE Replacement Drainage Pipe",
      resourceType: "consumable_material",
      resourceCategory: "drainage_sewer",
      suggestedQuantity: 2,
      unit: "pieces",
      rationale: "Replacement section where pipe collapse or cracking is observed.",
      checklistKeyword: "pipe",
      source: "category_baseline",
      isAdvisory: true
    },
    {
      suggestionKey: "drain_vehicle",
      resourceName: "Suction & Drain Cleaning Vehicle",
      resourceType: "vehicle",
      resourceCategory: "transport_vehicle",
      suggestedQuantity: 1,
      unit: "vehicles",
      rationale: "Sludge suction and debris transport for blocked sewer lines.",
      source: "category_baseline",
      isAdvisory: true
    },
    {
      suggestionKey: "drain_workers",
      resourceName: "Sanitation & Desilting Workers",
      resourceType: "manpower",
      resourceCategory: "skilled_labour",
      suggestedQuantity: 2,
      unit: "workers",
      rationale: "Safe two-person drainage clearance team.",
      source: "category_baseline",
      isAdvisory: true
    }
  ],
  water: [
    {
      suggestionKey: "water_pipe",
      resourceName: "GI / HDPE Water Supply Pipe Section",
      resourceType: "consumable_material",
      resourceCategory: "plumbing_water",
      suggestedQuantity: 4,
      unit: "metres",
      rationale: "Pipeline repair material for burst or leaking distribution mains.",
      checklistKeyword: "pipe",
      source: "category_baseline",
      isAdvisory: true
    },
    {
      suggestionKey: "water_couplings",
      resourceName: "Leak Repair Clamps & Valve Sealant Set",
      resourceType: "consumable_material",
      resourceCategory: "plumbing_water",
      suggestedQuantity: 2,
      unit: "sets",
      rationale: "Pressurized joint sealing without full line replacement.",
      source: "category_baseline",
      isAdvisory: true
    },
    {
      suggestionKey: "water_plumber",
      resourceName: "Municipal Pipe Fitter / Plumber",
      resourceType: "manpower",
      resourceCategory: "skilled_labour",
      suggestedQuantity: 1,
      unit: "workers",
      rationale: "Specialized pipeline threading and valve isolation skill.",
      source: "category_baseline",
      isAdvisory: true
    },
    {
      suggestionKey: "water_drill",
      resourceName: "Rotary Excavation & Pipe Cutting Kit",
      resourceType: "reusable_equipment",
      resourceCategory: "heavy_machinery",
      suggestedQuantity: 1,
      unit: "sets",
      rationale: "Enables rapid access and clean pipe cuts on-site.",
      source: "category_baseline",
      isAdvisory: true
    }
  ],
  sanitation: [
    {
      suggestionKey: "san_chemical",
      resourceName: "Municipal Disinfectant & Deodorizing Solution",
      resourceType: "consumable_material",
      resourceCategory: "sanitation_cleaning",
      suggestedQuantity: 10,
      unit: "litres",
      rationale: "Post-clearance sanitization for public hygiene areas.",
      source: "category_baseline",
      isAdvisory: true
    },
    {
      suggestionKey: "san_vehicle",
      resourceName: "Sanitation & Refuse Collection Vehicle",
      resourceType: "vehicle",
      resourceCategory: "transport_vehicle",
      suggestedQuantity: 1,
      unit: "vehicles",
      rationale: "Haulage of accumulated waste to transfer station.",
      source: "category_baseline",
      isAdvisory: true
    },
    {
      suggestionKey: "san_workers",
      resourceName: "Sanitation Field Crew",
      resourceType: "manpower",
      resourceCategory: "skilled_labour",
      suggestedQuantity: 2,
      unit: "workers",
      rationale: "Manual collection, sweeping, and area disinfection.",
      source: "category_baseline",
      isAdvisory: true
    }
  ],
  solid_waste: [
    {
      suggestionKey: "sw_bags",
      resourceName: "Heavy-Duty Waste Containment Bags",
      resourceType: "consumable_material",
      resourceCategory: "sanitation_cleaning",
      suggestedQuantity: 20,
      unit: "pieces",
      rationale: "Segregated bagging for bulk municipal waste clearance.",
      source: "category_baseline",
      isAdvisory: true
    },
    {
      suggestionKey: "sw_vehicle",
      resourceName: "Garbage Collection Tipper Vehicle",
      resourceType: "vehicle",
      resourceCategory: "transport_vehicle",
      suggestedQuantity: 1,
      unit: "vehicles",
      rationale: "Transport of collected solid waste to processing facility.",
      source: "category_baseline",
      isAdvisory: true
    },
    {
      suggestionKey: "sw_workers",
      resourceName: "Sanitation Collection Workers",
      resourceType: "manpower",
      resourceCategory: "skilled_labour",
      suggestedQuantity: 2,
      unit: "workers",
      rationale: "Loading and site cleanup support.",
      source: "category_baseline",
      isAdvisory: true
    }
  ],
  public_health: [
    {
      suggestionKey: "ph_larvicide",
      resourceName: "Vector Control & Larvicide Spray Solution",
      resourceType: "consumable_material",
      resourceCategory: "sanitation_cleaning",
      suggestedQuantity: 5,
      unit: "litres",
      rationale: "Vector control around stagnant water and public health hazards.",
      source: "category_baseline",
      isAdvisory: true
    },
    {
      suggestionKey: "ph_ppe",
      resourceName: "Protective Safety PPE & Mask Kit",
      resourceType: "reusable_equipment",
      resourceCategory: "safety_gear",
      suggestedQuantity: 2,
      unit: "sets",
      rationale: "Personal protection during chemical application.",
      source: "category_baseline",
      isAdvisory: true
    }
  ],
  other: [
    {
      suggestionKey: "gen_safety",
      resourceName: "Standard Site Safety Barricade & PPE Kit",
      resourceType: "reusable_equipment",
      resourceCategory: "safety_gear",
      suggestedQuantity: 1,
      unit: "sets",
      rationale: "Baseline field safety perimeter equipment.",
      source: "category_baseline",
      isAdvisory: true
    },
    {
      suggestionKey: "gen_assistant",
      resourceName: "General Maintenance Assistant",
      resourceType: "manpower",
      resourceCategory: "skilled_labour",
      suggestedQuantity: 1,
      unit: "workers",
      rationale: "General on-site repair support.",
      source: "category_baseline",
      isAdvisory: true
    }
  ]
};
function normalizeCategorySlugForResources(category, subcategory) {
  const combined = `${category ?? ""} ${subcategory ?? ""}`.toLowerCase();
  if (combined.includes("street") || combined.includes("light") || combined.includes("electr") || combined.includes("wire") || combined.includes("pole")) {
    return "electricity";
  }
  if (combined.includes("pothole") || combined.includes("road") || combined.includes("asphalt") || combined.includes("footpath") || combined.includes("curb")) {
    return "road";
  }
  if (combined.includes("drain") || combined.includes("sewer") || combined.includes("manhole")) {
    return "drainage";
  }
  if (combined.includes("water") || combined.includes("pipe") || combined.includes("leak")) {
    return "water";
  }
  if (combined.includes("solid_waste") || combined.includes("garbage") || combined.includes("waste")) {
    return "solid_waste";
  }
  if (combined.includes("sanit")) {
    return "sanitation";
  }
  if (combined.includes("health") || combined.includes("mosquito")) {
    return "public_health";
  }
  return "other";
}
function getDeterministicResourceRecommendations(params) {
  const catKey = normalizeCategorySlugForResources(params.category, params.subcategory);
  const base = BASELINE_RECOMMENDATIONS[catKey] ?? BASELINE_RECOMMENDATIONS.other;
  const checklistText = (params.checklistTitles ?? []).join(" ").toLowerCase();
  const fullText = `${params.description ?? ""} ${checklistText}`.toLowerCase();
  const seen = new Set(base.map((b) => b.suggestionKey));
  const extra = [];
  if ((fullText.includes("cement") || fullText.includes("concrete") || fullText.includes("manhole")) && !seen.has("extra_cement")) {
    seen.add("extra_cement");
    extra.push({
      suggestionKey: "extra_cement",
      resourceName: "Portland Cement & Quick-Set Mortar",
      resourceType: "consumable_material",
      resourceCategory: "road_civil",
      suggestedQuantity: 2,
      unit: "bags",
      rationale: "Recommended for masonry, curb, or manhole collar setting.",
      source: "checklist_match",
      isAdvisory: true
    });
  }
  if ((fullText.includes("excavat") || fullText.includes("dig") || fullText.includes("trench")) && !seen.has("extra_excavator")) {
    seen.add("extra_excavator");
    extra.push({
      suggestionKey: "extra_excavator",
      resourceName: "Compact Trenching & Excavation Equipment",
      resourceType: "reusable_equipment",
      resourceCategory: "heavy_machinery",
      suggestedQuantity: 1,
      unit: "pieces",
      rationale: "Recommended for subsurface trench access noted in checklist/description.",
      source: "checklist_match",
      isAdvisory: true
    });
  }
  if ((fullText.includes("transport") || fullText.includes("haul") || fullText.includes("vehicle")) && !seen.has("extra_transport_vehicle") && !base.some((b) => b.resourceType === "vehicle")) {
    seen.add("extra_transport_vehicle");
    extra.push({
      suggestionKey: "extra_transport_vehicle",
      resourceName: "Equipment & Material Utility Vehicle",
      resourceType: "vehicle",
      resourceCategory: "transport_vehicle",
      suggestedQuantity: 1,
      unit: "vehicles",
      rationale: "Supports hauling heavy repair materials or equipment to site.",
      source: "checklist_match",
      isAdvisory: true
    });
  }
  return [...base, ...extra].slice(0, RESOURCE_POLICY.MAX_AI_SUGGESTIONS);
}
function validateGeminiResourceSuggestions(rawItems) {
  if (!Array.isArray(rawItems)) return [];
  const validTypes = new Set(RESOURCE_TYPE_VALUES);
  const validCategories = new Set(RESOURCE_CATEGORY_VALUES);
  const validUnits = new Set(RESOURCE_UNIT_VALUES);
  const sanitized = [];
  const seenNames = /* @__PURE__ */ new Set();
  for (let i = 0; i < rawItems.length && sanitized.length < RESOURCE_POLICY.MAX_AI_SUGGESTIONS; i++) {
    const item = rawItems[i];
    if (!item || typeof item !== "object") continue;
    const name = String(item.resourceName ?? "").replace(/[\r\n\t]+/g, " ").trim().slice(0, 90);
    if (name.length < 3) continue;
    const norm = name.toLowerCase();
    if (seenNames.has(norm)) continue;
    seenNames.add(norm);
    const resourceType = validTypes.has(item.resourceType) ? item.resourceType : "consumable_material";
    const resourceCategory = validCategories.has(item.resourceCategory) ? item.resourceCategory : "other";
    const unit = validUnits.has(item.unit) ? item.unit : "pieces";
    const rawQty = Number(item.suggestedQuantity);
    const suggestedQuantity = Number.isFinite(rawQty) && rawQty >= 1 ? Math.min(500, Math.round(rawQty)) : 1;
    const rationale = String(item.rationale ?? "").replace(/[\r\n\t]+/g, " ").trim().slice(0, 200) || "AI-recommended item for officer review.";
    sanitized.push({
      suggestionKey: `ai_${i}_${norm.replace(/[^a-z0-9]+/g, "_").slice(0, 24)}`,
      resourceName: name,
      resourceType,
      resourceCategory,
      suggestedQuantity,
      unit,
      rationale,
      source: "gemini_advisory",
      isAdvisory: true
    });
  }
  return sanitized;
}
function evaluateIssueResourceReadiness(requests = [], escalations = []) {
  const nonTerminal = requests.filter(
    (r) => r && r.status !== "cancelled" && r.status !== "rejected"
  );
  if (nonTerminal.length === 0) {
    return {
      status: "not_requested",
      label: getResourceReadinessLabel("not_requested"),
      isConfirmedBlocker: false,
      blockerReason: null,
      hasActiveRequests: false,
      hasPartialAvailability: false,
      hasActiveEscalation: false,
      hasResolvedEscalation: false,
      needsPlanReassessment: false,
      pendingApprovalCount: 0,
      awaitingCollectionCount: 0,
      shortageCount: 0,
      outstandingReturnCount: 0
    };
  }
  let pendingApprovalCount = 0;
  let awaitingCollectionCount = 0;
  let shortageCount = 0;
  let equipmentUnavailableCount = 0;
  let manpowerRequestedCount = 0;
  let awaitingMaterialsCount = 0;
  let awaitingExternalCount = 0;
  let partiallyAvailableCount = 0;
  let outstandingReturnCount = 0;
  let totalApprovedOrIssuedUnits = 0;
  let blockerReason = null;
  const activeEscalations = (escalations ?? []).filter(
    (e) => isActiveShortageEscalationStatus(e?.status)
  );
  const resolvedEscalations = (escalations ?? []).filter(
    (e) => normalizeShortageEscalationStatus(e?.status) === "resolved"
  );
  for (const req of nonTerminal) {
    if (req.status === "pending_approval" || req.status === "draft") {
      pendingApprovalCount += 1;
    }
    if (req.status === "issued" || req.status === "partially_issued") {
      awaitingCollectionCount += 1;
    }
    if (req.status === "awaiting_availability") {
      shortageCount += 1;
    }
    if (req.status === "partially_approved") {
      partiallyAvailableCount += 1;
    }
    const items = Array.isArray(req.items) ? req.items : [];
    for (const item of items) {
      if (item.itemStatus === "cancelled" || item.itemStatus === "rejected") continue;
      const q = computeLineItemQuantities(item);
      totalApprovedOrIssuedUnits += q.approvedQuantity + q.issuedQuantity;
      if (q.pendingReturnQuantity > 0 || item.returnRequired && q.outstandingUnreconciledIssuedQuantity > 0) {
        outstandingReturnCount += 1;
      }
      if (q.sourceType === "custom_awaiting_sourcing" && q.approvedQuantity > 0 && !q.isSupplyConfirmed) {
        awaitingExternalCount += 1;
        blockerReason = blockerReason || `${item.resourceName} is awaiting external or catalogue sourcing confirmation.`;
      }
      if (q.approvedQuantity > 0 && q.remainingUnapprovedQuantity > 0) {
        partiallyAvailableCount += 1;
      }
      if (item.itemStatus === "awaiting_availability" || q.remainingUnapprovedQuantity > 0) {
        if (q.approvedQuantity === 0) {
          if (item.resourceType === "reusable_equipment" || item.resourceType === "vehicle") {
            equipmentUnavailableCount += 1;
            blockerReason = blockerReason || `${item.resourceName} is currently unavailable in inventory.`;
          } else if (item.resourceType === "manpower") {
            manpowerRequestedCount += 1;
          } else {
            awaitingMaterialsCount += 1;
            blockerReason = blockerReason || `${item.resourceName} stock is awaiting replenishment.`;
          }
        }
      } else if (item.resourceType === "manpower" && q.issuedQuantity < q.requestedQuantity) {
        manpowerRequestedCount += 1;
      }
    }
  }
  const hasActiveEscalation = activeEscalations.length > 0 || nonTerminal.some((r) => Boolean(r.hasShortageEscalation));
  const hasResolvedEscalation = resolvedEscalations.length > 0 && !hasActiveEscalation && pendingApprovalCount === 0 && shortageCount === 0;
  const hasUnapprovedWorkAfterResolution = hasResolvedEscalation && nonTerminal.some(
    (r) => (r.items ?? []).some((i) => (i.awaitingQuantity ?? 0) > 0)
  );
  let status = "resources_ready";
  let isConfirmedBlocker = false;
  let needsPlanReassessment = false;
  if (equipmentUnavailableCount > 0 && totalApprovedOrIssuedUnits === 0) {
    status = "equipment_unavailable";
    isConfirmedBlocker = true;
  } else if (hasUnapprovedWorkAfterResolution) {
    status = "resources_available_again";
    isConfirmedBlocker = false;
    needsPlanReassessment = true;
  } else if (awaitingExternalCount > 0 && totalApprovedOrIssuedUnits === 0) {
    status = "awaiting_external_resources";
    isConfirmedBlocker = true;
  } else if (hasActiveEscalation && totalApprovedOrIssuedUnits === 0) {
    status = awaitingMaterialsCount > 0 ? "awaiting_materials" : "shortage_escalated";
    isConfirmedBlocker = true;
    blockerReason = blockerReason || "Essential resource shortage escalated to City Admin.";
  } else if (partiallyAvailableCount > 0) {
    status = "partially_available";
    isConfirmedBlocker = false;
  } else if (hasActiveEscalation) {
    status = "shortage_escalated";
    isConfirmedBlocker = false;
  } else if (awaitingMaterialsCount > 0 || shortageCount > 0) {
    status = "awaiting_materials";
    isConfirmedBlocker = totalApprovedOrIssuedUnits === 0;
    blockerReason = blockerReason || "Essential material stock shortage confirmed.";
  } else if (awaitingExternalCount > 0) {
    status = "awaiting_external_resources";
    isConfirmedBlocker = false;
  } else if (manpowerRequestedCount > 0 && pendingApprovalCount > 0) {
    status = "manpower_requested";
  } else if (awaitingCollectionCount > 0) {
    status = "awaiting_collection";
  } else if (pendingApprovalCount > 0) {
    status = "awaiting_approval";
  }
  return {
    status,
    label: getResourceReadinessLabel(status),
    isConfirmedBlocker,
    blockerReason,
    hasActiveRequests: true,
    hasPartialAvailability: partiallyAvailableCount > 0,
    hasActiveEscalation,
    hasResolvedEscalation,
    needsPlanReassessment,
    pendingApprovalCount,
    awaitingCollectionCount,
    shortageCount: shortageCount + (hasActiveEscalation ? activeEscalations.length || 1 : 0),
    outstandingReturnCount
  };
}
export {
  ALLOWED_ESCALATION_STATUS_TRANSITIONS,
  ALLOWED_REQUEST_STATUS_TRANSITIONS,
  EXTERNAL_SOURCING_STATUS_VALUES,
  PARTIAL_APPROVAL_REASONS,
  RESOURCE_AVAILABILITY_LABELS,
  RESOURCE_AVAILABILITY_STATUS_VALUES,
  RESOURCE_CATEGORY_LABELS,
  RESOURCE_CATEGORY_VALUES,
  RESOURCE_CONDITION_LABELS,
  RESOURCE_CONDITION_VALUES,
  RESOURCE_POLICY,
  RESOURCE_READINESS_LABELS,
  RESOURCE_READINESS_VALUES,
  RESOURCE_REQUEST_STATUS_LABELS,
  RESOURCE_REQUEST_STATUS_VALUES,
  RESOURCE_SOURCE_TYPE_LABELS,
  RESOURCE_SOURCE_TYPE_VALUES,
  RESOURCE_TYPE_LABELS,
  RESOURCE_TYPE_VALUES,
  RESOURCE_UNIT_LABELS,
  RESOURCE_UNIT_VALUES,
  SHORTAGE_ESCALATION_STATUS_LABELS,
  SHORTAGE_ESCALATION_STATUS_VALUES,
  canTransitionResourceRequestStatus,
  canTransitionShortageEscalationStatus,
  computeInventoryAvailabilityStatus,
  computeLineItemQuantities,
  deriveRequestStatusFromItems,
  evaluateIssueResourceReadiness,
  getDeterministicResourceRecommendations,
  getResourceAvailabilityLabel,
  getResourceCategoryLabel,
  getResourceConditionLabel,
  getResourceReadinessLabel,
  getResourceRequestStatusLabel,
  getResourceSourceTypeLabel,
  getResourceTypeLabel,
  getShortageEscalationStatusLabel,
  getUnitLabel,
  isActiveShortageEscalationStatus,
  isConsumableResourceType,
  isLineItemSupplyConfirmed,
  isManpowerType,
  isReusableOrFleetType,
  normalizeShortageEscalationStatus,
  resolveLineItemSourceType,
  validateGeminiResourceSuggestions,
  validatePositiveUnitQuantity
};
