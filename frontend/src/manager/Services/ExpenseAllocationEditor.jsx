import { translate } from "../../i18n";
import { useLanguage } from "../../hooks/useLanguage";
import { cloneElement, isValidElement, useState } from "react";
import { allocationError, allocationPreview, money, targetKey, targetLabel, toMinor } from "./expenseAllocation";

export const controlClass = "min-h-11 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--text)] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/15";

export function Field({ label, children }) {
  useLanguage();
  return <label className="block space-y-1.5 text-sm"><span className="font-medium text-[var(--muted)]">{translate(label)}</span>{isValidElement(children) && ["input", "select", "textarea"].includes(children.type) ? cloneElement(children, { "aria-label": children.props["aria-label"] || label }) : children}</label>;
}

export default function ExpenseAllocationEditor({ value, onChange, options }) {
  useLanguage();
  const [projectSearch, setProjectSearch] = useState("");
  const [apartmentSearch, setApartmentSearch] = useState("");
  const [apartmentProject, setApartmentProject] = useState("");
  const scope = value.allocation_scope;
  const preview = allocationPreview(value, options);
  const allocated = preview.reduce((total, row) => total + (Number.isFinite(row.cents) ? row.cents : 0), 0);
  const total = toMinor(value.amount) || 0;
  const projects = (options.projects || []).filter((p) => p.name.toLowerCase().includes(projectSearch.toLowerCase()));
  const apartments = (options.apartments || []).filter((a) =>
    (!apartmentProject || String(a.project) === apartmentProject) &&
    `${a.apartment_number} ${a.project_name} ${a.building_name}`.toLowerCase().includes(apartmentSearch.toLowerCase()));
  const selectedRows = value.allocations || [];
  const isCustom = scope === "CUSTOM";
  const projectSelection = ["PROJECTS", "PROJECT_APARTMENTS", "CUSTOM"].includes(scope);
  const apartmentSelection = ["APARTMENTS", "CUSTOM"].includes(scope);
  const change = (patch) => onChange({ ...value, ...patch });
  const isSelected = (row) => selectedRows.some((item) => targetKey(item) === targetKey(row));
  const setTargets = (rows, selected) => {
    const keys = new Set(rows.map(targetKey));
    change({ allocations: [...selectedRows.filter((row) => !keys.has(targetKey(row))), ...(selected ? rows.map((row) => ({ ...row, amount: selectedRows.find((item) => targetKey(item) === targetKey(row))?.amount || "0.00" })) : [])] });
  };
  const toggleProject = (id) => {
    if (isCustom) return setTargets([{ project: id }], !isSelected({ project: id }));
    const ids = value.project_ids || [];
    change({ project_ids: ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id] });
  };
  return <section className="space-y-4">
    <div className="grid gap-3 md:grid-cols-2">
      <Field label={translate("Allocation scope")}><select className={controlClass} value={scope} onChange={(event) => change({ allocation_scope: event.target.value, project_ids: [], allocations: [], fully_allocated: false })}>
        {(options.allocation_scopes || []).map((option) => <option key={option.value} value={option.value}>{translate(option.label)}</option>)}
      </select></Field>
      <Field label={translate("Distribution method")}><select className={controlClass} value={value.allocation_method} disabled={scope === "COMPANY"} onChange={(event) => change({ allocation_method: event.target.value, allocations: preview.map(({ cents: _cents, ...row }) => row) })}>
        <option value="EQUAL">{translate("Equal distribution")}</option><option value="MANUAL">{translate("Manual distribution")}</option>
      </select></Field>
    </div>
    {scope === "COMPANY" && <p className="rounded-lg bg-[var(--hover)] p-3 text-sm text-[var(--muted)]">{translate("Company-wide expense. The full amount remains unallocated.")}</p>}
    {scope.startsWith("ALL_") && <p className="text-sm text-[var(--muted)]">{translate("All available targets will be saved as a snapshot. Future projects and apartments will not change this expense.")}</p>}
    {(projectSelection || apartmentSelection) && <div className={isCustom ? "grid gap-4 lg:grid-cols-2" : ""}>
      {projectSelection && <div className="space-y-2 rounded-lg border border-[var(--border)] p-3">
        <b className="text-sm">{scope === "PROJECT_APARTMENTS" ? translate("Projects whose apartments receive this expense") : translate("Project-level targets")}</b>
        <input aria-label={translate("Search projects")} placeholder={translate("Search projects")} className={controlClass} value={projectSearch} onChange={(event) => setProjectSearch(event.target.value)} />
        <div className="flex gap-3 text-xs text-[var(--primary)]">
          <button type="button" onClick={() => isCustom ? setTargets(projects.map((p) => ({ project: p.id })), true) : change({ project_ids: [...new Set([...(value.project_ids || []), ...projects.map((p) => p.id)])] })}>{translate("Select all projects")}</button>
          <button type="button" onClick={() => isCustom ? setTargets(projects.map((p) => ({ project: p.id })), false) : change({ project_ids: [] })}>{translate("Clear projects")}</button>
        </div>
        <div className="max-h-44 space-y-1 overflow-y-auto">{projects.map((p) => <label key={p.id} className="flex cursor-pointer items-center gap-2 rounded-md p-2 text-sm hover:bg-[var(--hover)]">
          <input type="checkbox" checked={isCustom ? isSelected({ project: p.id }) : (value.project_ids || []).includes(p.id)} onChange={() => toggleProject(p.id)} />{p.name}
        </label>)}{!projects.length && <p className="p-2 text-sm text-[var(--muted)]">{translate("No projects found.")}</p>}</div>
      </div>}
      {apartmentSelection && <div className="space-y-2 rounded-lg border border-[var(--border)] p-3">
        <b className="text-sm">{translate("Apartment-level targets")}</b>
        <select aria-label={translate("Filter apartments by project")} className={controlClass} value={apartmentProject} onChange={(event) => setApartmentProject(event.target.value)}><option value="">{translate("Apartments in all projects")}</option>{(options.projects || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <input aria-label={translate("Search apartments")} placeholder={translate("Search apartments or buildings")} className={controlClass} value={apartmentSearch} onChange={(event) => setApartmentSearch(event.target.value)} />
        <div className="flex gap-3 text-xs text-[var(--primary)]"><button type="button" onClick={() => setTargets(apartments.map((a) => ({ apartment: a.id })), true)}>{translate("Select all apartments")}</button><button type="button" onClick={() => setTargets(apartments.map((a) => ({ apartment: a.id })), false)}>{translate("Clear apartments")}</button></div>
        <div className="max-h-44 space-y-1 overflow-y-auto">{apartments.map((a) => <label key={a.id} className="flex cursor-pointer items-center gap-2 rounded-md p-2 text-sm hover:bg-[var(--hover)]"><input type="checkbox" checked={isSelected({ apartment: a.id })} onChange={(event) => setTargets([{ apartment: a.id }], event.target.checked)} /><span>{a.apartment_number} <small className="text-[var(--muted)]">· {a.project_name} / {a.building_name}</small></span></label>)}{!apartments.length && <p className="p-2 text-sm text-[var(--muted)]">{translate("No apartments found.")}</p>}</div>
      </div>}
    </div>}
    {Boolean(preview.length) && <div className="max-h-64 space-y-2 overflow-y-auto rounded-lg border border-[var(--border)] p-3">
      {preview.map((row) => <div key={targetKey(row)} className="flex items-center justify-between gap-3 text-sm"><span>{targetLabel(row, options)}</span>{value.allocation_method === "MANUAL"
        ? <input aria-label={translate("Allocation for {{target}}", { "target": targetLabel(row, options) })} className={`${controlClass} max-w-36`} type="number" min="0" step="0.01" value={row.amount} onChange={(event) => change({ allocations: preview.map((item) => ({ project: item.project, apartment: item.apartment, amount: targetKey(item) === targetKey(row) ? event.target.value : item.amount })) })} />
        : <b className="whitespace-nowrap tabular-nums">{money(row.amount, value.currency)}</b>}</div>)}
    </div>}
    <div className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--hover)] p-3 text-sm md:grid-cols-4">{[[translate("Total expense"), money(value.amount, value.currency)], [translate("Targets"), preview.length], [translate("Allocated"), money(allocated / 100, value.currency)], [translate("Unallocated"), money((total - allocated) / 100, value.currency)]].map(([label, amount]) => <div key={label}><span className="text-xs text-[var(--muted)]">{translate(label)}</span><b className="mt-1 block tabular-nums">{amount}</b></div>)}</div>
    {scope !== "COMPANY" && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={value.fully_allocated} onChange={(event) => change({ fully_allocated: event.target.checked })} />{translate("Require full allocation")}</label>}
    {allocationError(value, options) && <p role="status" className="text-sm text-amber-600">{allocationError(value, options)}</p>}
    {isCustom && <p className="text-xs leading-5 text-[var(--muted)]">{translate("Project amounts and apartment amounts are separate shares of this expense. Project amounts are never automatically copied to apartments.")}</p>}
  </section>;
}
