import type { SplitwiseClient } from "./client.js";
import type { CurrentUser, Friend, Group } from "./types.js";

/**
 * Per-process memo of slow-changing reference data used for name resolution.
 * Cleared on demand so a freshly added friend/group can be picked up.
 */
export class ReferenceCache {
  private currentUser?: Promise<CurrentUser>;
  private groups?: Promise<Group[]>;
  private friends?: Promise<Friend[]>;

  constructor(private readonly client: SplitwiseClient) {}

  getCurrentUser(): Promise<CurrentUser> {
    if (!this.currentUser) {
      this.currentUser = this.client
        .get<{ user: CurrentUser }>("/get_current_user")
        .then((r) => r.user);
    }
    return this.currentUser;
  }

  getGroups(): Promise<Group[]> {
    if (!this.groups) {
      this.groups = this.client
        .get<{ groups: Group[] }>("/get_groups")
        .then((r) => r.groups ?? []);
    }
    return this.groups;
  }

  getFriends(): Promise<Friend[]> {
    if (!this.friends) {
      this.friends = this.client
        .get<{ friends: Friend[] }>("/get_friends")
        .then((r) => r.friends ?? []);
    }
    return this.friends;
  }

  clear(): void {
    this.currentUser = undefined;
    this.groups = undefined;
    this.friends = undefined;
  }
}
