import React, { createContext, useContext, useEffect, useState } from 'react';
import { api, setCsrf } from './api';
const Context = createContext(null);
export const useAuth = () => useContext(Context);
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null),
    [settings, setSettings] = useState({}),
    [loading, setLoading] = useState(true),
    [offline, setOffline] = useState(false);
  async function loadSettings() {
    const { data } = await api.get('/settings');
    setSettings(data);
    return data;
  }
  async function accept(data) {
    setCsrf(data.csrfToken);
    await loadSettings();
    setUser(data.user);
    setOffline(false);
  }
  async function restore() {
    setLoading(true);
    try {
      const res = await api.get('/auth/me');
      await accept(res.data);
    } catch (err) {
      setUser(null);
      setCsrf('');
      setOffline(err.response?.status !== 401);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    restore();
    const clear = () => {
      setCsrf('');
      setUser(null);
    };
    window.addEventListener('dairy-session-ended', clear);
    return () => window.removeEventListener('dairy-session-ended', clear);
  }, []);
  async function login(body) {
    const { data } = await api.post('/auth/login', body);
    await accept(data);
  }
  async function logout() {
    await api.post('/auth/logout');
    setCsrf('');
    setUser(null);
    setSettings({});
  }
  return (
    <Context.Provider
      value={{
        user,
        settings,
        loading,
        offline,
        restore,
        login,
        logout,
        loadSettings,
      }}
    >
      {children}
    </Context.Provider>
  );
}
