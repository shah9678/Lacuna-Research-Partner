import { createContext, useContext, useEffect, useState, useCallback } from "react";
import { api, setToken } from "../api/client";

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const me = await api.me();
      setUser(me);
    } catch (_) {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    (async () => {
      if (localStorage.getItem("lacuna_token")) await refresh();
      setLoading(false);
    })();
  }, [refresh]);

  const login = async (email, password) => {
    const { access_token } = await api.login(email, password);
    setToken(access_token);
    await refresh();
  };

  const signup = async (email, password, name) => {
    const { access_token } = await api.signup(email, password, name);
    setToken(access_token);
    await refresh();
  };

  // DEMO MODE: name-only entry. Silently creates (or reuses) a throwaway account
  // per browser so people can try the product without real credentials.
  const demoLogin = async (name) => {
    const KEY = "lacuna_demo_creds";
    let creds = null;
    try { creds = JSON.parse(localStorage.getItem(KEY)); } catch (_) {}
    if (creds && creds.name === name) {
      try {
        await login(creds.email, creds.password);
        return;
      } catch (_) { /* account gone (db reset) — make a fresh one below */ }
    }
    const id = Math.random().toString(36).slice(2, 10);
    creds = { name, email: `guest-${id}@demo.lacuna.ai`, password: `demo-${id}-${Date.now()}` };
    await signup(creds.email, creds.password, name);
    localStorage.setItem(KEY, JSON.stringify(creds));
  };

  const logout = () => {
    setToken(null);
    setUser(null);
  };

  // let any action that returns a fresh credit balance update the badge live
  const setCredits = (credits) =>
    setUser((u) => (u ? { ...u, credits } : u));

  return (
    <AuthCtx.Provider value={{ user, loading, login, signup, demoLogin, logout, refresh, setCredits }}>
      {children}
    </AuthCtx.Provider>
  );
}

export const useAuth = () => useContext(AuthCtx);
