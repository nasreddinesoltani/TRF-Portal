import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Award,
  CheckCircle2,
  Download,
  Lock,
  LockOpen,
  Plus,
  Search,
  UserPlus,
} from "lucide-react";
import { toast } from "react-toastify";
import { useAuth } from "../contexts/AuthContext";
import { downloadBrevetDiploma } from "../lib/brevetDiploma";
import {
  downloadBrevetResultsExcel,
  downloadBrevetResultsPdf,
} from "../lib/brevetResultsExport";

const API_BASE = "/api/brevet-argent";
const CRITERIA_COUNT = 10;

const requestJson = async (url, token, options = {}) => {
  const response = await fetch(url, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      Authorization: `Bearer ${token}`,
      ...options.headers,
    },
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(data?.message || "The request could not be completed");
  }
  return data;
};

const formatDate = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }).format(date);
};

const athleteName = (athlete) =>
  `${athlete?.firstName || ""} ${athlete?.lastName || ""}`.trim() ||
  `${athlete?.firstNameAr || ""} ${athlete?.lastNameAr || ""}`.trim() ||
  "Unnamed athlete";

const athleteNameAr = (athlete) =>
  `${athlete?.firstNameAr || athlete?.firstName || ""} ${athlete?.lastNameAr || athlete?.lastName || ""}`.trim();

const BrevetBadge = () => (
  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800">
    <CheckCircle2 size={13} />
    Brevet Argent
  </span>
);

