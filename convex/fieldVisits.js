import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { auditIssueActionMobile } from "./mobileAuditLogger";
import {
  calculateStraightLineDistanceMeters,
  formatDistance,
  formatVisitDuration,
  isIssueEligibleForSiteVisit,
  isValidCoordinates,
  parseCoordinates,
  roundDistanceMeters,
  SITE_VISIT_CONFIG,
  SITE_VISIT_POLICY,
  validateGpsReading,
} from "./lib/siteVisitConfig";

/**
 * Verifies the optional Convex auth identity (when configured) strictly matches args.userId
 * and returns the user document.
 *
 * SECURITY NOTE (V1.1): Both CityCare and CityCareMobile use plain ConvexProvider without
 * OIDC JWTs or server-verified opaque session tokens on RPC arguments. When ctx.auth identity
 * is present it must match userId; full unauthenticated impersonation protection requires
 * future coordinated frontend + backend auth migration (V2.0).
 */
async function resolveAuthenticatedUser(ctx, userId) {
  const identity = await ctx.auth?.getUserIdentity?.();
  if (identity && (!identity.subject || identity.subject !== String(userId))) {
    throw new ConvexError("Unauthorized: session identity mismatch.");
  }

  const user = await ctx.db.get(userId);
  if (!user) {
    throw new ConvexError("User account not found.");
  }
  return user;
}

/**
 * Server-side Field Officer authentication and approval verification.
 * Resolves the `fieldOfficers` record exclusively from `userId`, never trusting client IDs.
 */
export async function resolveApprovedFieldOfficer(ctx, userId) {
  const user = await resolveAuthenticatedUser(ctx, userId);

  if (user.role !== "field_officer") {
    throw new ConvexError("Unauthorized: Field Officer role is required.");
  }

  const officer = await ctx.db
    .query("fieldOfficers")
    .withIndex("by_user", (q) => q.eq("userId", user._id))
    .unique();

  if (!officer) {
    throw new ConvexError("Field Officer profile not found.");
  }

  if (officer.accountApproved !== true) {
    throw new ConvexError("ACCOUNT_NOT_APPROVED");
  }

  return { user, officer };
}

/**
 * Server-side Unit Officer authentication and approval verification.
 */
export async function resolveApprovedUnitOfficer(ctx, userId) {
  const user = await resolveAuthenticatedUser(ctx, userId);

  if (user.role !== "unit_officer") {
    throw new ConvexError("Unauthorized: Unit Officer role is required.");
  }

  const officer = await ctx.db
    .query("unitOfficers")
    .withIndex("by_user", (q) => q.eq("userId", user._id))
    .unique();

  if (!officer) {
    throw new ConvexError("Unit Officer profile not found.");
  }

  if (officer.accountApproved !== true) {
    throw new ConvexError("ACCOUNT_NOT_APPROVED");
  }

  return { user, officer };
}

function isUnitOfficerInJurisdiction(unitOfficer, issue) {
  if (
    issue.assignedUnitOfficer &&
    issue.assignedUnitOfficer === unitOfficer.userId
  ) {
    return true;
  }

  const sameCity =
    typeof issue.city === "string" &&
    typeof unitOfficer.city === "string" &&
    issue.city.trim().toLowerCase() === unitOfficer.city.trim().toLowerCase();

  if (!sameCity) return false;

  const uoDept = String(unitOfficer.department ?? "")
    .trim()
    .toLowerCase();
  const issueCategory = String(issue.category ?? "")
    .trim()
    .toLowerCase();
  const issueDept = String(issue.department ?? "")
    .trim()
    .toLowerCase();

  return Boolean(uoDept && (uoDept === issueCategory || uoDept === issueDept));
}

async function resolveIssueVisitViewer(ctx, userId, issue) {
  const user = await resolveAuthenticatedUser(ctx, userId);

  if (user.role === "field_officer") {
    const { officer } = await resolveApprovedFieldOfficer(ctx, userId);
    const isAssigned = issue.assignedFieldOfficer === officer.userId;

    if (!isAssigned) {
      throw new ConvexError("Unauthorized: this issue is not assigned to you.");
    }

    return {
      role: "field_officer",
      user,
      fieldOfficer: officer,
      unitOfficer: null,
    };
  }

  if (user.role === "unit_officer") {
    const { officer } = await resolveApprovedUnitOfficer(ctx, userId);
    if (!isUnitOfficerInJurisdiction(officer, issue)) {
      throw new ConvexError(
        "Unauthorized: issue is outside your assigned jurisdiction.",
      );
    }

    return {
      role: "unit_officer",
      user,
      fieldOfficer: null,
      unitOfficer: officer,
    };
  }

  if (user.role === "city_admin") {
    const cityAdmin = await ctx.db
      .query("cityAdmins")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .unique();

    const sameCity =
      cityAdmin &&
      typeof cityAdmin.city === "string" &&
      typeof issue.city === "string" &&
      cityAdmin.city.trim().toLowerCase() === issue.city.trim().toLowerCase();

    if (!sameCity) {
      throw new ConvexError(
        "Unauthorized: issue is outside your assigned city.",
      );
    }

    return {
      role: "city_admin",
      user,
      fieldOfficer: null,
      unitOfficer: null,
    };
  }

  if (user.role === "admin") {
    return {
      role: "admin",
      user,
      fieldOfficer: null,
      unitOfficer: null,
    };
  }

  throw new ConvexError(
    "Unauthorized: site visit history is restricted to authorized officers.",
  );
}

