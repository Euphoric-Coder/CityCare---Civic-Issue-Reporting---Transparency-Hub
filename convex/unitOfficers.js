import { requireApprovedUnitOfficer } from "./officerAuth";
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { awardCitizenPoints, checkAndAwardCitizenBadges } from "@/lib/gamificationAwards";
import { auditIssueActionMobile } from "./mobileAuditLogger";
import { autoCloseActiveVisitForIssue, resolveIssueWorkCycle } from "./fieldVisits";
import {
  evaluateIssueChecklistCompliance,
  handleIssueReworkChecklistTransition,
  markChecklistVerified,
  supersedeChecklistsForIssue
} from "./workChecklists";
import { flagOfficerWorkPlanNeedsReview } from "./workPlans";
import {
  handleIssueCancelledResourceRelease,
  handleIssueReassignmentResources
} from "./resources";
const getUnitOfficerByUserId = query({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const officer = await ctx.db.query("unitOfficers").withIndex("by_user", (q) => q.eq("userId", args.userId)).unique();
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
const updateUnitOfficerProfilePicture = mutation({
  args: {
    userId: v.id("users"),
    profilePicture: v.optional(v.id("_storage"))
  },
  handler: async (ctx, args) => {
    const officer = await ctx.db.query("unitOfficers").withIndex("by_user", (q) => q.eq("userId", args.userId)).unique();
    if (!officer) throw new Error("Unit Officer not found");
    if (officer.profilePicture) {
      await ctx.storage.delete(officer.profilePicture);
    }
    await ctx.db.patch(officer._id, {
      profilePicture: args.profilePicture
    });
    return { success: true };
  }
});
const getUnitOfficerIssues = query({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    await requireApprovedUnitOfficer(ctx, args.userId);
    const officer = await ctx.db.query("unitOfficers").withIndex("by_user", (q) => q.eq("userId", args.userId)).unique();
    if (!officer) return [];
    const issues = await ctx.db.query("issues").withIndex("by_assigned_unit_officer", (q) => q.eq("assignedUnitOfficer", officer.userId)).collect();
    const validIssues = issues.filter(Boolean);
    const enrichedIssues = await Promise.all(
      validIssues.map(async (issue) => {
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
        return {
          ...issue,
          department: officer.department,
          citizenDetails: {
            fullName: citizen?.fullName ?? "Unknown",
            email: citizen?.email ?? "N/A",
            phone: citizen?.phone ?? "N/A"
          },
          fieldOfficerDetails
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
    await requireApprovedUnitOfficer(ctx, args.userId);
    const issue = await ctx.db.get(args.issueId);
    if (!issue) return null;
    const citizen = await ctx.db.query("citizens").withIndex("by_user", (q) => q.eq("userId", issue.reportedBy)).unique();
    let fieldOfficerDetails = null;
    let department = "road";
    if (issue.assignedFieldOfficer) {
      const fo = await ctx.db.query("fieldOfficers").withIndex("by_user", (q) => q.eq("userId", issue.assignedFieldOfficer)).unique();
      const uo = await ctx.db.query("unitOfficers").withIndex("by_user", (q) => q.eq("userId", issue.assignedFieldOfficer)).unique();
      if (uo) department = uo.department;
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
    return {
      ...issue,
      department,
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
const verifyIssue = mutation({
  args: {
    issueId: v.id("issues"),
    issueCode: v.string(),
    verificationChecklist: v.object({
      locationValid: v.boolean(),
      isWithinJurisdiction: v.boolean(),
      hasSufficientEvidence: v.boolean(),
      notDuplicate: v.boolean()
    }),
    notes: v.optional(v.string()),
    slaDeadline: v.number(),
    UOName: v.string(),
    status: v.string(),
    verifiedBy: v.id("users"),
    issueName: v.string(),
    reporterId: v.id("users")
  },
  handler: async (ctx, args) => {
    await requireApprovedUnitOfficer(ctx, args.verifiedBy);
    const issue = await ctx.db.get(args.issueId);
    if (!issue) throw new Error("Issue not found");
    await ctx.db.patch(args.issueId, {
      status: "verified",
      verificationChecklist: {
        ...args.verificationChecklist,
        notes: args.notes,
        verifiedBy: args.verifiedBy,
        verifiedAt: Date.now()
      },
      slaDeadline: args.slaDeadline
    });
    if (args.status === "reopened") {
      await ctx.db.insert("issueUpdates", {
        issueId: args.issueId,
        status: "verified",
        comment: `Issue verified again by Unit Officer ${args.UOName} after reopening and ready for assignment.`,
        role: "unit_officer",
        attachments: [],
        updatedBy: args.verifiedBy,
        scope: "officer_and_citizen",
        createdAt: Date.now()
      });
      await ctx.db.insert("notifications", {
        userId: args.reporterId,
        // citizen
        issueId: args.issueId,
        title: `Verified Re-opened Issue - "${args.issueName} (${args.issueCode})"`,
        message: `Your issue "${args.issueName}" with Issue Code "${args.issueCode}" has been successfully verified again by the Unit Officer ${args.UOName} after reopening and will be assigned shortly.`,
        type: "verified",
        read: false,
        createdAt: Date.now()
      });
      await ctx.db.insert("notifications", {
        userId: args.verifiedBy,
        issueId: args.issueId,
        title: `Verified Re-opened Issue - "${args.issueName} (${args.issueCode})"`,
        message: `You have successfully verified again the issue "${args.issueName}" with Issue Code "${args.issueCode}" after reopening.`,
        type: "verified",
        read: false,
        createdAt: Date.now()
      });
    } else {
      await ctx.db.insert("issueUpdates", {
        issueId: args.issueId,
        status: "verified",
        comment: `Issue verified by Unit Officer ${args.UOName} and ready for assignment.`,
        role: "unit_officer",
        attachments: [],
        updatedBy: args.verifiedBy,
        scope: "officer_and_citizen",
        createdAt: Date.now()
      });
      await ctx.db.insert("notifications", {
        userId: args.reporterId,
        // citizen
        issueId: args.issueId,
        title: `Verified Issue - "${args.issueName} (${args.issueCode})"`,
        message: `Your issue "${args.issueName}" with Issue Code "${args.issueCode}" has been successfully verified by the Unit Officer ${args.UOName} and will be assigned shortly.`,
        type: "verified",
        read: false,
        createdAt: Date.now()
      });
      await ctx.db.insert("notifications", {
        userId: args.verifiedBy,
        issueId: args.issueId,
        title: `Verified Issue - "${args.issueName} (${args.issueCode})"`,
        message: `You have successfully verified the issue "${args.issueName}" with Issue Code "${args.issueCode}".`,
        type: "verified",
        read: false,
        createdAt: Date.now()
      });
      const citizen = await ctx.db.query("citizens").withIndex("by_user", (q) => q.eq("userId", args.reporterId)).first();
      if (citizen) {
        const existingVerifiedReward = await ctx.db.query("citizenPointTransactions").withIndex("by_issue", (q) => q.eq("relatedIssueId", args.issueId)).filter((q) => q.eq(q.field("type"), "issue_verified")).first();
        if (!existingVerifiedReward) {
          await awardCitizenPoints(ctx, {
            citizenId: citizen._id,
            userId: citizen.userId,
            type: "issue_verified",
            points: 20,
            reason: "Issue verified by Unit Officer",
            relatedIssueId: args.issueId,
            metadata: {
              source: "issue_verification"
            }
          });
          await checkAndAwardCitizenBadges(ctx, {
            citizenId: citizen._id,
            userId: citizen.userId,
            relatedIssueId: args.issueId
          });
        }
      }
    }
    await auditIssueActionMobile(ctx, {
      issue,
      performedByUserId: args.verifiedBy,
      performerRole: "unit_officer",
      action: "issue_verified",
      actionCategory: "verification",
      oldValue: {
        status: issue.status,
        slaDeadline: issue.slaDeadline
      },
      newValue: {
        status: "verified",
        slaDeadline: args.slaDeadline,
        verificationChecklist: args.verificationChecklist
      },
      reason: args.notes,
      description: `Issue ${issue.issueCode} verified by Unit Officer.`
    });
  }
});
const rejectIssue = mutation({
  args: {
    issueId: v.id("issues"),
    issueCode: v.string(),
    reason: v.string(),
    comment: v.string(),
    UOName: v.string(),
    status: v.string(),
    rejectedBy: v.id("users"),
    issueName: v.string(),
    reporterId: v.id("users"),
    isSlaRejection: v.optional(v.boolean())
  },
  handler: async (ctx, args) => {
    await requireApprovedUnitOfficer(ctx, args.rejectedBy);
    const issue = await ctx.db.get(args.issueId);
    if (!issue) {
      throw new Error("Issue not found");
    }
    if (issue.status === "rejected") {
      throw new Error("Issue already rejected");
    }
    const now = Date.now();
    if (args.isSlaRejection) {
      await ctx.db.patch(args.issueId, {
        status: "rejected",
        rejection: {
          reason: args.reason,
          comment: args.comment ?? null,
          rejectedBy: args.rejectedBy,
          rejectedAt: now
        },
        slaRejection: {
          reason: args.reason,
          comment: args.comment ?? null,
          rejectedBy: args.rejectedBy,
          rejectedAt: now
        },
        slaDeadline: null,
        slaBreachedCount: (issue.slaBreachedCount || 0) + 1,
        // Clear any existing assignments
        assignedFieldOfficer: null
      });
    } else {
      await ctx.db.patch(args.issueId, {
        status: "rejected",
        rejection: {
          reason: args.reason,
          comment: args.comment ?? null,
          rejectedBy: args.rejectedBy,
          rejectedAt: now
        },
        // Clear any existing assignments
        assignedFieldOfficer: null
      });
    }
    await autoCloseActiveVisitForIssue(ctx, {
      issue: { ...issue, status: "rejected" },
      reason: "Automatically cancelled: issue rejected by Unit Officer.",
      performedByUserId: args.rejectedBy,
      performerRole: "unit_officer"
    });
    await supersedeChecklistsForIssue(ctx, args.issueId, "Issue rejected by Unit Officer");
    await handleIssueCancelledResourceRelease(
      ctx,
      issue,
      args.rejectedBy,
      "unit_officer",
      args.reason || "Issue rejected by Unit Officer"
    );
    if (args.status === "reopened") {
      await ctx.db.insert("issueUpdates", {
        issueId: args.issueId,
        status: "rejected",
        comment: `The Issue "${args.issueName}" with Issue Code "${args.issueCode}" has been rejected again by the Unit Officer ${args.UOName} after issue reopened by citizen.
Reason: ${args.reason}
Comment: ${args.comment}`,
        updatedBy: args.rejectedBy,
        role: "unit_officer",
        attachments: [],
        scope: "citizen",
        createdAt: now
      });
      await ctx.db.insert("notifications", {
        userId: args.reporterId,
        // citizen
        issueId: args.issueId,
        title: `Reopened Issue Rejected - "${args.issueName} (${args.issueCode})"`,
        message: `Your issue "${args.issueName}" with Issue Code "${args.issueCode}" has been rejected again by the Unit Officer ${args.UOName} after issue reopened by citizen`,
        type: "rejected",
        read: false,
        createdAt: now
      });
      await ctx.db.insert("notifications", {
        userId: args.rejectedBy,
        issueId: args.issueId,
        title: `Reopened Issue Rejected - "${args.issueName} (${args.issueCode})"`,
        message: `You have successfully rejected again after reopening of the issue "${args.issueName}" with Issue Code "${args.issueCode}".`,
        type: "rejected",
        read: false,
        createdAt: now
      });
    } else if (args.isSlaRejection) {
      await ctx.db.insert("issueUpdates", {
        issueId: args.issueId,
        status: "rejected",
        comment: `The Issue "${args.issueName}" with Issue Code "${args.issueCode}" has been rejected by the Unit Officer ${args.UOName}.
Reason: ${args.reason}
Comment: ${args.comment}
 We are very sorry for the inconvenience caused due to the delay in handling the issue.`,
        updatedBy: args.rejectedBy,
        role: "unit_officer",
        attachments: [],
        scope: "citizen",
        createdAt: now
      });
      await ctx.db.insert("notifications", {
        userId: args.reporterId,
        // citizen
        issueId: args.issueId,
        title: `Rejected Issue - "${args.issueName} (${args.issueCode})"`,
        message: `Your issue "${args.issueName}" with Issue Code "${args.issueCode}" has been rejected by the Unit Officer ${args.UOName}.`,
        type: "rejected",
        read: false,
        createdAt: now
      });
      await ctx.db.insert("notifications", {
        userId: args.rejectedBy,
        issueId: args.issueId,
        title: `Rejected Issue - "${args.issueName} (${args.issueCode})"`,
        message: `You have successfully rejected the issue "${args.issueName}" with Issue Code "${args.issueCode}" after SLA breach.`,
        type: "rejected",
        read: false,
        createdAt: now
      });
    } else {
      await ctx.db.insert("issueUpdates", {
        issueId: args.issueId,
        status: "rejected",
        comment: `The Issue "${args.issueName}" with Issue Code "${args.issueCode}" has been rejected by the Unit Officer ${args.UOName}.
Reason: ${args.reason}
Comment: ${args.comment}`,
        updatedBy: args.rejectedBy,
        role: "unit_officer",
        attachments: [],
        scope: "citizen",
        createdAt: now
      });
      await ctx.db.insert("notifications", {
        userId: args.reporterId,
        // citizen
        issueId: args.issueId,
        title: `Rejected Issue - "${args.issueName} (${args.issueCode})"`,
        message: `Your issue "${args.issueName}" with Issue Code "${args.issueCode}" has been rejected by the Unit Officer ${args.UOName}.`,
        type: "rejected",
        read: false,
        createdAt: now
      });
      await ctx.db.insert("notifications", {
        userId: args.rejectedBy,
        issueId: args.issueId,
        title: `Rejected Issue - "${args.issueName} (${args.issueCode})"`,
        message: `You have successfully rejected the issue "${args.issueName}" with Issue Code "${args.issueCode}".`,
        type: "rejected",
        read: false,
        createdAt: now
      });
    }
    const citizen = await ctx.db.query("citizens").withIndex("by_user", (q) => q.eq("userId", args.reporterId)).first();
    if (citizen) {
      const existingRejectedPenalty = await ctx.db.query("citizenPointTransactions").withIndex("by_issue", (q) => q.eq("relatedIssueId", args.issueId)).filter((q) => q.eq(q.field("type"), "issue_rejected")).first();
      if (!existingRejectedPenalty) {
        await awardCitizenPoints(ctx, {
          citizenId: citizen._id,
          userId: citizen.userId,
          type: "issue_rejected",
          points: -15,
          reason: "Issue rejected by Unit Officer",
          relatedIssueId: args.issueId,
          metadata: {
            source: args.isSlaRejection ? "sla_rejection" : args.status === "reopened" ? "reopened_issue_rejection" : "issue_rejection"
          }
        });
        await checkAndAwardCitizenBadges(ctx, {
          citizenId: citizen._id,
          userId: citizen.userId,
          relatedIssueId: args.issueId
        });
      }
    }
    await auditIssueActionMobile(ctx, {
      issue,
      performedByUserId: args.rejectedBy,
      performerRole: "unit_officer",
      action: "issue_rejected",
      actionCategory: "rejection",
      oldValue: {
        status: issue.status
      },
      newValue: {
        status: "rejected"
      },
      reason: args.reason,
      description: `Issue ${issue.issueCode} rejected by Unit Officer.${args.comment ? ` Comment: ${args.comment}` : ""}`.trim()
    });
    return { success: true };
  }
});
const getAssignedFieldOfficers = query({
  args: {
    userId: v.id("users")
  },
  handler: async (ctx, args) => {
    await requireApprovedUnitOfficer(ctx, args.userId);
    const unitOfficer = await ctx.db.query("unitOfficers").withIndex("by_user", (q) => q.eq("userId", args.userId)).unique();
    if (!unitOfficer) return [];
    const fieldOfficers = await Promise.all(
      unitOfficer.assignedFieldOfficers.map((foId) => ctx.db.get(foId))
    );
    return fieldOfficers.filter(Boolean);
  }
});
const assignIssueToFieldOfficer = mutation({
  args: {
    issueId: v.id("issues"),
    fieldOfficerId: v.id("fieldOfficers"),
    // fieldOfficers table _id
    assignedBy: v.id("users"),
    // Unit Officer userId
    issueTitle: v.string(),
    issueCode: v.string(),
    isReassign: v.optional(v.boolean()),
    previousFieldOfficerName: v.optional(v.string()),
    reassignmentReason: v.optional(v.string()),
    reassignmentComment: v.optional(v.string()),
    newSLADeadline: v.optional(v.number()),
    isSlaReassign: v.optional(v.boolean())
  },
  handler: async (ctx, args) => {
    await requireApprovedUnitOfficer(ctx, args.assignedBy);
    const issue = await ctx.db.get(args.issueId);
    if (!issue) throw new Error("Issue not found");
    const fieldOfficer = await ctx.db.get(args.fieldOfficerId);
    if (!fieldOfficer) throw new Error("Field officer not found");
    const unitOfficer = await ctx.db.query("unitOfficers").withIndex("by_user", (q) => q.eq("userId", args.assignedBy)).unique();
    if (!unitOfficer) throw new Error("Unit officer not found");
    const now = Date.now();
    const currentCycle = resolveIssueWorkCycle(issue);
    const checklistGate = await evaluateIssueChecklistCompliance(ctx, {
      issue,
      context: "assignment"
    });
    const isLegacyReassignWithoutChecklist = Boolean(
      args.isReassign && issue.assignedFieldOfficer && !checklistGate.checklist && issue.workChecklistPolicyApplied !== true
    );
    if (!checklistGate.compliance.canAssignFieldOfficer && !isLegacyReassignWithoutChecklist) {
      throw new Error(
        "WORK_CHECKLIST_APPROVAL_REQUIRED: Review and approve a Work Checklist before assigning a Field Officer."
      );
    }
    let previousFOId = "";
    if (args.isReassign && issue.assignedFieldOfficer) {
      const prevFO = await ctx.db.query("fieldOfficers").withIndex("by_user", (q) => q.eq("userId", issue.assignedFieldOfficer)).unique();
      if (prevFO) {
        previousFOId = prevFO.userId;
        await ctx.db.insert("notifications", {
          userId: prevFO.userId,
          issueId: args.issueId,
          title: `Issue Reassigned - "${args.issueTitle} (${args.issueCode})"`,
          message: `Issue "${args.issueTitle}" with Issue Code "${args.issueCode}" has been reassigned from you by Unit Officer ${unitOfficer.fullName} to Field Officer ${fieldOfficer.fullName}.${args.reassignmentReason ? `
Reason: ${args.reassignmentReason}.` : ""}${args.reassignmentComment ? `
Comment: ${args.reassignmentComment}` : ""}
          ${args.isSlaReassign ? `
The issue was reassigned due to SLA non-adherence.` : ""}`,
          type: "assigned",
          read: false,
          createdAt: now
        });
        const updatedPrevIssues = prevFO.assignedIssueIds.filter((id) => id !== args.issueId);
        await ctx.db.patch(prevFO._id, {
          assignedIssueIds: updatedPrevIssues,
          currentActiveIssues: updatedPrevIssues.length
        });
      }
    }
    const isFoChanged = Boolean(previousFOId && previousFOId !== fieldOfficer.userId);
    const nextWorkCycle = isFoChanged ? resolveIssueWorkCycle(issue) + 1 : resolveIssueWorkCycle(issue);
    if (args.isSlaReassign) {
      await ctx.db.patch(args.issueId, {
        status: "assigned",
        // store current FO userId
        assignedFieldOfficer: fieldOfficer.userId,
        workCycle: nextWorkCycle,
        ...isFoChanged ? { verificationDraft: void 0 } : {},
        slaDeadline: args.newSLADeadline,
        slaReassignment: {
          reason: args.reassignmentReason,
          comment: args.reassignmentComment,
          previousFieldOfficer: previousFOId,
          newFieldOfficer: fieldOfficer.userId,
          reassignedBy: unitOfficer.userId,
          reassignedAt: now,
          newSlaDeadline: args.newSLADeadline
        }
      });
    } else {
      await ctx.db.patch(args.issueId, {
        status: "assigned",
        // store current FO userId
        assignedFieldOfficer: fieldOfficer.userId,
        workCycle: nextWorkCycle,
        ...isFoChanged ? { verificationDraft: void 0 } : {}
      });
    }
    let updatedAssignedIssues = fieldOfficer.assignedIssueIds;
    if (!fieldOfficer.assignedIssueIds.includes(args.issueId)) {
      updatedAssignedIssues = [...fieldOfficer.assignedIssueIds, args.issueId];
    }
    await ctx.db.patch(args.fieldOfficerId, {
      assignedIssueIds: updatedAssignedIssues,
      currentActiveIssues: updatedAssignedIssues.length
    });
    if (args.isReassign && previousFOId && previousFOId !== fieldOfficer.userId || issue.assignedFieldOfficer && issue.assignedFieldOfficer !== fieldOfficer.userId) {
      await autoCloseActiveVisitForIssue(ctx, {
        issue,
        reason: "Automatically cancelled: issue reassigned to another Field Officer.",
        performedByUserId: args.assignedBy,
        performerRole: "unit_officer"
      });
      await handleIssueReassignmentResources(
        ctx,
        issue,
        previousFOId || issue.assignedFieldOfficer,
        fieldOfficer.userId,
        args.assignedBy,
        "unit_officer"
      );
      if (checklistGate.checklist && checklistGate.compliance.approved) {
        const clonedItems = (checklistGate.checklist.items ?? []).map((item, idx) => ({
          ...item,
          order: idx + 1,
          status: item.status === "completed" ? "completed" : "pending"
        }));
        await supersedeChecklistsForIssue(
          ctx,
          args.issueId,
          "Field Officer reassigned to new cycle",
          currentCycle
        );
        const clonedChecklistId = await ctx.db.insert("issueChecklists", {
          issueId: args.issueId,
          workCycle: nextWorkCycle,
          category: checklistGate.checklist.category,
          subCategory: checklistGate.checklist.subCategory,
          templateId: checklistGate.checklist.templateId,
          templateVersion: checklistGate.checklist.templateVersion,
          generationSource: checklistGate.checklist.generationSource,
          aiModel: checklistGate.checklist.aiModel,
          aiPromptVersion: checklistGate.checklist.aiPromptVersion,
          status: "approved",
          approvedBy: checklistGate.checklist.approvedBy ?? args.assignedBy,
          approvedAt: now,
          approvalNotes: "Carried forward on Field Officer reassignment",
          items: clonedItems,
          createdBy: args.assignedBy,
          createdAt: now,
          updatedAt: now
        });
        await ctx.db.patch(args.issueId, {
          activeChecklistId: clonedChecklistId,
          workChecklistPolicyApplied: true
        });
      } else {
        await ctx.db.patch(args.issueId, {
          activeChecklistId: void 0,
          workChecklistPolicyApplied: true
        });
      }
    } else if (checklistGate.checklist) {
      await ctx.db.patch(args.issueId, {
        activeChecklistId: checklistGate.checklist._id,
        workChecklistPolicyApplied: true
      });
    }
    const comment = args.isReassign ? `Issue reassigned from ${args.previousFieldOfficerName ?? "previous field officer"} to ${fieldOfficer.fullName}.${args.reassignmentReason ? `
Reason: ${args.reassignmentReason}.` : ""}${args.reassignmentComment ? `
Comment: ${args.reassignmentComment}` : ""}${args.isSlaReassign ? `
The issue was reassigned due to SLA non-adherence.
We are very sorry for the inconvenience caused due to the delay in handling the issue.` : ""}` : `Issue assigned to Field Officer ${fieldOfficer.fullName}.`;
    await ctx.db.insert("issueUpdates", {
      issueId: args.issueId,
      status: "assigned",
      comment,
      role: "unit_officer",
      attachments: [],
      updatedBy: args.assignedBy,
      scope: "officer_and_citizen",
      createdAt: now
    });
    await ctx.db.insert("notifications", {
      userId: fieldOfficer.userId,
      issueId: args.issueId,
      title: `Issue Assigned to You - "${args.issueTitle} (${args.issueCode})"`,
      message: `You have been assigned issue "${args.issueTitle}" with Issue Code "${args.issueCode}" by Unit Officer ${unitOfficer.fullName}.${args.isSlaReassign ? `
The issue was reassigned due to SLA non-adherence.
The new SLA Deadline is ${new Date(args.newSLADeadline).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}.` : ""}`,
      type: "assigned",
      read: false,
      createdAt: now
    });
    await ctx.db.insert("notifications", {
      userId: args.assignedBy,
      issueId: args.issueId,
      title: `Issue Assigned to FO ${fieldOfficer.fullName} - "${args.issueTitle} (${args.issueCode})"`,
      message: `You assigned issue "${args.issueTitle}" with Issue Code "${args.issueCode}" to ${fieldOfficer.fullName}.${args.isSlaReassign ? `
The issue was reassigned due to SLA non-adherence.
The new SLA Deadline is ${new Date(args.newSLADeadline).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}.` : ""}`,
      type: "assigned",
      read: false,
      createdAt: now
    });
    await ctx.db.insert("notifications", {
      userId: issue.reportedBy,
      issueId: args.issueId,
      title: `Issue Assigned to Field Officer - "${args.issueTitle} (${args.issueCode})"`,
      message: `Your issue "${args.issueTitle}" with Issue Code "${args.issueCode}" has been assigned to a Field Officer ${fieldOfficer.fullName} for further actions.${args.isSlaReassign ? `
The issue was reassigned due to SLA non-adherence.
We are very sorry for the inconvenience caused due to the delay in handling the issue.` : ""}`,
      type: "assigned",
      read: false,
      createdAt: now
    });
    const citizen = await ctx.db.query("citizens").withIndex("by_user", (q) => q.eq("userId", issue.reportedBy)).first();
    if (citizen) {
      const existingAssignedReward = await ctx.db.query("citizenPointTransactions").withIndex("by_issue", (q) => q.eq("relatedIssueId", args.issueId)).filter((q) => q.eq(q.field("type"), "issue_assigned")).first();
      if (!existingAssignedReward) {
        await awardCitizenPoints(ctx, {
          citizenId: citizen._id,
          userId: citizen.userId,
          type: "issue_assigned",
          points: 5,
          reason: "Issue assigned to Field Officer",
          relatedIssueId: args.issueId,
          metadata: {
            source: args.isSlaReassign ? "sla_field_officer_reassignment" : args.isReassign ? "field_officer_reassignment" : "field_officer_assignment",
            officerId: fieldOfficer.userId
          }
        });
        await checkAndAwardCitizenBadges(ctx, {
          citizenId: citizen._id,
          userId: citizen.userId,
          relatedIssueId: args.issueId
        });
      }
    }
    await auditIssueActionMobile(ctx, {
      issue,
      performedByUserId: args.assignedBy,
      performerRole: "unit_officer",
      action: args.isReassign ? "reassign_field_officer" : "assign_field_officer",
      actionCategory: "assignment",
      oldValue: {
        assignedFieldOfficer: issue.assignedFieldOfficer ?? null,
        slaDeadline: issue.slaDeadline ?? null
      },
      newValue: {
        assignedFieldOfficer: fieldOfficer.userId,
        slaDeadline: args.newSLADeadline ?? issue.slaDeadline ?? null
      },
      reason: args.reassignmentReason ?? args.reassignmentComment ?? (args.isReassign ? "Field Officer reassigned" : "Field Officer assigned"),
      description: `Field Officer ${fieldOfficer.fullName} ${args.isReassign ? "reassigned to" : "assigned to"} issue ${issue.issueCode}.`
    });
    const isHighOrCritical = String(issue.priority ?? "").toLowerCase() === "critical" || String(issue.priority ?? "").toLowerCase() === "high" || Boolean(issue.slaBreached);
    await flagOfficerWorkPlanNeedsReview(ctx, {
      fieldOfficerUserId: fieldOfficer.userId,
      issueId: args.issueId,
      reasonMessage: isHighOrCritical ? "New high-priority issue assigned. Review your updated work plan." : `New issue #${issue.issueCode} assigned. Review your updated work plan.`
    });
    if (args.isReassign && issue.assignedFieldOfficer && issue.assignedFieldOfficer !== fieldOfficer.userId) {
      await flagOfficerWorkPlanNeedsReview(ctx, {
        fieldOfficerUserId: issue.assignedFieldOfficer,
        issueId: args.issueId,
        reasonMessage: `Issue #${issue.issueCode} reassigned. Review your updated work plan.`
      });
    }
    return {
      success: true,
      assignedFieldOfficerUserId: fieldOfficer.userId,
      assignedFieldOfficerName: fieldOfficer.fullName
    };
  }
});
const approveIssueResolution = mutation({
  args: {
    issueId: v.id("issues"),
    updatedBy: v.id("users"),
    unitOfficerName: v.string()
  },
  handler: async (ctx, args) => {
    await requireApprovedUnitOfficer(ctx, args.updatedBy);
    const issue = await ctx.db.get(args.issueId);
    if (!issue) throw new Error("Issue not found");
    const now = Date.now();
    await ctx.db.patch(args.issueId, {
      status: "resolved",
      resolvedAt: now
    });
    await markChecklistVerified(ctx, args.issueId, resolveIssueWorkCycle(issue));
    await autoCloseActiveVisitForIssue(ctx, {
      issue: { ...issue, status: "resolved" },
      reason: "Automatically cancelled: issue resolution approved by Unit Officer.",
      performedByUserId: args.updatedBy,
      performerRole: "unit_officer"
    });
    await ctx.db.insert("issueUpdates", {
      issueId: args.issueId,
      status: "resolved",
      comment: `Issue resolution of the issue "${issue.title}" (Issue Code: ${issue.issueCode}) has been verified and approved by Unit Officer ${args.unitOfficerName}.`,
      updatedBy: args.updatedBy,
      role: "unit_officer",
      attachments: [],
      scope: "officer_and_citizen",
      createdAt: now
    });
    if (issue.reportedBy) {
      await ctx.db.insert("notifications", {
        userId: issue.reportedBy,
        issueId: args.issueId,
        title: `Issue "${issue.title}" (Issue Code: ${issue.issueCode}) Resolved`,
        message: `Your reported issue "${issue.title}" (Issue Code: ${issue.issueCode}) has been successfully resolved and closed by the Unit Officer ${args.unitOfficerName}.`,
        type: "resolution",
        read: false,
        createdAt: now
      });
    }
    if (issue.assignedFieldOfficer) {
      await ctx.db.insert("notifications", {
        userId: issue.assignedFieldOfficer,
        issueId: args.issueId,
        title: `Issue "${issue.title}" (Issue Code: ${issue.issueCode}) Resolution Verified`,
        message: `Your submitted work has been verified by the Unit Officer ${args.unitOfficerName} and marked as resolved.`,
        type: "resolution",
        read: false,
        createdAt: now
      });
    }
    await ctx.db.insert("notifications", {
      userId: args.updatedBy,
      issueId: args.issueId,
      title: `Issue "${issue.title}" (Issue Code: ${issue.issueCode}) Resolved`,
      message: `You have successfully marked the issue as resolved.`,
      type: "resolution",
      read: false,
      createdAt: now
    });
    if (issue.reportedBy) {
      const citizen = await ctx.db.query("citizens").withIndex("by_user", (q) => q.eq("userId", issue.reportedBy)).first();
      if (citizen) {
        const existingResolvedReward = await ctx.db.query("citizenPointTransactions").withIndex("by_issue", (q) => q.eq("relatedIssueId", args.issueId)).filter((q) => q.eq(q.field("type"), "issue_resolved")).first();
        if (!existingResolvedReward) {
          await awardCitizenPoints(ctx, {
            citizenId: citizen._id,
            userId: citizen.userId,
            type: "issue_resolved",
            points: 40,
            reason: "Issue resolved after Unit Officer approval",
            relatedIssueId: args.issueId,
            metadata: {
              source: "issue_resolution_approval",
              officerId: args.updatedBy
            }
          });
          await checkAndAwardCitizenBadges(ctx, {
            citizenId: citizen._id,
            userId: citizen.userId,
            relatedIssueId: args.issueId
          });
        }
      }
    }
    await auditIssueActionMobile(ctx, {
      issue,
      performedByUserId: args.updatedBy,
      performerRole: "unit_officer",
      action: "resolution_approved",
      actionCategory: "resolution",
      oldValue: {
        status: issue.status
      },
      newValue: {
        status: "resolved"
      },
      description: `Unit Officer approved resolution for issue ${issue.issueCode}.`
    });
    return { success: true };
  }
});
const requestRework = mutation({
  args: {
    issueId: v.id("issues"),
    updatedBy: v.id("users"),
    unitOfficerName: v.string(),
    note: v.string(),
    reasons: v.optional(v.array(v.string()))
  },
  handler: async (ctx, args) => {
    await requireApprovedUnitOfficer(ctx, args.updatedBy);
    const issue = await ctx.db.get(args.issueId);
    if (!issue) throw new Error("Issue not found");
    const now = Date.now();
    const reasonTags = args.reasons && args.reasons.length > 0 ? `[Issues: ${args.reasons.join(", ")}] ` : "";
    const fullNote = `Rework Note: ${args.note.trim()}${reasonTags ? `
Reason(s): ${reasonTags}` : ""}`;
    await ctx.db.patch(args.issueId, {
      status: "rework_required",
      workCycle: resolveIssueWorkCycle(issue) + 1,
      verificationDraft: void 0,
      reworkNote: args.note.trim(),
      reworkReasons: args.reasons || [],
      lastReworkRequestedAt: now
    });
    await autoCloseActiveVisitForIssue(ctx, {
      issue: { ...issue, status: "rework_required" },
      reason: "Automatically cancelled: issue returned for rework; initiate a new site visit for rework.",
      performedByUserId: args.updatedBy,
      performerRole: "unit_officer"
    });
    await handleIssueReworkChecklistTransition(ctx, {
      issue,
      nextWorkCycle: resolveIssueWorkCycle(issue) + 1,
      performedByUserId: args.updatedBy,
      reworkNote: args.note,
      reasons: args.reasons
    });
    await ctx.db.insert("issueUpdates", {
      issueId: args.issueId,
      status: "rework_required",
      comment: `Rework requested by Unit Officer ${args.unitOfficerName}:
${fullNote}`,
      updatedBy: args.updatedBy,
      role: "unit_officer",
      attachments: [],
      scope: "officer_and_citizen",
      createdAt: now
    });
    if (issue.assignedFieldOfficer) {
      await ctx.db.insert("notifications", {
        userId: issue.assignedFieldOfficer,
        issueId: args.issueId,
        title: `Rework Required for Issue "${issue.title}" (Issue Code: ${issue.issueCode})`,
        message: `Your submitted work requires corrections by Unit Officer ${args.unitOfficerName}.

Note: ${args.note.trim()}
Reason(s): ${reasonTags}`,
        type: "rework",
        read: false,
        createdAt: now
      });
    }
    if (issue.reportedBy) {
      await ctx.db.insert("notifications", {
        userId: issue.reportedBy,
        issueId: args.issueId,
        title: `Issue Update for Issue "${issue.title}" (Issue Code: ${issue.issueCode})`,
        message: `Your reported issue "${issue.title}" has been sent back for correction by Unit Officer ${args.unitOfficerName}.
We sincerely apologize for any inconvenience caused due to delay in the resolution of this issue.`,
        type: "rework",
        read: false,
        createdAt: now
      });
    }
    await ctx.db.insert("notifications", {
      userId: args.updatedBy,
      issueId: args.issueId,
      title: `Rework Requested for Issue "${issue.title}" (Issue Code: ${issue.issueCode})`,
      message: `You have requested rework for issue "${issue.title}" with Issue Code "${issue.issueCode}".`,
      type: "rework",
      read: false,
      createdAt: now
    });
    await auditIssueActionMobile(ctx, {
      issue,
      performedByUserId: args.updatedBy,
      performerRole: "unit_officer",
      action: "rework_requested",
      actionCategory: "rework",
      oldValue: {
        status: issue.status
      },
      newValue: {
        status: "rework_required",
        reworkReasons: args.reasons || []
      },
      reason: args.note,
      description: `Rework requested by Unit Officer for issue ${issue.issueCode}.`
    });
    if (issue.assignedFieldOfficer) {
      await flagOfficerWorkPlanNeedsReview(ctx, {
        fieldOfficerUserId: issue.assignedFieldOfficer,
        issueId: args.issueId,
        reasonMessage: `Rework requested on #${issue.issueCode}. Review your updated work plan.`
      });
    }
    return { success: true };
  }
});
const extendSLADeadline = mutation({
  args: {
    issueId: v.id("issues"),
    issueCode: v.string(),
    issueName: v.string(),
    extendedBy: v.id("users"),
    extendedByName: v.string(),
    reporterId: v.id("users"),
    assignedFieldOfficerUserId: v.optional(v.id("users")),
    assignedFieldOfficerName: v.optional(v.string()),
    reason: v.string(),
    comment: v.string(),
    newSlaDeadline: v.number()
  },
  handler: async (ctx, args) => {
    await requireApprovedUnitOfficer(ctx, args.extendedBy);
    const issue = await ctx.db.get(args.issueId);
    if (!issue) {
      throw new Error("Issue not found");
    }
    if (["resolved", "closed", "rejected", "withdrawn"].includes(issue.status)) {
      throw new Error("Cannot extend SLA for a completed or rejected issue");
    }
    const now = Date.now();
    await ctx.db.patch(args.issueId, {
      slaDeadline: args.newSlaDeadline,
      slaBreached: false,
      slaExtension: {
        reason: args.reason,
        comment: args.comment,
        extendedBy: args.extendedBy,
        extendedAt: now,
        newSlaDeadline: args.newSlaDeadline
      },
      slaBreachedCount: (issue.slaBreachedCount || 0) + 1
    });
    await ctx.db.insert("issueUpdates", {
      issueId: args.issueId,
      status: issue.status,
      comment: `SLA deadline extended by Unit Officer ${args.extendedByName}.
Reason: ${args.reason}
Note: ${args.comment}
New SLA Deadline: ${new Date(args.newSlaDeadline).toLocaleString(
        "en-IN",
        {
          timeZone: "Asia/Kolkata"
        }
      )}
We sincerely apologize for any inconvenience caused due to delay in the resolution of this issue.`,
      updatedBy: args.extendedBy,
      role: "unit_officer",
      attachments: [],
      scope: "officer_and_citizen",
      createdAt: now
    });
    if (args.assignedFieldOfficerUserId) {
      await ctx.db.insert("notifications", {
        userId: args.assignedFieldOfficerUserId,
        issueId: args.issueId,
        title: "SLA deadline extended",
        message: `The SLA deadline for issue "${args.issueName}" with Issue Code "${args.issueCode}" has been extended.`,
        type: "sla_alert",
        read: false,
        createdAt: now
      });
    }
    await ctx.db.insert("notifications", {
      userId: args.reporterId,
      issueId: args.issueId,
      title: "SLA deadline updated",
      message: `The resolution timeline for your issue "${args.issueName}" with Issue Code "${args.issueCode}" has been extended. We sincerely apologize for any inconvenience caused due to delay in the resolution of this issue.`,
      type: "sla_alert",
      read: false,
      createdAt: now
    });
    await ctx.db.insert("notifications", {
      userId: args.extendedBy,
      issueId: args.issueId,
      title: "SLA extension completed",
      message: `You extended the SLA deadline for issue "${args.issueName}".`,
      type: "sla_alert",
      read: false,
      createdAt: now
    });
    await auditIssueActionMobile(ctx, {
      issue,
      performedByUserId: args.extendedBy,
      performerRole: "unit_officer",
      action: "sla_extended",
      actionCategory: "sla",
      oldValue: {
        slaDeadline: issue.slaDeadline
      },
      newValue: {
        slaDeadline: args.newSlaDeadline
      },
      reason: args.reason,
      description: `SLA deadline extended for issue ${issue.issueCode}. Note: ${args.comment}`
    });
    if (issue.assignedFieldOfficer) {
      await flagOfficerWorkPlanNeedsReview(ctx, {
        fieldOfficerUserId: issue.assignedFieldOfficer,
        issueId: args.issueId,
        reasonMessage: `SLA deadline updated for #${issue.issueCode}. Review your updated work plan.`
      });
    }
    return { success: true };
  }
});
const rejectDuplicateIssues = mutation({
  args: {
    issueIds: v.array(v.id("issues")),
    reason: v.optional(v.string()),
    comment: v.optional(v.string()),
    UOName: v.string(),
    rejectedBy: v.id("users")
  },
  handler: async (ctx, args) => {
    await requireApprovedUnitOfficer(ctx, args.rejectedBy);
    const now = Date.now();
    const rejectionReason = args.reason ?? "Duplicate issue detected";
    const rejectionComment = args.comment ?? "This issue has been rejected because it appears to be a duplicate of another active issue reported by the same citizen.";
    const results = [];
    for (const issueId of args.issueIds) {
      const issue = await ctx.db.get(issueId);
      if (!issue) {
        results.push({
          issueId,
          success: false,
          skipped: true,
          reason: "Issue not found"
        });
        continue;
      }
      if (issue.status === "rejected") {
        results.push({
          issueId,
          success: false,
          skipped: true,
          reason: "Issue already rejected"
        });
        continue;
      }
      const previousStatus = issue.status;
      const issueCode = issue.issueCode ?? String(issue._id);
      const issueName = issue.title ?? "Untitled Issue";
      const reporterId = issue.reportedBy;
      if (!reporterId) {
        results.push({
          issueId,
          success: false,
          skipped: true,
          reason: "Reporter ID not found"
        });
        continue;
      }
      await ctx.db.patch(issueId, {
        status: "rejected",
        rejection: {
          reason: rejectionReason,
          comment: rejectionComment,
          rejectedBy: args.rejectedBy,
          rejectedAt: now
        },
        assignedFieldOfficer: null
      });
      await autoCloseActiveVisitForIssue(ctx, {
        issue: { ...issue, status: "rejected" },
        reason: "Automatically cancelled: duplicate issue rejected by Unit Officer.",
        performedByUserId: args.rejectedBy,
        performerRole: "unit_officer"
      });
      await handleIssueCancelledResourceRelease(
        ctx,
        issue,
        args.rejectedBy,
        "unit_officer",
        rejectionReason
      );
      await ctx.db.insert("issueUpdates", {
        issueId,
        status: "rejected",
        comment: previousStatus === "reopened" ? `The duplicate issue "${issueName}" with Issue Code "${issueCode}" has been rejected again by the Unit Officer ${args.UOName} after being reopened by the citizen.
Reason: ${rejectionReason}
Comment: ${rejectionComment}` : `The duplicate issue "${issueName}" with Issue Code "${issueCode}" has been rejected by the Unit Officer ${args.UOName}.
Reason: ${rejectionReason}
Comment: ${rejectionComment}`,
        updatedBy: args.rejectedBy,
        role: "unit_officer",
        attachments: [],
        scope: "citizen",
        createdAt: now
      });
      await ctx.db.insert("notifications", {
        userId: reporterId,
        issueId,
        title: `Duplicate Issue Rejected - "${issueName} (${issueCode})"`,
        message: previousStatus === "reopened" ? `Your reopened issue "${issueName}" with Issue Code "${issueCode}" has been rejected again because it appears to be a duplicate of another active issue.` : `Your issue "${issueName}" with Issue Code "${issueCode}" has been rejected because it appears to be a duplicate of another active issue.`,
        type: "rejected",
        read: false,
        createdAt: now
      });
      await ctx.db.insert("notifications", {
        userId: args.rejectedBy,
        issueId,
        title: `Duplicate Issue Rejected - "${issueName} (${issueCode})"`,
        message: `You have successfully rejected the duplicate issue "${issueName}" with Issue Code "${issueCode}".`,
        type: "rejected",
        read: false,
        createdAt: now
      });
      results.push({
        issueId,
        success: true,
        skipped: false,
        previousStatus,
        newStatus: "rejected"
      });
      await auditIssueActionMobile(ctx, {
        issue,
        performedByUserId: args.rejectedBy,
        performerRole: "unit_officer",
        action: "duplicate_rejected",
        actionCategory: "issue",
        oldValue: {
          status: previousStatus
        },
        newValue: {
          status: "rejected"
        },
        reason: rejectionReason,
        description: `Duplicate issue ${issueCode} rejected by Unit Officer.`
      });
    }
    const rejectedCount = results.filter((item) => item.success).length;
    const skippedCount = results.filter((item) => item.skipped).length;
    return {
      success: true,
      rejectedCount,
      skippedCount,
      totalRequested: args.issueIds.length,
      results
    };
  }
});
const reopenIssue = mutation({
  args: {
    issueId: v.id("issues"),
    userId: v.id("users"),
    reason: v.string(),
    category: v.union(
      v.literal("work_incomplete"),
      v.literal("quality_issue"),
      v.literal("recurrence"),
      v.literal("other")
    )
  },
  handler: async (ctx, args) => {
    await requireApprovedUnitOfficer(ctx, args.userId);
    const issue = await ctx.db.get(args.issueId);
    if (!issue) throw new Error("Issue not found");
    const unitOfficer = await ctx.db.query("unitOfficers").withIndex("by_user", (q) => q.eq("userId", args.userId)).unique();
    const UOName = unitOfficer?.fullName || "Unit Officer";
    const now = Date.now();
    await ctx.db.patch(args.issueId, {
      status: "reopened",
      workCycle: resolveIssueWorkCycle(issue) + 1,
      verificationDraft: void 0,
      isReopened: true,
      reopenCount: (issue.reopenCount || 0) + 1,
      reopenReason: args.reason,
      reopenCategory: args.category
    });
    await autoCloseActiveVisitForIssue(ctx, {
      issue: { ...issue, status: "reopened" },
      reason: "Automatically cancelled: issue reopened by Unit Officer.",
      performedByUserId: args.userId,
      performerRole: "unit_officer"
    });
    await supersedeChecklistsForIssue(
      ctx,
      args.issueId,
      "Issue reopened by Unit Officer",
      resolveIssueWorkCycle(issue)
    );
    await ctx.db.patch(args.issueId, {
      activeChecklistId: void 0,
      workChecklistPolicyApplied: true
    });
    await ctx.db.insert("issueUpdates", {
      issueId: args.issueId,
      status: "reopened",
      comment: `Issue reopened by Unit Officer ${UOName}.
Category: ${args.category.toUpperCase().replace("_", " ")}
Reason: ${args.reason}`,
      updatedBy: args.userId,
      role: "unit_officer",
      attachments: [],
      scope: "officer_and_citizen",
      createdAt: now
    });
    const publicIssue = await ctx.db.query("publicIssues").withIndex("by_issue", (q) => q.eq("issueId", args.issueId)).unique();
    if (publicIssue) {
      await ctx.db.patch(publicIssue._id, {
        status: "reopened"
      });
    }
    if (issue.reportedBy) {
      await ctx.db.insert("notifications", {
        userId: issue.reportedBy,
        issueId: args.issueId,
        title: `Reopened Issue - "${issue.title} (${issue.issueCode})"`,
        message: `Your issue "${issue.title}" has been reopened by Unit Officer ${UOName}.
Category: ${args.category.toUpperCase().replace("_", " ")}
Reason: ${args.reason}`,
        type: "reopened",
        read: false,
        createdAt: now
      });
    }
    await ctx.db.insert("notifications", {
      userId: args.userId,
      issueId: args.issueId,
      title: `Reopened Issue - "${issue.title} (${issue.issueCode})"`,
      message: `You successfully reopened the issue "${issue.title}" with Issue Code "${issue.issueCode}".`,
      type: "reopened",
      read: false,
      createdAt: now
    });
    await auditIssueActionMobile(ctx, {
      issue,
      performedByUserId: args.userId,
      performerRole: "unit_officer",
      action: "issue_reopened",
      actionCategory: "reopen",
      oldValue: {
        status: issue.status,
        reopenCount: issue.reopenCount ?? 0
      },
      newValue: {
        status: "reopened",
        reopenCategory: args.category,
        reopenCount: (issue.reopenCount || 0) + 1
      },
      reason: args.reason,
      description: `Issue ${issue.issueCode} reopened by Unit Officer.`
    });
    return { success: true };
  }
});
const closeIssue = mutation({
  args: {
    issueId: v.id("issues"),
    userId: v.id("users"),
    closeReason: v.optional(v.string())
  },
  handler: async (ctx, args) => {
    await requireApprovedUnitOfficer(ctx, args.userId);
    const issue = await ctx.db.get(args.issueId);
    if (!issue) throw new Error("Issue not found");
    const unitOfficer = await ctx.db.query("unitOfficers").withIndex("by_user", (q) => q.eq("userId", args.userId)).unique();
    const UOName = unitOfficer?.fullName || "Unit Officer";
    const now = Date.now();
    await ctx.db.patch(args.issueId, {
      status: "closed",
      closedAt: now,
      closedBy: args.userId
    });
    await autoCloseActiveVisitForIssue(ctx, {
      issue: { ...issue, status: "closed" },
      reason: "Automatically cancelled: issue closed by Unit Officer.",
      performedByUserId: args.userId,
      performerRole: "unit_officer"
    });
    await handleIssueCancelledResourceRelease(
      ctx,
      issue,
      args.userId,
      "unit_officer",
      args.closeReason || "Issue closed by Unit Officer"
    );
    await ctx.db.insert("issueUpdates", {
      issueId: args.issueId,
      status: "closed",
      comment: args.closeReason ? `Issue officially closed by Unit Officer ${UOName}.
Reason: ${args.closeReason}` : `Issue officially closed by Unit Officer ${UOName}.`,
      updatedBy: args.userId,
      role: "unit_officer",
      attachments: [],
      scope: "officer_and_citizen",
      createdAt: now
    });
    if (issue.reportedBy) {
      await ctx.db.insert("notifications", {
        userId: issue.reportedBy,
        issueId: args.issueId,
        title: `Issue Closed - "${issue.title} (${issue.issueCode})"`,
        message: `Your issue "${issue.title}" (${issue.issueCode}) has been officially closed by Unit Officer ${UOName}.`,
        type: "status_change",
        read: false,
        createdAt: now
      });
    }
    if (issue.assignedFieldOfficer) {
      await ctx.db.insert("notifications", {
        userId: issue.assignedFieldOfficer,
        issueId: args.issueId,
        title: `Issue Closed - "${issue.title} (${issue.issueCode})"`,
        message: `Issue "${issue.title}" (${issue.issueCode}) has been officially closed by Unit Officer ${UOName}.`,
        type: "status_change",
        read: false,
        createdAt: now
      });
    }
    await ctx.db.insert("notifications", {
      userId: args.userId,
      issueId: args.issueId,
      title: `Issue Closed - "${issue.title} (${issue.issueCode})"`,
      message: `You successfully closed the issue "${issue.title}" (${issue.issueCode}).`,
      type: "status_change",
      read: false,
      createdAt: now
    });
    if (issue.reportedBy) {
      const citizen = await ctx.db.query("citizens").withIndex("by_user", (q) => q.eq("userId", issue.reportedBy)).first();
      if (citizen) {
        const existingClosedReward = await ctx.db.query("citizenPointTransactions").withIndex("by_issue", (q) => q.eq("relatedIssueId", args.issueId)).filter((q) => q.eq(q.field("type"), "issue_closed")).first();
        if (!existingClosedReward) {
          await awardCitizenPoints(ctx, {
            citizenId: citizen._id,
            userId: citizen.userId,
            type: "issue_closed",
            points: 10,
            reason: "Issue officially closed by Unit Officer",
            relatedIssueId: args.issueId,
            metadata: {
              source: "issue_closed",
              officerId: args.userId
            }
          });
          await checkAndAwardCitizenBadges(ctx, {
            citizenId: citizen._id,
            userId: citizen.userId,
            relatedIssueId: args.issueId
          });
        }
      }
    }
    await auditIssueActionMobile(ctx, {
      issue,
      performedByUserId: args.userId,
      performerRole: "unit_officer",
      action: "issue_closed",
      actionCategory: "resolution",
      oldValue: {
        status: issue.status
      },
      newValue: {
        status: "closed"
      },
      reason: args.closeReason,
      description: `Issue ${issue.issueCode} officially closed by Unit Officer.`
    });
    return { success: true };
  }
});
export {
  approveIssueResolution,
  assignIssueToFieldOfficer,
  closeIssue,
  extendSLADeadline,
  getAssignedFieldOfficers,
  getIssueById,
  getUnitOfficerByUserId,
  getUnitOfficerIssues,
  rejectDuplicateIssues,
  rejectIssue,
  reopenIssue,
  requestRework,
  updateUnitOfficerProfilePicture,
  verifyIssue
};
