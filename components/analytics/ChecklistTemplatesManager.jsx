"use client";

import React, { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  Archive,
  CheckCircle2,
  ClipboardCheck,
  CopyPlus,
  Database,
  Lock,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";

const CATEGORIES = [
  { key: "road", label: "Roads & Pavements" },
  { key: "electricity", label: "Streetlights & Electrical" },
  { key: "water", label: "Water Supply & Pipelines" },
  { key: "sanitation", label: "Sanitation & Sewage" },
  { key: "drainage", label: "Stormwater & Drainage" },
  { key: "solid_waste", label: "Solid Waste Management" },
  { key: "public_health", label: "Public Health & Hygiene" },
  { key: "other", label: "General Civic Maintenance" },
];

const PHASES = [
  { key: "pre_work", label: "Pre-Work & Safety" },
  { key: "work_execution", label: "Work Execution" },
  { key: "post_work", label: "Post-Work & QA" },
];

const EVIDENCE_OPTIONS = [
  { key: "none", label: "None" },
  { key: "before_photo", label: "Before Photo" },
  { key: "after_photo", label: "After Photo" },
  { key: "both", label: "Before & After" },
  { key: "note", label: "Completion Note" },
];

export default function ChecklistTemplatesManager({ userId, role = "city_admin", city = null }) {
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [selectedScope, setSelectedScope] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [feedback, setFeedback] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Create form modal state
  const [showBuilder, setShowBuilder] = useState(false);
  const [editingTemplateId, setEditingTemplateId] = useState(null);
  const [formName, setFormName] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formCategory, setFormCategory] = useState("road");
  const [formSubCategory, setFormSubCategory] = useState("");
  const [formScope, setFormScope] = useState(role === "admin" ? "system" : "city");
  const [formCity, setFormCity] = useState(city || "");
  const [formItems, setFormItems] = useState([
    {
      title: "Inspect work zone & establish safety perimeter",
      description: "",
      phase: "pre_work",
      required: true,
      protected: role === "admin",
      startWorkGate: true,
      evidenceRequirement: "before_photo",
    },
    {
      title: "Execute corrective repair per municipal standard",
      description: "",
      phase: "work_execution",
      required: true,
      protected: role === "admin",
      startWorkGate: false,
      evidenceRequirement: "after_photo",
    },
  ]);

  const templatesData = useQuery(
    api.checklistTemplates.getChecklistTemplates,
    userId
      ? {
          userId,
          category: selectedCategory === "all" ? undefined : selectedCategory,
          scope: selectedScope,
          status: statusFilter,
        }
      : "skip"
  );

  const templateStats = useQuery(
    api.checklistTemplates.getTemplateAnalyticsSummary,
    userId ? { userId, city: city || undefined } : "skip"
  );

  const checklistAnalytics = useQuery(
    api.siteVisitAnalytics.getChecklistAnalytics,
    userId ? { userId, city: city || undefined, period: "30d" } : "skip"
  );

  const seedDefaults = useMutation(api.checklistTemplates.seedDefaultSystemTemplates);
  const createTemplate = useMutation(api.checklistTemplates.createChecklistTemplate);
  const updateDraft = useMutation(api.checklistTemplates.updateChecklistTemplateDraft);
  const createVersion = useMutation(api.checklistTemplates.createChecklistTemplateVersion);
  const publishTemplate = useMutation(api.checklistTemplates.publishChecklistTemplate);
  const archiveTemplate = useMutation(api.checklistTemplates.archiveChecklistTemplate);

  const templates = templatesData?.templates ?? [];

  const usageLookup = useMemo(() => {
    const map = new Map();
    for (const item of templateStats?.templateUsage ?? []) {
      map.set(item.templateId, item.usageCount);
    }
    return map;
  }, [templateStats?.templateUsage]);

  const showToast = (type, message) => {
    setFeedback({ type, message });
    setTimeout(() => setFeedback(null), 5000);
  };

  const handleSeedSystemDefaults = async () => {
    setIsSubmitting(true);
    try {
      const res = await seedDefaults({ userId });
      showToast(
        "success",
        `Seeded ${res?.createdCount ?? 0} system baseline checklist template(s).`
      );
    } catch (err) {
      showToast("error", err?.message || "Failed to seed baseline templates.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const openCreateModal = () => {
    setEditingTemplateId(null);
    setFormName("");
    setFormDescription("");
    setFormCategory("road");
    setFormSubCategory("");
    setFormScope(role === "admin" ? "system" : "city");
    setFormCity(city || "");
    setFormItems([
      {
        title: "Verify site safety perimeter and capture pre-work condition",
        description: "",
        phase: "pre_work",
        required: true,
        protected: role === "admin",
        startWorkGate: true,
        evidenceRequirement: "before_photo",
      },
      {
        title: "Complete authorized municipal corrective work and capture after photo",
        description: "",
        phase: "work_execution",
        required: true,
        protected: role === "admin",
        startWorkGate: false,
        evidenceRequirement: "after_photo",
      },
    ]);
    setShowBuilder(true);
  };

  const openEditDraftModal = (tpl) => {
    setEditingTemplateId(tpl._id);
    setFormName(tpl.name || "");
    setFormDescription(tpl.description || "");
    setFormCategory(tpl.category || "road");
    setFormSubCategory(tpl.subCategory || "");
    setFormScope(tpl.scope || "city");
    setFormCity(tpl.city || city || "");
    setFormItems(
      (tpl.items || []).map((i) => ({
        itemKey: i.itemKey,
        title: i.title,
        description: i.description || "",
        phase: i.phase,
        required: Boolean(i.required),
        protected: Boolean(i.protected),
        startWorkGate: Boolean(i.startWorkGate),
        evidenceRequirement: i.evidenceRequirement || "none",
      }))
    );
    setShowBuilder(true);
  };

  const handleSaveTemplate = async (publishImmediately = false) => {
    if (!formName.trim() || formItems.length < 2) {
      showToast("error", "Template requires a name and at least 2 checklist items.");
      return;
    }
    setIsSubmitting(true);
    try {
      const normalizedItems = formItems.map((i, idx) => ({
        itemKey: i.itemKey || `tpl_${idx + 1}`,
        title: i.title.trim(),
        description: i.description?.trim() || undefined,
        phase: i.phase,
        required: Boolean(i.required),
        protected: formScope === "system" ? Boolean(i.protected) : false,
        startWorkGate: i.phase === "pre_work" ? Boolean(i.startWorkGate) : false,
        evidenceRequirement: i.evidenceRequirement,
      }));

      if (editingTemplateId) {
        await updateDraft({
          userId,
          templateId: editingTemplateId,
          name: formName.trim(),
          description: formDescription.trim() || undefined,
          subCategory: formSubCategory.trim() || undefined,
          items: normalizedItems,
        });
        if (publishImmediately) {
          await publishTemplate({ userId, templateId: editingTemplateId });
        }
        showToast("success", publishImmediately ? "Draft updated and published." : "Draft saved.");
      } else {
        await createTemplate({
          userId,
          name: formName.trim(),
          description: formDescription.trim() || undefined,
          scope: role === "admin" ? formScope : "city",
          city: formScope === "city" ? formCity.trim() || city || undefined : undefined,
          category: formCategory,
          subCategory: formSubCategory.trim() || undefined,
          items: normalizedItems,
          publishImmediately,
        });
        showToast(
          "success",
          publishImmediately ? "Checklist template created & published." : "Checklist draft created."
        );
      }
      setShowBuilder(false);
    } catch (err) {
      showToast("error", err?.message || "Failed to save template.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateVersion = async (tplId) => {
    setIsSubmitting(true);
    try {
      const created = await createVersion({ userId, sourceTemplateId: tplId });
      showToast("success", `Created draft v${created?.version ?? ""} from published template.`);
    } catch (err) {
      showToast("error", err?.message || "Failed to create template version.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePublish = async (tplId) => {
    setIsSubmitting(true);
    try {
      await publishTemplate({ userId, templateId: tplId });
      showToast("success", "Checklist template published.");
    } catch (err) {
      showToast("error", err?.message || "Failed to publish template.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleArchive = async (tplId) => {
    setIsSubmitting(true);
    try {
      await archiveTemplate({ userId, templateId: tplId });
      showToast("success", "Checklist template archived.");
    } catch (err) {
      showToast("error", err?.message || "Failed to archive template.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const qa = checklistAnalytics?.summary;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-3 rounded-2xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800">
              <ClipboardCheck className="w-6 h-6 text-teal-600 dark:text-teal-400" />
            </div>
            <div>
              <h2 className="text-xl font-black text-slate-900 dark:text-white">
                Work Checklist Templates &amp; QA Governance
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                {role === "admin"
                  ? "Manage system-wide protected baseline safety templates, city overrides, and cross-city QA adoption."
                  : `Manage ${city || "city"}-specific checklist extensions layered safely over System Admin protected baselines.`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {role === "admin" && (
              <button
                onClick={handleSeedSystemDefaults}
                disabled={isSubmitting}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100"
              >
                <Database className="w-4 h-4 text-teal-600" />
                Seed Default System Baselines
              </button>
            )}
            <button
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-xs font-bold text-white shadow-sm"
            >
              <Plus className="w-4 h-4" />
              New {role === "admin" ? "Checklist" : "City"} Template
            </button>
          </div>
        </div>

        {feedback && (
          <div
            className={`mt-4 px-4 py-3 rounded-xl text-xs font-bold ${
              feedback.type === "error"
                ? "bg-red-50 text-red-700 border border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900"
                : "bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900"
            }`}
          >
            {feedback.message}
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mt-5">
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Published Templates
            </div>
            <div className="text-2xl font-black text-slate-900 dark:text-white mt-1">
              {templateStats?.publishedCount ?? 0}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {templateStats?.systemTemplatesCount ?? 0} system ·{" "}
              {templateStats?.cityTemplatesCount ?? 0} city
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Issue Checklists (30d)
            </div>
            <div className="text-2xl font-black text-slate-900 dark:text-white mt-1">
              {qa?.totalChecklists ?? 0}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {qa?.verifiedCount ?? 0} verified · {qa?.reworkChecklistCount ?? 0} rework
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              AI Recommendation Rate
            </div>
            <div className="text-2xl font-black text-violet-600 dark:text-violet-400 mt-1">
              {qa?.aiAdoptionRate !== null && qa?.aiAdoptionRate !== undefined
                ? `${qa.aiAdoptionRate}%`
                : "N/A"}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {qa?.aiAssistedCount ?? 0} AI-assisted · {qa?.aiFallbackCount ?? 0} fallback
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Mandatory Completion
            </div>
            <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1">
              {qa?.mandatoryCompletionRate !== null && qa?.mandatoryCompletionRate !== undefined
                ? `${qa.mandatoryCompletionRate}%`
                : "N/A"}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {qa?.completedMandatoryTasks ?? 0}/{qa?.mandatoryTasks ?? 0} items ·{" "}
              {qa?.evidenceComplianceRate !== null && qa?.evidenceComplianceRate !== undefined
                ? `${qa.evidenceComplianceRate}% photo QA`
                : "photo QA N/A"}
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Blocked &amp; N/A Exceptions
            </div>
            <div className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1">
              {(qa?.blockedTasksCount ?? 0) + (qa?.naRequestedCount ?? 0)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {qa?.blockedTasksCount ?? 0} blocked · {qa?.naApprovedCount ?? 0} N/A approved
            </div>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
        <select
          value={selectedCategory}
          onChange={(e) => setSelectedCategory(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100"
        >
          <option value="all">All Categories</option>
          {CATEGORIES.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </select>

        <select
          value={selectedScope}
          onChange={(e) => setSelectedScope(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100"
        >
          <option value="all">System + City Templates</option>
          <option value="system">System Baselines Only</option>
          <option value="city">City Extensions Only</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100"
        >
          <option value="all">All Versions &amp; Statuses</option>
          <option value="published">Published</option>
          <option value="draft">Drafts</option>
          <option value="archived">Archived</option>
        </select>
      </div>

      {/* Templates Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {templates.length === 0 ? (
          <div className="lg:col-span-2 p-10 text-center rounded-3xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
            <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
              No custom templates match the current filters.
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Built-in default baselines automatically protect every category until custom templates are published.
            </p>
          </div>
        ) : (
          templates.map((tpl) => {
            const canEditScope = role === "admin" || tpl.scope === "city";
            const protectedCount = (tpl.items || []).filter((i) => i.protected).length;
            return (
              <div
                key={tpl._id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                            tpl.scope === "system"
                              ? "bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                              : "bg-teal-100 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300"
                          }`}
                        >
                          {tpl.scope === "system" ? "System Baseline" : `City · ${tpl.city}`}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                            tpl.status === "published"
                              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                              : tpl.status === "draft"
                              ? "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                              : "bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                          }`}
                        >
                          {tpl.status} · v{tpl.version}
                        </span>
                      </div>
                      <h3 className="text-base font-extrabold text-slate-900 dark:text-white mt-2">
                        {tpl.name}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Category: <strong className="capitalize">{tpl.category}</strong>
                        {tpl.subCategory ? ` · ${tpl.subCategory}` : ""} · Used{" "}
                        <strong>{usageLookup.get(String(tpl._id)) ?? 0}</strong> time(s)
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                    {(tpl.items || []).map((item, idx) => (
                      <div
                        key={item.itemKey || idx}
                        className="flex items-center justify-between gap-2 text-xs px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {item.protected ? (
                            <Lock className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          )}
                          <span className="truncate font-semibold text-slate-800 dark:text-slate-200">
                            {item.title}
                          </span>
                        </div>
                        <span className="text-[10px] font-bold uppercase text-slate-500 shrink-0">
                          {item.phase} · {item.required ? "REQ" : "OPT"}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-[11px] font-semibold text-slate-500">
                    {tpl.items?.length ?? 0} items ({protectedCount} protected)
                  </span>
                  {canEditScope && (
                    <div className="flex items-center gap-2">
                      {tpl.status === "draft" && (
                        <>
                          <button
                            onClick={() => openEditDraftModal(tpl)}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200"
                          >
                            Edit Draft
                          </button>
                          <button
                            onClick={() => handlePublish(tpl._id)}
                            disabled={isSubmitting}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-xs font-bold text-white"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            Publish
                          </button>
                        </>
                      )}
                      {tpl.status === "published" && (
                        <>
                          <button
                            onClick={() => handleCreateVersion(tpl._id)}
                            disabled={isSubmitting}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200"
                          >
                            <CopyPlus className="w-3.5 h-3.5" />
                            New Version
                          </button>
                          <button
                            onClick={() => handleArchive(tpl._id)}
                            disabled={isSubmitting}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold text-slate-500 hover:text-red-600"
                          >
                            <Archive className="w-3.5 h-3.5" />
                            Archive
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Template Builder Modal */}
      {showBuilder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
          <div className="w-full max-w-3xl rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-2xl space-y-4 my-8">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-black text-slate-900 dark:text-white">
                {editingTemplateId ? "Edit Draft Template" : "Create Work Checklist Template"}
              </h3>
              <button
                onClick={() => setShowBuilder(false)}
                className="text-xs font-bold text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Template Name *
                </label>
                <input
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g., Monsoon Emergency Road Patching"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Category *
                </label>
                <select
                  value={formCategory}
                  onChange={(e) => setFormCategory(e.target.value)}
                  disabled={Boolean(editingTemplateId)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Subcategory (Optional)
                </label>
                <input
                  value={formSubCategory}
                  onChange={(e) => setFormSubCategory(e.target.value)}
                  placeholder="e.g., Pothole Repair"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                />
              </div>
              {role === "admin" && (
                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Scope
                  </label>
                  <select
                    value={formScope}
                    onChange={(e) => setFormScope(e.target.value)}
                    disabled={Boolean(editingTemplateId)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                  >
                    <option value="system">System Baseline (Global)</option>
                    <option value="city">Specific City Extension</option>
                  </select>
                </div>
              )}
              {formScope === "city" && role === "admin" && (
                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    City *
                  </label>
                  <input
                    value={formCity}
                    onChange={(e) => setFormCity(e.target.value)}
                    placeholder="City name"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                  />
                </div>
              )}
            </div>

            {/* Items editor */}
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase text-slate-500">
                  Checklist Tasks ({formItems.length}/15)
                </span>
                <button
                  onClick={() =>
                    setFormItems((prev) => [
                      ...prev,
                      {
                        title: "",
                        description: "",
                        phase: "work_execution",
                        required: true,
                        protected: false,
                        startWorkGate: false,
                        evidenceRequirement: "after_photo",
                      },
                    ])
                  }
                  disabled={formItems.length >= 15}
                  className="text-xs font-bold text-teal-600 hover:underline"
                >
                  + Add Task Row
                </button>
              </div>

              {formItems.map((item, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 space-y-2"
                >
                  <div className="flex items-center gap-2">
                    <input
                      value={item.title}
                      onChange={(e) =>
                        setFormItems((prev) =>
                          prev.map((row, rIdx) =>
                            rIdx === idx ? { ...row, title: e.target.value } : row
                          )
                        )
                      }
                      placeholder={`Task ${idx + 1} title`}
                      className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                    />
                    {formItems.length > 2 && (
                      <button
                        onClick={() =>
                          setFormItems((prev) => prev.filter((_, rIdx) => rIdx !== idx))
                        }
                        className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <select
                      value={item.phase}
                      onChange={(e) =>
                        setFormItems((prev) =>
                          prev.map((row, rIdx) =>
                            rIdx === idx ? { ...row, phase: e.target.value } : row
                          )
                        )
                      }
                      className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    >
                      {PHASES.map((p) => (
                        <option key={p.key} value={p.key}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={item.evidenceRequirement}
                      onChange={(e) =>
                        setFormItems((prev) =>
                          prev.map((row, rIdx) =>
                            rIdx === idx ? { ...row, evidenceRequirement: e.target.value } : row
                          )
                        )
                      }
                      className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    >
                      {EVIDENCE_OPTIONS.map((ev) => (
                        <option key={ev.key} value={ev.key}>
                          {ev.label}
                        </option>
                      ))}
                    </select>
                    {(item.evidenceRequirement === "before_photo" ||
                      item.evidenceRequirement === "after_photo" ||
                      item.evidenceRequirement === "both") && (
                      <select
                        value={item.minPhotos || 1}
                        onChange={(e) =>
                          setFormItems((prev) =>
                            prev.map((row, rIdx) =>
                              rIdx === idx ? { ...row, minPhotos: Number(e.target.value) } : row
                            )
                          )
                        }
                        className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      >
                        <option value={1}>Min 1 photo</option>
                        <option value={2}>Min 2 photos</option>
                        <option value={3}>Min 3 photos</option>
                      </select>
                    )}
                    <label className="inline-flex items-center gap-1 font-semibold">
                      <input
                        type="checkbox"
                        checked={item.required}
                        onChange={(e) =>
                          setFormItems((prev) =>
                            prev.map((row, rIdx) =>
                              rIdx === idx ? { ...row, required: e.target.checked } : row
                            )
                          )
                        }
                      />
                      Mandatory
                    </label>
                    {formScope === "system" && role === "admin" && (
                      <label className="inline-flex items-center gap-1 font-semibold text-indigo-600 dark:text-indigo-400">
                        <input
                          type="checkbox"
                          checked={item.protected}
                          onChange={(e) =>
                            setFormItems((prev) =>
                              prev.map((row, rIdx) =>
                                rIdx === idx ? { ...row, protected: e.target.checked } : row
                              )
                            )
                          }
                        />
                        Protected Baseline
                      </label>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                disabled={isSubmitting}
                onClick={() => handleSaveTemplate(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                Save Draft
              </button>
              <button
                disabled={isSubmitting}
                onClick={() => handleSaveTemplate(true)}
                className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-xs font-bold text-white"
              >
                Save &amp; Publish
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
