import { createContext, useContext, useState, useCallback } from 'react';
import client from '../api/client';
import { can } from '../permissions';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const stored = localStorage.getItem('transitops_user');
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });

  const signIn = useCallback(data => {
    localStorage.setItem('transitops_token', data.token);
    localStorage.setItem('transitops_user', JSON.stringify(data.user));
    setUser(data.user);
    return data.user;
  }, []);

  const login = useCallback(async (email, password) => {
    const { data } = await client.post('/auth/login', { email, password });
    return signIn(data);
  }, [signIn]);

  // Live demo (step 6.7): one click signs in as that role's demo user; user.demo is true.
  const demoLogin = useCallback(async role => {
    const { data } = await client.post('/demo/login', { role });
    return signIn(data);
  }, [signIn]);

  const logout = useCallback(() => {
    localStorage.removeItem('transitops_token');
    localStorage.removeItem('transitops_user');
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, login, demoLogin, signIn, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/** Returns a checker for the signed-in user: const canDo = useCan(); canDo('POST /api/vehicles') */
export function useCan() {
  const { user } = useAuth();
  return key => Boolean(user) && can(user.role, key);
}