async function checkRateLimitCooldown(ctx, officerId, now) {
  const recent = await ctx.db
    .query("fieldVisits")
    .withIndex("by_officer", (q) => q.eq("fieldOfficerId", officerId))
    .order("desc")
    .first();

  if (
    recent &&
    now - recent.createdAt < SITE_VISIT_POLICY.VISIT_ACTION_COOLDOWN_MS
  ) {
    throw new ConvexError(
      "Please wait a few seconds before submitting another site visit request.",
    );
  }
}

async function ensureNoConflictingActiveVisit(ctx, officerId, issueId) {
  const officerActiveVisits = await ctx.db
    .query("fieldVisits")
    .withIndex("by_officer_status", (q) =>
      q.eq("fieldOfficerId", officerId).eq("status", "active"),
    )
    .collect();

  for (const active of officerActiveVisits) {
    if (active.issueId === issueId) {
      throw new ConvexError(
        "You already have an active site visit on this issue.",
      );
    }

    const otherIssue = await ctx.db.get(active.issueId);
    const otherCode = otherIssue?.issueCode
      ? `Issue #${otherIssue.issueCode}`
      : "another issue";
    throw new ConvexError(
      `You already have an active site visit on ${otherCode}. Check out or cancel that visit before checking in here.`,
    );
  }

  const issueActiveVisits = await ctx.db
    .query("fieldVisits")
    .withIndex("by_issue_status", (q) =>
      q.eq("issueId", issueId).eq("status", "active"),
    )
    .collect();

  if (issueActiveVisits.length > 0) {
    throw new ConvexError(
      "An active site visit is already recorded for this issue.",
    );
  }
}

function appendReasonText(existing, addition) {
  const cleanAdd = addition.trim();
  if (!existing || !existing.trim()) return cleanAdd;
  if (existing.includes(cleanAdd)) return existing;
  return `${existing.trim()}; ${cleanAdd}`;
}

async function buildEnrichedIssueVisits(ctx, visits, includeRawCoordinates) {
  const officerCache = new Map();

  const getOfficerSummary = async (fieldOfficerId, userId) => {
    const cacheKey = String(fieldOfficerId);
    if (officerCache.has(cacheKey)) {
      return officerCache.get(cacheKey);
    }

    const foDoc = await ctx.db.get(fieldOfficerId);
    const foUser = foDoc?.userId
      ? await ctx.db.get(foDoc.userId)
      : userId
        ? await ctx.db.get(userId)
        : null;

    const summary = {
      name: foUser?.fullName || foDoc?.fullName || "Field Officer",
      department: foDoc?.department || null,
      email: foDoc?.email || foUser?.email || null,
    };

    officerCache.set(cacheKey, summary);
    return summary;
  };

  const sorted = [...visits].sort((a, b) => a.checkInTime - b.checkInTime);

  return Promise.all(
    sorted.map(async (visit, index) => {
      const officerInfo = await getOfficerSummary(
        visit.fieldOfficerId,
        visit.fieldOfficerUserId,
      );
      const base = {
        _id: visit._id,
        issueId: visit.issueId,
        fieldOfficerId: visit.fieldOfficerId,
        fieldOfficerUserId: visit.fieldOfficerUserId,
        visitNumber: index + 1,
        officerName: officerInfo.name,
        officerDepartment: officerInfo.department,
        checkInTime: visit.checkInTime,
        checkInAccuracy: visit.checkInAccuracy,
        checkInDistance: visit.checkInDistance,
        checkOutTime: visit.checkOutTime ?? null,
        checkOutAccuracy: visit.checkOutAccuracy ?? null,
        checkOutDistance: visit.checkOutDistance ?? null,
        duration:
          visit.duration ??
          (typeof visit.checkOutTime === "number"
            ? Math.max(0, visit.checkOutTime - visit.checkInTime)
            : null),
        status: visit.status,
        verificationStatus: visit.verificationStatus,
        exceptionReason: visit.exceptionReason ?? null,
        cancellationReason: visit.cancellationReason ?? null,
        isExceptionVisit: visit.isExceptionVisit === true,
        isMockedCheckIn: visit.isMockedCheckIn === true,
        isMockedCheckOut: visit.isMockedCheckOut === true,
        createdAt: visit.createdAt,
        updatedAt: visit.updatedAt,
      };

      if (!includeRawCoordinates) {
        return base;
      }

      return {
        ...base,
        checkInLatitude: visit.checkInLatitude,
        checkInLongitude: visit.checkInLongitude,
        checkOutLatitude: visit.checkOutLatitude ?? null,
        checkOutLongitude: visit.checkOutLongitude ?? null,
      };
    }),
  );
}

