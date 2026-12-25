import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import type { ScopeItem } from "@/modules/scope/scope";

export type Mode = "background" | "interactive";

/** One line of User Master. */
export type ListedPerson = {
  id: string;
  user_number: string;
  name: string;
  /** Empty for someone who is only monitored and never signs in. */
  username: string | null;
  employee_id: string | null;
  title: string | null;
  role: string;
  is_super_admin: boolean;
  location: string;
  area: string;
  teams: string[];
  mode: Mode;
  /** The mode is set for this person, not by their role. */
  own_mode: boolean;
  is_monitored: boolean;
  has_work_login: boolean;
  task_check_on: boolean;
  status: "invited" | "active" | "deactivated";
};

/** Everything the form shows about one person. */
export type PersonDetails = {
  id: string;
  user_number: string;
  name: string;
  first_name: string;
  last_name: string;
  preferred_name: string | null;
  employee_id: string | null;
  title: string | null;
  mobile: string | null;
  email: string | null;
  username: string | null;
  status: ListedPerson["status"];
  role_id: string;
  role: string;
  role_mode: Mode;
  is_super_admin: boolean;
  manager_id: string | null;
  manager: string | null;
  area_id: string;
  area: string;
  team_ids: string[];
  /** Their own productivity profile, and those there are. The latter only for who may see them. */
  profile_id: string | null;
  /** More profiles that name them, on the page of the profiles. */
  more_profiles: string[] | null;
  profiles: { id: string; name: string }[] | null;
  mode: Mode | null;
  is_monitored: boolean;
  has_work_login: boolean;
  task_check_on: boolean;
  private_time_allowed: boolean;
  is_me: boolean;
  /** They have chosen a password. */
  signs_in: boolean;
  invited_until: string | null;
  two_factor_rule: "off" | "optional" | "mandatory";
  two_factor: "app" | "email" | null;
  two_factor_on: boolean | null;
  two_factor_locked: boolean | null;
  scope: ScopeItem[];
};

export type GivenRole = { id: string; name: string; mode: Mode; is_employee: boolean; may_give: boolean };

export const getUsers = async () => run<ListedPerson[]>(await asPerson(), "users_list");
export const getGivenRoles = async () => run<GivenRole[]>(await asPerson(), "roles_to_give");
