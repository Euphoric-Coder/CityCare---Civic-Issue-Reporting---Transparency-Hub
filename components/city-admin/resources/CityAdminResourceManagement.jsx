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
  { id: "requests", label: "Requests & Shortages", icon: ClipboardList },
  { id: "transactions", label: "Transactions & Audit", icon: History },
];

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

  // Stock Adjustment Modal
  const [adjustItem, setAdjustItem] = useState(null);
  const [adjustType, setAdjustType] = useState("add");
  const [adjustQty, setAdjustQty] = useState("5");
  const [adjustCondition, setAdjustCondition] = useState("operational");
  const [adjustReason, setAdjustReason] = useState("");

  // Shortage Resolution Modal
  const [resolveEsc, setResolveEsc] = useState(null);
  const [escResType, setEscResType] = useState("replenished");
  const [escReplenishQty, setEscReplenishQty] = useState("5");
  const [escAltInvId, setEscAltInvId] = useState("");
  const [escResNotes, setEscResNotes] = useState("");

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
  const resolveShortage = useMutation(api.resources.resolveResourceShortageEscalation);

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
        reason: adjustReason,
        idempotencyKey: `adj_${adjustItem._id}_${Date.now()}`,
      });
      setFeedback({ type: "success", msg: `Adjusted stock for ${adjustItem.resourceName}.` });
      setAdjustItem(null);
      setAdjustReason("");
    } catch (err) {
      setFeedback({ type: "error", msg: err?.message || "Stock adjustment rejected." });
    } finally {
      setIsBusy(false);
    }
  };

  const handleResolveEscalation = async (e) => {
    e.preventDefault();
    if (!cityAdminUserId || !resolveEsc || isBusy) return;
    setIsBusy(true);
    setFeedback(null);
    try {
      await resolveShortage({
        userId: cityAdminUserId,
        escalationId: resolveEsc._id,
        resolutionType: escResType,
        replenishQuantity:
          escResType === "replenished" || escResType === "stock_transfer"
            ? Math.max(1, Number(escReplenishQty) || resolveEsc.shortfallQuantity)
            : undefined,
        alternativeInventoryId:
          escResType === "alternative_approved" && escAltInvId ? escAltInvId : undefined,
        resolutionNotes: escResNotes,
        idempotencyKey: `esc_res_${resolveEsc._id}_${Date.now()}`,
      });
      setFeedback({
        type: "success",
        msg: `Resolved shortage escalation #${resolveEsc.escalationCode}.`,
      });
      setResolveEsc(null);
      setEscResNotes("");
    } catch (err) {
      setFeedback({ type: "error", msg: err?.message || "Could not resolve shortage escalation." });
    } finally {
      setIsBusy(false);
    }
  };

  const handleArchiveToggle = async (item) => {
    const actionLabel = item.isArchived ? "Restore" : "Archive";
    const reason = window.prompt(`${actionLabel} "${item.resourceName}" — enter audit reason:`);
    if (!reason || reason.trim().length < 5) return;
    try {
      await archiveResource({
        userId: cityAdminUserId,
        inventoryId: item._id,
        archive: !item.isArchived,
        reason: reason.trim(),
      });
      setFeedback({ type: "success", msg: `${actionLabel}d "${item.resourceName}".` });
    } catch (err) {
      setFeedback({ type: "error", msg: err?.message || `Failed to ${actionLabel.toLowerCase()} resource.` });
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
                  <th className="px-3 py-3">Res / Iss / Cons</th>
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
                      {item.reservedQuantity} / {item.issuedQuantity} / {item.consumedQuantity}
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
                          setAdjustReason("");
                        }}
                        className="px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 font-bold"
                      >
                        Adjust Stock
                      </button>
                      <button
                        onClick={() => openEdit(item)}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => handleArchiveToggle(item)}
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

      {/* Sub-tab 4: Operational Requests & Shortage Escalations */}
      {subTab === "requests" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Shortage Escalations */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                Shortage Escalations from Unit Officers ({escalations?.length ?? 0})
              </h3>
            </div>
            {(escalations ?? []).length === 0 ? (
              <p className="text-xs text-slate-500">No active resource shortage escalations.</p>
            ) : (
              escalations.map((esc) => (
                <div
                  key={esc._id}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-black text-slate-900 dark:text-white">
                      #{esc.escalationCode} · {esc.resourceName}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 uppercase">
                      {esc.status}
                    </span>
                  </div>
                  <div className="text-slate-600 dark:text-slate-300">
                    Shortfall: <strong>{esc.shortfallQuantity}</strong> {esc.unit} (Req{" "}
                    {esc.requiredQuantity}, Avail {esc.availableQuantity}) · Issues:{" "}
                    {esc.affectedIssueCodes.join(", ")}
                  </div>
                  <div className="text-slate-500">{esc.shortageExplanation}</div>
                  {(esc.status === "open" || esc.status === "in_review") && (
                    <button
                      onClick={() => {
                        setResolveEsc(esc);
                        setEscResType("replenished");
                        setEscReplenishQty(String(esc.shortfallQuantity));
                        setEscAltInvId("");
                        setEscResNotes("");
                      }}
                      className="px-3 py-1.5 rounded-lg bg-teal-600 text-white font-bold text-xs"
                    >
                      Intervene &amp; Resolve
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          {/* Operational Requests */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h3 className="text-sm font-black text-slate-900 dark:text-white">
              City Field Resource Requests ({requests?.length ?? 0})
            </h3>
            {(requests ?? []).slice(0, 20).map((req) => (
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
                    .map((i) => `${i.resourceName} (${i.issuedQuantity}/${i.requestedQuantity})`)
                    .join(", ")}
                </div>
              </div>
            ))}
          </div>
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

      {/* Manual Stock Adjustment Modal */}
      {adjustItem && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitAdjustment}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-3 text-xs"
          >
            <div className="flex justify-between items-center">
              <h3 className="text-base font-black">Adjust Stock: {adjustItem.resourceName}</h3>
              <button type="button" onClick={() => setAdjustItem(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <select
              value={adjustType}
              onChange={(e) => setAdjustType(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-bold"
            >
              <option value="add">Add Stock (+)</option>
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

      {/* Resolve Shortage Modal */}
      {resolveEsc && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleResolveEscalation}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-3 text-xs"
          >
            <div className="flex justify-between items-center">
              <h3 className="text-base font-black">
                Resolve Shortage #{resolveEsc.escalationCode}
              </h3>
              <button type="button" onClick={() => setResolveEsc(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <select
              value={escResType}
              onChange={(e) => setEscResType(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-bold"
            >
              <option value="replenished">Replenish Inventory Stock</option>
              <option value="stock_transfer">Authorized Depot Stock Transfer</option>
              <option value="alternative_approved">Approve Alternative Resource</option>
              <option value="external_intervention">External Intervention Recorded</option>
              <option value="dismissed">Dismiss</option>
            </select>
            {(escResType === "replenished" || escResType === "stock_transfer") && (
              <input
                type="number"
                min="1"
                required
                value={escReplenishQty}
                onChange={(e) => setEscReplenishQty(e.target.value)}
                placeholder="Replenish quantity"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-bold"
              />
            )}
            {escResType === "alternative_approved" && (
              <select
                value={escAltInvId}
                onChange={(e) => setEscAltInvId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                <option value="">Select Alternative City Resource...</option>
                {items.map((i) => (
                  <option key={i._id} value={i._id}>
                    {i.resourceName} ({i.availableQuantity} {i.unit} avail)
                  </option>
                ))}
              </select>
            )}
            <textarea
              required
              minLength={5}
              value={escResNotes}
              onChange={(e) => setEscResNotes(e.target.value)}
              placeholder="Mandatory resolution notes..."
              rows={2}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
            <button
              disabled={isBusy}
              type="submit"
              className="w-full py-2.5 rounded-xl bg-teal-600 text-white font-bold"
            >
              {isBusy ? "Resolving..." : "Resolve Escalation"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
