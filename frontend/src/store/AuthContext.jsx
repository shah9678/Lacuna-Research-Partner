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

  const logout = () => {
    setToken(null);
    setUser(null);
  };

  // let any action that returns a fresh credit balance update the badge live
  const setCredits = (credits) =>
    setUser((u) => (u ? { ...u, credits } : u));

  return (
    <AuthCtx.Provider value={{ user, loading, login, signup, logout, refresh, setCredits }}>
      {children}
    </AuthCtx.Provider>
  );
}

export const useAuth = () => useContext(AuthCtx);