/**
 * Shared atomic lifecycle hook for automatically closing any open active visit
 * when an issue is reassigned, rejected, withdrawn, closed, approved, reopened,
 * or returned for rework.
 */
export async function autoCloseActiveVisitForIssue(
  ctx,
  { issue, reason, performedByUserId, performerRole },
) {
  if (!issue?._id) return 0;

  const activeVisits = await ctx.db
    .query("fieldVisits")
    .withIndex("by_issue_status", (q) =>
      q.eq("issueId", issue._id).eq("status", "active"),
    )
    .collect();

  if (activeVisits.length === 0) return 0;

  const now = Date.now();
  const cleanReason = reason.trim();

  for (const visit of activeVisits) {
    await ctx.db.patch(visit._id, {
      status: "cancelled",
      cancellationReason: cleanReason,
      cancelledByUserId: performedByUserId,
      cancelledByRole: performerRole,
      updatedAt: now,
    });

    if (performerRole !== "system") {
      await ctx.db.insert("issueUpdates", {
        issueId: issue._id,
        status: issue.status,
        comment: `Active site visit automatically cancelled.\nReason: ${cleanReason}`,
        updatedBy: performedByUserId,
        role: performerRole,
        attachments: [],
        scope: "officer",
        createdAt: now,
      });
    }

    await auditIssueActionMobile(ctx, {
      issue,
      performedByUserId,
      performerRole,
      action: "site_visit_auto_cancelled",
      actionCategory: "issue",
      oldValue: {
        visitId: String(visit._id),
        status: visit.status,
      },
      newValue: {
        visitId: String(visit._id),
        status: "cancelled",
      },
      reason: cleanReason,
      description: `Active site visit on issue ${issue.issueCode} auto-cancelled: ${cleanReason}`,
    });
  }

  return activeVisits.length;
}

export const checkInToIssue = mutation({
  args: {
    userId: v.id("users"),
    issueId: v.id("issues"),
    latitude: v.number(),
    longitude: v.number(),
    accuracy: v.number(),
    sampledAt: v.optional(v.number()),
    isMocked: v.optional(v.boolean()),
  },

  handler: async (ctx, args) => {
    const { user, officer } = await resolveApprovedFieldOfficer(
      ctx,
      args.userId,
    );
    const issue = await ctx.db.get(args.issueId);

    if (!issue) {
      throw new ConvexError("Issue not found.");
    }

    if (
      !issue.assignedFieldOfficer ||
      issue.assignedFieldOfficer !== officer.userId
    ) {
      throw new ConvexError("Unauthorized: this issue is not assigned to you.");
    }

    if (!isIssueEligibleForSiteVisit(issue.status)) {
      throw new ConvexError(
        `Site check-in is not permitted while the issue status is "${issue.status}".`,
      );
    }

    const now = Date.now();
    await checkRateLimitCooldown(ctx, officer._id, now);
    await ensureNoConflictingActiveVisit(ctx, officer._id, args.issueId);

    const issueCoords = parseCoordinates(issue.latitude, issue.longitude);
    if (!issueCoords || !isValidCoordinates(issueCoords)) {
      throw new ConvexError(
        "Issue coordinates are missing or invalid. Please submit a Location Exception for review.",
      );
    }

    const gpsValidation = validateGpsReading(
      {
        latitude: args.latitude,
        longitude: args.longitude,
        accuracy: args.accuracy,
        sampledAt: args.sampledAt,
        isMocked: args.isMocked,
      },
      now,
    );

    if (!gpsValidation.valid) {
      throw new ConvexError(gpsValidation.message);
    }

    const distanceMeters = roundDistanceMeters(
      calculateStraightLineDistanceMeters(
        gpsValidation.coordinates,
        issueCoords,
      ),
    );

    if (distanceMeters < 0 || !Number.isFinite(distanceMeters)) {
      throw new ConvexError(
        "Unable to compute distance to the issue location.",
      );
    }

    if (distanceMeters > SITE_VISIT_CONFIG.CHECK_IN_RADIUS_METRES) {
      throw new ConvexError(
        `You are ${formatDistance(distanceMeters)} from the issue location (permitted check-in radius: ${SITE_VISIT_CONFIG.CHECK_IN_RADIUS_METRES} m). Move closer or submit a Location Exception.`,
      );
    }

    const isMocked = args.isMocked === true;
    const verificationStatus = isMocked ? "requires_review" : "verified";
    const exceptionReason = isMocked
      ? "Mock/simulated GPS location indicator detected during check-in."
      : undefined;

    const visitId = await ctx.db.insert("fieldVisits", {
      issueId: args.issueId,
      fieldOfficerId: officer._id,
      fieldOfficerUserId: officer.userId,
      checkInTime: now,
      checkInLatitude: gpsValidation.coordinates.latitude,
      checkInLongitude: gpsValidation.coordinates.longitude,
      checkInAccuracy: gpsValidation.accuracy,
      checkInDistance: distanceMeters,
      status: "active",
      verificationStatus,
      exceptionReason,
      isExceptionVisit: false,
      isMockedCheckIn: isMocked ? true : undefined,
      createdAt: now,
      updatedAt: now,
    });

    const officerName = user.fullName || officer.fullName || "Field Officer";
    await ctx.db.insert("issueUpdates", {
      issueId: args.issueId,
      status: issue.status,
      comment: `Field Officer ${officerName} checked in at the issue site (${formatDistance(distanceMeters)} from reported pin, accuracy ±${Math.round(gpsValidation.accuracy)} m).${
        isMocked
          ? " Marked as Requires Review due to simulated GPS detection."
          : ""
      }`,
      updatedBy: officer.userId,
      role: "field_officer",
      attachments: [],
      scope: "officer",
      createdAt: now,
    });

    await auditIssueActionMobile(ctx, {
      issue,
      performedByUserId: officer.userId,
      performerRole: "field_officer",
      action: "site_visit_checked_in",
      actionCategory: "verification",
      newValue: {
        visitId: String(visitId),
        checkInDistance: distanceMeters,
        checkInAccuracy: gpsValidation.accuracy,
        verificationStatus,
      },
      reason: exceptionReason,
      description: `Field Officer ${officerName} checked in to issue ${issue.issueCode} (${distanceMeters} m, ${verificationStatus}).`,
    });

    const createdVisit = await ctx.db.get(visitId);

    return {
      visitId,
      visit: createdVisit,
      distanceMeters,
      verificationStatus,
    };
  },
});

