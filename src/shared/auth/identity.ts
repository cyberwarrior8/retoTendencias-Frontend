import { InMemoryWebStorage, type User, UserManager, WebStorageStateStore } from "oidc-client-ts";

export function renewalEnabled(dev: boolean, configured?: string) {
  return configured === undefined ? dev : configured === "true";
}
export const renewAccess = renewalEnabled(import.meta.env.DEV, import.meta.env.VITE_PACC_CONTINUIDAD);

// Mantener solo lo necesario para recuperar esta pestaña hasta el vencimiento.
class TabSession extends WebStorageStateStore {
  private transient?: Pick<User, "access_token" | "refresh_token" | "id_token">;

  override async get(key: string) {
    const stored = await super.get(key);
    if (!stored || !this.transient) return stored;
    const data = JSON.parse(stored);
    return this.transient.access_token === data.access_token
      ? JSON.stringify({ ...data, ...this.transient })
      : stored;
  }

  override async remove(key: string) {
    this.transient = undefined;
    try {
      return await super.remove(key);
    } catch (error) {
      // Algunos navegadores rechazan removeItem pero aún permiten sobrescribir la sesión.
      await super.set(key, "");
      throw error;
    }
  }

  override set(key: string, value: string) {
    const { access_token, expires_at, token_type, profile, id_token, refresh_token } = JSON.parse(value);
    this.transient = renewAccess ? { access_token, id_token, refresh_token } : undefined;
    return super.set(key, JSON.stringify({
      access_token, expires_at, token_type, profile: { sub: profile.sub, sid: profile.sid },
    }));
  }
}

function settings(authority: string, clientId: string) {
  return {
    authority,
    client_id: clientId,
    redirect_uri: location.origin + "/callback",
    response_type: "code",
    response_mode: "query",
    scope: "openid",
    disablePKCE: false,
    automaticSilentRenew: false,
    loadUserInfo: false,
    requestTimeoutInSeconds: 15,
    silent_redirect_uri: location.origin + "/callback/renovar",
    silentRequestTimeoutInSeconds: 12,
    validateSubOnSilentRenew: true,
  } as const;
}

export function identity(authority: string, clientId: string) {
  return new UserManager({
    ...settings(authority, clientId),
    stateStore: new WebStorageStateStore({ store: sessionStorage, prefix: "pacc.oidc.state." }),
    userStore: new TabSession({ store: sessionStorage }),
  });
}

// La operación aislada no puede restaurar las credenciales de una pestaña cerrada.
// Tras una recarga solo se puede intentar prompt=none con la sesión del proveedor.
export async function candidate(manager: UserManager, current: User) {
  const isolated = new UserManager({
    ...settings(manager.settings.authority, manager.settings.client_id),
    userStore: new WebStorageStateStore({ store: new InMemoryWebStorage() }),
    stateStore: new WebStorageStateStore({ store: new InMemoryWebStorage() }),
  });
  await isolated.storeUser(current);
  try {
    return await isolated.signinSilent();
  } finally {
    await isolated.removeUser();
  }
}
