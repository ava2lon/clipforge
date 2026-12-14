import { expect, test } from "@playwright/test";
import {
  can,
  canGrantRole,
  canManageMember,
  inviteEmailMatches,
  isWorkspaceRole,
  normalizeEmail,
  roleRank,
} from "../src/lib/workspaces/roles";
import { resolveSelectedWorkspace, type WorkspaceSummary } from "../src/lib/workspaces/client";

test("role ranks order viewer < reviewer < editor < admin < owner; unknown roles have no access", () => {
  expect(roleRank("owner")).toBe(5);
  expect(roleRank("admin")).toBeGreaterThan(roleRank("editor"));
  expect(roleRank("editor")).toBeGreaterThan(roleRank("reviewer"));
  expect(roleRank("reviewer")).toBeGreaterThan(roleRank("viewer"));
  expect(roleRank("superuser")).toBe(0);
  expect(roleRank(undefined)).toBe(0);
  expect(isWorkspaceRole("reviewer")).toBe(true);
  expect(isWorkspaceRole("superuser")).toBe(false);
});

test("permission matrix matches the backend contract", () => {
  expect(can("viewer", "projects.read")).toBe(true);
  expect(can("viewer", "projects.create")).toBe(false);
  expect(can("reviewer", "comments.create")).toBe(true);
  expect(can("reviewer", "reviews.request")).toBe(false);
  expect(can("editor", "reviews.request")).toBe(true);
  expect(can("editor", "members.manage")).toBe(false);
  expect(can("admin", "members.manage")).toBe(true);
  expect(can("admin", "workspace.archive")).toBe(false);
  expect(can("owner", "workspace.archive")).toBe(true);
  expect(can("owner", "usage.read")).toBe(true);
  expect(can("editor", "usage.read")).toBe(false);
  expect(can(null, "projects.read")).toBe(false);
});

test("ownership cannot be granted by invitation or taken by non-owners", () => {
  expect(canGrantRole("owner", "admin")).toBe(true);
  expect(canGrantRole("owner", "owner")).toBe(false);
  expect(canGrantRole("admin", "editor")).toBe(true);
  expect(canGrantRole("admin", "owner")).toBe(false);
  expect(canGrantRole("editor", "viewer")).toBe(false);
  expect(canManageMember("admin", "owner")).toBe(false);
  expect(canManageMember("owner", "owner")).toBe(true);
  expect(canManageMember("admin", "editor")).toBe(true);
  expect(canManageMember("editor", "viewer")).toBe(false);
});

test("invitation acceptance requires an exact normalized email match", () => {
  expect(normalizeEmail("  User@Example.COM ")).toBe("user@example.com");
  expect(normalizeEmail("not-an-email")).toBeNull();
  expect(normalizeEmail("")).toBeNull();
  expect(inviteEmailMatches("User@Example.com", "user@example.com")).toBe(true);
  expect(inviteEmailMatches("user@example.com", "other@example.com")).toBe(false);
  expect(inviteEmailMatches("bad", "user@example.com")).toBe(false);
});

const summary = (id: string, kind: WorkspaceSummary["kind"], name: string): WorkspaceSummary => ({
  workspace_id: id,
  name,
  kind,
  role: "editor",
  is_external: false,
  client_id: null,
  owner_id: "owner-1",
  archived_at: null,
});

test("selected workspace resolves stored choice, then personal, then first", () => {
  const team = summary("ws-team", "team", "Team");
  const personal = summary("ws-personal", "personal", "Personal");
  const agency = summary("ws-agency", "agency", "Agency");
  expect(resolveSelectedWorkspace([team, personal, agency], "ws-agency")?.name).toBe("Agency");
  expect(resolveSelectedWorkspace([team, personal], "ws-missing")?.name).toBe("Personal");
  expect(resolveSelectedWorkspace([team, agency], null)?.name).toBe("Team");
  expect(resolveSelectedWorkspace([], "ws-team")).toBeNull();
});
