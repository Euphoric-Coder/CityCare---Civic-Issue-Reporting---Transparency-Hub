import { requireApprovedFieldOfficer } from "./officerAuth";
import { v, ConvexError } from "convex/values";
import { mutation, query } from "./_generated/server";
import { auditIssueActionMobile } from "./mobileAuditLogger";
import { evaluateIssueVisitCompliance, resolveApprovedFieldOfficer } from "./fieldVisits";
import { evaluateIssueChecklistCompliance, markChecklistSubmitted } from "./workChecklists";
import {
  resolveEffectiveVisitVerification,
  resolveIssueWorkCycle,
  SITE_VISIT_POLICY
} from "./lib/siteVisitConfig";
import {
  WORK_CHECKLIST_POLICY,
  validateEvidenceReuseEligibility
} from "./lib/checklistConfig";
const getFieldOfficerByUserId = query({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const officer = await ctx.db.query("fieldOfficers").withIndex("by_user", (q) => q.eq("userId", args.userId)).unique();
    if (!officer) return null;
    let profilePictureUrl = null;
    if (officer.profilePicture) {
      profilePictureUrl = await ctx.storage.getUrl(officer.profilePicture);
    }
    return {
      ...officer,
      profilePictureUrl
    };
  }
});
const updateFieldOfficerProfilePicture = mutation({
  args: {
    userId: v.id("users"),
    profilePicture: v.optional(v.id("_storage"))
  },
  handler: async (ctx, args) => {
    const officer = await ctx.db.query("fieldOfficers").withIndex("by_user", (q) => q.eq("userId", args.userId)).unique();
    if (!officer) throw new Error("Field Officer not found");
    if (officer.profilePicture) {
      await ctx.storage.delete(officer.profilePicture);
    }
    await ctx.db.patch(officer._id, {
      profilePicture: args.profilePicture
    });
    return { success: true };
  }
});
const getFieldOfficerIssues = query({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    await requireApprovedFieldOfficer(ctx, args.userId);
    const officer = await ctx.db.query("fieldOfficers").withIndex("by_user", (q) => q.eq("userId", args.userId)).unique();
    if (!officer) return [];
    const issues = await ctx.db.query("issues").withIndex("by_assigned_field_officer", (q) => q.eq("assignedFieldOfficer", officer.userId)).collect();
    const validIssues = issues.filter(Boolean);
    const enrichedIssues = await Promise.all(
      validIssues.map(async (issue) => {
        if (!issue) return null;
        const citizen = await ctx.db.query("citizens").withIndex("by_user", (q) => q.eq("userId", issue.reportedBy)).unique();
        const photoUrl = await Promise.all(
          (issue.photos || []).map(async (fileId) => {
            const url = await ctx.storage.getUrl(fileId);
            return url;
          })
        );
        let videoUrl = null;
        if (issue.videos) {
          videoUrl = await ctx.storage.getUrl(issue.videos);
        }
        return {
          ...issue,
          photoUrl,
          videoUrl,
          citizenDetails: {
            fullName: citizen?.fullName ?? "Unknown",
            email: citizen?.email ?? "N/A",
            phone: citizen?.phone ?? "N/A"
          }
        };
      })
    );
    return enrichedIssues.filter(Boolean);
  }
});
const getIssueById = query({
  args: {
    userId: v.id("users"),
    issueId: v.id("issues")
  },
  handler: async (ctx, args) => {
    await requireApprovedFieldOfficer(ctx, args.userId);
    const issue = await ctx.db.get(args.issueId);
    if (!issue) return null;
    const citizen = await ctx.db.query("citizens").withIndex("by_user", (q) => q.eq("userId", issue.reportedBy)).unique();
    let fieldOfficerDetails = null;
    if (issue.assignedFieldOfficer) {
      const fo = await ctx.db.query("fieldOfficers").withIndex("by_user", (q) => q.eq("userId", issue.assignedFieldOfficer)).unique();
      if (fo) {
        const foUser = await ctx.db.get(fo.userId);
        fieldOfficerDetails = {
          _id: fo._id,
          userId: fo.userId,
          fullName: foUser?.fullName || fo.fullName,
          email: fo.email,
          phone: fo.phone,
          rating: fo.rating,
          efficiencyScore: fo.efficiencyScore,
          currentActiveIssues: fo.currentActiveIssues,
          maxIssueCapacity: fo.maxIssueCapacity,
          workloadPercentage: fo.currentActiveIssues / fo.maxIssueCapacity * 100,
          specialisations: fo.specialisations
        };
      }
    }
    const photoUrl = await Promise.all(
      (issue.photos || []).map(async (fileId) => {
        const url = await ctx.storage.getUrl(fileId);
        return url;
      })
    );
    const beforePhotos = await Promise.all(
      (issue.beforePhotos || []).map(async (fileId) => {
        const url = await ctx.storage.getUrl(fileId);
        return url;
      })
    );
    const afterPhotos = await Promise.all(
      (issue.afterPhotos || []).map(async (fileId) => {
        const url = await ctx.storage.getUrl(fileId);
        return url;
      })
    );
    let videoUrl = null;
    if (issue.videos) {
      videoUrl = await ctx.storage.getUrl(issue.videos);
    }
    const currentWorkCycle = resolveIssueWorkCycle(issue);
    let resolvedDraft = null;
    if (issue.verificationDraft && issue.verificationDraft.workCycle === currentWorkCycle) {
      const [draftBeforeUrls, draftAfterUrls, cycleEvs] = await Promise.all([
        Promise.all((issue.verificationDraft.beforePhotos || []).map((id) => ctx.storage.getUrl(id))),
        Promise.all((issue.verificationDraft.afterPhotos || []).map((id) => ctx.storage.getUrl(id))),
        ctx.db.query("issueEvidence").withIndex("by_issue_cycle", (q) => q.eq("issueId", issue._id).eq("workCycle", currentWorkCycle)).collect()
      ]);
      const buildDraftMeta = (ids, role) => {
        const fallbackSource = role === "before" ? issue.verificationDraft?.beforeSource : issue.verificationDraft?.afterSource;
        const fallbackItemId = role === "before" ? issue.verificationDraft?.beforeChecklistItemId : issue.verificationDraft?.afterChecklistItemId;
        return (ids || []).map((id) => {
          const sid = String(id);
          const ev =
            cycleEvs.find(
              (e) => String(e.storageId) === sid && (e.evidenceScope ?? "field_verification") === "field_verification" && e.evidenceType === role && e.uploadStatus === "attached"
            ) ?? cycleEvs.find((e) => String(e.storageId) === sid && e.uploadStatus === "attached");
          return {
            storageId: sid,
            evidenceSource: ev?.evidenceSource ?? fallbackSource ?? "camera",
            checklistItemId: ev?.checklistItemId ?? fallbackItemId ?? void 0,
            caption: ev?.caption ?? void 0,
            attachedAt: ev?.attachedAt ?? ev?.authorizedAt ?? void 0,
            isReusedReference: Boolean(ev?.isReusedReference)
          };
        });
      };
      resolvedDraft = {
        ...issue.verificationDraft,
        beforePhotoUrls: draftBeforeUrls,
        afterPhotoUrls: draftAfterUrls,
        beforePhotoMeta: buildDraftMeta(issue.verificationDraft.beforePhotos, "before"),
        afterPhotoMeta: buildDraftMeta(issue.verificationDraft.afterPhotos, "after")
      };
    }
    return {
      ...issue,
      workCycle: currentWorkCycle,
      verificationDraft: resolvedDraft,
      citizenDetails: {
        fullName: citizen?.fullName ?? "Unknown",
        email: citizen?.email ?? "N/A",
        phone: citizen?.phone ?? "N/A"
      },
      photoUrl,
      beforePhotos,
      beforePhotosId: issue.beforePhotos,
      afterPhotos,
      afterPhotosId: issue.afterPhotos,
      videoUrl,
      fieldOfficerDetails
    };
  }
});
const authorizeResolutionUpload = mutation({
  args: {
    userId: v.id("users"),
    issueId: v.id("issues"),
    evidenceType: v.union(v.literal("before"), v.literal("after")),
    evidenceSource: v.optional(v.union(v.literal("camera"), v.literal("gallery")))
  },
  handler: async (ctx, args) => {
    const { user, officer } = await resolveApprovedFieldOfficer(ctx, args.userId);
    const issue = await ctx.db.get(args.issueId);
    if (!issue) {
      throw new ConvexError("Issue not found.");
    }
    const compliance = await evaluateIssueVisitCompliance(ctx, {
      issue,
      officerUserId: user._id,
      officerProfileId: officer._id
    });
    if (!compliance.actions.uploadEvidence.allowed) {
      throw new ConvexError(compliance.actions.uploadEvidence.message);
    }
    const checklistGate = await evaluateIssueChecklistCompliance(ctx, {
      issue,
      context: "evidence"
    });
    if (!checklistGate.compliance.canUploadEvidence) {
      throw new ConvexError(
        checklistGate.compliance.blockingReasons[0] || "An approved Work Checklist is required before authorizing evidence uploads."
      );
    }
    const activeVisit = compliance.activeVisit;
    if (!activeVisit) {
      throw new ConvexError(
        "An active work-related site visit is required before authorizing evidence uploads."
      );
    }
    const now = Date.now();
    const expiresAt = now + SITE_VISIT_POLICY.EVIDENCE_UPLOAD_AUTH_TTL_MS;
    const workCycle = compliance.workCycle;
    const maxPhotos = args.evidenceType === "before" ? WORK_CHECKLIST_POLICY.MAX_VERIFICATION_BEFORE_PHOTOS : WORK_CHECKLIST_POLICY.MAX_VERIFICATION_AFTER_PHOTOS;
    const currentSectionPhotos = issue.verificationDraft && issue.verificationDraft.workCycle === workCycle ? (args.evidenceType === "before" ? issue.verificationDraft.beforePhotos ?? [] : issue.verificationDraft.afterPhotos ?? []) : [];
    if (currentSectionPhotos.length >= maxPhotos) {
      throw new ConvexError(`Maximum of ${maxPhotos} ${args.evidenceType}-work photographs reached for this section.`);
    }
    if (typeof issue.workCycle !== "number") {
      await ctx.db.patch(issue._id, { workCycle });
    }
    const evidenceId = await ctx.db.insert("issueEvidence", {
      issueId: issue._id,
      visitId: activeVisit._id,
      fieldOfficerId: officer._id,
      fieldOfficerUserId: officer.userId,
      workCycle,
      evidenceScope: "field_verification",
      evidenceType: args.evidenceType,
      evidenceSource: args.evidenceSource ?? "camera",
      isReusedReference: false,
      uploadStatus: "authorized",
      authorizedAt: now,
      expiresAt,
      retryCount: 0
    });
    const uploadUrl = await ctx.storage.generateUploadUrl();
    return {
      evidenceId,
      uploadUrl,
      visitId: activeVisit._id,
      workCycle,
      authorizedAt: now,
      expiresAt
    };
  }
});
const retryResolutionUploadUrl = mutation({
  args: {
    userId: v.id("users"),
    evidenceId: v.id("issueEvidence")
  },
  handler: async (ctx, args) => {
    const { user, officer } = await resolveApprovedFieldOfficer(ctx, args.userId);
    const evidence = await ctx.db.get(args.evidenceId);
    if (!evidence) {
      throw new ConvexError("Upload authorization record not found.");
    }
    if (evidence.fieldOfficerId !== officer._id || evidence.fieldOfficerUserId !== user._id) {
      throw new ConvexError("Unauthorized: you cannot retry another officer\u2019s evidence upload.");
    }
    if (evidence.uploadStatus !== "authorized") {
      throw new ConvexError(
        "This evidence upload is no longer pending and cannot be retried to upload new files."
      );
    }
    const issue = await ctx.db.get(evidence.issueId);
    if (!issue) {
      throw new ConvexError("Associated issue not found.");
    }
    if (!issue.assignedFieldOfficer || issue.assignedFieldOfficer !== officer.userId) {
      throw new ConvexError("Unauthorized: this issue is no longer assigned to you.");
    }
    const currentCycle = resolveIssueWorkCycle(issue);
    if (evidence.workCycle !== currentCycle) {
      throw new ConvexError("Upload authorization expired because a new work cycle has begun.");
    }
    const boundVisit = await ctx.db.get(evidence.visitId);
    if (!boundVisit || boundVisit.status === "cancelled" || resolveEffectiveVisitVerification(boundVisit).hasRejectedReview) {
      throw new ConvexError("The site visit backing this upload authorization is no longer valid.");
    }
    const now = Date.now();
    if (now > evidence.expiresAt) {
      throw new ConvexError(
        "The retry window for this upload has expired. Start a valid work visit to authorize new uploads."
      );
    }
    if ((evidence.retryCount ?? 0) >= SITE_VISIT_POLICY.MAX_EVIDENCE_UPLOAD_RETRIES) {
      throw new ConvexError("Maximum upload retries exceeded for this evidence item.");
    }
    await ctx.db.patch(evidence._id, {
      retryCount: (evidence.retryCount ?? 0) + 1
    });
    const uploadUrl = await ctx.storage.generateUploadUrl();
    return {
      evidenceId: evidence._id,
      uploadUrl,
      workCycle: currentCycle,
      retryCount: (evidence.retryCount ?? 0) + 1,
      expiresAt: evidence.expiresAt
    };
  }
});
const attachResolutionEvidence = mutation({
  args: {
    userId: v.id("users"),
    issueId: v.id("issues"),
    evidenceId: v.id("issueEvidence"),
    storageId: v.id("_storage"),
    coordinates: v.optional(
      v.object({
        latitude: v.number(),
        longitude: v.number()
      })
    )
  },
  handler: async (ctx, args) => {
    const { user, officer } = await resolveApprovedFieldOfficer(ctx, args.userId);
    const issue = await ctx.db.get(args.issueId);
    if (!issue) {
      throw new ConvexError("Issue not found.");
    }
    if (!issue.assignedFieldOfficer || issue.assignedFieldOfficer !== officer.userId) {
      throw new ConvexError("Unauthorized: this issue is not assigned to you.");
    }
    const normalizedStatus = String(issue.status ?? "").trim().toLowerCase();
    if (!["in_progress", "rework_required", "rework_requested", "reopened"].includes(normalizedStatus)) {
      throw new ConvexError(`Evidence cannot be attached while issue status is "${issue.status}".`);
    }
    const evidence = await ctx.db.get(args.evidenceId);
    if (!evidence) {
      throw new ConvexError("Missing server upload authorization for this evidence item.");
    }
    if (evidence.issueId !== issue._id || evidence.fieldOfficerId !== officer._id || evidence.fieldOfficerUserId !== user._id) {
      throw new ConvexError("Unauthorized evidence attachment reference.");
    }
    if (evidence.uploadStatus !== "authorized") {
      throw new ConvexError("This upload authorization has already been used or revoked.");
    }
    const currentCycle = resolveIssueWorkCycle(issue);
    if (evidence.workCycle !== currentCycle) {
      throw new ConvexError("Stale upload authorization from a previous work cycle.");
    }
    const now = Date.now();
    if (now > evidence.expiresAt) {
      throw new ConvexError("Upload authorization window has expired.");
    }
    const boundVisit = await ctx.db.get(evidence.visitId);
    if (!boundVisit || boundVisit.issueId !== issue._id || boundVisit.fieldOfficerId !== officer._id || boundVisit.status === "cancelled" || resolveEffectiveVisitVerification(boundVisit).hasRejectedReview) {
      throw new ConvexError("The site visit authorizing this upload is no longer valid.");
    }
    if (SITE_VISIT_POLICY.ENFORCE_CHECKIN_FOR_EVIDENCE_UPLOAD && boundVisit.status !== "completed") {
      const compliance = await evaluateIssueVisitCompliance(ctx, {
        issue,
        officerUserId: user._id,
        officerProfileId: officer._id
      });
      if (!compliance.actions.uploadEvidence.allowed) {
        throw new ConvexError(compliance.actions.uploadEvidence.message);
      }
    }
    const storageMeta = await ctx.db.system.get(args.storageId);
    if (!storageMeta) {
      throw new ConvexError("Uploaded storage object was not found.");
    }
    const mime = String(storageMeta.contentType ?? "").toLowerCase();
    if (mime && !WORK_CHECKLIST_POLICY.ALLOWED_EVIDENCE_MIME_TYPES.includes(mime)) {
      throw new ConvexError("Unsupported image format uploaded.");
    }
    if (typeof storageMeta.size === "number" && storageMeta.size > WORK_CHECKLIST_POLICY.MAX_EVIDENCE_FILE_SIZE_BYTES) {
      throw new ConvexError("Uploaded image exceeds maximum size limit.");
    }
    const duplicateStorageUse = await ctx.db.query("issueEvidence").withIndex("by_storage", (q) => q.eq("storageId", args.storageId)).first();
    if (duplicateStorageUse && duplicateStorageUse._id !== evidence._id && duplicateStorageUse.uploadStatus === "attached" && (String(duplicateStorageUse.issueId) !== String(issue._id) || duplicateStorageUse.evidenceScope !== "checklist_item")) {
      throw new ConvexError("This storage object is already attached to another evidence record.");
    }
    const existingDraft = issue.verificationDraft && issue.verificationDraft.workCycle === currentCycle ? issue.verificationDraft : {
      workCycle: currentCycle,
      notes: void 0,
      beforePhotos: void 0,
      afterPhotos: void 0,
      beforeLocation: void 0,
      afterLocation: void 0,
      beforeSource: void 0,
      afterSource: void 0,
      beforeChecklistItemId: void 0,
      afterChecklistItemId: void 0,
      updatedAt: now
    };
    const currentBefore = existingDraft.beforePhotos ?? [];
    const currentAfter = existingDraft.afterPhotos ?? [];
    const sid = String(args.storageId);
    const maxPhotos = evidence.evidenceType === "before" ? WORK_CHECKLIST_POLICY.MAX_VERIFICATION_BEFORE_PHOTOS : WORK_CHECKLIST_POLICY.MAX_VERIFICATION_AFTER_PHOTOS;
    const targetList = evidence.evidenceType === "before" ? currentBefore : currentAfter;
    const oppositeList = evidence.evidenceType === "before" ? currentAfter : currentBefore;
    if (oppositeList.map(String).includes(sid)) {
      throw new ConvexError("Cannot attach the same photograph as both Before Work and After Work evidence.");
    }
    const alreadyInTarget = targetList.map(String).includes(sid);
    if (!alreadyInTarget && targetList.length >= maxPhotos) {
      throw new ConvexError(`Maximum of ${maxPhotos} ${evidence.evidenceType}-work photographs reached.`);
    }
    await ctx.db.patch(evidence._id, {
      storageId: args.storageId,
      uploadStatus: "attached",
      attachedAt: now,
      contentType: mime || void 0,
      fileSizeBytes: typeof storageMeta.size === "number" ? storageMeta.size : void 0
    });
    const nextTargetList = alreadyInTarget ? targetList : [...targetList, args.storageId];
    const nextDraft = {
      ...existingDraft,
      workCycle: currentCycle,
      beforePhotos: evidence.evidenceType === "before" ? nextTargetList : existingDraft.beforePhotos,
      afterPhotos: evidence.evidenceType === "after" ? nextTargetList : existingDraft.afterPhotos,
      beforeSource: evidence.evidenceType === "before" ? evidence.evidenceSource ?? "camera" : existingDraft.beforeSource,
      afterSource: evidence.evidenceType === "after" ? evidence.evidenceSource ?? "camera" : existingDraft.afterSource,
      beforeChecklistItemId: evidence.evidenceType === "before" ? void 0 : existingDraft.beforeChecklistItemId,
      afterChecklistItemId: evidence.evidenceType === "after" ? void 0 : existingDraft.afterChecklistItemId,
      beforeLocation: evidence.evidenceType === "before" && args.coordinates ? args.coordinates : existingDraft.beforeLocation,
      afterLocation: evidence.evidenceType === "after" && args.coordinates ? args.coordinates : existingDraft.afterLocation,
      updatedAt: now
    };
    await ctx.db.patch(issue._id, {
      workCycle: currentCycle,
      verificationDraft: nextDraft
    });
    const imageUrl = await ctx.storage.getUrl(args.storageId);
    return {
      evidenceId: evidence._id,
      storageId: args.storageId,
      url: imageUrl,
      evidenceType: evidence.evidenceType,
      visitId: evidence.visitId,
      workCycle: currentCycle,
      attachedAt: now
    };
  }
});
async function attachExistingVerificationSelectionBatch(ctx, params) {
  const { user, officer } = await resolveApprovedFieldOfficer(ctx, params.userId);
  const issue = await ctx.db.get(params.issueId);
  if (!issue) throw new ConvexError("Issue not found.");
  if (!issue.assignedFieldOfficer || String(issue.assignedFieldOfficer) !== String(officer.userId)) {
    throw new ConvexError("Unauthorized: this issue is not assigned to you.");
  }
  const compliance = await evaluateIssueVisitCompliance(ctx, {
    issue,
    officerUserId: user._id,
    officerProfileId: officer._id
  });
  if (!compliance.actions.uploadEvidence.allowed || !compliance.activeVisit) {
    throw new ConvexError(
      compliance.actions.uploadEvidence.message || "An active verified work visit is required before selecting verification evidence."
    );
  }
  const checklistGate = await evaluateIssueChecklistCompliance(ctx, {
    issue,
    context: "evidence"
  });
  if (!checklistGate.compliance.canUploadEvidence) {
    throw new ConvexError(
      checklistGate.compliance.blockingReasons[0] || "An approved Work Checklist is required before preparing verification evidence."
    );
  }
  const uniqueInputIds = [];
  const seenInput = /* @__PURE__ */ new Set();
  for (const id of params.storageIds) {
    const s = String(id);
    if (!seenInput.has(s)) {
      seenInput.add(s);
      uniqueInputIds.push(id);
    }
  }
  if (uniqueInputIds.length === 0) {
    throw new ConvexError("Select at least one photograph to attach.");
  }
  const currentCycle = compliance.workCycle;
  const maxPhotos = params.role === "before" ? WORK_CHECKLIST_POLICY.MAX_VERIFICATION_BEFORE_PHOTOS : WORK_CHECKLIST_POLICY.MAX_VERIFICATION_AFTER_PHOTOS;
  const [allIssueEvidences, allChecklistEvidences] = await Promise.all([
    ctx.db.query("issueEvidence").withIndex("by_issue", (q) => q.eq("issueId", issue._id)).collect(),
    ctx.db.query("checklistEvidence").withIndex("by_issue", (q) => q.eq("issueId", issue._id)).collect()
  ]);
  const isReworkCycle = currentCycle > 1 || String(issue.status ?? "").toLowerCase() === "rework_required" || Boolean(issue.lastReworkRequestedAt);
  const existingDraft = issue.verificationDraft && issue.verificationDraft.workCycle === currentCycle ? issue.verificationDraft : {
    workCycle: currentCycle,
    notes: void 0,
    beforePhotos: void 0,
    afterPhotos: void 0,
    beforeLocation: void 0,
    afterLocation: void 0,
    beforeSource: void 0,
    afterSource: void 0,
    beforeChecklistItemId: void 0,
    afterChecklistItemId: void 0,
    updatedAt: Date.now()
  };
  const currentTargetIds = params.role === "before" ? existingDraft.beforePhotos ?? [] : existingDraft.afterPhotos ?? [];
  const oppositeDraftIds = (params.role === "before" ? existingDraft.afterPhotos ?? [] : existingDraft.beforePhotos ?? []).map(String);
  const remainingCapacity = Math.max(0, maxPhotos - currentTargetIds.length);
  if (uniqueInputIds.length > remainingCapacity) {
    throw new ConvexError(`Only ${remainingCapacity} more ${params.role}-work photograph(s) can be added (maximum ${maxPhotos}).`);
  }
  const runningTargetIds = currentTargetIds.map(String);
  const validatedEntries = [];
  for (const storageId of uniqueInputIds) {
    const sid = String(storageId);
    const matchedEv = allIssueEvidences.find(
      (e) => String(e.storageId) === sid && (e.uploadStatus === "attached" || e.uploadStatus === "superseded")
    );
    const matchedCe = allChecklistEvidences.find(
      (e) => String(e.storageId) === sid && e.status === "active"
    );
    const inLegacyBefore = (issue.beforePhotos ?? []).map(String).includes(sid);
    const inLegacyAfter = (issue.afterPhotos ?? []).map(String).includes(sid);
    if (!matchedEv && !matchedCe && !inLegacyBefore && !inLegacyAfter) {
      throw new ConvexError("Unauthorized evidence reference: selected photograph does not belong to this issue.");
    }
    const candidateType = matchedEv ? matchedEv.evidenceType : matchedCe ? matchedCe.evidenceType : inLegacyBefore ? "before" : "after";
    const candidateCycle = matchedEv?.workCycle ?? matchedCe?.workCycle ?? currentCycle;
    const check = validateEvidenceReuseEligibility({
      targetIssueId: String(issue._id),
      targetWorkCycle: currentCycle,
      isReworkCycle,
      reworkReasons: issue.reworkReasons ?? [],
      targetUsage: params.role === "before" ? "verification_before" : "verification_after",
      existingTargetStorageIds: runningTargetIds,
      contradictoryStorageIds: oppositeDraftIds,
      maxPhotos,
      candidate: {
        issueId: String(issue._id),
        workCycle: candidateCycle,
        storageId: sid,
        evidenceType: candidateType,
        uploadStatus: matchedEv?.uploadStatus ?? "attached"
      }
    });
    if (!check.eligible) {
      throw new ConvexError(check.reason || "Selected photograph is not eligible for reuse.");
    }
    const sourceTag = check.isHistoricalCarryForward ? "rework_carry_forward" : matchedCe ? "existing_checklist" : "existing_verification";
    runningTargetIds.push(sid);
    validatedEntries.push({ storageId, matchedEv, matchedCe, candidateCycle, sourceTag });
  }
  const now = Date.now();
  const addedResults = [];
  for (const entry of validatedEntries) {
    const refId = await ctx.db.insert("issueEvidence", {
      issueId: issue._id,
      visitId: compliance.activeVisit._id,
      fieldOfficerId: officer._id,
      fieldOfficerUserId: user._id,
      workCycle: currentCycle,
      evidenceScope: "field_verification",
      evidenceType: params.role,
      evidenceSource: entry.sourceTag,
      checklistId: entry.matchedCe?.checklistId ?? entry.matchedEv?.checklistId,
      checklistItemId: entry.matchedCe?.checklistItemId ?? entry.matchedEv?.checklistItemId,
      caption: entry.matchedCe?.caption ?? entry.matchedEv?.caption,
      isReusedReference: true,
      reusedFromEvidenceId: entry.matchedEv?._id,
      storageId: entry.storageId,
      uploadStatus: "attached",
      authorizedAt: now,
      attachedAt: now,
      expiresAt: now + SITE_VISIT_POLICY.EVIDENCE_UPLOAD_AUTH_TTL_MS,
      retryCount: 0
    });
    const imageUrl = await ctx.storage.getUrl(entry.storageId);
    addedResults.push({
      evidenceId: refId,
      storageId: entry.storageId,
      url: imageUrl,
      evidenceSource: entry.sourceTag,
      checklistItemId: entry.matchedCe?.checklistItemId ?? entry.matchedEv?.checklistItemId ?? null
    });
  }
  const nextTargetStorageIds = [...currentTargetIds, ...validatedEntries.map((v2) => v2.storageId)];
  const lastEntry = validatedEntries[validatedEntries.length - 1];
  const nextDraft = {
    ...existingDraft,
    workCycle: currentCycle,
    beforePhotos: params.role === "before" ? nextTargetStorageIds : existingDraft.beforePhotos,
    afterPhotos: params.role === "after" ? nextTargetStorageIds : existingDraft.afterPhotos,
    beforeSource: params.role === "before" ? existingDraft.beforeSource ?? lastEntry.sourceTag : existingDraft.beforeSource,
    afterSource: params.role === "after" ? existingDraft.afterSource ?? lastEntry.sourceTag : existingDraft.afterSource,
    beforeChecklistItemId: params.role === "before" ? existingDraft.beforeChecklistItemId ?? lastEntry.matchedCe?.checklistItemId ?? lastEntry.matchedEv?.checklistItemId : existingDraft.beforeChecklistItemId,
    afterChecklistItemId: params.role === "after" ? existingDraft.afterChecklistItemId ?? lastEntry.matchedCe?.checklistItemId ?? lastEntry.matchedEv?.checklistItemId : existingDraft.afterChecklistItemId,
    beforeLocation: params.role === "before" && params.coordinates ? params.coordinates : existingDraft.beforeLocation,
    afterLocation: params.role === "after" && params.coordinates ? params.coordinates : existingDraft.afterLocation,
    updatedAt: now
  };
  await ctx.db.patch(issue._id, {
    workCycle: currentCycle,
    verificationDraft: nextDraft
  });
  await auditIssueActionMobile(ctx, {
    issue,
    performedByUserId: user._id,
    performerRole: "field_officer",
    action: "verification_existing_evidence_selected",
    actionCategory: "verification",
    newValue: {
      role: params.role,
      storageIds: validatedEntries.map((v2) => String(v2.storageId)),
      addedCount: validatedEntries.length
    },
    description: `Selected ${validatedEntries.length} existing photo(s) as ${params.role} verification evidence for ${issue.issueCode} without duplicating storage.`
  });
  return {
    added: addedResults,
    totalInSection: nextTargetStorageIds.length
  };
}
const selectExistingEvidenceForVerification = mutation({
  args: {
    userId: v.id("users"),
    issueId: v.id("issues"),
    role: v.union(v.literal("before"), v.literal("after")),
    storageId: v.id("_storage"),
    coordinates: v.optional(v.object({ latitude: v.number(), longitude: v.number() }))
  },
  handler: async (ctx, args) => {
    const res = await attachExistingVerificationSelectionBatch(ctx, {
      userId: args.userId,
      issueId: args.issueId,
      role: args.role,
      storageIds: [args.storageId],
      coordinates: args.coordinates
    });
    return res.added[0];
  }
});
const selectMultipleExistingEvidenceForVerification = mutation({
  args: {
    userId: v.id("users"),
    issueId: v.id("issues"),
    role: v.union(v.literal("before"), v.literal("after")),
    storageIds: v.array(v.id("_storage")),
    coordinates: v.optional(v.object({ latitude: v.number(), longitude: v.number() }))
  },
  handler: async (ctx, args) => attachExistingVerificationSelectionBatch(ctx, args)
});
const removeVerificationDraftEvidence = mutation({
  args: {
    userId: v.id("users"),
    issueId: v.id("issues"),
    role: v.union(v.literal("before"), v.literal("after")),
    storageId: v.optional(v.id("_storage")),
    storageIds: v.optional(v.array(v.id("_storage")))
  },
  handler: async (ctx, args) => {
    const { user, officer } = await resolveApprovedFieldOfficer(ctx, args.userId);
    const issue = await ctx.db.get(args.issueId);
    if (!issue) throw new ConvexError("Issue not found.");
    if (!issue.assignedFieldOfficer || String(issue.assignedFieldOfficer) !== String(officer.userId)) {
      throw new ConvexError("Unauthorized: issue not assigned to you.");
    }
    const currentCycle = resolveIssueWorkCycle(issue);
    const cycleEvs = await ctx.db.query("issueEvidence").withIndex("by_issue_cycle", (q) => q.eq("issueId", issue._id).eq("workCycle", currentCycle)).collect();
    const currentDraftIds = issue.verificationDraft && issue.verificationDraft.workCycle === currentCycle ? (args.role === "before" ? issue.verificationDraft.beforePhotos ?? [] : issue.verificationDraft.afterPhotos ?? []) : [];
    const explicitRemoveIds = [...args.storageId ? [args.storageId] : [], ...args.storageIds ?? []];
    const removeSet = explicitRemoveIds.length > 0 ? new Set(explicitRemoveIds.map(String)) : new Set(currentDraftIds.map(String));
    for (const ev of cycleEvs) {
      if ((ev.evidenceScope ?? "field_verification") === "field_verification" && ev.evidenceType === args.role && ev.uploadStatus === "attached" && (!ev.storageId || removeSet.has(String(ev.storageId)))) {
        await ctx.db.patch(ev._id, { uploadStatus: ev.isReusedReference ? "superseded" : "revoked" });
      }
    }
    const remainingDraftIds = explicitRemoveIds.length > 0 ? currentDraftIds.filter((id) => !removeSet.has(String(id))) : [];
    if (issue.verificationDraft && issue.verificationDraft.workCycle === currentCycle) {
      await ctx.db.patch(issue._id, {
        verificationDraft: {
          ...issue.verificationDraft,
          beforePhotos: args.role === "before" ? (remainingDraftIds.length > 0 ? remainingDraftIds : void 0) : issue.verificationDraft.beforePhotos,
          afterPhotos: args.role === "after" ? (remainingDraftIds.length > 0 ? remainingDraftIds : void 0) : issue.verificationDraft.afterPhotos,
          beforeSource: args.role === "before" && remainingDraftIds.length === 0 ? void 0 : issue.verificationDraft.beforeSource,
          afterSource: args.role === "after" && remainingDraftIds.length === 0 ? void 0 : issue.verificationDraft.afterSource,
          beforeChecklistItemId: args.role === "before" && remainingDraftIds.length === 0 ? void 0 : issue.verificationDraft.beforeChecklistItemId,
          afterChecklistItemId: args.role === "after" && remainingDraftIds.length === 0 ? void 0 : issue.verificationDraft.afterChecklistItemId,
          updatedAt: Date.now()
        }
      });
    }
    const deletedStorageIds = [];
    const issueChecklists = await ctx.db.query("issueChecklists").withIndex("by_issue", (q) => q.eq("issueId", issue._id)).collect();
    const updatedIssue = await ctx.db.get(issue._id);
    for (const sid of removeSet) {
      const hasActiveChecklistEv = (await ctx.db.query("checklistEvidence").withIndex("by_storage", (q) => q.eq("storageId", sid)).collect()).some((r) => r.status === "active");
      const hasChecklistArrayRef = issueChecklists.some((chk) =>
        (chk.items ?? []).some(
          (it) =>
            (it.attachments ?? []).some((a) => String(a.storageId) === sid) ||
            (it.linkedBeforeStorageIds ?? []).map(String).includes(sid) ||
            (it.linkedAfterStorageIds ?? []).map(String).includes(sid) ||
            (it.linkedEvidenceStorageIds ?? []).map(String).includes(sid)
        )
      );
      const otherStorageEv = await ctx.db.query("issueEvidence").withIndex("by_storage", (q) => q.eq("storageId", sid)).collect();
      const hasOtherIssueEv = otherStorageEv.some((ev) => ev.uploadStatus === "attached" || ev.uploadStatus === "superseded");
      const stillOnIssueOrDraft =
        (updatedIssue?.photos ?? []).map(String).includes(sid) ||
        (updatedIssue?.beforePhotos ?? []).map(String).includes(sid) ||
        (updatedIssue?.afterPhotos ?? []).map(String).includes(sid) ||
        (updatedIssue?.verificationDraft?.beforePhotos ?? []).map(String).includes(sid) ||
        (updatedIssue?.verificationDraft?.afterPhotos ?? []).map(String).includes(sid);
      if (!hasActiveChecklistEv && !hasChecklistArrayRef && !hasOtherIssueEv && !stillOnIssueOrDraft) {
        if (typeof ctx.storage?.delete === "function") {
          try {
            await ctx.storage.delete(sid);
            deletedStorageIds.push(sid);
          } catch {
            // ignore
          }
        }
      }
    }
    return {
      success: true,
      preservedChecklistEvidence: true,
      remainingCount: remainingDraftIds.length,
      deletedStorageIds,
      updatedBy: user._id
    };
  }
});
const saveResolutionDraft = mutation({
  args: {
    userId: v.id("users"),
    issueId: v.id("issues"),
    notes: v.optional(v.string()),
    beforeLocation: v.optional(
      v.object({
        latitude: v.number(),
        longitude: v.number()
      })
    ),
    afterLocation: v.optional(
      v.object({
        latitude: v.number(),
        longitude: v.number()
      })
    )
  },
  handler: async (ctx, args) => {
    const { user, officer } = await resolveApprovedFieldOfficer(ctx, args.userId);
    const issue = await ctx.db.get(args.issueId);
    if (!issue) {
      throw new ConvexError("Issue not found.");
    }
    if (!issue.assignedFieldOfficer || issue.assignedFieldOfficer !== user._id) {
      throw new ConvexError("Unauthorized: this issue is not assigned to you.");
    }
    const compliance = await evaluateIssueVisitCompliance(ctx, {
      issue,
      officerUserId: user._id,
      officerProfileId: officer._id
    });
    const currentCycle = compliance.workCycle;
    const hasExistingCycleDraft = Boolean(issue.verificationDraft) && issue.verificationDraft?.workCycle === currentCycle;
    if (!compliance.actions.uploadEvidence.allowed && !compliance.actions.submitResolution.allowed && !hasExistingCycleDraft) {
      throw new ConvexError(compliance.actions.uploadEvidence.message);
    }
    const now = Date.now();
    const existing = hasExistingCycleDraft ? issue.verificationDraft : {
      workCycle: currentCycle,
      notes: void 0,
      beforePhotos: void 0,
      afterPhotos: void 0,
      beforeLocation: void 0,
      afterLocation: void 0,
      updatedAt: now
    };
    const nextDraft = {
      ...existing,
      workCycle: currentCycle,
      notes: args.notes !== void 0 ? args.notes : existing.notes,
      beforeLocation: args.beforeLocation ?? existing.beforeLocation,
      afterLocation: args.afterLocation ?? existing.afterLocation,
      updatedAt: now
    };
    await ctx.db.patch(issue._id, {
      workCycle: currentCycle,
      verificationDraft: nextDraft
    });
    return {
      success: true,
      verificationDraft: nextDraft
    };
  }
});
const startWork = mutation({
  args: {
    issueId: v.id("issues"),
    userId: v.id("users")
  },
  handler: async (ctx, args) => {
    const { user: fieldOfficer, officer: officerProfile } = await resolveApprovedFieldOfficer(
      ctx,
      args.userId
    );
    const issue = await ctx.db.get(args.issueId);
    if (!issue) throw new ConvexError("Issue not found");
    const compliance = await evaluateIssueVisitCompliance(ctx, {
      issue,
      officerUserId: fieldOfficer._id,
      officerProfileId: officerProfile._id
    });
    if (!compliance.actions.startWork.allowed) {
      throw new ConvexError(compliance.actions.startWork.message);
    }
    const checklistGate = await evaluateIssueChecklistCompliance(ctx, {
      issue,
      context: "start_work"
    });
    if (!checklistGate.compliance.canStartWork) {
      throw new ConvexError(
        checklistGate.compliance.blockingReasons[0] || "Work Checklist must be approved and pre-work gates completed before starting work."
      );
    }
    const now = Date.now();
    await ctx.db.patch(args.issueId, {
      status: "in_progress",
      workCycle: compliance.workCycle
    });
    await ctx.db.insert("issueUpdates", {
      issueId: args.issueId,
      status: "in_progress",
      comment: `Field Officer ${fieldOfficer.fullName} has started work on this issue - "${issue.title}" with Issue Code "${issue.issueCode}".`,
      updatedBy: args.userId,
      role: "field_officer",
      attachments: [],
      scope: "officer_and_citizen",
      createdAt: now
    });
    await ctx.db.insert("notifications", {
      userId: issue.reportedBy,
      issueId: args.issueId,
      title: `Field Officer ${fieldOfficer.fullName} has started work on ${issue.issueCode}`,
      message: `Field Officer ${fieldOfficer.fullName} has started work on your issue "${issue.title}" (${issue.issueCode}).`,
      type: "in_progress",
      read: false,
      createdAt: now
    });
    await ctx.db.insert("notifications", {
      userId: issue.assignedFieldOfficer,
      issueId: args.issueId,
      title: `You have started work on ${issue.issueCode}`,
      message: `You have started work on this issue - "${issue.title}" (${issue.issueCode}).`,
      type: "in_progress",
      read: false,
      createdAt: now
    });
    if (issue.assignedUnitOfficer) {
      await ctx.db.insert("notifications", {
        userId: issue.assignedUnitOfficer,
        issueId: args.issueId,
        title: `Field Officer ${fieldOfficer.fullName} has started work on ${issue.issueCode}`,
        message: `Field Officer ${fieldOfficer.fullName} has started work on this issue - "${issue.title}" (${issue.issueCode}).`,
        type: "in_progress",
        read: false,
        createdAt: now
      });
    }
    await auditIssueActionMobile(ctx, {
      issue,
      performedByUserId: args.userId,
      performerRole: "field_officer",
      action: "work_started",
      actionCategory: "issue",
      oldValue: {
        status: issue.status
      },
      newValue: {
        status: "in_progress",
        workCycle: compliance.workCycle,
        activeVisitId: compliance.activeVisit?._id ? String(compliance.activeVisit._id) : null
      },
      description: `Field Officer started work on ${issue.issueCode}.`
    });
    return { success: true };
  }
});
async function verifySubmittedEvidenceIds(ctx, params) {
  const list = params.submittedIds ?? [];
  if (list.length === 0) return;
  const maxPhotos = params.evidenceType === "before" ? WORK_CHECKLIST_POLICY.MAX_VERIFICATION_BEFORE_PHOTOS : WORK_CHECKLIST_POLICY.MAX_VERIFICATION_AFTER_PHOTOS;
  if (list.length > maxPhotos) {
    throw new ConvexError(`Maximum of ${maxPhotos} ${params.evidenceType}-work photographs allowed per submission.`);
  }
  const seen = /* @__PURE__ */ new Set();
  for (const id of list) {
    const s = String(id);
    if (seen.has(s)) {
      throw new ConvexError(`Duplicate ${params.evidenceType}-work photograph references are not allowed.`);
    }
    seen.add(s);
  }
  const isReworkState = params.issue.status === "rework_required" || params.issue.status === "rework_requested" || params.issue.isReopened === true;
  const priorAttachedOnIssue = params.evidenceType === "before" ? (params.issue.beforePhotos ?? []).map(String) : (params.issue.afterPhotos ?? []).map(String);
  const [cycleEvidenceDocs, issueChecklistEvidences] = await Promise.all([
    ctx.db.query("issueEvidence").withIndex(
      "by_issue_cycle",
      (q) => q.eq("issueId", params.issue._id).eq("workCycle", params.workCycle)
    ).collect(),
    ctx.db.query("checklistEvidence").withIndex(
      "by_issue_cycle",
      (q) => q.eq("issueId", params.issue._id).eq("workCycle", params.workCycle)
    ).collect()
  ]);
  for (const storageId of list) {
    const sid = String(storageId);
    if (isReworkState && priorAttachedOnIssue.includes(sid)) {
      continue;
    }
    const storageMeta = await ctx.db.system.get(storageId);
    if (!storageMeta) {
      throw new ConvexError("Submitted evidence storage reference does not exist.");
    }
    if (SITE_VISIT_POLICY.ENFORCE_CHECKIN_FOR_EVIDENCE_UPLOAD) {
      const authorizedIssueMatch = cycleEvidenceDocs.find(
        (doc) => String(doc.storageId) === sid && doc.fieldOfficerId === params.officerProfileId && doc.fieldOfficerUserId === params.officerUserId && (doc.evidenceType === params.evidenceType || doc.evidenceType === "checklist") && doc.uploadStatus === "attached"
      );
      const authorizedChecklistMatch = issueChecklistEvidences.find(
        (doc) => String(doc.storageId) === sid && doc.fieldOfficerId === params.officerProfileId && doc.fieldOfficerUserId === params.officerUserId && (doc.evidenceType === params.evidenceType || doc.evidenceType === "checklist") && doc.status === "active"
      );
      if (!authorizedIssueMatch && !authorizedChecklistMatch) {
        throw new ConvexError(
          `Official ${params.evidenceType} evidence must be uploaded or linked from authorized evidence in the current work cycle.`
        );
      }
    }
  }
}
const submitFieldOfficerWork = mutation({
  args: {
    userId: v.id("users"),
    issueId: v.id("issues"),
    beforePhotos: v.optional(v.array(v.id("_storage"))),
    afterPhotos: v.optional(v.array(v.id("_storage"))),
    beforeLocation: v.optional(
      v.object({
        latitude: v.number(),
        longitude: v.number()
      })
    ),
    afterLocation: v.optional(
      v.object({
        latitude: v.number(),
        longitude: v.number()
      })
    ),
    notes: v.string(),
    fieldOfficerId: v.id("users")
  },
  handler: async (ctx, args) => {
    const { user: fieldOfficer, officer: officerProfile } = await resolveApprovedFieldOfficer(
      ctx,
      args.userId
    );
    const issue = await ctx.db.get(args.issueId);
    if (!issue) throw new ConvexError("Issue not found");
    if (String(args.fieldOfficerId) !== String(args.userId)) {
      throw new ConvexError("Unauthorized: submitter identity mismatch.");
    }
    const compliance = await evaluateIssueVisitCompliance(ctx, {
      issue,
      officerUserId: fieldOfficer._id,
      officerProfileId: officerProfile._id
    });
    if (!compliance.actions.submitResolution.allowed) {
      throw new ConvexError(compliance.actions.submitResolution.message);
    }
    const checklistGate = await evaluateIssueChecklistCompliance(ctx, {
      issue: {
        ...issue,
        beforePhotos: args.beforePhotos,
        afterPhotos: args.afterPhotos
      },
      context: "submit"
    });
    if (!checklistGate.compliance.canSubmitResolution) {
      throw new ConvexError(
        checklistGate.compliance.blockingReasons[0] || "All mandatory Work Checklist tasks and linked evidence must be completed before final submission."
      );
    }
    const beforeSet = new Set((args.beforePhotos ?? []).map(String));
    for (const afterId of args.afterPhotos ?? []) {
      if (beforeSet.has(String(afterId))) {
        throw new ConvexError(
          "Contradictory evidence: the same photograph cannot be submitted as both Before and After evidence."
        );
      }
    }
    await verifySubmittedEvidenceIds(ctx, {
      issue,
      officerProfileId: officerProfile._id,
      officerUserId: fieldOfficer._id,
      workCycle: compliance.workCycle,
      submittedIds: args.beforePhotos,
      evidenceType: "before"
    });
    await verifySubmittedEvidenceIds(ctx, {
      issue,
      officerProfileId: officerProfile._id,
      officerUserId: fieldOfficer._id,
      workCycle: compliance.workCycle,
      submittedIds: args.afterPhotos,
      evidenceType: "after"
    });
    const now = Date.now();
    const [issueEvRows, checklistEvRows] = await Promise.all([
      ctx.db.query("issueEvidence").withIndex("by_issue", (q) => q.eq("issueId", args.issueId)).collect(),
      ctx.db.query("checklistEvidence").withIndex("by_issue", (q) => q.eq("issueId", args.issueId)).collect()
    ]);
    const itemTitleMap = /* @__PURE__ */ new Map();
    for (const it of checklistGate.checklist?.items ?? []) {
      itemTitleMap.set(it.itemId, it.title);
    }
    const buildProvenance = (ids, role) => (ids ?? []).map((sid) => {
      const strId = String(sid);
      const verEv = issueEvRows.find(
        (e) => String(e.storageId) === strId && e.workCycle === compliance.workCycle && (e.evidenceScope ?? "field_verification") === "field_verification" && e.evidenceType === role && e.uploadStatus === "attached"
      );
      const ce = checklistEvRows.find(
        (e) => String(e.storageId) === strId && e.status === "active"
      );
      const origEv = issueEvRows.find((e) => String(e.storageId) === strId && !e.isReusedReference);
      const checklistItemId = verEv?.checklistItemId ?? ce?.checklistItemId;
      const source = verEv?.evidenceSource ?? (ce ? "existing_checklist" : origEv?.evidenceSource ?? "existing_verification");
      return {
        storageId: sid,
        role,
        evidenceSource: source,
        workCycle: compliance.workCycle,
        checklistItemId: checklistItemId ?? void 0,
        checklistItemTitle: checklistItemId ? itemTitleMap.get(checklistItemId) : void 0,
        visitId: verEv?.visitId ?? origEv?.visitId,
        caption: verEv?.caption ?? ce?.caption ?? origEv?.caption,
        uploadedAt: origEv?.attachedAt ?? ce?.uploadedAt ?? now,
        selectedAt: now,
        isReusedReference: Boolean(verEv?.isReusedReference || ce),
        reusedFromCycle: origEv && origEv.workCycle < compliance.workCycle ? origEv.workCycle : void 0
      };
    });
    const verificationEvidenceProvenance = [
      ...buildProvenance(args.beforePhotos, "before"),
      ...buildProvenance(args.afterPhotos, "after")
    ];
    await ctx.db.patch(args.issueId, {
      beforePhotos: args.beforePhotos,
      afterPhotos: args.afterPhotos,
      beforeLocation: args.beforeLocation,
      afterLocation: args.afterLocation,
      verificationEvidenceProvenance,
      notes: args.notes,
      status: "pending_uo_verification",
      workCycle: compliance.workCycle,
      verificationDraft: void 0
    });
    await markChecklistSubmitted(ctx, args.issueId, compliance.workCycle);
    await ctx.db.insert("issueUpdates", {
      issueId: args.issueId,
      status: issue.status === "rework_required" ? issue.status : "pending_uo_verification",
      updatedBy: args.fieldOfficerId,
      comment: `Field Officer ${fieldOfficer.fullName} has ${issue.status === "rework_required" ? "reworked and resubmitted" : "submitted"} the resolution for issue "${issue.title}" (${issue.issueCode}).`,
      role: "field_officer",
      scope: "officer_and_citizen",
      attachments: [],
      createdAt: now
    });
    if (issue.assignedUnitOfficer) {
      await ctx.db.insert("notifications", {
        userId: issue.assignedUnitOfficer,
        issueId: args.issueId,
        type: "submission_success",
        title: issue.status === "rework_required" ? `Resolution rework submitted successfully for issue "${issue.title}" (${issue.issueCode})` : `Resolution submitted successfully for issue "${issue.title}" (${issue.issueCode})`,
        message: issue.status === "rework_required" ? `Resolution rework submitted successfully by Field Officer ${fieldOfficer.fullName} for issue "${issue.title}" (${issue.issueCode}).` : `Resolution submitted successfully by Field Officer ${fieldOfficer.fullName} for issue "${issue.title}" (${issue.issueCode}).`,
        read: false,
        createdAt: now
      });
    }
    await ctx.db.insert("notifications", {
      userId: args.fieldOfficerId,
      issueId: args.issueId,
      type: "submission_success",
      title: issue.status === "rework_required" ? `Resolution rework submitted successfully for issue "${issue.title}" (${issue.issueCode})` : `Resolution submitted successfully for issue "${issue.title}" (${issue.issueCode})`,
      message: issue.status === "rework_required" ? `Resolution rework submitted successfully by you for issue "${issue.title}" (${issue.issueCode}).` : `Resolution submitted successfully by you for issue "${issue.title}" (${issue.issueCode}).`,
      read: false,
      createdAt: now
    });
    const isRework = issue.status === "rework_required" || issue.status === "rework_requested";
    await auditIssueActionMobile(ctx, {
      issue,
      performedByUserId: args.fieldOfficerId,
      performerRole: "field_officer",
      action: isRework ? "rework_resubmitted" : "resolution_submitted",
      actionCategory: isRework ? "rework" : "resolution",
      oldValue: {
        status: issue.status
      },
      newValue: {
        status: "pending_uo_verification",
        workCycle: compliance.workCycle,
        qualifyingVisitId: compliance.qualifyingCompletedVisit?._id ? String(compliance.qualifyingCompletedVisit._id) : null,
        hasBeforeEvidence: Array.isArray(args.beforePhotos) && args.beforePhotos.length > 0,
        hasAfterEvidence: Array.isArray(args.afterPhotos) && args.afterPhotos.length > 0
      },
      reason: args.notes,
      description: `Resolution ${isRework ? "rework resubmitted" : "submitted"} for issue ${issue.issueCode}.`
    });
    return { success: true };
  }
});
export {
  attachResolutionEvidence,
  authorizeResolutionUpload,
  getFieldOfficerByUserId,
  getFieldOfficerIssues,
  getIssueById,
  removeVerificationDraftEvidence,
  retryResolutionUploadUrl,
  saveResolutionDraft,
  selectExistingEvidenceForVerification,
  selectMultipleExistingEvidenceForVerification,
  startWork,
  submitFieldOfficerWork,
  updateFieldOfficerProfilePicture
};
