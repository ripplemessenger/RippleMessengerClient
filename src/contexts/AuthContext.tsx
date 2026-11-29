import { createContext } from 'react'

export interface AuthContextValue {
  IsAuth: boolean
  loading: boolean
  logout: () => void
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

export default AuthContext
