import { translate } from "../../i18n";
import { useState, useEffect } from "react";
import { useDailyWorkers } from "../../hooks/useDailyWorkers";
import { useLanguage } from "../../hooks/useLanguage";
import { useAuth } from "../../auth/AuthContext";
import { hasAnyPermission } from "../../../utils/permissions";
import toast from "react-hot-toast";
import CalendarDatePicker from "../common/CalendarDatePicker";
import { todayIso } from "../../utils/calendar";

function CalendarDayBadge({ info }) {
  useLanguage();
  if (!info || info.is_working_day) return null;
  const isHoliday = info.is_holiday;
  return (
    <span
      className={
        isHoliday
          ? "inline-flex rounded-full bg-rose-100 px-3 py-1 text-xs font-semibold text-rose-700 dark:bg-rose-950/40 dark:text-rose-200"
          : "inline-flex rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
      }
    >
      {isHoliday ? translate("Official Holiday") : translate("Weekly Off Day")}
    </span>
  );
}

function WorkerBulkAttendance() {
  const { fetchDailyStatus, fetchProjects, bulkMarkAttendance, loading } =
    useDailyWorkers();

  const { t, language } = useLanguage();
  const { permissions } = useAuth();
  const canSaveAttendance = hasAnyPermission(permissions, [
    "daily_worker_attendance.create",
    "daily_worker_attendance.update",
  ]);
  const isRTL = ["fa", "ps", "dari", "pashto"].includes(language);
  const textAlignment = isRTL ? "text-right" : "text-left";

  const [date, setDate] = useState(todayIso());
  const [projectSite, setProjectSite] = useState("");
  const [projects, setProjects] = useState([]);
  const [workersData, setWorkersData] = useState([]);
  const [stats, setStats] = useState(null);

  useEffect(() => {
    loadStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, projectSite]);

  useEffect(() => {
    loadProjects();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadProjects = async () => {
    try {
      const data = await fetchProjects();
      setProjects(data);
    } catch (err) {
      // Central axios handling shows the user-facing error.
    }
  };

  const loadStatus = async () => {
    try {
      const data = await fetchDailyStatus(
        date,
        projectSite ? { project: projectSite } : {},
      );

      setStats(data);

      // Combine unmarked and marked into one editable list
      const combined = [
        ...(data?.unmarked_workers || []).map((w) => ({
          workerId: w.id,
          name: w.full_name,
          trade: w.trade || w.skill_type || "",
          status: "present", // default to present for quick marking
          overtime_hours: "",
          notes: "",
          isMarked: false,
        })),
        ...(data?.marked_records || []).map((r) => ({
          workerId: r.worker,
          name: r.worker_name,
          trade: r.trade || r.skill_type || "",
          status: r.status,
          overtime_hours: r.overtime_hours || "",
          notes: r.notes || "",
          isMarked: true,
        })),
      ];

      setWorkersData(combined);
    } catch (err) {
      // Central axios handling shows the user-facing error.
    }
  };

  const handleUpdate = (workerId, field, value) => {
    setWorkersData((prev) =>
      prev.map((w) => (w.workerId === workerId ? { ...w, [field]: value } : w)),
    );
  };

  const handleSaveAll = async () => {
    const payload = {
      date,
      project: projectSite || null,
      records: workersData.map((w) => ({
        worker: w.workerId,
        status: w.status,
        overtime_hours: Number(w.overtime_hours) || 0,
        notes: w.notes,
      })),
    };

    try {
      await bulkMarkAttendance(payload);
      toast.success(t("WorkerBulkAttendance.attendanceSaved"));
      loadStatus();
    } catch (err) {
      // Central axios handling shows the user-facing error.
    }
  };

  return (
    <div className="space-y-4" dir={isRTL ? "rtl" : "ltr"}>
      <div
        className="rounded-lg border p-4 flex flex-wrap gap-4 items-center justify-between"
        style={{ backgroundColor: "var(--card)", borderColor: "var(--border)" }}
      >
        <div className="flex flex-wrap gap-4 items-center">
          <div>
            <label className="text-xs" style={{ color: "var(--muted)" }}>
              {t("WorkerBulkAttendance.date")}
            </label>
            <CalendarDatePicker
              value={date}
              onChange={setDate}
              module="daily_worker_attendance"
              className="block rounded border px-3 py-1.5 text-sm"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--bg)",
                color: "var(--text)",
              }}
            />
          </div>

          <div>
            <label className="text-xs" style={{ color: "var(--muted)" }}>
              {t("WorkerBulkAttendance.projectSite")}
            </label>
            <select
              value={projectSite}
              onChange={(e) => setProjectSite(e.target.value)}
              className="block rounded border px-3 py-1.5 text-sm"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--bg)",
                color: "var(--text)",
              }}
            >
              <option value="">{t("WorkerBulkAttendance.allProjects")}</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </div>
          <CalendarDayBadge info={stats?.work_calendar} />
        </div>

        {canSaveAttendance && (
          <button
            onClick={handleSaveAll}
            disabled={loading}
            className="rounded px-6 py-2 text-sm font-medium text-white transition disabled:opacity-50"
            style={{ backgroundColor: "var(--primary)" }}
          >
            {loading
              ? t("WorkerBulkAttendance.saving")
              : t("WorkerBulkAttendance.saveAllAttendance")}
          </button>
        )}
      </div>

      <div
        className="overflow-hidden rounded-lg border"
        style={{ borderColor: "var(--border)", backgroundColor: "var(--bg)" }}
      >
        <div className="hidden overflow-x-auto md:block mobile-scrollbar">
        <table className="w-full min-w-[820px] text-sm">
          <thead
            className="uppercase text-xs"
            style={{ backgroundColor: "var(--hover)", color: "var(--muted)" }}
          >
            <tr>
              <th className={`px-4 py-3 font-medium ${textAlignment}`}>
                {t("WorkerBulkAttendance.worker")}
              </th>
              <th className={`px-4 py-3 font-medium ${textAlignment}`}>
                {t("WorkerBulkAttendance.trade")}
              </th>
              <th className={`px-4 py-3 font-medium ${textAlignment}`}>
                {t("WorkerBulkAttendance.status")}
              </th>
              <th className={`px-4 py-3 font-medium ${textAlignment}`}>
                {t("WorkerBulkAttendance.overtimeHours")}
              </th>
              <th className={`px-4 py-3 font-medium ${textAlignment}`}>
                {t("WorkerBulkAttendance.notes")}
              </th>
            </tr>
          </thead>

          <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
            {loading ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center" style={{ color: "var(--muted)" }}>{translate("Loading attendance...")}</td>
              </tr>
            ) : workersData.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center" style={{ color: "var(--muted)" }}>{translate("No workers available for this date.")}</td>
              </tr>
            ) : workersData.map((w) => (
              <tr
                key={w.workerId}
                style={{
                  backgroundColor: w.isMarked
                    ? "rgba(34, 197, 94, 0.05)"
                    : "transparent",
                }}
              >
                <td className={`px-4 py-3 font-medium ${textAlignment}`}>
                  {w.name}
                </td>

                <td
                  className={`px-4 py-3 ${textAlignment}`}
                  style={{ color: "var(--muted)" }}
                >
                  <span className="px-2 py-1 rounded bg-gray-100 dark:bg-gray-800 text-xs capitalize">
                    {(w.trade || "").replace("_", " ")}
                  </span>
                </td>

                <td className={`px-4 py-3 ${textAlignment}`}>
                  <select
                    value={w.status}
                    onChange={(e) =>
                      handleUpdate(w.workerId, "status", e.target.value)
                    }
                    disabled={!canSaveAttendance}
                    className="rounded border px-2 py-1"
                    style={{
                      borderColor: "var(--border)",
                      backgroundColor: "var(--bg)",
                      color: "var(--text)",
                    }}
                  >
                    <option value="present">
                      {t("WorkerBulkAttendance.present")}
                    </option>
                    <option value="half_day">
                      {t("WorkerBulkAttendance.halfDay")}
                    </option>
                    <option value="absent">
                      {t("WorkerBulkAttendance.absent")}
                    </option>
                  </select>
                </td>

                <td className={`px-4 py-3 ${textAlignment}`}>
                  <input
                    type="number"
                    step="0.5"
                    disabled={!canSaveAttendance || w.status === "absent"}
                    value={w.overtime_hours}
                    onChange={(e) =>
                      handleUpdate(w.workerId, "overtime_hours", e.target.value)
                    }
                    className="w-20 rounded border px-2 py-1 disabled:opacity-50"
                    style={{
                      borderColor: "var(--border)",
                      backgroundColor: "var(--bg)",
                      color: "var(--text)",
                    }}
                  />
                </td>

                <td className={`px-4 py-3 ${textAlignment}`}>
                  <input
                    type="text"
                    value={w.notes}
                    onChange={(e) =>
                      handleUpdate(w.workerId, "notes", e.target.value)
                    }
                    disabled={!canSaveAttendance}
                    className="w-full rounded border px-2 py-1"
                    placeholder={t("WorkerBulkAttendance.optionalNote")}
                    style={{
                      borderColor: "var(--border)",
                      backgroundColor: "var(--bg)",
                      color: "var(--text)",
                    }}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <div className="divide-y divide-[var(--border)] md:hidden">
          {loading ? (
            <div className="px-4 py-6 text-center text-sm" style={{ color: "var(--muted)" }}>{translate("Loading attendance...")}</div>
          ) : workersData.length === 0 ? (
            <div className="px-4 py-6 text-center text-sm" style={{ color: "var(--muted)" }}>{translate("No workers available for this date.")}</div>
          ) : (
            workersData.map((w) => (
              <article
                key={w.workerId}
                className="grid gap-4 p-4"
                style={{
                  backgroundColor: w.isMarked
                    ? "rgba(34, 197, 94, 0.05)"
                    : "transparent",
                }}
              >
                <div className="min-w-0">
                  <h3 className="break-words text-base font-semibold">
                    {w.name}
                  </h3>
                  <p className="mt-1 text-sm capitalize" style={{ color: "var(--muted)" }}>
                    {(w.trade || "").replace("_", " ") || "-"}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3">
                  <label className="block">
                    <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>
                      {t("WorkerBulkAttendance.status")}
                    </span>
                    <select
                      value={w.status}
                      onChange={(e) =>
                        handleUpdate(w.workerId, "status", e.target.value)
                      }
                      disabled={!canSaveAttendance}
                      className="h-12 w-full rounded-lg border px-3 text-base"
                      style={{
                        borderColor: "var(--border)",
                        backgroundColor: "var(--bg)",
                        color: "var(--text)",
                      }}
                    >
                      <option value="present">
                        {t("WorkerBulkAttendance.present")}
                      </option>
                      <option value="half_day">
                        {t("WorkerBulkAttendance.halfDay")}
                      </option>
                      <option value="absent">
                        {t("WorkerBulkAttendance.absent")}
                      </option>
                    </select>
                  </label>

                  <label className="block">
                    <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>
                      {t("WorkerBulkAttendance.overtimeHours")}
                    </span>
                    <input
                      type="number"
                      step="0.5"
                      disabled={!canSaveAttendance || w.status === "absent"}
                      value={w.overtime_hours}
                      onChange={(e) =>
                        handleUpdate(w.workerId, "overtime_hours", e.target.value)
                      }
                      className="h-12 w-full rounded-lg border px-3 text-base disabled:opacity-50"
                      style={{
                        borderColor: "var(--border)",
                        backgroundColor: "var(--bg)",
                        color: "var(--text)",
                      }}
                    />
                  </label>

                  <label className="block">
                    <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>
                      {t("WorkerBulkAttendance.notes")}
                    </span>
                    <input
                      type="text"
                      value={w.notes}
                      onChange={(e) =>
                        handleUpdate(w.workerId, "notes", e.target.value)
                      }
                      disabled={!canSaveAttendance}
                      className="h-12 w-full rounded-lg border px-3 text-base"
                      placeholder={t("WorkerBulkAttendance.optionalNote")}
                      style={{
                        borderColor: "var(--border)",
                        backgroundColor: "var(--bg)",
                        color: "var(--text)",
                      }}
                    />
                  </label>
                </div>
              </article>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export default WorkerBulkAttendance;