export const checkOutFromIssue = mutation({
  args: {
    userId: v.id("users"),
    visitId: v.id("fieldVisits"),
    latitude: v.optional(v.number()),
    longitude: v.optional(v.number()),
    accuracy: v.optional(v.number()),
    sampledAt: v.optional(v.number()),
    isMocked: v.optional(v.boolean()),
    bypassGpsReason: v.optional(v.string()),
  },

  handler: async (ctx, args) => {
    const { user, officer } = await resolveApprovedFieldOfficer(
      ctx,
      args.userId,
    );
    const visit = await ctx.db.get(args.visitId);

    if (!visit) {
      throw new ConvexError("Site visit record not found.");
    }

    if (visit.fieldOfficerId !== officer._id) {
      throw new ConvexError(
        "Unauthorized: you can only check out of your own site visit.",
      );
    }

    if (visit.status !== "active") {
      throw new ConvexError(
        "This site visit has already been completed or cancelled.",
      );
    }

    const issue = await ctx.db.get(visit.issueId);
    if (!issue) {
      throw new ConvexError("Associated issue not found.");
    }

    if (
      !issue.assignedFieldOfficer ||
      issue.assignedFieldOfficer !== officer.userId
    ) {
      throw new ConvexError(
        "Unauthorized: this issue is no longer assigned to you.",
      );
    }

    const now = Date.now();
    const issueCoords = parseCoordinates(issue.latitude, issue.longitude);
    const hasClientGps =
      typeof args.latitude === "number" &&
      typeof args.longitude === "number" &&
      typeof args.accuracy === "number";

    let checkOutLatitude = 0;
    let checkOutLongitude = 0;
    let checkOutAccuracy = -1;
    let checkOutDistance = -1;
    let verificationStatus = visit.verificationStatus;
    let updatedExceptionReason = visit.exceptionReason;
    let isExceptionVisit = visit.isExceptionVisit === true;
    const isMocked = args.isMocked === true;

    if (args.bypassGpsReason && args.bypassGpsReason.trim().length > 0) {
      const cleanBypass = args.bypassGpsReason
        .trim()
        .slice(0, SITE_VISIT_POLICY.MAX_EXCEPTION_TEXT_LENGTH);
      if (cleanBypass.length < SITE_VISIT_POLICY.MIN_EXCEPTION_REASON_LENGTH) {
        throw new ConvexError(
          "Please provide a clear reason to check out without GPS verification.",
        );
      }

      if (
        hasClientGps &&
        isValidCoordinates({
          latitude: args.latitude,
          longitude: args.longitude,
        })
      ) {
        checkOutLatitude = args.latitude;
        checkOutLongitude = args.longitude;
        if (
          typeof args.accuracy === "number" &&
          Number.isFinite(args.accuracy) &&
          args.accuracy >= 0
        ) {
          checkOutAccuracy = Math.round(args.accuracy * 100) / 100;
        }
        if (issueCoords && isValidCoordinates(issueCoords)) {
          checkOutDistance = roundDistanceMeters(
            calculateStraightLineDistanceMeters(
              { latitude: checkOutLatitude, longitude: checkOutLongitude },
              issueCoords,
            ),
          );
        }
      }

      verificationStatus = "requires_review";
      isExceptionVisit = true;
      updatedExceptionReason = appendReasonText(
        updatedExceptionReason,
        `Check-out without verified GPS: ${cleanBypass}`,
      );
    } else {
      if (!hasClientGps) {
        throw new ConvexError("Current GPS location is required to check out.");
      }

      const gpsValidation = validateGpsReading(
        {
          latitude: args.latitude,
          longitude: args.longitude,
          accuracy: args.accuracy,
          sampledAt: args.sampledAt,
          isMocked,
        },
        now,
      );

      if (!gpsValidation.valid) {
        throw new ConvexError(gpsValidation.message);
      }

      checkOutLatitude = gpsValidation.coordinates.latitude;
      checkOutLongitude = gpsValidation.coordinates.longitude;
      checkOutAccuracy = gpsValidation.accuracy;

      if (issueCoords && isValidCoordinates(issueCoords)) {
        checkOutDistance = roundDistanceMeters(
          calculateStraightLineDistanceMeters(
            gpsValidation.coordinates,
            issueCoords,
          ),
        );
      } else {
        verificationStatus = "requires_review";
        updatedExceptionReason = appendReasonText(
          updatedExceptionReason,
          "Issue coordinates unavailable during check-out verification.",
        );
      }

      if (
        checkOutDistance >= 0 &&
        checkOutDistance > SITE_VISIT_CONFIG.CHECK_OUT_RADIUS_METRES
      ) {
        verificationStatus = "requires_review";
        updatedExceptionReason = appendReasonText(
          updatedExceptionReason,
          `Check-out recorded ${formatDistance(checkOutDistance)} from site (outside ${SITE_VISIT_CONFIG.CHECK_OUT_RADIUS_METRES} m radius).`,
        );
      }

      if (isMocked) {
        verificationStatus = "requires_review";
        updatedExceptionReason = appendReasonText(
          updatedExceptionReason,
          "Mock/simulated GPS location indicator detected during check-out.",
        );
      }
    }

    const duration = Math.max(0, now - visit.checkInTime);

    await ctx.db.patch(visit._id, {
      checkOutTime: now,
      checkOutLatitude,
      checkOutLongitude,
      checkOutAccuracy,
      checkOutDistance,
      duration,
      status: "completed",
      verificationStatus,
      exceptionReason: updatedExceptionReason,
      isExceptionVisit,
      isMockedCheckOut: isMocked ? true : visit.isMockedCheckOut,
      updatedAt: now,
    });

    const officerName = user.fullName || officer.fullName || "Field Officer";
    const distanceNote =
      checkOutDistance >= 0
        ? `${formatDistance(checkOutDistance)} from reported pin`
        : "distance N/A";

    await ctx.db.insert("issueUpdates", {
      issueId: visit.issueId,
      status: issue.status,
      comment: `Field Officer ${officerName} checked out from site (Duration: ${formatVisitDuration(
        duration,
      )}, ${distanceNote}).${
        verificationStatus === "requires_review"
          ? " Marked as Requires Review for Unit Officer inspection."
          : ""
      }`,
      updatedBy: officer.userId,
      role: "field_officer",
      attachments: [],
      scope: "officer",
      createdAt: now,
    });

    await auditIssueActionMobile(ctx, {
      issue,
      performedByUserId: officer.userId,
      performerRole: "field_officer",
      action: "site_visit_checked_out",
      actionCategory: "verification",
      oldValue: {
        visitId: String(visit._id),
        status: visit.status,
      },
      newValue: {
        visitId: String(visit._id),
        status: "completed",
        duration,
        checkOutDistance,
        verificationStatus,
      },
      reason: updatedExceptionReason,
      description: `Field Officer ${officerName} checked out of issue ${issue.issueCode} (${formatVisitDuration(
        duration,
      )}, ${verificationStatus}).`,
    });

    const updatedVisit = await ctx.db.get(visit._id);

    return {
      visitId: visit._id,
      visit: updatedVisit,
      duration,
      checkOutDistance,
      verificationStatus,
    };
  },
});