const BrevetArgent = () => {
  const { token, user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [sessions, setSessions] = useState([]);
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [registrations, setRegistrations] = useState([]);
  const [eligibleAthletes, setEligibleAthletes] = useState([]);
  const [selectedAthleteIds, setSelectedAthleteIds] = useState([]);
  const [marksByRegistration, setMarksByRegistration] = useState({});
  const [legacyParticipants, setLegacyParticipants] = useState([]);
  const [athleteSearch, setAthleteSearch] = useState("");
  const [athleteSearchResults, setAthleteSearchResults] = useState([]);
  const [historicalAthleteSearch, setHistoricalAthleteSearch] = useState("");
  const [historicalAthleteResults, setHistoricalAthleteResults] = useState([]);
  const [selectedHistoricalAthlete, setSelectedHistoricalAthlete] = useState(null);
  const [historicalClubId, setHistoricalClubId] = useState("");
  const [historicalResult, setHistoricalResult] = useState("passed");
  const [historicalScore, setHistoricalScore] = useState("");
  const [historicalEdits, setHistoricalEdits] = useState({});
  const [adminAthleteSearch, setAdminAthleteSearch] = useState("");
  const [adminAthleteResults, setAdminAthleteResults] = useState([]);
  const [adminSearchPerformed, setAdminSearchPerformed] = useState(false);
  const [selectedAdminAthlete, setSelectedAdminAthlete] = useState(null);
  const [adminClubId, setAdminClubId] = useState("");
  const [registrationSearch, setRegistrationSearch] = useState("");
  const [registrationClubId, setRegistrationClubId] = useState("all");
  const [registrationPage, setRegistrationPage] = useState(1);
  const [sessionForm, setSessionForm] = useState({
    name: "",
    testDate: new Date().toISOString().slice(0, 10),
    location: "",
    coach: "",
    committee: "",
    isHistorical: false,
  });
  const [loading, setLoading] = useState(true);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exportingResults, setExportingResults] = useState("");

  const selectedSession = useMemo(
    () => sessions.find((session) => session._id === selectedSessionId) || null,
    [sessions, selectedSessionId],
  );
  const filteredRegistrations = useMemo(() => {
    const query = registrationSearch.trim().toLocaleLowerCase();
    return registrations.filter((registration) => {
      if (
        registrationClubId !== "all" &&
        (registration.club?._id || "unassigned") !== registrationClubId
      ) {
        return false;
      }
      if (!query) return true;
      const athlete = registration.athlete || {};
      const club = registration.club || {};
      return [
        athlete.firstName,
        athlete.lastName,
        athlete.firstNameAr,
        athlete.lastNameAr,
        athlete.licenseNumber,
        club.name,
        club.nameAr,
        club.code,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLocaleLowerCase().includes(query));
    });
  }, [registrations, registrationSearch, registrationClubId]);
  const registrationClubOptions = useMemo(() => {
    const clubs = new Map();
    for (const registration of registrations) {
      const club = registration.club;
      const clubId = club?._id || "unassigned";
      if (!clubs.has(clubId)) {
        clubs.set(clubId, {
          id: clubId,
          name: club?.name || club?.code || "Club not linked",
          nameAr: club?.nameAr || "",
          count: 0,
        });
      }
      clubs.get(clubId).count += 1;
    }
    return [...clubs.values()].sort((left, right) =>
      left.name.localeCompare(right.name),
    );
  }, [registrations]);
  const registrationPageSize = 12;
  const registrationPageCount = Math.max(
    1,
    Math.ceil(filteredRegistrations.length / registrationPageSize),
  );
  const visibleRegistrations = useMemo(() => {
    const start = (registrationPage - 1) * registrationPageSize;
    return filteredRegistrations.slice(start, start + registrationPageSize);
  }, [filteredRegistrations, registrationPage]);
  const visibleRegistrationGroups = useMemo(() => {
    const groups = new Map();
    for (const registration of visibleRegistrations) {
      const clubId = registration.club?._id || "unassigned";
      if (!groups.has(clubId)) {
        groups.set(clubId, {
          club: registration.club,
          registrations: [],
        });
      }
      groups.get(clubId).registrations.push(registration);
    }
    return [...groups.values()];
  }, [visibleRegistrations]);
  const historicalClubs = useMemo(() => {
    const clubs = (selectedHistoricalAthlete?.memberships || [])
      .map((membership) => membership.club)
      .filter((club) => club?._id);
    return [...new Map(clubs.map((club) => [club._id, club])).values()];
  }, [selectedHistoricalAthlete]);
  const adminAthleteClubs = selectedAdminAthlete?.activeClubs || [];

  const loadSessions = useCallback(async () => {
    try {
      setLoading(true);
      const data = await requestJson(`${API_BASE}/sessions`, token);
      setSessions(data);
      setSelectedSessionId((current) =>
        data.some((session) => session._id === current)
          ? current
          : data[0]?._id || "",
      );
    } catch (error) {
      toast.error(error.message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  const loadSessionData = useCallback(async () => {
    if (!selectedSessionId) {
      setRegistrations([]);
      setEligibleAthletes([]);
      setSelectedAthleteIds([]);
      return;
    }

    try {
      setDetailsLoading(true);
      if (isAdmin) {
        const data = await requestJson(
          `${API_BASE}/sessions/${selectedSessionId}/registrations`,
          token,
        );
        setRegistrations(data);
        setHistoricalEdits(
          Object.fromEntries(
            data
              .filter((registration) => registration.source === "historical")
              .map((registration) => [
                registration._id,
                {
                  result: registration.result,
                  score: registration.score ?? "",
                },
              ]),
          ),
        );
        setMarksByRegistration(
          Object.fromEntries(
            data.map((registration) => [
              registration._id,
              registration.marks?.length === CRITERIA_COUNT
                ? [...registration.marks]
                : Array(CRITERIA_COUNT).fill(0),
            ]),
          ),
        );
      } else {
        const [eligible, mine] = await Promise.all([
          requestJson(
            `${API_BASE}/sessions/${selectedSessionId}/eligible-athletes`,
            token,
          ),
          requestJson(
            `${API_BASE}/sessions/${selectedSessionId}/my-registrations`,
            token,
          ),
        ]);
        setEligibleAthletes(eligible);
        setRegistrations(mine);
        setSelectedAthleteIds([]);
      }
    } catch (error) {
      setRegistrations([]);
      setEligibleAthletes([]);
      toast.error(error.message);
    } finally {
      setDetailsLoading(false);
    }
  }, [isAdmin, selectedSessionId, token]);

  const loadLegacyParticipants = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const data = await requestJson(
        `${API_BASE}/legacy-classic-participants`,
        token,
      );
      setLegacyParticipants(data);
    } catch (error) {
      toast.error(error.message);
    }
  }, [isAdmin, token]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    loadSessionData();
  }, [loadSessionData]);

  useEffect(() => {
    setRegistrationPage(1);
    setRegistrationSearch("");
    setRegistrationClubId("all");
  }, [selectedSessionId]);

  useEffect(() => {
    setRegistrationPage((page) =>
      Math.min(
        page,
        Math.max(1, Math.ceil(filteredRegistrations.length / registrationPageSize)),
      ),
    );
  }, [filteredRegistrations.length]);

  useEffect(() => {
    loadLegacyParticipants();
  }, [loadLegacyParticipants]);

  const createSession = async (event) => {
    event.preventDefault();
    try {
      setSaving(true);
      const session = await requestJson(`${API_BASE}/sessions`, token, {
        method: "POST",
        body: JSON.stringify(sessionForm),
      });
      setSessions((current) =>
        [session, ...current].sort(
          (left, right) => new Date(right.testDate) - new Date(left.testDate),
        ),
      );
      setSelectedSessionId(session._id);
      setSessionForm({
        name: "",
        testDate: sessionForm.testDate,
        location: "",
        coach: "",
        committee: "",
        isHistorical: false,
      });
      toast.success("Brevet Argent session created");
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleRegistration = async () => {
    if (!selectedSession) return;
    try {
      const updated = await requestJson(
        `${API_BASE}/sessions/${selectedSession._id}`,
        token,
        {
          method: "PATCH",
          body: JSON.stringify({
            registrationOpen: !selectedSession.registrationOpen,
          }),
        },
      );
      setSessions((current) =>
        current.map((session) =>
          session._id === updated._id ? updated : session,
        ),
      );
      toast.success(
        updated.registrationOpen
          ? "Club registration opened"
          : "Club registration closed",
      );
    } catch (error) {
      toast.error(error.message);
    }
  };

  const toggleSelectedAthlete = (athleteId) => {
    setSelectedAthleteIds((current) =>
      current.includes(athleteId)
        ? current.filter((id) => id !== athleteId)
        : [...current, athleteId],
    );
  };

  const registerSelectedAthletes = async () => {
    if (!selectedSession || selectedAthleteIds.length === 0) return;
    try {
      setSaving(true);
      const result = await requestJson(
        `${API_BASE}/sessions/${selectedSession._id}/registrations`,
        token,
        {
          method: "POST",
          body: JSON.stringify({ athleteIds: selectedAthleteIds }),
        },
      );
      toast.success(`${result.registered} athlete(s) registered`);
      await loadSessionData();
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
  };

  const searchAdminAthletes = async (event) => {
    event.preventDefault();
    const query = adminAthleteSearch.trim();
    setAdminSearchPerformed(true);
    if (!query) {
      setAdminAthleteResults([]);
      return;
    }
    try {
      const data = await requestJson(
        `${API_BASE}/athletes?q=${encodeURIComponent(query)}`,
        token,
      );
      const registeredIds = new Set(
        registrations.map((registration) => registration.athlete?._id),
      );
      setAdminAthleteResults(
        data.filter((athlete) => !registeredIds.has(athlete._id)),
      );
    } catch (error) {
      toast.error(error.message);
    }
  };

  const addAdminAthlete = async (event) => {
    event.preventDefault();
    if (!selectedSession || !selectedAdminAthlete || !adminClubId) return;
    try {
      setSaving(true);
      const registration = await requestJson(
        `${API_BASE}/sessions/${selectedSession._id}/admin-registrations`,
        token,
        {
          method: "POST",
          body: JSON.stringify({
            athleteId: selectedAdminAthlete._id,
            clubId: adminClubId,
          }),
        },
      );
      setRegistrations((current) => [...current, registration]);
      setMarksByRegistration((current) => ({
        ...current,
        [registration._id]: Array(CRITERIA_COUNT).fill(0),
      }));
      setRegistrationSearch("");
      setRegistrationPage(1);
      setAdminAthleteSearch("");
      setAdminAthleteResults([]);
      setAdminSearchPerformed(false);
      setSelectedAdminAthlete(null);
      setAdminClubId("");
      toast.success(`${athleteName(registration.athlete)} added to the test`);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleMark = (registrationId, markIndex) => {
    setMarksByRegistration((current) => {
      const marks = [...(current[registrationId] || Array(CRITERIA_COUNT).fill(0))];
      marks[markIndex] = marks[markIndex] ? 0 : 1;
      return { ...current, [registrationId]: marks };
    });
  };

  const toggleAllMarks = (registrationId) => {
    setMarksByRegistration((current) => {
      const marks = current[registrationId] || Array(CRITERIA_COUNT).fill(0);
      const nextValue = marks.every(Boolean) ? 0 : 1;
      return {
        ...current,
        [registrationId]: Array(CRITERIA_COUNT).fill(nextValue),
      };
    });
  };

  const saveResult = async (registration) => {
    try {
      setSaving(true);
      const marks =
        marksByRegistration[registration._id] ||
        Array(CRITERIA_COUNT).fill(0);
      const updated = await requestJson(
        `${API_BASE}/sessions/${selectedSessionId}/registrations/${registration._id}/result`,
        token,
        {
          method: "PATCH",
          body: JSON.stringify({ marks }),
        },
      );
      setRegistrations((current) =>
        current.map((item) =>
          item._id === updated._id
            ? {
                ...item,
                marks: updated.marks,
                score: updated.score,
                result: updated.result,
                diplomaNumber: updated.diplomaNumber,
                evaluatedAt: updated.evaluatedAt,
                evaluatedBy: updated.evaluatedBy,
                attendanceStatus: updated.attendanceStatus,
                athlete: item.athlete
                  ? {
                      ...item.athlete,
                      hasBrevetArgent:
                        updated.result === "passed" ||
                        item.athlete.hasBrevetArgent,
                    }
                  : item.athlete,
              }
            : item,
        ),
      );
      toast.success(
        updated.result === "passed"
          ? `Passed (${updated.score}/10). Diploma ${updated.diplomaNumber} issued.`
          : `Result saved: ${updated.score}/10`,
      );
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleAttendance = async (registration) => {
    const attendanceStatus =
      registration.attendanceStatus === "absent" ? "present" : "absent";
    try {
      setSaving(true);
      const updated = await requestJson(
        `${API_BASE}/sessions/${selectedSessionId}/registrations/${registration._id}/attendance`,
        token,
        {
          method: "PATCH",
          body: JSON.stringify({ attendanceStatus }),
        },
      );
      setRegistrations((current) =>
        current.map((item) =>
          item._id === registration._id
            ? { ...item, attendanceStatus: updated.attendanceStatus }
            : item,
        ),
      );
      toast.success(
        attendanceStatus === "absent"
          ? `${athleteName(registration.athlete)} marked absent`
          : `${athleteName(registration.athlete)} marked present`,
      );
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
  };

  const removeRegistration = async (registrationId) => {
    try {
      await requestJson(
        `${API_BASE}/sessions/${selectedSessionId}/registrations/${registrationId}`,
        token,
        { method: "DELETE" },
      );
      setRegistrations((current) =>
        current.filter((registration) => registration._id !== registrationId),
      );
      toast.success("Registration removed");
    } catch (error) {
      toast.error(error.message);
    }
  };

  const downloadWorkbook = async (clubId, clubName) => {
    try {
      const response = await fetch(
        `${API_BASE}/sessions/${selectedSessionId}/clubs/${clubId}/umpire-workbook`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.message || "Could not download the umpire workbook");
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `brevet-argent-${clubName || "club"}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (error) {
      toast.error(error.message);
    }
  };

  const exportFullResults = async (format) => {
    if (!selectedSession || exportingResults) return;
    try {
      setExportingResults(format);
      const allRegistrations = await requestJson(
        `${API_BASE}/sessions/${selectedSession._id}/registrations`,
        token,
      );
      if (!allRegistrations.length) {
        throw new Error("There are no registrations to export");
      }
      if (format === "excel") {
        await downloadBrevetResultsExcel(allRegistrations, selectedSession);
      } else {
        await downloadBrevetResultsPdf(allRegistrations, selectedSession);
      }
      toast.success(`Full session results exported to ${format.toUpperCase()}`);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setExportingResults("");
    }
  };

  const downloadDiploma = async (registration) => {
    try {
      const data = await requestJson(
        `${API_BASE}/sessions/${selectedSessionId}/registrations/${registration._id}/diploma`,
        token,
      );
      await downloadBrevetDiploma(data);
      toast.success("Diploma PDF downloaded");
    } catch (error) {
      toast.error(error.message);
    }
  };

  const awardLegacyParticipant = async (athlete) => {
    try {
      await requestJson(
        `${API_BASE}/legacy-classic-participants/${athlete._id}/award`,
        token,
        { method: "POST" },
      );
      setLegacyParticipants((current) =>
        current.filter((participant) => participant._id !== athlete._id),
      );
      toast.success(`${athleteName(athlete)} marked as Brevet Argent holder`);
    } catch (error) {
      toast.error(error.message);
    }
  };

  const searchExistingAthletes = async (event) => {
    event.preventDefault();
    const query = athleteSearch.trim();
    if (!query) {
      setAthleteSearchResults([]);
      return;
    }
    try {
      const data = await requestJson(
        `${API_BASE}/athletes?q=${encodeURIComponent(query)}`,
        token,
      );
      setAthleteSearchResults(data);
    } catch (error) {
      toast.error(error.message);
    }
  };

  const updateExistingStatus = async (athlete) => {
    try {
      const hasBrevetArgent = !athlete.hasBrevetArgent;
      await requestJson(`${API_BASE}/athletes/${athlete._id}/status`, token, {
        method: "PATCH",
        body: JSON.stringify({ hasBrevetArgent }),
      });
      setAthleteSearchResults((current) =>
        current.map((item) =>
          item._id === athlete._id ? { ...item, hasBrevetArgent } : item,
        ),
      );
      toast.success(
        hasBrevetArgent
          ? "Existing Brevet Argent status recorded"
          : "Brevet Argent status removed",
      );
    } catch (error) {
      toast.error(error.message);
    }
  };

  const searchHistoricalAthletes = async (event) => {
    event.preventDefault();
    const query = historicalAthleteSearch.trim();
    if (!query) {
      setHistoricalAthleteResults([]);
      return;
    }
    try {
      const data = await requestJson(
        `${API_BASE}/athletes?q=${encodeURIComponent(query)}`,
        token,
      );
      setHistoricalAthleteResults(data);
    } catch (error) {
      toast.error(error.message);
    }
  };

  const selectHistoricalAthlete = (athlete) => {
    setSelectedHistoricalAthlete(athlete);
    const firstClub = athlete.memberships?.find(
      (membership) => membership.club?._id,
    )?.club;
    setHistoricalClubId(firstClub?._id || "");
    setHistoricalAthleteResults([]);
  };

  const addHistoricalResult = async (event) => {
    event.preventDefault();
    if (!selectedSession?.isHistorical || !selectedHistoricalAthlete) return;
    try {
      setSaving(true);
      const registration = await requestJson(
        `${API_BASE}/sessions/${selectedSession._id}/historical-results`,
        token,
        {
          method: "POST",
          body: JSON.stringify({
            athleteId: selectedHistoricalAthlete._id,
            clubId: historicalClubId || undefined,
            result: historicalResult,
            score: historicalScore === "" ? null : Number(historicalScore),
          }),
        },
      );
      setRegistrations((current) => [...current, registration]);
      setHistoricalEdits((current) => ({
        ...current,
        [registration._id]: {
          result: registration.result,
          score: registration.score ?? "",
        },
      }));
      setSelectedHistoricalAthlete(null);
      setHistoricalClubId("");
      setHistoricalResult("passed");
      setHistoricalScore("");
      toast.success("Historical test result recorded");
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
  };

  const saveHistoricalResult = async (registration) => {
    const edit = historicalEdits[registration._id] || {
      result: registration.result,
      score: registration.score ?? "",
    };
    try {
      setSaving(true);
      const updated = await requestJson(
        `${API_BASE}/sessions/${selectedSessionId}/historical-results/${registration._id}`,
        token,
        {
          method: "PATCH",
          body: JSON.stringify({
            result: edit.result,
            score: edit.score === "" ? null : Number(edit.score),
          }),
        },
      );
      setRegistrations((current) =>
        current.map((item) =>
          item._id === updated._id ? updated : item,
        ),
      );
      toast.success("Historical result updated");
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
  };

  const removeHistoricalResult = async (registration) => {
    if (
      !window.confirm(
        "Remove this historical record? The athlete’s current Brevet status will not change.",
      )
    ) {
      return;
    }
    try {
      await requestJson(
        `${API_BASE}/sessions/${selectedSessionId}/registrations/${registration._id}`,
        token,
        { method: "DELETE" },
      );
      setRegistrations((current) =>
        current.filter((item) => item._id !== registration._id),
      );
      setHistoricalEdits((current) => {
        const next = { ...current };
        delete next[registration._id];
        return next;
      });
      toast.success("Historical record removed; athlete Brevet status was preserved");
    } catch (error) {
      toast.error(error.message);
    }
  };

  const sessionTitle = selectedSession?.name || "Select a test session";
  const renderResultsExportActions = () => (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs font-medium text-slate-500">
        Full session · all clubs
      </span>
      <button
        type="button"
        disabled={Boolean(exportingResults)}
        onClick={() => exportFullResults("excel")}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
      >
        <Download size={15} />
        {exportingResults === "excel" ? "Preparing Excel…" : "Export Excel"}
      </button>
      <button
        type="button"
        disabled={Boolean(exportingResults)}
        onClick={() => exportFullResults("pdf")}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
      >
        <Download size={15} />
        {exportingResults === "pdf" ? "Preparing PDF…" : "Export PDF"}
      </button>
    </div>
  );

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <header className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-emerald-700">
            <Award size={17} />
            Federation certification
          </div>
          <h1 className="text-3xl font-bold text-slate-900">Brevet Argent</h1>
          <p className="mt-2 max-w-3xl text-sm text-slate-600">
            {isAdmin
              ? "Create test sessions, manage results, and issue printable diplomas."
              : "Register eligible athletes from your club for an upcoming technical test."}
          </p>
        </div>
        {selectedSession && (
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm shadow-sm">
            <div className="font-semibold text-slate-900">{sessionTitle}</div>
            <div className="mt-1 text-slate-500">
              Test date: {formatDate(selectedSession.testDate)}
            </div>
          </div>
        )}
      </header>

      {isAdmin && (
        <section className="mb-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-lg font-semibold text-slate-900">
            Create a test session
          </h2>
          <form
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
            onSubmit={createSession}
          >
            <label className="text-sm font-medium text-slate-700">
              Session name
              <input
                required
                value={sessionForm.name}
                onChange={(event) =>
                  setSessionForm((current) => ({
                    ...current,
                    name: event.target.value,
                  }))
                }
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-normal"
                placeholder="Brevet Argent - July test"
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Test date
              <input
                required
                type="date"
                value={sessionForm.testDate}
                onChange={(event) =>
                  setSessionForm((current) => ({
                    ...current,
                    testDate: event.target.value,
                  }))
                }
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-normal"
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Test location
              <input
                value={sessionForm.location}
                onChange={(event) =>
                  setSessionForm((current) => ({
                    ...current,
                    location: event.target.value,
                  }))
                }
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-normal"
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Coach
              <input
                value={sessionForm.coach}
                onChange={(event) =>
                  setSessionForm((current) => ({
                    ...current,
                    coach: event.target.value,
                  }))
                }
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-normal"
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Test committee
              <input
                value={sessionForm.committee}
                onChange={(event) =>
                  setSessionForm((current) => ({
                    ...current,
                    committee: event.target.value,
                  }))
                }
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-normal"
              />
            </label>
            <label className="flex items-center gap-2 text-sm font-medium text-slate-700 lg:col-span-2">
              <input
                type="checkbox"
                checked={sessionForm.isHistorical}
                onChange={(event) =>
                  setSessionForm((current) => ({
                    ...current,
                    isHistorical: event.target.checked,
                  }))
                }
              />
              Historical test (admin-only records; no club registration or new diploma)
            </label>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                <Plus size={17} />
                Create session
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="mb-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <label className="min-w-[260px] flex-1 text-sm font-semibold text-slate-700">
            {isAdmin ? "Manage session" : "Choose an open test"}
            <select
              value={selectedSessionId}
              onChange={(event) => setSelectedSessionId(event.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal"
              disabled={loading || sessions.length === 0}
            >
              {sessions.length === 0 && (
                <option value="">
                  {loading ? "Loading sessions..." : "No sessions available"}
                </option>
              )}
              {sessions.map((session) => (
                <option key={session._id} value={session._id}>
                  {session.name} — {formatDate(session.testDate)}
                  {isAdmin && session.isHistorical
                    ? " (historical)"
                    : isAdmin && !session.registrationOpen
                      ? " (closed)"
                      : ""}
                </option>
              ))}
            </select>
          </label>
          {isAdmin && selectedSession && !selectedSession.isHistorical && (
            <button
              type="button"
              onClick={toggleRegistration}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold ${
                selectedSession.registrationOpen
                  ? "bg-amber-100 text-amber-900 hover:bg-amber-200"
                  : "bg-emerald-100 text-emerald-900 hover:bg-emerald-200"
              }`}
            >
              {selectedSession.registrationOpen ? (
                <Lock size={16} />
              ) : (
                <LockOpen size={16} />
              )}
              {selectedSession.registrationOpen
                ? "Close club registration"
                : "Open club registration"}
            </button>
          )}
        </div>
      </section>

      {isAdmin && selectedSession && !selectedSession.isHistorical && (
        <section className="mb-8 rounded-2xl border border-sky-200 bg-sky-50 p-5">
          <h2 className="font-semibold text-sky-950">
            Add athlete to this session
          </h2>
          <p className="mt-1 text-sm text-sky-900">
            Search the athlete registry and add an active member directly. Admin
            additions can include athletes excluded by club eligibility rules.
            Larger club rosters are included across additional workbook pages.
          </p>
          <form
            className="mt-4 flex flex-wrap gap-2"
            onSubmit={searchAdminAthletes}
          >
            <input
              value={adminAthleteSearch}
              onChange={(event) => {
                setAdminAthleteSearch(event.target.value);
                setAdminSearchPerformed(false);
                setAdminAthleteResults([]);
              }}
              className="min-w-[220px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              placeholder="Search athlete name or license number"
              aria-label="Search athletes to add to this test"
            />
            <button
              type="submit"
              className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700"
            >
              Search athletes
            </button>
          </form>
          {adminAthleteResults.length > 0 && (
            <div className="mt-3 grid max-h-56 gap-2 overflow-auto sm:grid-cols-2 lg:grid-cols-3">
              {adminAthleteResults.map((athlete) => (
                <button
                  key={athlete._id}
                  type="button"
                  disabled={!athlete.activeClubs?.length}
                  onClick={() => {
                    setSelectedAdminAthlete(athlete);
                    setAdminClubId(athlete.activeClubs?.[0]?._id || "");
                    setAdminAthleteResults([]);
                  }}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left hover:border-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-slate-900">
                      {athleteName(athlete)}
                    </span>
                    <span className="block truncate text-xs text-slate-500">
                      {athlete.licenseNumber || "No license"} ·{" "}
                      {athlete.activeClubs?.length
                        ? "Active membership"
                        : "No active club membership"}
                    </span>
                  </span>
                  {athlete.hasBrevetArgent && <BrevetBadge />}
                </button>
              ))}
            </div>
          )}
          {adminAthleteResults.length === 0 &&
            adminSearchPerformed &&
            adminAthleteSearch.trim() &&
            !selectedAdminAthlete && (
              <p className="mt-3 text-sm text-slate-600">
                No unregistered athletes matched. Search by another name or license number.
              </p>
            )}
          {selectedAdminAthlete && (
            <form
              className="mt-4 flex flex-wrap items-end gap-3 rounded-xl border border-sky-200 bg-white p-3"
              onSubmit={addAdminAthlete}
            >
              <div className="min-w-[220px] flex-1">
                <div className="mb-1 text-sm font-semibold text-slate-900">
                  {athleteName(selectedAdminAthlete)}
                  {selectedAdminAthlete.hasBrevetArgent && (
                    <span className="ml-2 inline-flex align-middle">
                      <BrevetBadge />
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-500">
                  {selectedAdminAthlete.licenseNumber || "No license"}
                </div>
              </div>
              <label className="min-w-[220px] text-sm font-medium text-slate-700">
                Active club
                <select
                  value={adminClubId}
                  onChange={(event) => setAdminClubId(event.target.value)}
                  required
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal"
                >
                  {adminAthleteClubs.map((club) => (
                    <option key={club._id} value={club._id}>
                      {club.name || club.code}
                      {club.nameAr ? ` — ${club.nameAr}` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="submit"
                disabled={saving || !adminClubId}
                className="rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
              >
                Add athlete
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedAdminAthlete(null);
                  setAdminClubId("");
                }}
                className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </button>
            </form>
          )}
        </section>
      )}

      {isAdmin && selectedSession?.isHistorical && (
        <section className="mb-8 rounded-2xl border border-amber-200 bg-amber-50 p-5">
          <h2 className="font-semibold text-amber-950">
            Add a historical test result
          </h2>
          <p className="mt-1 text-sm text-amber-900">
            Historical sessions are not available for club registration. A confirmed
            pass sets the athlete’s Brevet status; leave the score blank if it is
            unknown. No diploma is generated for archived results.
          </p>
          <form
            className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
            onSubmit={addHistoricalResult}
          >
            <div className="sm:col-span-2">
              <label
                htmlFor="historical-athlete-search"
                className="text-sm font-medium text-slate-700"
              >
                Find athlete
              </label>
              <div className="mt-1 flex gap-2">
                <input
                  id="historical-athlete-search"
                  value={historicalAthleteSearch}
                  onChange={(event) =>
                    setHistoricalAthleteSearch(event.target.value)
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      searchHistoricalAthletes(event);
                    }
                  }}
                  className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal"
                  placeholder="Search name or license number"
                />
                <button
                  type="button"
                  onClick={searchHistoricalAthletes}
                  className="rounded-lg bg-slate-800 px-3 py-2 text-sm font-semibold text-white"
                >
                  Search
                </button>
              </div>
              {historicalAthleteResults.length > 0 && (
                <div className="mt-2 max-h-48 divide-y divide-slate-200 overflow-auto rounded-lg border border-slate-200 bg-white">
                  {historicalAthleteResults.map((athlete) => (
                    <button
                      key={athlete._id}
                      type="button"
                      onClick={() => selectHistoricalAthlete(athlete)}
                      className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-slate-50"
                    >
                      <span>
                        <span className="block text-sm font-medium text-slate-900">
                          {athleteName(athlete)}
                        </span>
                        <span className="block text-xs text-slate-500">
                          {athlete.licenseNumber || "No license"}
                        </span>
                      </span>
                      {athlete.hasBrevetArgent && <BrevetBadge />}
                    </button>
                  ))}
                </div>
              )}
              {selectedHistoricalAthlete && (
                <div className="mt-2 rounded-lg border border-emerald-200 bg-white p-3 text-sm">
                  <div className="font-semibold text-slate-900">
                    {athleteName(selectedHistoricalAthlete)}
                  </div>
                  <div className="text-xs text-slate-500">
                    {selectedHistoricalAthlete.licenseNumber || "No license"}
                    {selectedHistoricalAthlete.hasBrevetArgent
                      ? " · already marked as a holder"
                      : ""}
                  </div>
                </div>
              )}
            </div>
            <label className="text-sm font-medium text-slate-700">
              Club at the time (optional)
              <select
                value={historicalClubId}
                onChange={(event) => setHistoricalClubId(event.target.value)}
                disabled={!selectedHistoricalAthlete}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal disabled:bg-slate-100"
              >
                <option value="">Not recorded</option>
                {historicalClubs.map((club) => (
                  <option key={club._id} value={club._id}>
                    {club.name || club.code}
                    {club.nameAr ? ` — ${club.nameAr}` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium text-slate-700">
              Historical outcome
              <select
                value={historicalResult}
                onChange={(event) => {
                  setHistoricalResult(event.target.value);
                  if (event.target.value === "registered") {
                    setHistoricalScore("");
                  }
                }}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal"
              >
                <option value="passed">Passed</option>
                <option value="failed">Failed</option>
                <option value="registered">Took test, result unknown</option>
              </select>
            </label>
            <label className="text-sm font-medium text-slate-700">
              Score / 10 (optional)
              <input
                type="number"
                min="0"
                max="10"
                step="1"
                value={historicalScore}
                onChange={(event) => setHistoricalScore(event.target.value)}
                disabled={historicalResult === "registered"}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal disabled:bg-slate-100"
              />
            </label>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={saving || !selectedHistoricalAthlete}
                className="rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                Add historical result
              </button>
            </div>
          </form>
        </section>
      )}

      {selectedSession && (
        isAdmin ? (
          <section className="space-y-5">
            {detailsLoading ? (
              <p className="py-8 text-center text-slate-500">Loading registrations…</p>
            ) : selectedSession.isHistorical ? (
              registrations.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">
                  No historical results have been recorded for this test yet.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4">
                    <div>
                      <h2 className="font-semibold text-slate-900">
                        Historical records ({registrations.length})
                      </h2>
                      <p className="mt-1 text-xs text-slate-500">
                        These records do not issue new diplomas. A recorded pass keeps
                        the athlete’s Brevet status.
                      </p>
                    </div>
                    {renderResultsExportActions()}
                  </div>
                  <table className="min-w-full text-sm">
                    <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-4 py-3">Athlete</th>
                        <th className="px-4 py-3">License</th>
                        <th className="px-4 py-3">Outcome</th>
                        <th className="px-4 py-3">Score / 10</th>
                        <th className="px-4 py-3">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {registrations.map((registration) => {
                        const edit = historicalEdits[registration._id] || {
                          result: registration.result,
                          score: registration.score ?? "",
                        };
                        return (
                          <tr key={registration._id} className="align-top">
                            <td className="px-4 py-4">
                              <div className="font-medium text-slate-900">
                                {athleteName(registration.athlete)}
                              </div>
                              {registration.athlete?.hasBrevetArgent && (
                                <div className="mt-1">
                                  <BrevetBadge />
                                </div>
                              )}
                              <div className="mt-1 text-xs text-slate-500">
                                {athleteNameAr(registration.athlete)}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-4 py-4 text-slate-600">
                              {registration.athlete?.licenseNumber || "—"}
                            </td>
                            <td className="px-4 py-4">
                              <select
                                value={edit.result}
                                onChange={(event) => {
                                  const result = event.target.value;
                                  setHistoricalEdits((current) => ({
                                    ...current,
                                    [registration._id]: {
                                      ...edit,
                                      result,
                                      ...(result === "registered"
                                        ? { score: "" }
                                        : {}),
                                    },
                                  }));
                                }}
                                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                              >
                                <option value="passed">Passed</option>
                                <option value="failed">Failed</option>
                                <option value="registered">Result unknown</option>
                              </select>
                            </td>
                            <td className="px-4 py-4">
                              <input
                                type="number"
                                min="0"
                                max="10"
                                step="1"
                                value={edit.score}
                                disabled={edit.result === "registered"}
                                onChange={(event) =>
                                  setHistoricalEdits((current) => ({
                                    ...current,
                                    [registration._id]: {
                                      ...edit,
                                      score: event.target.value,
                                    },
                                  }))
                                }
                                className="w-24 rounded-lg border border-slate-300 px-2 py-1.5 disabled:bg-slate-100"
                                placeholder="Unknown"
                                aria-label={`Historical score for ${athleteName(registration.athlete)}`}
                              />
                            </td>
                            <td className="px-4 py-4">
                              <div className="flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => saveHistoricalResult(registration)}
                                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-60"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => removeHistoricalResult(registration)}
                                  className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                                >
                                  Remove
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )
            ) : registrations.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">
                No athletes have registered for this session yet.
              </div>
            ) : (
              <>
                <div className="sticky top-2 z-10 rounded-2xl border border-slate-200 bg-white/95 p-3 shadow-sm backdrop-blur">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="min-w-[220px]">
                      <span className="sr-only">Filter registrations by club</span>
                      <select
                        value={registrationClubId}
                        onChange={(event) => {
                          setRegistrationClubId(event.target.value);
                          setRegistrationPage(1);
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      >
                        <option value="all">
                          All clubs ({registrations.length})
                        </option>
                        {registrationClubOptions.map((club) => (
                          <option key={club.id} value={club.id}>
                            {club.name}
                            {club.nameAr ? ` — ${club.nameAr}` : ""}
                            {` (${club.count})`}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="min-w-[220px] flex-1">
                      <span className="sr-only">Filter registered athletes</span>
                      <input
                        value={registrationSearch}
                        onChange={(event) => {
                          setRegistrationSearch(event.target.value);
                          setRegistrationPage(1);
                        }}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        placeholder="Filter by athlete, license, or club"
                      />
                    </label>
                    <span className="text-sm text-slate-600">
                      {filteredRegistrations.length
                        ? `Showing ${(registrationPage - 1) * registrationPageSize + 1}–${Math.min(
                            registrationPage * registrationPageSize,
                            filteredRegistrations.length,
                          )} of ${filteredRegistrations.length}`
                        : "No matching athletes"}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setRegistrationPage((page) => Math.max(1, page - 1))
                        }
                        disabled={registrationPage <= 1}
                        className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium disabled:opacity-40"
                      >
                        Previous
                      </button>
                      <span className="min-w-16 text-center text-sm text-slate-600">
                        {registrationPage} / {registrationPageCount}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setRegistrationPage((page) =>
                            Math.min(registrationPageCount, page + 1),
                          )
                        }
                        disabled={registrationPage >= registrationPageCount}
                        className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium disabled:opacity-40"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                  <div className="mt-3 flex justify-end">
                    {renderResultsExportActions()}
                  </div>
                </div>
                {visibleRegistrationGroups.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">
                    No registered athletes match this search.
                  </div>
                ) : (
                  visibleRegistrationGroups.map(
                    ({ club, registrations: clubRegistrations }) => {
                      const allClubRegistrations = registrations.filter(
                        (registration) =>
                          (registration.club?._id || "unassigned") ===
                          (club?._id || "unassigned"),
                      );
                      return (
                        <section
                          key={club?._id || "unassigned"}
                          className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 shadow-sm"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3">
                            <div>
                              <h2 className="font-semibold text-slate-900">
                                {club?.name || club?.code || "Club not linked"}
                              </h2>
                              <p className="mt-1 text-xs text-slate-500">
                                {club?.nameAr
                                  ? `${club.nameAr} · ${allClubRegistrations.length} registered`
                                  : `${allClubRegistrations.length} registered`}
                              </p>
                            </div>
                            {club?._id && (
                              <button
                                type="button"
                                onClick={() =>
                                  downloadWorkbook(
                                    club._id,
                                    club.code || club.name || "club",
                                  )
                                }
                                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
                              >
                                <Download size={16} />
                                Umpire Excel
                              </button>
                            )}
                          </div>
                          <div className="grid gap-2 p-2 md:grid-cols-2 xl:grid-cols-4">
                            {clubRegistrations.map((registration) => {
                              const marks =
                                marksByRegistration[registration._id] ||
                                Array(CRITERIA_COUNT).fill(0);
                              const score = marks.reduce(
                                (total, mark) => total + Number(mark),
                                0,
                              );
                              return (
                                <article
                                  key={registration._id}
                                  className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm"
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <h3 className="truncate text-sm font-semibold text-slate-900">
                                        {athleteName(registration.athlete)}
                                      </h3>
                                      <p className="mt-0.5 truncate text-[11px] text-slate-500">
                                        {registration.athlete?.licenseNumber || "No license"}
                                        {" · "}
                                        {formatDate(registration.athlete?.birthDate)}
                                      </p>
                                      {registration.athlete?.firstNameAr ||
                                      registration.athlete?.lastNameAr ? (
                                        <p className="mt-1 text-xs text-slate-500">
                                          {athleteNameAr(registration.athlete)}
                                        </p>
                                      ) : null}
                                      {registration.athlete?.hasBrevetArgent && (
                                        <div className="mt-1">
                                          <BrevetBadge />
                                        </div>
                                      )}
                                    </div>
                                    <div className="shrink-0 text-right">
                                      <div className="text-base font-bold text-slate-900">
                                        {registration.attendanceStatus === "absent"
                                          ? "—"
                                          : `${registration.score ?? score}/10`}
                                      </div>
                                      <div
                                        className={`text-[10px] font-semibold ${
                                          registration.attendanceStatus === "absent"
                                            ? "text-rose-700"
                                            : registration.result === "passed"
                                            ? "text-emerald-700"
                                            : registration.result === "failed"
                                              ? "text-rose-700"
                                              : "text-slate-500"
                                        }`}
                                      >
                                        {registration.attendanceStatus === "absent"
                                          ? "Absent"
                                          : registration.result === "passed"
                                          ? "Passed"
                                          : registration.result === "failed"
                                            ? "Not passed"
                                            : registration.attendanceStatus === "present"
                                              ? "Present · Not evaluated"
                                              : "Not evaluated"}
                                      </div>
                                    </div>
                                  </div>

                                  <div className="mt-2 grid grid-cols-5 gap-1">
                                    {marks.map((mark, index) => (
                                      <label
                                        key={index}
                                        className="flex cursor-pointer items-center justify-center gap-0.5 rounded-md bg-slate-50 px-0.5 py-1 text-[10px] text-slate-700 hover:bg-slate-100"
                                        title={`Criterion ${index + 1}`}
                                      >
                                        <input
                                          type="checkbox"
                                          className="h-3 w-3"
                                          checked={Boolean(mark)}
                                          disabled={
                                            registration.attendanceStatus === "absent"
                                          }
                                          onChange={() =>
                                            toggleMark(registration._id, index)
                                          }
                                          aria-label={`Criterion ${index + 1} for ${athleteName(registration.athlete)}`}
                                        />
                                        {index + 1}
                                      </label>
                                    ))}
                                  </div>

                                  <div className="mt-1 flex justify-end">
                                    <button
                                      type="button"
                                      disabled={
                                        registration.attendanceStatus === "absent"
                                      }
                                      onClick={() =>
                                        toggleAllMarks(registration._id)
                                      }
                                      className="rounded px-2 py-1 text-[10px] font-semibold text-sky-700 hover:bg-sky-50"
                                    >
                                      {marks.every(Boolean)
                                        ? "Clear all"
                                        : "Check all"}
                                    </button>
                                  </div>

                                  <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-100 pt-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <button
                                        type="button"
                                        disabled={
                                          saving ||
                                          registration.attendanceStatus === "absent"
                                        }
                                        onClick={() => saveResult(registration)}
                                        className="rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-700 disabled:opacity-60"
                                      >
                                        Save result
                                      </button>
                                      {registration.result === "registered" && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            removeRegistration(registration._id)
                                          }
                                          className="rounded-lg px-2 py-1.5 text-[11px] font-medium text-rose-700 hover:bg-rose-50"
                                          title="Remove this athlete's registration from this session"
                                        >
                                          Remove registration
                                        </button>
                                      )}
                                      {registration.result === "registered" && (
                                        <button
                                          type="button"
                                          disabled={saving}
                                          onClick={() =>
                                            toggleAttendance(registration)
                                          }
                                          className={`rounded-lg px-2 py-1.5 text-[11px] font-medium ${
                                            registration.attendanceStatus === "absent"
                                              ? "text-emerald-700 hover:bg-emerald-50"
                                              : "text-amber-700 hover:bg-amber-50"
                                          } disabled:opacity-60`}
                                        >
                                          {registration.attendanceStatus === "absent"
                                            ? "Mark present"
                                            : "Mark absent"}
                                        </button>
                                      )}
                                    </div>
                                    {registration.diplomaNumber && (
                                      <div className="flex items-center gap-2">
                                        <span className="font-mono text-xs font-semibold text-slate-600">
                                          {registration.diplomaNumber}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => downloadDiploma(registration)}
                                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800"
                                        >
                                          <Download size={13} />
                                          Diploma
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </article>
                              );
                            })}
                          </div>
                        </section>
                      );
                    },
                  )
                )}
              </>
            )}
          </section>
        ) : (
          <section className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-semibold text-slate-900">
                    Eligible athletes
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Only active club members without classic rowing participation
                    or an existing Brevet are listed.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={registerSelectedAthletes}
                  disabled={saving || selectedAthleteIds.length === 0}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <UserPlus size={16} />
                  Register selected ({selectedAthleteIds.length})
                </button>
              </div>
              {detailsLoading ? (
                <p className="py-8 text-center text-slate-500">Loading athletes…</p>
              ) : eligibleAthletes.length === 0 ? (
                <p className="rounded-xl bg-slate-50 p-5 text-sm text-slate-600">
                  There are no eligible athletes in your club for this session.
                </p>
              ) : (
                <div className="max-h-[520px] space-y-2 overflow-auto">
                  {eligibleAthletes.map((athlete) => (
                    <label
                      key={athlete._id}
                      className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200 p-3 hover:bg-slate-50"
                    >
                      <input
                        type="checkbox"
                        checked={selectedAthleteIds.includes(athlete._id)}
                        onChange={() => toggleSelectedAthlete(athlete._id)}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium text-slate-900">
                          {athleteName(athlete)}
                        </span>
                        <span className="mt-0.5 block text-xs text-slate-500">
                          {athlete.licenseNumber || "No license"} ·{" "}
                          {formatDate(athlete.birthDate)}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="font-semibold text-slate-900">
                Registered athletes ({registrations.length})
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Test scores and diploma details are managed by the federation.
              </p>
              {registrations.length === 0 ? (
                <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
                  No athletes registered yet.
                </p>
              ) : (
                <ul className="mt-4 divide-y divide-slate-100">
                  {registrations.map((registration) => (
                    <li
                      key={registration._id}
                      className="flex items-center justify-between gap-3 py-3"
                    >
                      <div>
                        <div className="font-medium text-slate-800">
                          {athleteName(registration.athlete)}
                        </div>
                        <div className="mt-1 text-xs text-slate-500">
                          {registration.athlete?.licenseNumber || "No license"}
                        </div>
                      </div>
                      {registration.hasBrevetArgent && <BrevetBadge />}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        )
      )}

      {isAdmin && (
        <section className="mt-10 grid gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="font-semibold text-slate-900">
              Existing classic rowing participants
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Review athletes with recorded classic competition participation and
              mark qualifying legacy holders. Beach and indoor participation is
              not included.
            </p>
            {legacyParticipants.length === 0 ? (
              <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
                No unmarked classic participants found.
              </p>
            ) : (
              <div className="mt-4 max-h-80 divide-y divide-slate-100 overflow-auto">
                {legacyParticipants.map((athlete) => (
                  <div
                    key={athlete._id}
                    className="flex items-center justify-between gap-3 py-3"
                  >
                    <div>
                      <div className="font-medium text-slate-800">
                        {athleteName(athlete)}
                      </div>
                      <div className="mt-1 text-xs text-slate-500">
                        {athlete.licenseNumber || "No license"}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => awardLegacyParticipant(athlete)}
                      className="rounded-lg border border-emerald-300 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
                    >
                      Mark as holder
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="font-semibold text-slate-900">
              Update an existing athlete
            </h2>
            <form
              className="mt-3 flex gap-2"
              onSubmit={searchExistingAthletes}
            >
              <input
                value={athleteSearch}
                onChange={(event) => setAthleteSearch(event.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="Search name or license number"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-700"
              >
                <Search size={15} />
                Search
              </button>
            </form>
            {athleteSearchResults.length > 0 && (
              <div className="mt-4 max-h-80 divide-y divide-slate-100 overflow-auto">
                {athleteSearchResults.map((athlete) => (
                  <div
                    key={athlete._id}
                    className="flex items-center justify-between gap-3 py-3"
                  >
                    <div>
                      <div className="font-medium text-slate-800">
                        {athleteName(athlete)}
                      </div>
                      <div className="mt-1 text-xs text-slate-500">
                        {athlete.licenseNumber || "No license"}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => updateExistingStatus(athlete)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                        athlete.hasBrevetArgent
                          ? "bg-rose-50 text-rose-700 hover:bg-rose-100"
                          : "bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                      }`}
                    >
                      {athlete.hasBrevetArgent
                        ? "Remove status"
                        : "Mark as holder"}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {!isAdmin && !selectedSession && !loading && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-600">
          No test session is currently open for club registration.
        </div>
      )}
    </main>
  );
};

export default BrevetArgent;
