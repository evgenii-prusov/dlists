export interface User {
  id: number
  email: string
  household_id: number
}

export interface SignupPayload {
  email: string
  password: string
  invite_code: string
}

export interface LoginPayload {
  email: string
  password: string
}