export const requestLocationException = mutation({
  args: {
    userId: v.id("users"),
    issueId: v.id("issues"),
    reason: v.string(),
    details: v.optional(v.string()),
    latitude: v.optional(v.number()),
    longitude: v.optional(v.number()),
    accuracy: v.optional(v.number()),
    sampledAt: v.optional(v.number()),
    isMocked: v.optional(v.boolean()),
  },

  handler: async (ctx, args) => {
    const { user, officer } = await resolveApprovedFieldOfficer(
      ctx,
      args.userId,
    );
    const issue = await ctx.db.get(args.issueId);

    if (!issue) {
      throw new ConvexError("Issue not found.");
    }

    if (
      !issue.assignedFieldOfficer ||
      issue.assignedFieldOfficer !== officer.userId
    ) {
      throw new ConvexError("Unauthorized: this issue is not assigned to you.");
    }

    if (!isIssueEligibleForSiteVisit(issue.status)) {
      throw new ConvexError(
        `Location exception cannot be logged while the issue status is "${issue.status}".`,
      );
    }

    const baseReason = args.reason.trim();
    const extraDetails = args.details?.trim() ?? "";
    const combinedReason = (
      extraDetails ? `${baseReason}: ${extraDetails}` : baseReason
    ).slice(0, SITE_VISIT_POLICY.MAX_EXCEPTION_TEXT_LENGTH);

    if (baseReason.length < SITE_VISIT_POLICY.MIN_EXCEPTION_REASON_LENGTH) {
      throw new ConvexError(
        "Please select or enter a valid location exception reason.",
      );
    }

    const now = Date.now();
    await checkRateLimitCooldown(ctx, officer._id, now);
    await ensureNoConflictingActiveVisit(ctx, officer._id, args.issueId);

    let checkInLatitude = 0;
    let checkInLongitude = 0;
    let checkInAccuracy = -1;
    let checkInDistance = -1;

    const issueCoords = parseCoordinates(issue.latitude, issue.longitude);
    const hasCoords =
      typeof args.latitude === "number" &&
      typeof args.longitude === "number" &&
      isValidCoordinates({
        latitude: args.latitude,
        longitude: args.longitude,
      });

    if (hasCoords) {
      const coords = {
        latitude: args.latitude,
        longitude: args.longitude,
      };
      checkInLatitude = coords.latitude;
      checkInLongitude = coords.longitude;
      if (
        typeof args.accuracy === "number" &&
        Number.isFinite(args.accuracy) &&
        args.accuracy >= 0
      ) {
        checkInAccuracy = Math.round(args.accuracy * 100) / 100;
      }
      if (issueCoords && isValidCoordinates(issueCoords)) {
        checkInDistance = roundDistanceMeters(
          calculateStraightLineDistanceMeters(coords, issueCoords),
        );
      }
    }

    const finalExceptionReason =
      args.isMocked === true
        ? appendReasonText(combinedReason, "Simulated GPS indicator detected")
        : combinedReason;

    // Exception-based visits MUST ALWAYS remain Requires Review and NEVER be auto-verified.
    const visitId = await ctx.db.insert("fieldVisits", {
      issueId: args.issueId,
      fieldOfficerId: officer._id,
      fieldOfficerUserId: officer.userId,
      checkInTime: now,
      checkInLatitude,
      checkInLongitude,
      checkInAccuracy,
      checkInDistance,
      status: "active",
      verificationStatus: "requires_review",
      exceptionReason: finalExceptionReason,
      isExceptionVisit: true,
      isMockedCheckIn: args.isMocked === true ? true : undefined,
      createdAt: now,
      updatedAt: now,
    });

    const officerName = user.fullName || officer.fullName || "Field Officer";
    await ctx.db.insert("issueUpdates", {
      issueId: args.issueId,
      status: issue.status,
      comment: `Field Officer ${officerName} requested a site location exception (Requires Review).\nReason: ${finalExceptionReason}`,
      updatedBy: officer.userId,
      role: "field_officer",
      attachments: [],
      scope: "officer",
      createdAt: now,
    });

    if (issue.assignedUnitOfficer) {
      await ctx.db.insert("notifications", {
        userId: issue.assignedUnitOfficer,
        issueId: args.issueId,
        title: `Site Visit Exception Logged (${issue.issueCode})`,
        message: `Field Officer ${officerName} checked in under a location exception (Requires Review) on "${issue.title}": ${finalExceptionReason}`,
        type: "site_visit_exception",
        read: false,
        createdAt: now,
      });
    }

    await auditIssueActionMobile(ctx, {
      issue,
      performedByUserId: officer.userId,
      performerRole: "field_officer",
      action: "site_visit_exception_logged",
      actionCategory: "verification",
      newValue: {
        visitId: String(visitId),
        verificationStatus: "requires_review",
        checkInDistance,
      },
      reason: finalExceptionReason,
      description: `Location exception visit logged on issue ${issue.issueCode}: ${finalExceptionReason}`,
    });

    const createdVisit = await ctx.db.get(visitId);

    return {
      visitId,
      visit: createdVisit,
      distanceMeters: checkInDistance,
      verificationStatus: "requires_review",
    };
  },
});

