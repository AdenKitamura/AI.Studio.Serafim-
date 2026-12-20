import { useState, useEffect, useCallback } from 'react';
import { auth } from '../services/firebaseClient';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { logger } from '../services/logger';
import { dbService } from '../services/dbService';

export const useAuth = () => {
  const [session, setSession] = useState<{ user: any } | null>(() => {
    if (typeof localStorage !== 'undefined') {
      const mode = localStorage.getItem('serafim_auth_mode');
      if (mode === 'guest') {
        return {
          user: {
            id: 'local_guest',
            email: 'guest@serafim.local',
            user_metadata: {
              full_name: 'Гость'
            },
            isGuest: true
          }
        };
      }
    }
    return null;
  });
  const [authLoading, setAuthLoading] = useState(true);

  const logout = useCallback(async () => {
    localStorage.removeItem('serafim_auth_mode');
    localStorage.removeItem('google_access_token');
    try {
      const { disconnectGoogleAccount } = await import('../services/googleService');
      disconnectGoogleAccount();
    } catch {}
    setSession(null);
    try {
      await signOut(auth);
    } catch (e) {
      console.warn('SignOut error:', e);
    }
  }, []);

  const continueAsGuest = useCallback(() => {
    localStorage.setItem('serafim_auth_mode', 'guest');
    setSession({
      user: {
        id: 'local_guest',
        email: 'guest@serafim.local',
        user_metadata: {
          full_name: 'Гость'
        },
        isGuest: true
      }
    });
    setAuthLoading(false);
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        localStorage.removeItem('serafim_auth_mode');
        setSession({
          user: {
            id: user.uid,
            email: user.email,
            user_metadata: {
              full_name: user.displayName || user.email?.split('@')[0] || 'User'
            },
            isGuest: false
          }
        });
        logger.log('Auth', `Firebase authenticated user: ${user.email || user.uid}`, 'success');
      } else {
        const mode = localStorage.getItem('serafim_auth_mode');
        if (mode !== 'guest') {
          setSession(null);
        }
      }
      setAuthLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const userId = session?.user?.id;
  const userEmail = session?.user?.email;
  const userName = session?.user?.user_metadata?.full_name || userEmail?.split('@')[0] || 'User';
  const isGuest = Boolean(session?.user?.isGuest);
  const authMode: 'firebase' | 'none' = session ? 'firebase' : 'none';

  return {
    session,
    authLoading,
    userId,
    userEmail,
    userName,
    isGuest,
    authMode,
    continueAsGuest,
    logout
  };
};


