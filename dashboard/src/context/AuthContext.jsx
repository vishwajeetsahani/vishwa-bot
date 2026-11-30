import React, { createContext, useContext, useState, useEffect } from 'react';
import api from '../api/client';

const AuthContext = createContext();

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const savedUser = localStorage.getItem('vishwa_dashboard_user');
      return savedUser ? JSON.parse(savedUser) : null;
    } catch {
      return null;
    }
  });

  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('vishwa_dashboard_token');
    if (token) {
      api.get('/auth/me')
        .then(res => {
          if (res.data.success) {
            setUser(res.data.user);
            localStorage.setItem('vishwa_dashboard_user', JSON.stringify(res.data.user));
          }
        })
        .catch(() => {
          setUser(null);
          localStorage.removeItem('vishwa_dashboard_token');
          localStorage.removeItem('vishwa_dashboard_user');
        })
        .finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, []);

  const login = async (username, password) => {
    const res = await api.post('/auth/login', { username, password });
    if (res.data.success) {
      localStorage.setItem('vishwa_dashboard_token', res.data.token);
      localStorage.setItem('vishwa_dashboard_user', JSON.stringify(res.data.user));
      setUser(res.data.user);
      return res.data;
    } else {
      throw new Error(res.data.error || 'Login failed');
    }
  };

  const logout = () => {
    localStorage.removeItem('vishwa_dashboard_token');
    localStorage.removeItem('vishwa_dashboard_user');
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