export const cancelActiveVisit = mutation({
  args: {
    userId: v.id("users"),
    visitId: v.id("fieldVisits"),
    reason: v.string(),
  },

  handler: async (ctx, args) => {
    const cleanReason = args.reason
      .trim()
      .slice(0, SITE_VISIT_POLICY.MAX_EXCEPTION_TEXT_LENGTH);
    if (cleanReason.length < SITE_VISIT_POLICY.MIN_CANCELLATION_REASON_LENGTH) {
      throw new ConvexError(
        "Please provide a clear cancellation reason (at least 5 characters).",
      );
    }

    const visit = await ctx.db.get(args.visitId);
    if (!visit) {
      throw new ConvexError("Site visit record not found.");
    }

    if (visit.status !== "active") {
      throw new ConvexError("Only an active site visit can be cancelled.");
    }

    const issue = await ctx.db.get(visit.issueId);
    if (!issue) {
      throw new ConvexError("Associated issue not found.");
    }

    const user = await resolveAuthenticatedUser(ctx, args.userId);
    let actorRole = "field_officer";

    if (user.role === "field_officer") {
      const { officer } = await resolveApprovedFieldOfficer(ctx, args.userId);
      if (visit.fieldOfficerId !== officer._id) {
        throw new ConvexError(
          "Unauthorized: you cannot cancel another officer’s site visit.",
        );
      }
      actorRole = "field_officer";
    } else if (user.role === "unit_officer") {
      const { officer } = await resolveApprovedUnitOfficer(ctx, args.userId);
      if (!isUnitOfficerInJurisdiction(officer, issue)) {
        throw new ConvexError(
          "Unauthorized: issue is outside your jurisdiction.",
        );
      }
      actorRole = "unit_officer";
    } else if (user.role === "city_admin" || user.role === "admin") {
      if (user.role === "city_admin") {
        const cityAdmin = await ctx.db
          .query("cityAdmins")
          .withIndex("by_user", (q) => q.eq("userId", user._id))
          .unique();
        if (
          !cityAdmin ||
          String(cityAdmin.city ?? "")
            .trim()
            .toLowerCase() !==
            String(issue.city ?? "")
              .trim()
              .toLowerCase()
        ) {
          throw new ConvexError(
            "Unauthorized: issue is outside your assigned city.",
          );
        }
      }
      actorRole = user.role;
    } else {
      throw new ConvexError("Unauthorized: you cannot cancel site visits.");
    }

    const now = Date.now();
    await ctx.db.patch(visit._id, {
      status: "cancelled",
      cancellationReason: cleanReason,
      cancelledByUserId: user._id,
      cancelledByRole: actorRole,
      updatedAt: now,
    });

    const actorName = user.fullName || "Officer";
    await ctx.db.insert("issueUpdates", {
      issueId: issue._id,
      status: issue.status,
      comment: `Active site visit cancelled by ${actorName}.\nReason: ${cleanReason}`,
      updatedBy: user._id,
      role: actorRole === "system" ? "admin" : actorRole,
      attachments: [],
      scope: "officer",
      createdAt: now,
    });

    await auditIssueActionMobile(ctx, {
      issue,
      performedByUserId: user._id,
      performerRole: actorRole,
      action: "site_visit_cancelled",
      actionCategory: "issue",
      oldValue: {
        visitId: String(visit._id),
        status: visit.status,
      },
      newValue: {
        visitId: String(visit._id),
        status: "cancelled",
      },
      reason: cleanReason,
      description: `Site visit cancelled on issue ${issue.issueCode} by ${actorName}.`,
    });

    const updatedVisit = await ctx.db.get(visit._id);
    return {
      visitId: visit._id,
      visit: updatedVisit,
    };
  },
});

