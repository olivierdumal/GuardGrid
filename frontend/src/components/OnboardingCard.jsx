export function OnboardingCard({
  activeUnassignedShift,
  activeAssignShiftId,
  assignForm,
  guards,
  loading,
  onAssignGuard,
  onCreateShift,
  onCreateSite,
  selectedSiteId,
  setAssignForm,
  setShiftForm,
  setSiteForm,
  shiftForm,
  siteForm,
  sites,
  step,
}) {
  return (
    <section className="step-card">
      {step === "site" ? (
        <>
          <p className="eyebrow">Step 1</p>
          <h2>Create your first site</h2>
          <p className="step-copy">Start with the location you need covered today.</p>
          <form className="form-grid" onSubmit={onCreateSite}>
            <div className="field">
              <label htmlFor="site-name">Site name</label>
              <input
                id="site-name"
                onChange={(event) =>
                  setSiteForm((current) => ({ ...current, name: event.target.value }))
                }
                placeholder="Downtown Lobby"
                required
                value={siteForm.name}
              />
            </div>
            <div className="field">
              <label htmlFor="site-address">Address (optional)</label>
              <input
                id="site-address"
                onChange={(event) =>
                  setSiteForm((current) => ({
                    ...current,
                    address: event.target.value,
                  }))
                }
                placeholder="123 Main Street"
                value={siteForm.address}
              />
            </div>
            <button className="primary-button" disabled={loading} type="submit">
              Create site
            </button>
          </form>
        </>
      ) : null}

      {step === "shift" ? (
        <>
          <p className="eyebrow">Step 2</p>
          <h2>Create your first shift</h2>
          <p className="step-copy">One form, one save, and it appears on the dashboard.</p>
          <form className="form-grid" onSubmit={onCreateShift}>
            <div className="field">
              <label htmlFor="shift-site">Site</label>
              <select
                id="shift-site"
                onChange={(event) =>
                  setShiftForm((current) => ({ ...current, site_id: event.target.value }))
                }
                required
                value={selectedSiteId}
              >
                {sites.map((site) => (
                  <option key={site.id} value={site.id}>
                    {site.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="two-up">
              <div className="field">
                <label htmlFor="shift-start">Start</label>
                <input
                  id="shift-start"
                  onChange={(event) =>
                    setShiftForm((current) => ({
                      ...current,
                      start_time: event.target.value,
                    }))
                  }
                  required
                  type="datetime-local"
                  value={shiftForm.start_time}
                />
              </div>
              <div className="field">
                <label htmlFor="shift-end">End</label>
                <input
                  id="shift-end"
                  onChange={(event) =>
                    setShiftForm((current) => ({
                      ...current,
                      end_time: event.target.value,
                    }))
                  }
                  required
                  type="datetime-local"
                  value={shiftForm.end_time}
                />
              </div>
            </div>
            <button className="primary-button" disabled={loading} type="submit">
              Create shift
            </button>
          </form>
        </>
      ) : null}

      {step === "assign" && activeUnassignedShift ? (
        <>
          <p className="eyebrow">Step 3</p>
          <h2>Assign a guard</h2>
          <p className="step-copy">
            GuardGrid will text the guard immediately and move the shift to pending.
          </p>
          <form
            className="form-grid"
            onSubmit={(event) => {
              event.preventDefault();
              onAssignGuard({
                ...assignForm,
                shift_id: activeAssignShiftId,
              });
            }}
          >
            <div className="field">
              <label htmlFor="existing-guard">Existing guard</label>
              <select
                id="existing-guard"
                onChange={(event) =>
                  setAssignForm((current) => ({
                    ...current,
                    shift_id: activeAssignShiftId,
                    guard_id: event.target.value,
                  }))
                }
                value={assignForm.guard_id}
              >
                <option value="">Select a saved guard</option>
                {guards.map((guard) => (
                  <option key={guard.id} value={guard.id}>
                    {guard.name} - {guard.phone_number}
                  </option>
                ))}
              </select>
            </div>
            <p className="divider-label">or add a new guard now</p>
            <div className="two-up">
              <div className="field">
                <label htmlFor="guard-name">Guard name</label>
                <input
                  id="guard-name"
                  onChange={(event) =>
                    setAssignForm((current) => ({
                      ...current,
                      shift_id: activeAssignShiftId,
                      guard_name: event.target.value,
                      guard_id: "",
                    }))
                  }
                  placeholder="Jordan Reese"
                  value={assignForm.guard_name}
                />
              </div>
              <div className="field">
                <label htmlFor="guard-phone">Phone</label>
                <input
                  id="guard-phone"
                  onChange={(event) =>
                    setAssignForm((current) => ({
                      ...current,
                      shift_id: activeAssignShiftId,
                      guard_phone_number: event.target.value,
                      guard_id: "",
                    }))
                  }
                  placeholder="(555) 123-4567"
                  value={assignForm.guard_phone_number}
                />
              </div>
            </div>
            <button className="primary-button" disabled={loading} type="submit">
              Assign and send SMS
            </button>
          </form>
        </>
      ) : null}
    </section>
  );
}
