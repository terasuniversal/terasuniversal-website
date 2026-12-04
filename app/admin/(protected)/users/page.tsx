import Link from "next/link";
import { createSupabaseServerClient } from "../../../../lib/supabase/server";
import { requireModuleAccess } from "../../../../lib/auth/session";
import { Badge, Card, EmptyState, PageHead, Pagination, StatCard } from "../../../../components/admin/ui";
import type { Profile, UserRole } from "../../../../lib/supabase/database.types";
import { buildIlikeOrFilter } from "../../../../lib/search";

export const metadata = { title: "Users & Roles — TERAS UNIVERSAL Admin" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 20;
const SEARCH_COLUMNS = ["full_name", "email"] as const;
const roles: UserRole[] = ["super_admin", "admin", "editor", "trainer", "client", "participant"];

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; q?: string; role?: string; status?: string }>;
}) {
  await requireModuleAccess("users");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? 1));
  const supabase = await createSupabaseServerClient();

  let query = supabase
    .from("profiles")
    .select("id, email, full_name, job_title, department, role, is_active, access_control_enabled, last_login_at, created_at", { count: "exact" })
    .order("full_name", { ascending: true, nullsFirst: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  const search = buildIlikeOrFilter(SEARCH_COLUMNS, sp.q);
  if (search.kind === "ok") query = query.or(search.filter);
  if (roles.includes(sp.role as UserRole)) query = query.eq("role", sp.role as UserRole);
  if (sp.status === "active") query = query.eq("is_active", true);
  if (sp.status === "inactive") query = query.eq("is_active", false);

  // An invalid search skips the list query (never runs it unfiltered); the account totals do not depend on it.
  const [listResult, { count: activeCount }, { count: adminCount }] = await Promise.all([
    search.kind === "invalid" ? null : query,
    supabase.from("profiles").select("id", { count: "exact", head: true }).eq("is_active", true),
    supabase.from("profiles").select("id", { count: "exact", head: true }).in("role", ["super_admin", "admin"]),
  ]);
  let listError: string | null = search.kind === "invalid" ? search.message : null;
  if (listResult?.error) {
    console.error("Users list query failed", { code: listResult.error.code });
    listError = "Staff accounts could not be loaded. Please try again.";
  }
  const data = listResult && !listResult.error ? listResult.data : null;
  const count = listResult && !listResult.error ? listResult.count : 0;
  const users = (data ?? []) as Pick<Profile, "id" | "email" | "full_name" | "job_title" | "department" | "role" | "is_active" | "access_control_enabled" | "last_login_at" | "created_at">[];
  const { data: accessRows } = users.length
    ? await supabase.from("staff_module_access").select("user_id, module_key").in("user_id", users.map((user) => user.id))
    : { data: [] as { user_id: string; module_key: string }[] };
  const accessCount = new Map<string, number>();
  for (const row of (accessRows ?? []) as { user_id: string }[]) accessCount.set(row.user_id, (accessCount.get(row.user_id) ?? 0) + 1);
  const pageCount = Math.ceil((count ?? 0) / PAGE_SIZE);
  const qsBase: Record<string, string> = {};
  for (const key of ["q", "role", "status"] as const) if (sp[key]) qsBase[key] = sp[key]!;
  const filtersApplied = Boolean(sp.q || sp.role || sp.status);

  return <>
    <PageHead title="Staff Users" subtitle="Staff directory, department and explicit module access." action={<div style={{ display: "flex", gap: 8 }}><Link href="/admin/audit" className="ta-btn ta-btn-outline">View audit log</Link><Link href="/admin/users/new" className="ta-btn ta-btn-primary">+ Add Staff</Link></div>} />
    <div className="ta-grid cols-3" style={{ marginBottom: 18 }}>
      <StatCard icon="👥" label="Matching staff" value={count ?? 0} />
      <StatCard icon="✓" label="Active accounts" value={activeCount ?? 0} />
      <StatCard icon="🔐" label="Admin-level accounts" value={adminCount ?? 0} />
    </div>
    <form className="ta-toolbar" role="search" style={{ alignItems: "flex-end" }}>
      <div className="ta-search" style={{ maxWidth: 280 }}>
        <span className="ta-search-ico" aria-hidden="true">⌕</span>
        <input name="q" defaultValue={sp.q ?? ""} placeholder="Search name or email…" aria-label="Search users" />
      </div>
      <select name="role" defaultValue={sp.role ?? ""} style={selectStyle} aria-label="Role">
        <option value="">All roles</option>
        {roles.map((role) => <option key={role} value={role}>{role.replace("_", " ")}</option>)}
      </select>
      <select name="status" defaultValue={sp.status ?? ""} style={selectStyle} aria-label="Account status">
        <option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option>
      </select>
      <button type="submit" className="ta-btn ta-btn-outline ta-btn-sm">Apply filters</button>
      {filtersApplied && <Link className="ta-btn ta-btn-outline ta-btn-sm" href="/admin/users">Reset filters</Link>}
    </form>
    {listError && <div className="ta-alert ta-alert-error" role="alert">{listError}</div>}
    <Card title="Staff accounts">
      {users.length ? <div className="ta-table-wrap"><table className="ta-table"><thead><tr><th>Staff member</th><th>Department</th><th>Role</th><th>Access</th><th>Status</th><th>Actions</th></tr></thead><tbody>
        {users.map((user) => <tr key={user.id}><td><strong>{user.full_name || "Unnamed user"}</strong><div style={{ color: "var(--ta-muted)", fontSize: 12 }}>{user.email}{user.job_title ? ` · ${user.job_title}` : ""}</div></td><td>{user.department ? user.department.replace("_", " ") : <span style={{ color: "var(--ta-muted)" }}>—</span>}</td><td><Badge status={user.role} /></td><td>{user.role === "super_admin" ? "Unrestricted" : `${accessCount.get(user.id) ?? 0} modules`}</td><td><Badge status={user.is_active ? "active" : "inactive"} /></td><td><Link className="ta-btn ta-btn-outline ta-btn-sm" href={`/admin/users/${user.id}`}>View/Edit</Link></td></tr>)}
      </tbody></table></div> : <EmptyState icon="👥" message={filtersApplied ? "No staff accounts match these filters." : "No staff accounts are available."} />}
    </Card>
    <p className="ta-page-note">Super Admin only. Passwords are never displayed or stored in the CMS; Supabase Auth handles invitation and reset flows.</p>
    <Pagination page={page} pageCount={pageCount} basePath="/admin/users" query={qsBase} />
  </>;
}

const selectStyle = { padding: "9px 10px", borderRadius: 9, border: "1px solid var(--ta-line)", maxWidth: 170 } as const;