export const getActiveVisit = query({
  args: {
    userId: v.id("users"),
  },

  handler: async (ctx, args) => {
    const { officer } = await resolveApprovedFieldOfficer(ctx, args.userId);

    const activeVisit = await ctx.db
      .query("fieldVisits")
      .withIndex("by_officer_status", (q) =>
        q.eq("fieldOfficerId", officer._id).eq("status", "active"),
      )
      .first();

    if (!activeVisit) return null;

    const issue = await ctx.db.get(activeVisit.issueId);

    return {
      ...activeVisit,
      issueSummary: issue
        ? {
            _id: issue._id,
            issueCode: issue.issueCode,
            title: issue.title,
            status: issue.status,
            address: issue.address,
          }
        : null,
    };
  },
});

export const getActiveVisitForIssue = query({
  args: {
    userId: v.id("users"),
    issueId: v.id("issues"),
  },

  handler: async (ctx, args) => {
    const { officer } = await resolveApprovedFieldOfficer(ctx, args.userId);
    const issue = await ctx.db.get(args.issueId);

    if (!issue || issue.assignedFieldOfficer !== officer.userId) {
      return null;
    }

    const activeVisits = await ctx.db
      .query("fieldVisits")
      .withIndex("by_issue_status", (q) =>
        q.eq("issueId", args.issueId).eq("status", "active"),
      )
      .collect();

    const officerVisit =
      activeVisits.find((vRecord) => vRecord.fieldOfficerId === officer._id) ??
      null;
    return officerVisit;
  },
});

