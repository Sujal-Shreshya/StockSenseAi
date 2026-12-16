import { createContext, useContext } from 'react';
export const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);
export function AuthProvider({ user, children }) {
    return <AuthContext.Provider value={user}>{children}</AuthContext.Provider>;
}
