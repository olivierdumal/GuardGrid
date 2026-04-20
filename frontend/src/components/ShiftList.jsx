import { useState } from "react";

function StatusBadge({ status }) {
  const label = status === "at_risk" ? "AT RISK" : status.toUpperCase();
  const className = status === "at_risk" ? "at-risk" : status;
  return <span className={`status-badge ${className}`}>{label}</span>;
}

function AssignInlineForm({ assignForm, guards, onAssignGuard, setAssignForm, shiftId }) {
  return (
    <form
      className="inline-form form-grid"
      onSubmit={(event) => {
        event.preventDefault();
        onAssignGuard({ ...assignForm, shift_id: shiftId });
      }}
    >
      <div className="field">
        <label htmlFor={`existing-guard-${shiftId}`}>Reassign to saved guard</label>
        <select
          id={`existing-guard-${shiftId}`}
          onChange={(event) =>
            setAssignForm({
              shift_id: shiftId,
              guard_id: event.target.value,
              guard_name: "",
              guard_phone_number: "",
            })
          }
          value={assignForm.guard_id}
        >
          <option value="">Select a guard</option>
          {guards.map((guard) => (
            <option key={guard.id} value={guard.id}>
              {guard.name} - {guard.phone_number}
            </option>
          ))}
        </select>
      </div>
      <p className="divider-label">or add someone new</p>
      <div className="two-up">
        <div className="field">
          <label htmlFor={`guard-name-${shiftId}`}>Guard name</label>
          <input
            id={`guard-name-${shiftId}`}
            onChange={(event) =>
              setAssignForm({
                shift_id: shiftId,
                guard_id: "",
                guard_name: event.target.value,
                guard_phone_number: assignForm.guard_phone_number,
              })
            }
            placeholder="New guard"
            value={assignForm.guard_name}
          />
        </div>
        <div className="field">
          <label htmlFor={`guard-phone-${shiftId}`}>Phone</label>
          <input
            id={`guard-phone-${shiftId}`}
            onChange={(event) =>
              setAssignForm({
                shift_id: shiftId,
                guard_id: "",
                guard_name: assignForm.guard_name,
                guard_phone_number: event.target.value,
              })
            }
            placeholder="(555) 123-4567"
            value={assignForm.guard_phone_number}
          />
        </div>
      </div>
      <button className="primary-button" type="submit">
        Send reassignment SMS
      </button>
    </form>
  );
}

export function ShiftList({
  assignForm,
  guards,
  loading,
  onAssignGuard,
  setAssignForm,
  shifts,
}) {
  const [expandedShiftId, setExpandedShiftId] = useState("");

  return (
    <section className="shift-list">
      {shifts.length === 0 ? (
        <div className="shift-card">
          <h3>No shifts yet</h3>
          <p className="empty-copy">Create a site and your first shift to get started.</p>
        </div>
      ) : null}

      {shifts.map((shift) => {
        const priority = shift.status === "at_risk" || shift.status === "unassigned";
        const isExpanded = expandedShiftId === shift.id;
        const guardLine = shift.guard
          ? `${shift.guard.name} - ${shift.guard.phone_number}`
          : "No guard assigned";

        return (
          <article
            className={`shift-card ${priority ? "priority" : ""}`}
            key={shift.id}
          >
            <div className="shift-top">
              <div>
                <h3>{shift.site?.name ?? "Unknown site"}</h3>
                <div className="shift-meta">
                  <span>{shift.startLabel}</span>
                  <span>{shift.endLabel}</span>
                  <span>{shift.site?.address || "Address not added"}</span>
                </div>
              </div>
              <StatusBadge status={shift.status} />
            </div>

            <div className="shift-footer">
              <p className="guard-line">{guardLine}</p>
              <button
                className="secondary-button"
                disabled={loading}
                onClick={() => {
                  setExpandedShiftId(isExpanded ? "" : shift.id);
                  setAssignForm({
                    shift_id: shift.id,
                    guard_id: "",
                    guard_name: "",
                    guard_phone_number: "",
                  });
                }}
                type="button"
              >
                {shift.assigned_guard_id ? "Reassign guard" : "Assign guard"}
              </button>
            </div>

            {isExpanded ? (
              <AssignInlineForm
                assignForm={
                  assignForm.shift_id === shift.id
                    ? assignForm
                    : {
                        shift_id: shift.id,
                        guard_id: "",
                        guard_name: "",
                        guard_phone_number: "",
                      }
                }
                guards={guards}
                onAssignGuard={onAssignGuard}
                setAssignForm={setAssignForm}
                shiftId={shift.id}
              />
            ) : null}
          </article>
        );
      })}
    </section>
  );
}
