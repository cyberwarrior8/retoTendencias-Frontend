import { UserManager, WebStorageStateStore } from "oidc-client-ts";

// Mantener solo lo necesario para recuperar esta pestaña hasta el vencimiento.
class TabSession extends WebStorageStateStore {
  override async remove(key: string) {
    try {
      return await super.remove(key);
    } catch (error) {
      // Algunos navegadores rechazan removeItem pero aún permiten sobrescribir la sesión.
      await super.set(key, "");
      throw error;
    }
  }

  override set(key: string, value: string) {
    const { access_token, expires_at, token_type, profile } = JSON.parse(value);
    return super.set(key, JSON.stringify({
      access_token, expires_at, token_type, profile: { sub: profile.sub },
    }));
  }
}

export function identity(authority: string, clientId: string) {
  return new UserManager({
    authority,
    client_id: clientId,
    redirect_uri: location.origin + "/callback",
    post_logout_redirect_uri: location.origin + "/",
    response_type: "code",
    response_mode: "query",
    scope: "openid",
    disablePKCE: false,
    automaticSilentRenew: false,
    loadUserInfo: false,
    requestTimeoutInSeconds: 15,
    stateStore: new WebStorageStateStore({ store: sessionStorage, prefix: "pacc.oidc.state." }),
    userStore: new TabSession({ store: sessionStorage }),
  });
}
