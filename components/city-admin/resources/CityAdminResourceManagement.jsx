"use client";

import React, { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import ResourceAnalyticsSection from "../../analytics/ResourceAnalyticsSection";
import {
  AlertTriangle,
  Archive,
  Box,
  CheckCircle2,
  ClipboardList,
  Edit3,
  History,
  Layers,
  Plus,
  Search,
  Truck,
  Users,
  Wrench,
  X,
} from "lucide-react";

const RESOURCE_TYPES = [
  { value: "consumable_material", label: "Consumable Material" },
  { value: "reusable_equipment", label: "Tools & Equipment" },
  { value: "manpower", label: "Manpower" },
  { value: "vehicle", label: "Vehicle" },
];

const RESOURCE_CATEGORIES = [
  { value: "electrical", label: "Electrical & Streetlighting" },
  { value: "road_civil", label: "Road & Civil Works" },
  { value: "plumbing_water", label: "Water & Plumbing" },
  { value: "drainage_sewer", label: "Drainage & Sewerage" },
  { value: "sanitation_cleaning", label: "Sanitation & Cleaning" },
  { value: "safety_gear", label: "Safety & Traffic Gear" },
  { value: "heavy_machinery", label: "Tools & Heavy Machinery" },
  { value: "skilled_labour", label: "Skilled Manpower" },
  { value: "transport_vehicle", label: "Fleet & Vehicles" },
  { value: "other", label: "General / Other" },
];

const UNITS = [
  "pieces",
  "kilograms",
  "litres",
  "metres",
  "sets",
  "bags",
  "workers",
  "vehicles",
  "hours",
  "units",
];

const CONDITIONS = [
  { value: "operational", label: "Operational" },
  { value: "needs_maintenance", label: "Needs Maintenance" },
  { value: "damaged", label: "Damaged" },
  { value: "lost", label: "Lost" },
  { value: "retired", label: "Retired" },
];

const SUB_TABS = [
  { id: "overview", label: "Inventory Overview", icon: Layers },
  { id: "catalogue", label: "Resource Catalogue", icon: Box },
  { id: "equipment", label: "Equipment & Vehicles", icon: Wrench },
  { id: "shortages", label: "Shortage Escalation Centre", icon: AlertTriangle },
  { id: "requests", label: "Field Requests", icon: ClipboardList },
  { id: "transactions", label: "Transactions & Audit", icon: History },
];

const ESCALATION_STATUS_LABELS = {
  draft: "Draft",
  open: "Escalated to City Admin",
  escalated_to_city_admin: "Escalated to City Admin",
  in_review: "Under Review",
  under_review: "Under Review",
  replenishment_pending: "Replenishment Pending",
  alternative_proposed: "Alternative Proposed",
  partially_addressed: "Partially Addressed",
  resolved: "Resolved",
  rejected: "Rejected",
  dismissed: "Rejected",
  cancelled: "Cancelled",
};

function normEscStatus(status) {
  const s = String(status || "escalated_to_city_admin").toLowerCase();
  if (s === "open") return "escalated_to_city_admin";
  if (s === "in_review") return "under_review";
  if (s === "dismissed") return "rejected";
  return s;
}

function isEscActive(status) {
  return !["resolved", "rejected", "cancelled", "dismissed"].includes(normEscStatus(status));
}

export default function CityAdminResourceManagement({ cityAdminUserId, city }) {
  const [subTab, setSubTab] = useState("overview");
  const [searchTerm, setSearchTerm] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [isBusy, setIsBusy] = useState(false);

  // Add / Edit Resource Modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [formName, setFormName] = useState("");
  const [formCode, setFormCode] = useState("");
  const [formType, setFormType] = useState("consumable_material");
  const [formCategory, setFormCategory] = useState("electrical");
  const [formUnit, setFormUnit] = useState("pieces");
  const [formQty, setFormQty] = useState("10");
  const [formThreshold, setFormThreshold] = useState("3");
  const [formLocation, setFormLocation] = useState("Central Municipal Depot");
  const [formDepartment, setFormDepartment] = useState("electricity");
  const [formDescription, setFormDescription] = useState("");
  const [formAssets, setFormAssets] = useState("");
  const [formCondition, setFormCondition] = useState("operational");

  // Stock Adjustment / Replenishment Modal
  const [adjustItem, setAdjustItem] = useState(null);
  const [adjustType, setAdjustType] = useState("add");
  const [adjustQty, setAdjustQty] = useState("5");
  const [adjustCondition, setAdjustCondition] = useState("operational");
  const [adjustLocation, setAdjustLocation] = useState("");
  const [adjustRef, setAdjustRef] = useState("");
  const [adjustEscId, setAdjustEscId] = useState("");
  const [adjustReason, setAdjustReason] = useState("");

  // Archive / Restore Modal
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [archiveReason, setArchiveReason] = useState("");

  // Shortage Escalation Centre Filters & Drawer
  const [escSearch, setEscSearch] = useState("");
  const [escStatusFilter, setEscStatusFilter] = useState("active");
  const [escPriorityFilter, setEscPriorityFilter] = useState("all");
  const [escDeptFilter, setEscDeptFilter] = useState("all");
  const [escOfficerFilter, setEscOfficerFilter] = useState("all");
  const [escDateFilter, setEscDateFilter] = useState("all");
  const [selectedEscId, setSelectedEscId] = useState(null);
  const [escActionMode, setEscActionMode] = useState("partial_replenishment");
  const [escReplenishQty, setEscReplenishQty] = useState("5");
  const [escReplenishRef, setEscReplenishRef] = useState("");
  const [escAltInvId, setEscAltInvId] = useState("");
  const [escExtSource, setEscExtSource] = useState("");
  const [escResNotes, setEscResNotes] = useState("");
  const [escComment, setEscComment] = useState("");
  const [escModalFeedback, setEscModalFeedback] = useState(null);

  const inventoryData = useQuery(
    api.resources.getResourceInventory,
    cityAdminUserId ? { userId: cityAdminUserId, includeArchived } : "skip"
  );
  const requests = useQuery(
    api.resources.getCityResourceRequestsForAdmin,
    cityAdminUserId ? { userId: cityAdminUserId } : "skip"
  );
  const escalations = useQuery(
    api.resources.getCityShortageEscalations,
    cityAdminUserId ? { userId: cityAdminUserId } : "skip"
  );
  const transactions = useQuery(
    api.resources.getCityResourceTransactions,
    cityAdminUserId ? { userId: cityAdminUserId, limit: 120 } : "skip"
  );

  const createResource = useMutation(api.resources.createResourceInventoryItem);
  const updateResource = useMutation(api.resources.updateResourceInventoryItem);
  const archiveResource = useMutation(api.resources.archiveResourceInventoryItem);
  const adjustStock = useMutation(api.resources.recordStockAdjustment);
  const updateShortageEsc = useMutation(api.resources.updateShortageEscalation);

  const selectedEsc = useMemo(
    () => (escalations ?? []).find((e) => String(e._id) === String(selectedEscId)) || null,
    [escalations, selectedEscId]
  );

  const escKpis = useMemo(() => {
    const list = escalations ?? [];
    const now = Date.now();
    return {
      pending: list.filter((e) => normEscStatus(e.status) === "escalated_to_city_admin").length,
      urgent: list.filter((e) => isEscActive(e.status) && e.priority === "critical").length,
      underReview: list.filter((e) => normEscStatus(e.status) === "under_review").length,
      replPending: list.filter((e) => normEscStatus(e.status) === "replenishment_pending").length,
      partAddressed: list.filter((e) => normEscStatus(e.status) === "partially_addressed").length,
      slaCritical: list.filter(
        (e) =>
          isEscActive(e.status) &&
          (e.issueSlaBreached || (e.issueSlaDeadline && e.issueSlaDeadline - now <= 12 * 3_600_000))
      ).length,
      resolved: list.filter((e) => normEscStatus(e.status) === "resolved").length,
    };
  }, [escalations]);

  const escOfficers = useMemo(
    () => Array.from(new Set((escalations ?? []).map((e) => e.escalatedByName).filter(Boolean))),
    [escalations]
  );

  const filteredEscalations = useMemo(() => {
    const q = escSearch.trim().toLowerCase();
    const now = Date.now();
    return (escalations ?? []).filter((e) => {
      const st = normEscStatus(e.status);
      if (escStatusFilter === "active" && !isEscActive(st)) return false;
      if (escStatusFilter !== "all" && escStatusFilter !== "active" && st !== escStatusFilter) {
        return false;
      }
      if (escPriorityFilter !== "all" && e.priority !== escPriorityFilter) return false;
      if (escDeptFilter !== "all" && String(e.department || "").toLowerCase() !== escDeptFilter) {
        return false;
      }
      if (escOfficerFilter !== "all" && e.escalatedByName !== escOfficerFilter) return false;
      if (escDateFilter === "7d" && now - (e.createdAt ?? 0) > 7 * 86_400_000) return false;
      if (escDateFilter === "30d" && now - (e.createdAt ?? 0) > 30 * 86_400_000) return false;
      if (!q) return true;
      return (
        String(e.resourceName || "").toLowerCase().includes(q) ||
        String(e.escalationCode || "").toLowerCase().includes(q) ||
        String(e.escalatedByName || "").toLowerCase().includes(q) ||
        (e.affectedIssueCodes ?? []).some((c) => String(c).toLowerCase().includes(q))
      );
    });
  }, [
    escalations,
    escSearch,
    escStatusFilter,
    escPriorityFilter,
    escDeptFilter,
    escOfficerFilter,
    escDateFilter,
  ]);

  const items = inventoryData?.items ?? [];
  const summary = inventoryData?.summary ?? {};

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return items
      .filter((i) => (typeFilter === "all" ? true : i.resourceType === typeFilter))
      .filter((i) =>
        q
          ? i.resourceName.toLowerCase().includes(q) ||
            i.resourceCode.toLowerCase().includes(q) ||
            i.storageLocation.toLowerCase().includes(q) ||
            i.department.toLowerCase().includes(q)
          : true
      );
  }, [items, searchTerm, typeFilter]);

  const equipmentItems = useMemo(
    () =>
      items.filter(
        (i) => i.resourceType === "reusable_equipment" || i.resourceType === "vehicle"
      ),
    [items]
  );

  const openAdd = () => {
    setEditingItem(null);
    setFormName("");
    setFormCode("");
    setFormType("consumable_material");
    setFormCategory("electrical");
    setFormUnit("pieces");
    setFormQty("10");
    setFormThreshold("3");
    setFormLocation("Central Municipal Depot");
    setFormDepartment("electricity");
    setFormDescription("");
    setFormAssets("");
    setFormCondition("operational");
    setShowAddModal(true);
  };

  const openEdit = (item) => {
    setEditingItem(item);
    setFormName(item.resourceName);
    setFormCode(item.resourceCode);
    setFormType(item.resourceType);
    setFormCategory(item.resourceCategory);
    setFormUnit(item.unit);
    setFormThreshold(String(item.minStockThreshold ?? 0));
    setFormLocation(item.storageLocation);
    setFormDepartment(item.department);
    setFormDescription(item.description || "");
    setFormCondition(item.operationalCondition);
    setShowAddModal(true);
  };

  const handleSaveResource = async (e) => {
    e.preventDefault();
    if (!cityAdminUserId || isBusy) return;
    setIsBusy(true);
    setFeedback(null);
    try {
      if (editingItem) {
        await updateResource({
          userId: cityAdminUserId,
          inventoryId: editingItem._id,
          name: formName,
          description: formDescription,
          storageLocation: formLocation,
          department: formDepartment,
          minStockThreshold: Number(formThreshold) || 0,
          operationalCondition: formCondition,
        });
        setFeedback({ type: "success", msg: `Updated "${formName}" cleanly.` });
      } else {
        await createResource({
          userId: cityAdminUserId,
          name: formName,
          code: formCode,
          resourceCategory: formCategory,
          resourceType: formType,
          unit: formUnit,
          description: formDescription || undefined,
          initialQuantity: Math.max(0, Number(formQty) || 0),
          minStockThreshold: Math.max(0, Number(formThreshold) || 0),
          storageLocation: formLocation,
          department: formDepartment,
          operationalCondition: formCondition,
          assetIdentifiers: formAssets
            .split(",")
            .map((a) => a.trim())
            .filter(Boolean),
          idempotencyKey: `create_${formCode}_${Date.now()}`,
        });
        setFeedback({ type: "success", msg: `Registered "${formName}" in ${city} inventory.` });
      }
      setShowAddModal(false);
    } catch (err) {
      setFeedback({ type: "error", msg: err?.message || "Failed to save resource." });
    } finally {
      setIsBusy(false);
    }
  };

  const handleSubmitAdjustment = async (e) => {
    e.preventDefault();
    if (!cityAdminUserId || !adjustItem || isBusy) return;
    setIsBusy(true);
    setFeedback(null);
    try {
      await adjustStock({
        userId: cityAdminUserId,
        inventoryId: adjustItem._id,
        adjustmentType: adjustType,
        quantity: adjustType === "set_condition" ? undefined : Math.max(1, Number(adjustQty) || 0),
        operationalCondition: adjustCondition,
        storageLocation: adjustLocation.trim() || undefined,
        replenishmentReference: adjustRef.trim() || undefined,
        associatedEscalationId: adjustType === "add" && adjustEscId ? adjustEscId : undefined,
        reason: adjustReason,
        idempotencyKey: `adj_${adjustItem._id}_${Date.now()}`,
      });
      setFeedback({
        type: "success",
        msg: `Updated stock for ${adjustItem.resourceName}. Any waiting Unit Officers have been notified without auto-reserving.`,
      });
      setAdjustItem(null);
      setAdjustReason("");
      setAdjustRef("");
      setAdjustEscId("");
    } catch (err) {
      setFeedback({ type: "error", msg: err?.message || "Stock adjustment rejected." });
    } finally {
      setIsBusy(false);
    }
  };

  const handleEscUpdateAction = async (actionOverride, explicitNote) => {
    if (!cityAdminUserId || !selectedEsc || isBusy) return;
    const action = actionOverride || escActionMode;
    const noteText = (explicitNote ?? escResNotes).trim();
    const extSourceText = escExtSource.trim();

    setEscModalFeedback(null);
    setFeedback(null);

    if (action === "add_comment" && noteText.length < 3) {
      setEscModalFeedback({ type: "error", msg: "Comment must be at least 3 characters." });
      return;
    }
    if (action === "confirm_external_sourcing" && extSourceText.length < 2) {
      setEscModalFeedback({
        type: "error",
        msg: "Enter external supplier, hiring, or contract source details before confirming.",
      });
      return;
    }
    if (action === "propose_alternative" && !escAltInvId) {
      setEscModalFeedback({
        type: "error",
        msg: "Select an available substitute inventory resource before proposing an alternative.",
      });
      return;
    }
    if (
      ["confirm_external_sourcing", "partial_replenishment", "stock_transfer", "propose_alternative", "reject"].includes(
        action
      ) &&
      noteText.length < 5
    ) {
      setEscModalFeedback({
        type: "error",
        msg: "Enter action / resolution notes (minimum 5 characters) before executing.",
      });
      return;
    }

    setIsBusy(true);
    try {
      const remShortfall = Math.max(1, selectedEsc.shortfallQuantity - (selectedEsc.addressedQuantity ?? 0));
      const res = await updateShortageEsc({
        userId: cityAdminUserId,
        escalationId: selectedEsc._id,
        action,
        note: noteText || undefined,
        replenishQuantity:
          action === "partial_replenishment" || action === "stock_transfer"
            ? Math.max(1, Number(escReplenishQty) || remShortfall)
            : undefined,
        replenishmentReference: escReplenishRef.trim() || undefined,
        alternativeInventoryId:
          action === "propose_alternative" && escAltInvId ? escAltInvId : undefined,
        externalSourceDetails: action === "confirm_external_sourcing" ? extSourceText : undefined,
        externalConfirmedQuantity:
          action === "confirm_external_sourcing"
            ? Math.max(1, Number(escReplenishQty) || remShortfall)
            : undefined,
        idempotencyKey: `esc_act_${selectedEsc._id}_${Date.now()}`,
      });
      const successMsg = `Escalation #${selectedEsc.escalationCode} updated → ${ESCALATION_STATUS_LABELS[res?.status] || res?.status}.`;
      setFeedback({ type: "success", msg: successMsg });
      setEscModalFeedback({ type: "success", msg: successMsg });
      if (action === "add_comment") {
        setEscComment("");
      } else {
        setEscResNotes("");
      }
    } catch (err) {
      const errMsg = err?.data || err?.message || "Could not update shortage escalation.";
      setFeedback({ type: "error", msg: errMsg });
      setEscModalFeedback({ type: "error", msg: errMsg });
    } finally {
      setIsBusy(false);
    }
  };

  const handleConfirmArchiveToggle = async (e) => {
    e.preventDefault();
    if (!cityAdminUserId || !archiveTarget || isBusy) return;
    const actionLabel = archiveTarget.isArchived ? "Restore" : "Archive";
    setIsBusy(true);
    setFeedback(null);
    try {
      await archiveResource({
        userId: cityAdminUserId,
        inventoryId: archiveTarget._id,
        archive: !archiveTarget.isArchived,
        reason: archiveReason.trim(),
      });
      setFeedback({ type: "success", msg: `${actionLabel}d "${archiveTarget.resourceName}".` });
      setArchiveTarget(null);
      setArchiveReason("");
    } catch (err) {
      setFeedback({ type: "error", msg: err?.message || `Failed to ${actionLabel.toLowerCase()} resource.` });
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-teal-600 via-cyan-600 to-blue-600 p-6 text-white shadow-lg">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-cyan-100">
            CityCare V2.5 · {city || "Municipal Inventory"}
          </div>
          <h2 className="text-2xl font-black mt-0.5">
            Municipal Resource, Inventory, Equipment &amp; Manpower Control
          </h2>
          <p className="text-sm text-cyan-50/90 mt-1">
            Manage city materials, reusable equipment assets, vehicles, manpower availability &amp; shortage escalations.
          </p>
        </div>
        <button
          onClick={openAdd}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white text-teal-700 font-extrabold text-sm shadow hover:bg-cyan-50 transition-all shrink-0"
        >
          <Plus className="w-4 h-4" /> Register Resource
        </button>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 p-3.5 rounded-xl border text-sm font-semibold ${
            feedback.type === "success"
              ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300"
              : "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300"
          }`}
        >
          <span>{feedback.msg}</span>
          <button onClick={() => setFeedback(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Navigation Sub-Tabs */}
      <div className="flex flex-wrap gap-2">
        {SUB_TABS.map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-extrabold border transition-all ${
                active
                  ? "bg-teal-600 text-white border-teal-600 shadow"
                  : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800"
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Sub-tab 1: Inventory Overview */}
      {subTab === "overview" && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: "Total Resources", val: summary.totalRegisteredResources ?? 0, tone: "text-slate-900 dark:text-white" },
              { label: "Available", val: summary.availableResourcesCount ?? 0, tone: "text-emerald-600 dark:text-emerald-400" },
              { label: "Allocated / Active", val: summary.allocatedCount ?? 0, tone: "text-cyan-600 dark:text-cyan-400" },
              { label: "Low Stock Alerts", val: summary.lowStockCount ?? 0, tone: "text-amber-600 dark:text-amber-400" },
              { label: "Out of Stock", val: summary.outOfStockCount ?? 0, tone: "text-rose-600 dark:text-rose-400" },
              { label: "Damaged / Maint.", val: summary.damagedOrMaintenanceCount ?? 0, tone: "text-orange-600 dark:text-orange-400" },
            ].map((k) => (
              <div
                key={k.label}
                className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm"
              >
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {k.label}
                </div>
                <div className={`text-2xl font-black mt-1 ${k.tone}`}>{k.val}</div>
              </div>
            ))}
          </div>

          <ResourceAnalyticsSection userId={cityAdminUserId} role="city_admin" defaultCity={city} />
        </div>
      )}

      {/* Sub-tab 2: Resource Catalogue */}
      {subTab === "catalogue" && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-1 min-w-[220px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
              <Search className="w-4 h-4 text-slate-400" />
              <input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search resource name, code, depot or department..."
                className="bg-transparent w-full text-sm outline-none text-slate-900 dark:text-white"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold"
              >
                <option value="all">All Types</option>
                {RESOURCE_TYPES.map((rt) => (
                  <option key={rt.value} value={rt.value}>
                    {rt.label}
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeArchived}
                  onChange={(e) => setIncludeArchived(e.target.checked)}
                />
                Show Archived
              </label>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-bold">
                <tr>
                  <th className="px-3 py-3">Resource</th>
                  <th className="px-3 py-3">Type</th>
                  <th className="px-3 py-3">Avail / Total</th>
                  <th className="px-3 py-3">Res / Iss / Cons / Ret</th>
                  <th className="px-3 py-3">Depot &amp; Dept</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredItems.map((item) => (
                  <tr key={item._id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                    <td className="px-3 py-3">
                      <div className="font-bold text-slate-900 dark:text-white">
                        {item.resourceName}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {item.resourceCode} · Min threshold {item.minStockThreshold} {item.unit}
                      </div>
                    </td>
                    <td className="px-3 py-3 capitalize">
                      {item.resourceType.replace(/_/g, " ")}
                    </td>
                    <td className="px-3 py-3 font-black text-teal-700 dark:text-teal-300">
                      {item.availableQuantity} / {item.totalStock} {item.unit}
                    </td>
                    <td className="px-3 py-3 text-slate-600 dark:text-slate-300">
                      {item.reservedQuantity} / {item.issuedQuantity} / {item.consumedQuantity} /{" "}
                      {item.damagedQuantity ? `${item.damagedQuantity} dmg` : "0"}
                    </td>
                    <td className="px-3 py-3">
                      <div>{item.storageLocation}</div>
                      <div className="text-[11px] text-slate-500 capitalize">{item.department}</div>
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold uppercase ${
                          item.availabilityStatus === "available"
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                            : item.availabilityStatus === "low_stock"
                              ? "bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
                              : "bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300"
                        }`}
                      >
                        {item.availabilityStatus.replace(/_/g, " ")}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        onClick={() => {
                          setAdjustItem(item);
                          setAdjustType("add");
                          setAdjustQty("5");
                          setAdjustCondition(item.operationalCondition);
                          setAdjustLocation(item.storageLocation || "");
                          setAdjustRef("");
                          setAdjustEscId("");
                          setAdjustReason("");
                        }}
                        className="px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 font-bold"
                      >
                        Replenish / Adjust
                      </button>
                      <button
                        onClick={() => openEdit(item)}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => {
                          setArchiveTarget(item);
                          setArchiveReason("");
                        }}
                        className="px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-bold"
                      >
                        {item.isArchived ? "Restore" : "Archive"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Sub-tab 3: Equipment & Vehicle Availability */}
      {subTab === "equipment" && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {equipmentItems.length === 0 ? (
            <div className="col-span-full p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500">
              No reusable tools, machinery, or vehicles registered yet.
            </div>
          ) : (
            equipmentItems.map((eq) => (
              <div
                key={eq._id}
                className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      {eq.resourceName}
                    </div>
                    <div className="text-xs text-slate-500">
                      {eq.resourceCode} · {eq.storageLocation}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-50 text-cyan-700 dark:bg-cyan-950/40 dark:text-cyan-300 uppercase">
                    {eq.operationalCondition.replace(/_/g, " ")}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center text-xs pt-1">
                  <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800">
                    <div className="font-black text-emerald-600">{eq.availableQuantity}</div>
                    <div className="text-[10px] text-slate-500">Available</div>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800">
                    <div className="font-black text-cyan-600">
                      {eq.reservedQuantity + eq.issuedQuantity}
                    </div>
                    <div className="text-[10px] text-slate-500">Allocated</div>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800">
                    <div className="font-black text-rose-600">{eq.damagedQuantity}</div>
                    <div className="text-[10px] text-slate-500">Damaged</div>
                  </div>
                </div>
                {Array.isArray(eq.assetIdentifiers) && eq.assetIdentifiers.length > 0 && (
                  <div className="text-[11px] text-slate-500 pt-1">
                    Asset IDs: {eq.assetIdentifiers.map((a) => a.assetId).join(", ")}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Sub-tab 4: Dedicated Shortage Escalation Centre */}
      {subTab === "shortages" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {[
              { label: "Pending", val: escKpis.pending, tone: "text-amber-600 dark:text-amber-400" },
              { label: "Urgent Critical", val: escKpis.urgent, tone: "text-rose-600 dark:text-rose-400" },
              { label: "Under Review", val: escKpis.underReview, tone: "text-cyan-600 dark:text-cyan-400" },
              { label: "Replen. Pending", val: escKpis.replPending, tone: "text-blue-600 dark:text-blue-400" },
              { label: "Partially Addressed", val: escKpis.partAddressed, tone: "text-teal-600 dark:text-teal-400" },
              { label: "SLA-Critical", val: escKpis.slaCritical, tone: "text-orange-600 dark:text-orange-400" },
              { label: "Resolved History", val: escKpis.resolved, tone: "text-emerald-600 dark:text-emerald-400" },
            ].map((k) => (
              <div
                key={k.label}
                className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              >
                <div className="text-[11px] font-semibold text-slate-500">{k.label}</div>
                <div className={`text-xl font-black mt-0.5 ${k.tone}`}>{k.val}</div>
              </div>
            ))}
          </div>

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-2 flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                <Search className="w-4 h-4 text-slate-400" />
                <input
                  value={escSearch}
                  onChange={(e) => setEscSearch(e.target.value)}
                  placeholder="Search escalation #, resource, issue code, officer..."
                  className="bg-transparent w-full text-xs outline-none text-slate-900 dark:text-white"
                />
              </div>
              <select
                value={escStatusFilter}
                onChange={(e) => setEscStatusFilter(e.target.value)}
                className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold"
              >
                <option value="active">Active Escalations</option>
                <option value="all">All Statuses</option>
                <option value="escalated_to_city_admin">Escalated to City Admin</option>
                <option value="under_review">Under Review</option>
                <option value="replenishment_pending">Replenishment Pending</option>
                <option value="alternative_proposed">Alternative Proposed</option>
                <option value="partially_addressed">Partially Addressed</option>
                <option value="resolved">Resolved</option>
                <option value="rejected">Rejected / Cancelled</option>
              </select>
              <select
                value={escPriorityFilter}
                onChange={(e) => setEscPriorityFilter(e.target.value)}
                className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold"
              >
                <option value="all">All Priorities</option>
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
              </select>
              <select
                value={escDeptFilter}
                onChange={(e) => setEscDeptFilter(e.target.value)}
                className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold"
              >
                <option value="all">All Departments</option>
                <option value="electricity">Electricity</option>
                <option value="road">Road</option>
                <option value="water">Water</option>
                <option value="drainage">Drainage</option>
                <option value="sanitation">Sanitation</option>
                <option value="solid_waste">Solid Waste</option>
              </select>
              <select
                value={escOfficerFilter}
                onChange={(e) => setEscOfficerFilter(e.target.value)}
                className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold"
              >
                <option value="all">All Unit Officers</option>
                {escOfficers.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
              <select
                value={escDateFilter}
                onChange={(e) => setEscDateFilter(e.target.value)}
                className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold"
              >
                <option value="all">Any Date</option>
                <option value="7d">Last 7 Days</option>
                <option value="30d">Last 30 Days</option>
              </select>
            </div>

            {filteredEscalations.length === 0 ? (
              <p className="text-xs text-slate-500">No shortage escalations match your current filters.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-bold">
                    <tr>
                      <th className="px-3 py-2.5">Escalation &amp; Resource</th>
                      <th className="px-3 py-2.5">Issues &amp; Officers</th>
                      <th className="px-3 py-2.5">Shortfall Progress</th>
                      <th className="px-3 py-2.5">Priority / SLA</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {filteredEscalations.map((esc) => {
                      const st = normEscStatus(esc.status);
                      return (
                        <tr key={esc._id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                          <td className="px-3 py-3">
                            <div className="font-black text-slate-900 dark:text-white">
                              #{esc.escalationCode} · {esc.resourceName}
                            </div>
                            <div className="text-[11px] text-slate-500 capitalize">
                              {esc.department} · {new Date(esc.createdAt).toLocaleDateString()}
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <div className="font-semibold text-teal-700 dark:text-teal-300">
                              {esc.affectedIssueCodes.join(", ")}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              UO: {esc.escalatedByName} · FO: {esc.fieldOfficerName}
                            </div>
                          </td>
                          <td className="px-3 py-3 font-bold">
                            <div>
                              Addressed {esc.addressedQuantity ?? 0} / {esc.shortfallQuantity} {esc.unit}
                            </div>
                            <div className="text-[10.5px] text-slate-500">
                              Req {esc.requiredQuantity} · Avail {esc.availableQuantity}
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                esc.priority === "critical"
                                  ? "bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300"
                                  : "bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
                              }`}
                            >
                              {esc.priority}
                            </span>
                            {esc.issueSlaBreached && (
                              <div className="text-[10px] font-bold text-rose-600 mt-0.5">
                                SLA Breached
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3">
                            <span className="px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                              {esc.statusLabel ?? ESCALATION_STATUS_LABELS[st] ?? st}
                            </span>
                          </td>
                          <td className="px-3 py-3 text-right">
                            <button
                              onClick={() => {
                                setSelectedEscId(esc._id);
                                setEscActionMode(esc.inventoryId ? "partial_replenishment" : "confirm_external_sourcing");
                                setEscReplenishQty(
                                  String(Math.max(1, esc.shortfallQuantity - (esc.addressedQuantity ?? 0)))
                                );
                                setEscReplenishRef("");
                                setEscAltInvId("");
                                setEscExtSource("");
                                setEscResNotes("");
                                setEscComment("");
                                setEscModalFeedback(null);
                              }}
                              className="px-3 py-1.5 rounded-lg bg-teal-600 text-white font-bold text-xs"
                            >
                              Manage Escalation
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sub-tab 5: Field Resource Requests */}
      {subTab === "requests" && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <h3 className="text-sm font-black text-slate-900 dark:text-white">
            City Field Resource Requests ({requests?.length ?? 0})
          </h3>
          {(requests ?? []).slice(0, 30).map((req) => (
            <div
              key={req._id}
              className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 space-y-1 text-xs"
            >
              <div className="flex justify-between font-bold text-slate-900 dark:text-white">
                <span>
                  #{req.requestCode} · #{req.issueCode}
                </span>
                <span className="text-teal-600 dark:text-teal-400 uppercase">
                  {req.status.replace(/_/g, " ")}
                </span>
              </div>
              <div className="text-slate-500">
                FO: {req.fieldOfficerName} · UO: {req.unitOfficerName}
              </div>
              <div className="text-slate-600 dark:text-slate-300">
                {(req.items ?? [])
                  .map(
                    (i) =>
                      `${i.resourceName} (Appr ${i.approvedQuantity}/${i.requestedQuantity}, Iss ${i.issuedQuantity})`
                  )
                  .join(", ")}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Sub-tab 5: Inventory Transactions */}
      {subTab === "transactions" && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <h3 className="text-sm font-black text-slate-900 dark:text-white mb-3">
            Immutable Inventory Ledger &amp; Adjustments
          </h3>
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-bold">
                <tr>
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Resource</th>
                  <th className="px-3 py-2.5">Transaction</th>
                  <th className="px-3 py-2.5">Qty</th>
                  <th className="px-3 py-2.5">Balances (Avail/Res/Iss)</th>
                  <th className="px-3 py-2.5">Actor &amp; Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {(transactions ?? []).map((tx) => (
                  <tr key={tx._id}>
                    <td className="px-3 py-2.5 text-slate-500">
                      {new Date(tx.createdAt).toLocaleString()}
                    </td>
                    <td className="px-3 py-2.5 font-bold text-slate-900 dark:text-white">
                      {tx.resourceName} ({tx.resourceCode})
                    </td>
                    <td className="px-3 py-2.5 capitalize font-semibold text-teal-700 dark:text-teal-300">
                      {tx.transactionType.replace(/_/g, " ")}
                    </td>
                    <td className="px-3 py-2.5 font-black">
                      {tx.quantityMoved} {tx.unit}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">
                      {tx.balanceAfterAvailable} / {tx.balanceAfterReserved} /{" "}
                      {tx.balanceAfterIssued}
                    </td>
                    <td className="px-3 py-2.5 text-slate-500">
                      {tx.performerName} · {tx.reason || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Edit Resource Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveResource}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-3 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-black text-slate-900 dark:text-white">
                {editingItem ? "Edit Municipal Resource" : "Register New Resource"}
              </h3>
              <button type="button" onClick={() => setShowAddModal(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-bold">Resource Name</label>
                <input
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="font-bold">Resource Code</label>
                <input
                  required
                  disabled={Boolean(editingItem)}
                  value={formCode}
                  onChange={(e) => setFormCode(e.target.value)}
                  placeholder="e.g. LED-SL-50W"
                  className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 disabled:opacity-60"
                />
              </div>
              {!editingItem && (
                <>
                  <div>
                    <label className="font-bold">Type</label>
                    <select
                      value={formType}
                      onChange={(e) => setFormType(e.target.value)}
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    >
                      {RESOURCE_TYPES.map((rt) => (
                        <option key={rt.value} value={rt.value}>
                          {rt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="font-bold">Category</label>
                    <select
                      value={formCategory}
                      onChange={(e) => setFormCategory(e.target.value)}
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    >
                      {RESOURCE_CATEGORIES.map((rc) => (
                        <option key={rc.value} value={rc.value}>
                          {rc.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="font-bold">Unit</label>
                    <select
                      value={formUnit}
                      onChange={(e) => setFormUnit(e.target.value)}
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    >
                      {UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="font-bold">Initial Quantity</label>
                    <input
                      type="number"
                      min="0"
                      required
                      value={formQty}
                      onChange={(e) => setFormQty(e.target.value)}
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                </>
              )}
              <div>
                <label className="font-bold">Min Stock Threshold</label>
                <input
                  type="number"
                  min="0"
                  required
                  value={formThreshold}
                  onChange={(e) => setFormThreshold(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="font-bold">Operational Condition</label>
                <select
                  value={formCondition}
                  onChange={(e) => setFormCondition(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  {CONDITIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-bold">Storage Location</label>
                <input
                  required
                  value={formLocation}
                  onChange={(e) => setFormLocation(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="font-bold">Department</label>
                <input
                  required
                  value={formDepartment}
                  onChange={(e) => setFormDepartment(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
            </div>

            {!editingItem && (
              <div className="text-xs">
                <label className="font-bold">Asset Identifiers (optional comma-separated)</label>
                <input
                  value={formAssets}
                  onChange={(e) => setFormAssets(e.target.value)}
                  placeholder="EQ-001, EQ-002"
                  className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
            )}

            <div className="text-xs">
              <label className="font-bold">Description</label>
              <textarea
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                rows={2}
                className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                disabled={isBusy}
                type="submit"
                className="px-4 py-2 rounded-xl bg-teal-600 text-white text-xs font-bold"
              >
                {isBusy ? "Saving..." : "Save Resource"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Manual Stock Adjustment & Replenishment Modal */}
      {adjustItem && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitAdjustment}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-3 text-xs"
          >
            <div className="flex justify-between items-center">
              <h3 className="text-base font-black">Replenish / Adjust: {adjustItem.resourceName}</h3>
              <button type="button" onClick={() => setAdjustItem(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <select
              value={adjustType}
              onChange={(e) => setAdjustType(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-bold"
            >
              <option value="add">Add Inventory / Replenish (+)</option>
              <option value="deduct">Deduct Stock (-)</option>
              <option value="set_condition">Update Operational Condition</option>
            </select>
            {adjustType !== "set_condition" && (
              <input
                type="number"
                min="1"
                required
                value={adjustQty}
                onChange={(e) => setAdjustQty(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-bold"
              />
            )}
            {adjustType === "add" && (
              <>
                <input
                  value={adjustLocation}
                  onChange={(e) => setAdjustLocation(e.target.value)}
                  placeholder="Storage / Depot Location..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
                <input
                  value={adjustRef}
                  onChange={(e) => setAdjustRef(e.target.value)}
                  placeholder="Replenishment Reference / PO # (optional)..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
                <select
                  value={adjustEscId}
                  onChange={(e) => setAdjustEscId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  <option value="">Link to Shortage Escalation (optional)...</option>
                  {(escalations ?? [])
                    .filter((e) => isEscActive(e.status))
                    .map((e) => (
                      <option key={e._id} value={e._id}>
                        #{e.escalationCode} · {e.resourceName} (Shortfall {e.shortfallQuantity})
                      </option>
                    ))}
                </select>
              </>
            )}
            <select
              value={adjustCondition}
              onChange={(e) => setAdjustCondition(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            >
              {CONDITIONS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <textarea
              required
              minLength={5}
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              placeholder="Mandatory audit reason (min 5 characters)..."
              rows={2}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
            <button
              disabled={isBusy}
              type="submit"
              className="w-full py-2.5 rounded-xl bg-teal-600 text-white font-bold"
            >
              {isBusy ? "Applying..." : "Confirm Stock Adjustment"}
            </button>
          </form>
        </div>
      )}

      {/* Archive / Restore Confirmation Modal */}
      {archiveTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmArchiveToggle}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-3 text-xs"
          >
            <div className="flex justify-between items-center">
              <h3 className="text-base font-black">
                {archiveTarget.isArchived ? "Restore Resource" : "Archive Resource"}: {archiveTarget.resourceName}
              </h3>
              <button type="button" onClick={() => setArchiveTarget(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-500">
              Historical transactions and issue allocations remain permanently preserved. Enter an audit reason (min 5 chars):
            </p>
            <textarea
              required
              minLength={5}
              value={archiveReason}
              onChange={(e) => setArchiveReason(e.target.value)}
              placeholder="Reason for archiving or restoring..."
              rows={2}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setArchiveTarget(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 font-bold"
              >
                Cancel
              </button>
              <button
                disabled={isBusy}
                type="submit"
                className="px-4 py-2 rounded-xl bg-rose-600 text-white font-bold"
              >
                {archiveTarget.isArchived ? "Confirm Restore" : "Confirm Archive"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Detailed Shortage Escalation Drawer / Modal */}
      {selectedEsc && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 text-xs max-h-[92vh] overflow-y-auto">
            <div className="flex justify-between items-start gap-3">
              <div>
                <div className="text-[11px] font-bold uppercase text-teal-600">
                  Shortage Escalation #{selectedEsc.escalationCode} ·{" "}
                  {selectedEsc.statusLabel ?? ESCALATION_STATUS_LABELS[normEscStatus(selectedEsc.status)]}
                </div>
                <h3 className="text-lg font-black text-slate-900 dark:text-white">
                  {selectedEsc.resourceName}
                </h3>
                <div className="text-slate-500">
                  Issues: {selectedEsc.affectedIssueCodes.join(", ")} · Request:{" "}
                  {selectedEsc.requestCode ? `#${selectedEsc.requestCode}` : "Standalone"} · UO:{" "}
                  {selectedEsc.escalatedByName} · FO: {selectedEsc.fieldOfficerName}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEscModalFeedback(null);
                  setSelectedEscId(null);
                }}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {escModalFeedback && (
              <div
                className={`p-3 rounded-xl border text-xs font-semibold ${
                  escModalFeedback.type === "error"
                    ? "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300"
                    : "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300"
                }`}
              >
                {escModalFeedback.msg}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800">
                <div className="text-slate-500">Required</div>
                <div className="font-black text-sm">{selectedEsc.requiredQuantity} {selectedEsc.unit}</div>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800">
                <div className="text-slate-500">Shortfall</div>
                <div className="font-black text-sm text-amber-600">{selectedEsc.shortfallQuantity} {selectedEsc.unit}</div>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800">
                <div className="text-slate-500">Addressed</div>
                <div className="font-black text-sm text-emerald-600">{selectedEsc.addressedQuantity ?? 0} {selectedEsc.unit}</div>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800">
                <div className="text-slate-500">SLA Priority</div>
                <div className="font-black text-sm uppercase">{selectedEsc.priority}</div>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-1">
              <div className="font-bold text-slate-700 dark:text-slate-200">Escalation Justification &amp; Impact</div>
              <p className="text-slate-600 dark:text-slate-300">{selectedEsc.shortageExplanation}</p>
              {selectedEsc.slaImpactSummary && (
                <p className="text-amber-600 font-semibold">Impact: {selectedEsc.slaImpactSummary}</p>
              )}
            </div>

            {/* Comments & Timeline */}
            <div className="space-y-2">
              <div className="font-bold text-slate-700 dark:text-slate-200">
                Operational Comments ({(selectedEsc.comments ?? []).length}) &amp; History ({(selectedEsc.reviewHistory ?? []).length})
              </div>
              {(selectedEsc.comments ?? []).map((c) => (
                <div key={c.commentId} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800">
                  <span className="font-bold">{c.authorName}:</span> {c.message}
                </div>
              ))}
              <div className="flex gap-2">
                <input
                  value={escComment}
                  onChange={(e) => setEscComment(e.target.value)}
                  placeholder="Add City Admin operational comment (does not resolve escalation)..."
                  className="flex-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
                <button
                  disabled={isBusy || escComment.trim().length < 3}
                  onClick={() => handleEscUpdateAction("add_comment", escComment)}
                  className="px-3 py-2 rounded-lg bg-slate-800 dark:bg-slate-700 text-white font-bold disabled:opacity-40"
                >
                  Post Comment
                </button>
              </div>
            </div>

            {isEscActive(selectedEsc.status) && (
              <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
                <div className="flex flex-wrap gap-2">
                  <button
                    disabled={isBusy}
                    onClick={() => handleEscUpdateAction("acknowledge", "Escalation acknowledged and under City Admin review.")}
                    className="px-3 py-1.5 rounded-lg bg-cyan-50 dark:bg-cyan-950/50 text-cyan-700 dark:text-cyan-300 font-bold"
                  >
                    Acknowledge (Under Review)
                  </button>
                  <button
                    disabled={isBusy}
                    onClick={() => handleEscUpdateAction("mark_replenishment_pending", "Procurement order initiated; replenishment pending.")}
                    className="px-3 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-bold"
                  >
                    Mark Replenishment Pending
                  </button>
                </div>

                <select
                  value={escActionMode}
                  onChange={(e) => {
                    setEscActionMode(e.target.value);
                    setEscModalFeedback(null);
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-bold"
                >
                  <option value="partial_replenishment">Record Stock Replenishment (Partial or Full)</option>
                  <option value="stock_transfer">Authorized Depot Stock Transfer</option>
                  <option value="propose_alternative">Propose Alternative Inventory Resource</option>
                  <option value="confirm_external_sourcing">Confirm Externally Sourced Resources</option>
                  <option value="reject">Reject Escalation</option>
                </select>

                {(escActionMode === "partial_replenishment" ||
                  escActionMode === "stock_transfer" ||
                  escActionMode === "confirm_external_sourcing") && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                          Quantity Addressed ({selectedEsc.unit}) *
                        </label>
                        <input
                          type="number"
                          min="1"
                          value={escReplenishQty}
                          onChange={(e) => setEscReplenishQty(e.target.value)}
                          placeholder="Quantity addressed"
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-bold"
                        />
                      </div>
                      {escActionMode === "confirm_external_sourcing" ? (
                        <div>
                          <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                            External Supplier / Hiring / Contract Source *
                          </label>
                          <input
                            value={escExtSource}
                            onChange={(e) => {
                              setEscExtSource(e.target.value);
                              if (escModalFeedback?.type === "error") setEscModalFeedback(null);
                            }}
                            placeholder="e.g. Municipal Rate-Contract Vendor / Hire..."
                            className={`w-full px-3 py-2 rounded-lg border bg-slate-50 dark:bg-slate-800 ${
                              escModalFeedback?.type === "error" && escExtSource.trim().length < 2
                                ? "border-rose-400 dark:border-rose-600"
                                : "border-slate-200 dark:border-slate-700"
                            }`}
                          />
                        </div>
                      ) : (
                        <div>
                          <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                            Replenishment / Transfer Ref (optional)
                          </label>
                          <input
                            value={escReplenishRef}
                            onChange={(e) => setEscReplenishRef(e.target.value)}
                            placeholder="Replenishment / Transfer Ref (optional)"
                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                          />
                        </div>
                      )}
                    </div>
                    {escActionMode === "confirm_external_sourcing" && (
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          "Municipal Rate-Contract Supplier",
                          "Authorized Equipment Hire",
                          "Emergency External Purchase",
                        ].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => {
                              setEscExtSource(preset);
                              if (escModalFeedback?.type === "error") setEscModalFeedback(null);
                            }}
                            className="px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-teal-50 dark:hover:bg-teal-950/40"
                          >
                            + {preset}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {escActionMode === "propose_alternative" && (
                  <select
                    value={escAltInvId}
                    onChange={(e) => setEscAltInvId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    <option value="">Select Substitute Municipal Resource...</option>
                    {items
                      .filter((i) => i.availableQuantity > 0 && String(i._id) !== String(selectedEsc.inventoryId || ""))
                      .map((i) => (
                        <option key={i._id} value={i._id}>
                          {i.resourceName} ({i.availableQuantity} {i.unit} avail · {i.storageLocation})
                        </option>
                      ))}
                  </select>
                )}

                <textarea
                  value={escResNotes}
                  onChange={(e) => setEscResNotes(e.target.value)}
                  placeholder="Mandatory action / resolution notes (min 5 chars)..."
                  rows={2}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />

                <button
                  disabled={isBusy}
                  onClick={() => handleEscUpdateAction(escActionMode)}
                  className="w-full py-2.5 rounded-xl bg-teal-600 text-white font-bold"
                >
                  {isBusy ? "Applying..." : "Execute Escalation Action"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
