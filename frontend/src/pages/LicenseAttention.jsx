import { useEffect, useMemo, useState } from "react";
import { AlertCircle, ArrowLeft, ExternalLink, RefreshCw, Search } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { Button } from "../components/ui/button";
import { useAuth } from "../contexts/AuthContext";

const API_BASE_URL = "";

const ISSUE_LABELS = {
  pending_documents: "Pending documents",
  expired_medical: "Expired medical",
  suspended: "Suspended",
};

const formatIssue = (issue) =>
  ISSUE_LABELS[issue] ||
  issue
    ?.toString()
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase()) ||
  "Needs attention";

const resolveName = (athlete) =>
  [athlete.firstName, athlete.lastName].filter(Boolean).join(" ") ||
  [athlete.firstNameAr, athlete.lastNameAr].filter(Boolean).join(" ") ||
  "Unnamed athlete";

const LicenseAttention = () => {
  const { token } = useAuth();
  const navigate = useNavigate();
  const [athletes, setAthletes] = useState([]);
  const [season, setSeason] = useState(new Date().getFullYear());
  const [search, setSearch] = useState("");
  const [issueFilter, setIssueFilter] = useState("all");
  const [isLoading, setIsLoading] = useState(true);

  const loadAthletes = async () => {
    try {
      setIsLoading(true);
      const response = await fetch(
        `${API_BASE_URL}/api/athletes/license-attention`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload.message || "Failed to load license issues");
      }
      setSeason(payload.season || new Date().getFullYear());
      setAthletes(Array.isArray(payload.athletes) ? payload.athletes : []);
    } catch (error) {
      console.error(error);
      toast.error(error.message || "Failed to load license issues");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (token) {
      loadAthletes();
    }
  }, [token]);

  const issueCounts = useMemo(
    () =>
      athletes.reduce(
        (counts, athlete) => {
          const issue = athlete.issueStatus || athlete.documentsStatus;
          if (issue === "pending_documents") counts.pending_documents += 1;
          if (issue === "expired_medical") counts.expired_medical += 1;
          if (issue === "suspended") counts.suspended += 1;
          return counts;
        },
        { pending_documents: 0, expired_medical: 0, suspended: 0 },
      ),
    [athletes],
  );

  const filteredAthletes = useMemo(() => {
    const query = search.trim().toLowerCase();
    return athletes.filter((athlete) => {
      const searchable = [
        resolveName(athlete),
        athlete.firstNameAr,
        athlete.lastNameAr,
        athlete.licenseNumber,
        athlete.cin,
        athlete.passportNumber,
        athlete.club?.name,
        athlete.club?.nameAr,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      const matchesSearch = !query || searchable.includes(query);
      const matchesIssue =
        issueFilter === "all" || athlete.issueStatus === issueFilter;
      return matchesSearch && matchesIssue;
    });
  }, [athletes, issueFilter, search]);

  return (
    <main className="mx-auto w-full max-w-[1400px] space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <button
            type="button"
            onClick={() => navigate("/dashboard")}
            className="mb-3 inline-flex items-center gap-2 text-sm text-slate-500 hover:text-slate-900"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to dashboard
          </button>
          <p className="text-xs font-semibold uppercase tracking-wide text-rose-500">
            License management
          </p>
          <h1 className="mt-1 text-3xl font-semibold text-slate-900">
            License attention
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            Season {season} athletes requiring documentation or license action.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Button type="button" variant="outline" onClick={loadAthletes} disabled={isLoading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </header>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5">
          <p className="text-sm font-medium text-rose-700">Total attention</p>
          <p className="mt-2 text-3xl font-bold text-rose-900">{athletes.length}</p>
          <p className="mt-1 text-xs text-rose-600">Season {season}</p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
          <p className="text-sm font-medium text-amber-700">Pending documents</p>
          <p className="mt-2 text-3xl font-bold text-amber-900">{issueCounts.pending_documents}</p>
        </div>
        <div className="rounded-2xl border border-orange-200 bg-orange-50 p-5">
          <p className="text-sm font-medium text-orange-700">Expired medical</p>
          <p className="mt-2 text-3xl font-bold text-orange-900">{issueCounts.expired_medical}</p>
        </div>
        <div className="rounded-2xl border border-purple-200 bg-purple-50 p-5">
          <p className="text-sm font-medium text-purple-700">Suspended</p>
          <p className="mt-2 text-3xl font-bold text-purple-900">{issueCounts.suspended}</p>
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-5 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search name, license, CIN, passport, or club"
              className="h-10 w-full rounded-lg border border-slate-300 pl-9 pr-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          </div>
          <select
            value={issueFilter}
            onChange={(event) => setIssueFilter(event.target.value)}
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700 outline-none focus:border-blue-500"
          >
            <option value="all">All issue types</option>
            <option value="pending_documents">Pending documents</option>
            <option value="expired_medical">Expired medical</option>
            <option value="suspended">Suspended</option>
          </select>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center gap-2 p-12 text-sm text-slate-500">
            <RefreshCw className="h-4 w-4 animate-spin" />
            Loading license issues...
          </div>
        ) : filteredAthletes.length === 0 ? (
          <div className="p-12 text-center">
            <AlertCircle className="mx-auto h-8 w-8 text-emerald-500" />
            <p className="mt-3 font-medium text-slate-900">No license issues found</p>
            <p className="mt-1 text-sm text-slate-500">Try changing the search or issue filter.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3">Athlete</th>
                  <th className="px-5 py-3">Arabic name</th>
                  <th className="px-5 py-3">License</th>
                  <th className="px-5 py-3">Club</th>
                  <th className="px-5 py-3">Issue</th>
                  <th className="px-5 py-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAthletes.map((athlete) => (
                  <tr key={athlete._id} className="hover:bg-slate-50">
                    <td className="px-5 py-4 font-medium text-slate-900">{resolveName(athlete)}</td>
                    <td className="px-5 py-4 text-slate-600" dir="rtl">
                      {[athlete.firstNameAr, athlete.lastNameAr].filter(Boolean).join(" ") || "-"}
                    </td>
                    <td className="px-5 py-4 text-slate-600">{athlete.licenseNumber || "-"}</td>
                    <td className="px-5 py-4 text-slate-600">
                      {athlete.club?.nameAr || athlete.club?.name || "-"}
                    </td>
                    <td className="px-5 py-4">
                      <span className="inline-flex rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700">
                        {formatIssue(athlete.issueStatus)}
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <Button type="button" variant="outline" onClick={() => navigate("/athletes/new")}>
                        Open athlete workspace
                        <ExternalLink className="ml-2 h-3.5 w-3.5" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
};

export default LicenseAttention;
