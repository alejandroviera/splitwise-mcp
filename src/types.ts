// Minimal shapes for the Splitwise entities we consume. Only the fields the
// server actually reads are typed; the rest pass through opaquely.

export interface SplitwiseUser {
  id: number;
  first_name: string;
  last_name: string | null;
  email?: string;
}

export interface CurrentUser extends SplitwiseUser {
  default_currency: string;
}

export interface GroupMember extends SplitwiseUser {}

export interface Group {
  id: number;
  name: string;
  members: GroupMember[];
}

export interface Friend extends SplitwiseUser {}

export interface ResolvedPerson {
  id: number;
  label: string; // "First Last (id)" for diagnostics
}

export interface ComputedShare {
  user_id: number;
  paid_share: string;
  owed_share: string;
}
