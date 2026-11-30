import {
  createCommandCentreAccessPolicy,
  isVerifiedPrincipal,
  listAccessibleProjectIds,
  type VerifiedCommandCentrePrincipal,
} from './access-policy.js';
import type { CommandCentreActor } from './api.js';

/**
 * Bridge from the established IZAKHONO/FORTRESS identity verifier to the API.
 * The verifier owns cryptographic/session validation and revocation checks.
 * This adapter never trusts identity or role claims supplied by the browser.
 */
export interface CommandCentreIdentityAdapterOptions {
  verifyRequest(request: Request): Promise<VerifiedCommandCentrePrincipal | null>;
  enumerateGlobalProjects?: (principal: VerifiedCommandCentrePrincipal) => Promise<string[]>;
}

export function createCommandCentreIdentityAdapter(options: CommandCentreIdentityAdapterOptions) {
  const verified = new WeakMap<CommandCentreActor, VerifiedCommandCentrePrincipal>();
  return {
    async authenticate(request: Request): Promise<CommandCentreActor | null> {
      const principal = await options.verifyRequest(request);
      if (!principal || !isVerifiedPrincipal(principal)) return null;
      const actor: CommandCentreActor = { id: principal.subject };
      verified.set(actor, principal);
      return actor;
    },
    async authorize(actor: CommandCentreActor, action: string, projectId?: string): Promise<boolean> {
      const principal = verified.get(actor);
      if (!principal) return false;
      return createCommandCentreAccessPolicy(principal).authorize(action, projectId);
    },
    async accessibleProjectIds(actor: CommandCentreActor): Promise<string[]> {
      const principal = verified.get(actor);
      if (!principal) return [];
      return listAccessibleProjectIds(
        principal,
        options.enumerateGlobalProjects
          ? () => options.enumerateGlobalProjects!(principal)
          : undefined,
      );
    },
  };
}