export const getIssueVisitHistory = query({
  args: {
    userId: v.id("users"),
    issueId: v.id("issues"),
  },

  handler: async (ctx, args) => {
    const issue = await ctx.db.get(args.issueId);
    if (!issue) {
      throw new ConvexError("Issue not found.");
    }

    const viewer = await resolveIssueVisitViewer(ctx, args.userId, issue);

    const allVisits = await ctx.db
      .query("fieldVisits")
      .withIndex("by_issue", (q) => q.eq("issueId", args.issueId))
      .collect();

    const visibleVisits =
      viewer.role === "field_officer" && viewer.fieldOfficer
        ? allVisits.filter(
            (vRecord) => vRecord.fieldOfficerId === viewer.fieldOfficer._id,
          )
        : allVisits;

    // Raw GPS coordinates are retained only for authorized officers inside this private query.
    return buildEnrichedIssueVisits(ctx, visibleVisits, true);
  },
});

export const getOfficerVisitHistory = query({
  args: {
    userId: v.id("users"),
    limit: v.optional(v.number()),
  },

  handler: async (ctx, args) => {
    const { officer } = await resolveApprovedFieldOfficer(ctx, args.userId);
    const maxItems = Math.min(Math.max(args.limit ?? 50, 1), 100);

    const visits = await ctx.db
      .query("fieldVisits")
      .withIndex("by_officer", (q) => q.eq("fieldOfficerId", officer._id))
      .order("desc")
      .take(maxItems);

    const enriched = await Promise.all(
      visits.map(async (visit) => {
        const issue = await ctx.db.get(visit.issueId);
        return {
          ...visit,
          issueSummary: issue
            ? {
                _id: issue._id,
                issueCode: issue.issueCode,
                title: issue.title,
                status: issue.status,
                address: issue.address,
              }
            : null,
        };
      }),
    );

    return enriched;
  },
});

export const getIssueVisitSummary = query({
  args: {
    userId: v.id("users"),
    issueId: v.id("issues"),
  },

  handler: async (ctx, args) => {
    const issue = await ctx.db.get(args.issueId);
    if (!issue) {
      throw new ConvexError("Issue not found.");
    }

    const viewer = await resolveIssueVisitViewer(ctx, args.userId, issue);

    const allVisits = await ctx.db
      .query("fieldVisits")
      .withIndex("by_issue", (q) => q.eq("issueId", args.issueId))
      .collect();

    const visibleVisits =
      viewer.role === "field_officer" && viewer.fieldOfficer
        ? allVisits.filter(
            (vRecord) => vRecord.fieldOfficerId === viewer.fieldOfficer._id,
          )
        : allVisits;

    // Redact raw officer lat/lng from summary payload; expose distances, times, and statuses only.
    const enrichedVisits = await buildEnrichedIssueVisits(
      ctx,
      visibleVisits,
      false,
    );

    let completedVisits = 0;
    let activeVisits = 0;
    let cancelledVisits = 0;
    let verifiedVisits = 0;
    let requiresReviewVisits = 0;
    let totalDurationMs = 0;

    for (const vRecord of enrichedVisits) {
      if (vRecord.status === "completed") completedVisits += 1;
      else if (vRecord.status === "active") activeVisits += 1;
      else if (vRecord.status === "cancelled") cancelledVisits += 1;

      if (vRecord.verificationStatus === "verified") verifiedVisits += 1;
      else if (vRecord.verificationStatus === "requires_review")
        requiresReviewVisits += 1;

      if (
        typeof vRecord.duration === "number" &&
        vRecord.status === "completed"
      ) {
        totalDurationMs += vRecord.duration;
      }
    }

    const latestVisit =
      enrichedVisits.length > 0
        ? enrichedVisits[enrichedVisits.length - 1]
        : null;
    const activeVisit =
      enrichedVisits.find((vRecord) => vRecord.status === "active") ?? null;

    return {
      issueId: args.issueId,
      totalVisits: enrichedVisits.length,
      completedVisits,
      activeVisits,
      cancelledVisits,
      verifiedVisits,
      requiresReviewVisits,
      totalDurationMs,
      hasActiveVisit: activeVisit !== null,
      activeVisit,
      latestVisit,
      visits: enrichedVisits,
    };
  },
});
