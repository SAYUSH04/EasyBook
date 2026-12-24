import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  updateProfile as updateFirebaseProfile,
  User as FirebaseUser,
} from 'firebase/auth';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db } from '../config/firebase';
import { UserProfile, Organization } from '../types';

/**
 * Role model
 * ----------
 * The user's role lives on the Firestore document `users/{uid}` (field `role`).
 * Self-registration always creates an ATTENDEE with no organization. Promotion to
 * ORGANIZER / VOLUNTEER / ADMIN and organization membership are admin-only and must be
 * enforced by Firestore security rules. Role checks in the UI are for navigation only.
 */

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
  phone?: string;
  college?: string;
  department?: string;
}

export type EditableProfileFields = Pick<UserProfile, 'name' | 'phone' | 'college' | 'department'>;

interface AuthContextType {
  /** Firestore profile of the signed-in user, or null when signed out. */
  currentUser: UserProfile | null;
  firebaseUser: FirebaseUser | null;
  currentOrg: Organization | null;
  /** True until the first auth state (and profile) has been resolved. */
  loading: boolean;
  /** Set when the user is signed in but their profile could not be loaded. */
  profileError: string | null;
  login: (email: string, password: string) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  updateProfile: (fields: Partial<EditableProfileFields>) => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/** Remove keys whose value is undefined; Firestore rejects undefined fields. */
function clean<T extends Record<string, unknown>>(obj: T): T {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;
}

async function loadOrganization(orgId?: string): Promise<Organization | null> {
  if (!orgId) return null;
  try {
    const snap = await getDoc(doc(db, 'organizations', orgId));
    return snap.exists() ? ({ id: snap.id, ...snap.data() } as Organization) : null;
  } catch (e) {
    console.warn('Could not load organization', e);
    return null;
  }
}

/** Builds the profile document written at self-registration. Always an attendee. */
function buildNewProfile(user: FirebaseUser, extra: Partial<RegisterInput> = {}): UserProfile {
  return clean({
    id: user.uid,
    email: user.email || extra.email || '',
    name: extra.name?.trim() || user.displayName || user.email?.split('@')[0] || 'Member',
    role: 'ATTENDEE' as const,
    phone: extra.phone?.trim() || undefined,
    college: extra.college?.trim() || undefined,
    department: extra.department?.trim() || undefined,
    createdAt: new Date().toISOString(),
  });
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [currentOrg, setCurrentOrg] = useState<Organization | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [profileError, setProfileError] = useState<string | null>(null);

  const syncProfile = useCallback(async (user: FirebaseUser | null) => {
    if (!user) {
      setCurrentUser(null);
      setCurrentOrg(null);
      setProfileError(null);
      return;
    }
    try {
      const ref = doc(db, 'users', user.uid);
      const snap = await getDoc(ref);
      let profile: UserProfile;
      if (snap.exists()) {
        profile = { ...(snap.data() as UserProfile), id: user.uid };
      } else {
        // Account exists in Auth but has no profile (e.g. profile write failed during
        // sign-up). Recreate it as an attendee.
        profile = buildNewProfile(user);
        await setDoc(ref, profile);
      }
      setCurrentUser(profile);
      setCurrentOrg(await loadOrganization(profile.organizationId));
      setProfileError(null);
    } catch (e) {
      console.error('Failed to load user profile', e);
      setCurrentUser(null);
      setCurrentOrg(null);
      setProfileError('We could not load your profile. Check your connection and try again.');
    }
  }, []);

  useEffect(() => {
    // Clear the demo data the prototype kept in the browser.
    ['active_profile', 'events_store', 'tickets_store', 'registrations_store'].forEach((key) =>
      localStorage.removeItem(`easybook_${key}`)
    );

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      await syncProfile(user);
      setLoading(false);
    });
    return () => unsubscribe();
  }, [syncProfile]);

  const login = async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email.trim(), password);
    // onAuthStateChanged loads the profile.
  };

  const register = async (input: RegisterInput) => {
    const cred = await createUserWithEmailAndPassword(auth, input.email.trim(), input.password);
    try {
      await updateFirebaseProfile(cred.user, { displayName: input.name.trim() });
    } catch {
      // Display name is cosmetic; the Firestore profile is the source of truth.
    }
    const profile = buildNewProfile(cred.user, input);
    await setDoc(doc(db, 'users', cred.user.uid), profile);
    setCurrentUser(profile);
    setCurrentOrg(null);
    setProfileError(null);
  };

  const logout = async () => {
    await firebaseSignOut(auth);
    setCurrentUser(null);
    setCurrentOrg(null);
  };

  const resetPassword = async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  };

  const updateProfile = async (fields: Partial<EditableProfileFields>) => {
    if (!firebaseUser || !currentUser) throw new Error('You must be signed in.');
    // Only whitelisted fields; role and organizationId are never written from here.
    const allowed: Partial<EditableProfileFields> = clean({
      name: fields.name?.trim(),
      phone: fields.phone?.trim(),
      college: fields.college?.trim(),
      department: fields.department?.trim(),
    });
    await updateDoc(doc(db, 'users', firebaseUser.uid), allowed);
    setCurrentUser({ ...currentUser, ...allowed });
  };

  const refreshProfile = async () => {
    await syncProfile(auth.currentUser);
  };

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        firebaseUser,
        currentOrg,
        loading,
        profileError,
        login,
        register,
        logout,
        resetPassword,
        updateProfile,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

/** Turns Firebase Auth error codes into messages a person can act on. */
export function authErrorMessage(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/invalid-email':
      return 'That email address is not valid.';
    case 'auth/missing-password':
      return 'Enter your password.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Email or password is incorrect.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Contact the platform admin.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password is too weak. Use at least 8 characters.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a few minutes and try again.';
    case 'auth/network-request-failed':
      return 'Network error. Check your connection and try again.';
    case 'auth/operation-not-allowed':
      return 'Email/password sign-in is not enabled for this Firebase project.';
    default:
      return (err as Error)?.message || 'Something went wrong. Please try again.';
  }
}
