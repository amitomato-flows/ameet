import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '../store/auth';
import { api } from '../api/client';

export default function LoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const login = useAuthStore((s) => s.login);
  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const endpoint = isRegister ? '/auth/register' : '/auth/login';
      const body = isRegister ? { email, password, name } : { email, password };
      const res = await api.post<{
        access_token: string;
        refresh_token: string;
        user?: { id: string; email: string; name?: string };
      }>(endpoint, body);

      if (res.error) {
        setError(res.error);
        return;
      }

      if (res.data) {
        login(res.data.access_token, res.data.refresh_token, res.data.user);
        navigate('/');
      }
    } catch {
      setError(t('auth.loginError'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <div className="w-16 h-16 rounded-2xl bg-primary flex items-center justify-center text-primary-foreground font-bold text-2xl mx-auto mb-4">
            AI
          </div>
          <h1 className="text-2xl font-bold">{t('app.name')}</h1>
        </div>

        <form onSubmit={handleSubmit} className="bg-card rounded-xl border border-border p-6 space-y-4">
          <h2 className="text-lg font-semibold text-center">
            {isRegister ? t('auth.register') : t('auth.login')}
          </h2>

          {isRegister && (
            <div>
              <label className="block text-sm font-medium mb-1">{t('auth.name')}</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                dir="auto"
                className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm"
              />
            </div>
          )}

          <div>
            <label className="block text-sm font-medium mb-1">{t('auth.email')}</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              dir="ltr"
              required
              className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm"
            />
          </div>

          <div>
            <label className="block text-sm font-medium mb-1">{t('auth.password')}</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              dir="ltr"
              required
              minLength={6}
              className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm"
            />
          </div>

          {error && (
            <p className="text-sm text-destructive text-center">{error}</p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-lg bg-primary text-primary-foreground font-medium text-sm hover:bg-primary/90 disabled:opacity-50"
          >
            {loading ? t('common.loading') : isRegister ? t('auth.register') : t('auth.login')}
          </button>

          <button
            type="button"
            onClick={() => setIsRegister(!isRegister)}
            className="w-full text-sm text-muted-foreground hover:text-foreground"
          >
            {isRegister ? t('auth.login') : t('auth.register')}
          </button>
        </form>
      </div>
    </div>
  );
}
