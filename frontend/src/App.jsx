import {
  startTransition,
  useCallback,
  useEffect,
  useEffectEvent,
  useState,
} from "react";
import { supabase } from "./lib/supabase";
import { AuthPanel } from "./components/AuthPanel";
import { OnboardingCard } from "./components/OnboardingCard";
import { ShiftList } from "./components/ShiftList";
import "./App.css";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL;

function formatApiError(error, fallback) {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

async function requestApi(path, accessToken, options = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
      ...(options.headers ?? {}),
    },
  });

  if (!response.ok) {
    let detail = "Request failed.";
    try {
      const payload = await response.json();
      detail = payload.detail ?? detail;
    } catch {
      detail = response.statusText || detail;
    }
    throw new Error(detail);
  }

  return response.json();
}

function toLocalDateTimeLabel(isoString) {
  return new Date(isoString).toLocaleString([], {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function toIsoFromLocalInput(value) {
  return new Date(value).toISOString();
}

function getShiftPriority(status) {
  if (status === "at_risk") return 0;
  if (status === "unassigned") return 1;
  if (status === "pending") return 2;
  return 3;
}

function App() {
  const [session, setSession] = useState(null);
  const [loadingSession, setLoadingSession] = useState(true);
  const [loadingData, setLoadingData] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [sites, setSites] = useState([]);
  const [guards, setGuards] = useState([]);
  const [shifts, setShifts] = useState([]);
  const [siteForm, setSiteForm] = useState({ name: "", address: "" });
  const [shiftForm, setShiftForm] = useState({
    site_id: "",
    start_time: "",
    end_time: "",
  });
  const [assignForm, setAssignForm] = useState({
    shift_id: "",
    guard_id: "",
    guard_name: "",
    guard_phone_number: "",
  });
  const sessionToken = session?.access_token ?? null;
  const sessionUserId = session?.user?.id ?? null;

  useEffect(() => {
    const getInitialSession = async () => {
      const { data } = await supabase.auth.getSession();
      setSession(data.session ?? null);
      setLoadingSession(false);
    };

    void getInitialSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      startTransition(() => {
        setSession(nextSession ?? null);
        if (!nextSession) {
          setSites([]);
          setGuards([]);
          setShifts([]);
        }
      });
    });

    return () => subscription.unsubscribe();
  }, []);

  const loadDashboardData = useCallback(
    async (accessToken = sessionToken) => {
      if (!accessToken) {
        return;
      }

      setLoadingData(true);
      setError("");

      try {
        const [sitesResponse, guardsResponse, shiftsResponse] = await Promise.all([
          supabase
            .from("sites")
            .select("*")
            .order("created_at", { ascending: false }),
          supabase
            .from("guards")
            .select("*")
            .order("created_at", { ascending: false }),
          requestApi("/api/shifts", accessToken),
        ]);

        if (sitesResponse.error) throw sitesResponse.error;
        if (guardsResponse.error) throw guardsResponse.error;

        startTransition(() => {
          const orderedShifts = [...shiftsResponse].sort((left, right) => {
            const statusDifference =
              getShiftPriority(left.status) - getShiftPriority(right.status);
            if (statusDifference !== 0) return statusDifference;
            return (
              new Date(left.start_time).getTime() -
              new Date(right.start_time).getTime()
            );
          });

          setSites(sitesResponse.data ?? []);
          setGuards(guardsResponse.data ?? []);
          setShifts(orderedShifts);
        });
      } catch (loadError) {
        setError(formatApiError(loadError, "Unable to load GuardGrid."));
      } finally {
        setLoadingData(false);
      }
    },
    [sessionToken],
  );

  const handleRealtimeRefresh = useEffectEvent(() => {
    void loadDashboardData();
  });

  useEffect(() => {
    if (!sessionUserId || !sessionToken) {
      return;
    }

    const initialLoad = window.setTimeout(() => {
      void loadDashboardData(sessionToken);
    }, 0);

    const channel = supabase
      .channel(`guardgrid-${sessionUserId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "sites",
          filter: `operator_id=eq.${sessionUserId}`,
        },
        handleRealtimeRefresh,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "guards",
          filter: `operator_id=eq.${sessionUserId}`,
        },
        handleRealtimeRefresh,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "shifts",
          filter: `operator_id=eq.${sessionUserId}`,
        },
        handleRealtimeRefresh,
      )
      .subscribe();

    const interval = window.setInterval(() => {
      handleRealtimeRefresh();
    }, 60000);

    return () => {
      window.clearTimeout(initialLoad);
      window.clearInterval(interval);
      supabase.removeChannel(channel);
    };
  }, [loadDashboardData, sessionToken, sessionUserId]);

  const activeUnassignedShift =
    shifts.find((shift) => !shift.assigned_guard_id) ?? null;
  const selectedSiteId = shiftForm.site_id || sites[0]?.id || "";
  const activeAssignShiftId = assignForm.shift_id || activeUnassignedShift?.id || "";
  const onboardingStep = !sites.length
    ? "site"
    : !shifts.length
      ? "shift"
      : activeUnassignedShift
        ? "assign"
        : "dashboard";

  const handleCreateSite = async (event) => {
    event.preventDefault();
    setError("");
    setMessage("");

    try {
      const site = await requestApi("/api/sites", sessionToken, {
        method: "POST",
        body: JSON.stringify(siteForm),
      });
      setSiteForm({ name: "", address: "" });
      setShiftForm((current) => ({ ...current, site_id: site.id }));
      setMessage("Site created.");
      await loadDashboardData();
    } catch (siteError) {
      setError(formatApiError(siteError, "Could not create the site."));
    }
  };

  const handleCreateShift = async (event) => {
    event.preventDefault();
    setError("");
    setMessage("");

    try {
      const shift = await requestApi("/api/shifts", sessionToken, {
        method: "POST",
        body: JSON.stringify({
          ...shiftForm,
          site_id: selectedSiteId,
          start_time: toIsoFromLocalInput(shiftForm.start_time),
          end_time: toIsoFromLocalInput(shiftForm.end_time),
        }),
      });

      setShiftForm((current) => ({
        ...current,
        site_id: selectedSiteId,
        start_time: "",
        end_time: "",
      }));
      setAssignForm((current) => ({ ...current, shift_id: shift.id }));
      setMessage("Shift created.");
      await loadDashboardData();
    } catch (shiftError) {
      setError(formatApiError(shiftError, "Could not create the shift."));
    }
  };

  const handleAssignGuard = async (payload) => {
    setError("");
    setMessage("");

    try {
      const requestBody = payload.guard_id
        ? { guard_id: payload.guard_id }
        : {
            guard_name: payload.guard_name,
            guard_phone_number: payload.guard_phone_number,
          };

      await requestApi(`/api/shifts/${payload.shift_id}/assign`, sessionToken, {
        method: "POST",
        body: JSON.stringify(requestBody),
      });

      setAssignForm({
        shift_id: "",
        guard_id: "",
        guard_name: "",
        guard_phone_number: "",
      });
      setMessage("Assignment sent by SMS.");
      await loadDashboardData();
    } catch (assignError) {
      setError(formatApiError(assignError, "Could not assign the guard."));
    }
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    setMessage("");
    setError("");
  };

  if (loadingSession) {
    return <main className="shell">Loading GuardGrid...</main>;
  }

  if (!session) {
    return (
      <main className="shell">
        <section className="hero-card">
          <div>
            <p className="eyebrow">GuardGrid</p>
            <h1>Always know if a shift is covered.</h1>
            <p className="supporting-copy">
              Sign in, create a site, create a shift, assign a guard, and watch
              confirmations update live.
            </p>
          </div>
          <AuthPanel setError={setError} setMessage={setMessage} />
          {error ? <p className="notice error">{error}</p> : null}
          {message ? <p className="notice success">{message}</p> : null}
        </section>
      </main>
    );
  }

  return (
    <main className="shell">
      <section className="dashboard-header">
        <div>
          <p className="eyebrow">Dispatch</p>
          <h1>Coverage at a glance</h1>
          <p className="supporting-copy">
            {session.user.email} signed in. Shifts update live and pending
            assignments flip to at risk after 30 minutes.
          </p>
        </div>
        <button className="secondary-button" onClick={handleSignOut} type="button">
          Sign out
        </button>
      </section>

      {error ? <p className="notice error">{error}</p> : null}
      {message ? <p className="notice success">{message}</p> : null}

      {onboardingStep !== "dashboard" ? (
        <OnboardingCard
          activeUnassignedShift={activeUnassignedShift}
          activeAssignShiftId={activeAssignShiftId}
          assignForm={assignForm}
          guards={guards}
          loading={loadingData}
          onAssignGuard={handleAssignGuard}
          onCreateShift={handleCreateShift}
          onCreateSite={handleCreateSite}
          selectedSiteId={selectedSiteId}
          setAssignForm={setAssignForm}
          setShiftForm={setShiftForm}
          setSiteForm={setSiteForm}
          shiftForm={shiftForm}
          siteForm={siteForm}
          sites={sites}
          step={onboardingStep}
        />
      ) : null}

      <ShiftList
        assignForm={assignForm}
        guards={guards}
        loading={loadingData}
        onAssignGuard={handleAssignGuard}
        setAssignForm={setAssignForm}
        shifts={shifts.map((shift) => ({
          ...shift,
          startLabel: toLocalDateTimeLabel(shift.start_time),
          endLabel: toLocalDateTimeLabel(shift.end_time),
        }))}
      />
    </main>
  );
}

export default App;
