import React, { createContext, useState, useContext, useEffect } from 'react';
import axios from 'axios';

const AuthContext = createContext(null);

export const useAuth = () => useContext(AuthContext);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  // True once a session has run out under an open page, so the login page can say why
  const [sessionExpired, setSessionExpired] = useState(false);

  // A token lasts 24 hours. When one runs out under a page that is still
  // open, every request is refused; rather than leave the page showing
  // empty data, sign the user out so they are sent to log in again.
  useEffect(() => {
    const interceptor = axios.interceptors.response.use(
      response => response,
      error => {
        const status = error.response?.status;
        const reason = error.response?.data?.error;
        const tokenRefused = (status === 401 || status === 403) &&
          (reason === 'Invalid or expired token' || reason === 'Access token required');
        // Only when the refused request carried the token still in use: a late
        // reply to a request sent before logging in again must not undo that login
        const sent = error.config?.headers?.Authorization;
        const current = axios.defaults.headers.common['Authorization'];
        if (tokenRefused && current && sent === current) {
          localStorage.removeItem('token');
          delete axios.defaults.headers.common['Authorization'];
          setUser(null);
          setMustChangePassword(false);
          setSessionExpired(true);
        }
        return Promise.reject(error);
      }
    );
    return () => axios.interceptors.response.eject(interceptor);
  }, []);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (token) {
      axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
      axios.get('/api/auth/me')
        .then(response => {
          setUser(response.data);
          setMustChangePassword(response.data.mustChangePassword || false);
        })
        .catch(() => {
          localStorage.removeItem('token');
          delete axios.defaults.headers.common['Authorization'];
        })
        .finally(() => {
          setLoading(false);
        });
    } else {
      setLoading(false);
    }
  }, []);

  const login = async (email, password) => {
    const response = await axios.post('/api/auth/login', { email, password });
    const { token, user } = response.data;
    localStorage.setItem('token', token);
    axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
    setUser(user);
    setMustChangePassword(user.mustChangePassword || false);
    setSessionExpired(false);
    return user;
  };

  const logout = () => {
    localStorage.removeItem('token');
    delete axios.defaults.headers.common['Authorization'];
    setUser(null);
    setMustChangePassword(false);
  };

  const clearMustChangePassword = () => {
    setMustChangePassword(false);
  };

  // After the user edits their own account
  const updateUser = (changes) => {
    setUser(current => (current ? { ...current, ...changes } : current));
  };

  return (
    <AuthContext.Provider value={{ user, login, logout, loading, mustChangePassword, clearMustChangePassword, updateUser, sessionExpired }}>
      {children}
    </AuthContext.Provider>
  );
};
