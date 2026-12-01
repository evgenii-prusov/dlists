import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ApiError } from '../api/client'
import { useLogin, useSignup } from '../api/hooks'

type Mode = 'signup' | 'login'

export function WelcomeView() {
  const { t } = useTranslation()
  const [mode, setMode] = useState<Mode>('signup')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const signup = useSignup()
  const login = useLogin()

  const pending = signup.isPending || login.isPending
  const mutationError = mode === 'signup' ? signup.error : login.error

  // Known backend failures get localized messages; other ApiErrors surface
  // the backend's own text (e.g. password length), which stays English.
  const errorText = (err: Error) => {
    if (!(err instanceof ApiError)) return t('common.genericError')
    if (err.status === 401) return t('welcome.errors.invalidCredentials')
    if (err.status === 403) return t('welcome.errors.invalidInvite')
    if (err.status === 409) return t('welcome.errors.emailExists')
    return err.message
  }

  const switchMode = (next: Mode) => {
    setMode(next)
    signup.reset()
    login.reset()
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (pending) return
    if (mode === 'signup') signup.mutate({ email, password, invite_code: inviteCode })
    else login.mutate({ email, password })
  }

  return (
    <main className="page flex min-h-dvh flex-col justify-center py-10">
      <div className="mb-8 text-center">
        <p className="font-display text-[28px] font-extrabold tracking-[-0.02em] text-accent">
          dlists
        </p>
        <p className="mt-1 text-muted">{t('welcome.tagline')}</p>
      </div>

      <form className="card p-5" onSubmit={onSubmit}>
        <h1 className="mb-5 font-display text-[20px] font-extrabold tracking-[-0.01em]">
          {mode === 'signup' ? t('welcome.signupTitle') : t('welcome.loginTitle')}
        </h1>

        <label htmlFor="auth-email" className="field-label">
          {t('welcome.email')}
        </label>
        <input
          id="auth-email"
          type="email"
          required
          autoComplete="email"
          className="input mb-4"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />

        <label htmlFor="auth-password" className="field-label">
          {t('welcome.password')}
        </label>
        <input
          id="auth-password"
          type="password"
          required
          autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
          className="input mb-4"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />

        {mode === 'signup' && (
          <>
            <label htmlFor="auth-invite" className="field-label">
              {t('welcome.inviteCode')}
            </label>
            <input
              id="auth-invite"
              type="text"
              required
              autoComplete="off"
              autoCapitalize="none"
              className="input mb-4"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value)}
            />
          </>
        )}

        {mutationError && (
          <div
            role="alert"
            className="mb-4 rounded-[10px] bg-warn-soft px-3 py-2 text-[13px] font-medium text-warn-text"
          >
            {errorText(mutationError)}
          </div>
        )}

        <button type="submit" className="btn btn-primary" disabled={pending}>
          {mode === 'signup'
            ? signup.isPending
              ? t('welcome.creatingAccount')
              : t('welcome.createAccount')
            : login.isPending
              ? t('welcome.loggingIn')
              : t('welcome.logIn')}
        </button>
      </form>

      <p className="mt-5 text-center text-[13px] text-muted">
        {mode === 'signup' ? t('welcome.haveAccount') : t('welcome.needAccount')}{' '}
        <button
          type="button"
          className="link inline-flex min-h-11 items-center px-1"
          onClick={() => switchMode(mode === 'signup' ? 'login' : 'signup')}
        >
          {mode === 'signup' ? t('welcome.logIn') : t('welcome.signUp')}
        </button>
      </p>
    </main>
  )
}
