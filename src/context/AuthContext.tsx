import React, { createContext, useContext, useEffect, useState } from 'react';
import { auth, db } from '../lib/firebase';
import { onAuthStateChanged, signOut as firebaseSignOut, signInWithEmailAndPassword, User, setPersistence, browserLocalPersistence, browserSessionPersistence } from 'firebase/auth';
import { doc, getDoc, onSnapshot, query, collection, where, getDocs, limit } from 'firebase/firestore';

interface UserProfile {
  id: string;
  email: string | null;
  fullName: string | null;
  phone?: string | null;
  role: 'user' | 'vip' | 'admin';
  isVip: boolean;
  photoURL?: string | null;
  vipExpiry?: any;
  vipPackage?: string;
  vipStartDate?: any;
  notificationSettings?: {
    email: boolean;
    browser: boolean;
    onlyVip: boolean;
  };
  favoriteTracks?: string[];
}

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  adminProfile: UserProfile | null;
  loading: boolean;
  signOut: () => Promise<void>;
  signIn: (email: string, pass: string, rememberMe?: boolean) => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  profile: null,
  adminProfile: null,
  loading: true,
  signOut: async () => {},
  signIn: async () => {},
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [adminProfile, setAdminProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Fetch admin profile for global use (e.g. author photos)
    const fetchAdminProfile = async () => {
      try {
        const q = query(collection(db, 'users'), where('role', '==', 'admin'), limit(1));
        const querySnapshot = await getDocs(q);
        if (!querySnapshot.empty) {
          const adminDoc = querySnapshot.docs[0];
          setAdminProfile({ id: adminDoc.id, ...adminDoc.data() } as UserProfile);
        }
      } catch (err) {
        console.error('Error fetching admin profile:', err);
      }
    };
    fetchAdminProfile();

    let unsubscribeProfile: (() => void) | null = null;

    const unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      
      // Cleanup previous profile listener if it exists
      if (unsubscribeProfile) {
        unsubscribeProfile();
        unsubscribeProfile = null;
      }

      if (firebaseUser) {
        // We know the user is logged in, stop the 'loading' state immediately so UI unblocks
        setLoading(false);
        
        // Listen for profile changes
        unsubscribeProfile = onSnapshot(doc(db, 'users', firebaseUser.uid), (docSnap) => {
          if (docSnap.exists()) {
            setProfile({ id: docSnap.id, ...docSnap.data() } as UserProfile);
          } else {
            console.warn('No firestore profile found for user', firebaseUser.uid);
            // Default profile creation if missing
            setProfile({
               id: firebaseUser.uid,
               email: firebaseUser.email,
               fullName: firebaseUser.email,
               role: 'user',
               isVip: false
            });
          }
        }, (error) => {
          console.error('Profile snapshot error:', error);
          // Fallback profile if rules completely block access
          setProfile({
             id: firebaseUser.uid,
             email: firebaseUser.email,
             fullName: firebaseUser.email,
             role: 'user',
             isVip: false
          });
        });
      } else {
        setProfile(null);
        setLoading(false);
      }
    });

    // Cleanup auth listener and any active profile listeners
    return () => {
      if (unsubscribeProfile) unsubscribeProfile();
      unsubscribeAuth();
    };
  }, []);

  const signOut = async () => {
    await firebaseSignOut(auth);
  };

  const signIn = async (emailOrPhone: string, pass: string, rememberMe: boolean = false) => {
    // Set persistence BEFORE signing in
    try {
      await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);
    } catch (err) {
      console.error("setPersistence error:", err);
    }

    let loginEmail = emailOrPhone.trim();
    // Telefon numarası girilmişse (içinde @ yoksa ve rakam içeriyorsa)
    if (!loginEmail.includes('@') && /\d/.test(loginEmail)) {
      const phoneFormatted = loginEmail.replace(/^0+/, '').replace(/\D/g, '');
      if (phoneFormatted) {
        try {
          const phoneDoc = await getDoc(doc(db, 'phoneAuth', phoneFormatted));
          if (phoneDoc.exists()) {
            loginEmail = phoneDoc.data().email;
          }
        } catch (err) {
          console.error("Phone mapping fetch error", err);
        }
      }
    }

    await signInWithEmailAndPassword(auth, loginEmail, pass);
  };

  return (
    <AuthContext.Provider value={{ user, profile, adminProfile, loading, signOut, signIn }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
