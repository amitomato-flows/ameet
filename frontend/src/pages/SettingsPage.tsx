import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAppStore } from '../store/app';
import { api } from '../api/client';
import { Sun, Moon, Monitor, Globe, Key, Webhook, Plug } from 'lucide-react';

interface Integration {
  id: string;
  name: string;
  enabled: boolean;
}

interface WebhookReg {
  id: string;
  name: string | null;
  url: string;
  events: string[];
  active: boolean;
}

interface ApiKeyItem {
  id: string;
  name: string | null;
  prefix: string;
  createdAt: string;
}

const settingsTabs = ['profile', 'integrations', 'webhooks', 'apiKeys', 'appearance'] as const;

export default function SettingsPage() {
  const { t, i18n } = useTranslation();
  const { language, setLanguage, theme, setTheme } = useAppStore();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<typeof settingsTabs[number]>('profile');

  // Webhooks
  const [newWebhookUrl, setNewWebhookUrl] = useState('');
  const [newWebhookName, setNewWebhookName] = useState('');

  const { data: integrationsData } = useQuery({
    queryKey: ['integrations'],
    queryFn: () => api.get<Integration[]>('/integrations'),
    enabled: activeTab === 'integrations',
  });

  const { data: webhooksData } = useQuery({
    queryKey: ['webhooks'],
    queryFn: () => api.get<WebhookReg[]>('/webhooks'),
    enabled: activeTab === 'webhooks',
  });

  const createWebhookMutation = useMutation({
    mutationFn: (body: { name: string; url: string }) => api.post('/webhooks', body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['webhooks'] });
      setNewWebhookUrl('');
      setNewWebhookName('');
    },
  });

  const createApiKeyMutation = useMutation({
    mutationFn: (name: string) => api.post<{ key: string }>('/auth/api-keys', { name }),
  });

  const tabIcons: Record<string, React.ReactNode> = {
    profile: <Globe className="w-4 h-4" />,
    integrations: <Plug className="w-4 h-4" />,
    webhooks: <Webhook className="w-4 h-4" />,
    apiKeys: <Key className="w-4 h-4" />,
    appearance: <Sun className="w-4 h-4" />,
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">{t('settings.title')}</h1>

      <div className="flex gap-6">
        {/* Tabs sidebar */}
        <div className="w-48 space-y-1">
          {settingsTabs.map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`flex items-center gap-2 w-full px-3 py-2 rounded-lg text-sm ${
                activeTab === tab
                  ? 'bg-primary/10 text-primary font-medium'
                  : 'text-muted-foreground hover:bg-accent'
              }`}
            >
              {tabIcons[tab]}
              {t(`settings.${tab}`)}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 bg-card rounded-xl border border-border p-6">
          {activeTab === 'profile' && (
            <div className="space-y-4 max-w-md">
              <h2 className="text-lg font-semibold">{t('settings.profile')}</h2>
              <div>
                <label className="block text-sm font-medium mb-1">{t('auth.name')}</label>
                <input
                  type="text"
                  dir="auto"
                  className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">{t('auth.email')}</label>
                <input
                  type="email"
                  dir="ltr"
                  className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">אזור זמן</label>
                <input
                  type="text"
                  value="Asia/Jerusalem"
                  readOnly
                  className="w-full px-3 py-2 rounded-lg border border-input bg-muted text-sm"
                />
              </div>
              <button className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm">
                {t('common.save')}
              </button>
            </div>
          )}

          {activeTab === 'integrations' && (
            <div className="space-y-4">
              <h2 className="text-lg font-semibold">{t('settings.integrations')}</h2>
              {['google_calendar', 'google_sheets', 'n8n', 'greeninvoice', 'whatsapp', 'origami_crm'].map(
                (name) => {
                  const integration = (integrationsData?.data || []).find((i) => i.name === name);
                  const labels: Record<string, string> = {
                    google_calendar: 'Google Calendar',
                    google_sheets: 'Google Sheets',
                    n8n: 'N8N',
                    greeninvoice: 'GreenInvoice',
                    whatsapp: 'WhatsApp (via N8N)',
                    origami_crm: 'Origami CRM',
                  };
                  return (
                    <div key={name} className="flex items-center justify-between p-4 rounded-lg border border-border">
                      <div>
                        <p className="font-medium text-sm">{labels[name]}</p>
                        <p className="text-xs text-muted-foreground">
                          {integration?.enabled ? '🟢 מחובר' : '⚪ לא מוגדר'}
                        </p>
                      </div>
                      <button className="px-3 py-1.5 rounded-lg border border-border text-sm hover:bg-accent">
                        הגדר
                      </button>
                    </div>
                  );
                }
              )}
            </div>
          )}

          {activeTab === 'webhooks' && (
            <div className="space-y-4">
              <h2 className="text-lg font-semibold">{t('settings.webhooks')}</h2>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={newWebhookName}
                  onChange={(e) => setNewWebhookName(e.target.value)}
                  placeholder="שם"
                  dir="auto"
                  className="w-40 px-3 py-2 rounded-lg border border-input bg-background text-sm"
                />
                <input
                  type="url"
                  value={newWebhookUrl}
                  onChange={(e) => setNewWebhookUrl(e.target.value)}
                  placeholder="https://..."
                  dir="ltr"
                  className="flex-1 px-3 py-2 rounded-lg border border-input bg-background text-sm"
                />
                <button
                  onClick={() => createWebhookMutation.mutate({ name: newWebhookName, url: newWebhookUrl })}
                  disabled={!newWebhookUrl}
                  className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm disabled:opacity-50"
                >
                  הוסף
                </button>
              </div>

              {(webhooksData?.data || []).map((wh) => (
                <div key={wh.id} className="flex items-center justify-between p-3 rounded-lg border border-border">
                  <div>
                    <p className="text-sm font-medium">{wh.name || wh.url}</p>
                    <p className="text-xs text-muted-foreground" dir="ltr">{wh.url}</p>
                  </div>
                  <span className={`text-xs px-2 py-0.5 rounded ${wh.active ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-600'}`}>
                    {wh.active ? 'פעיל' : 'מושבת'}
                  </span>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'apiKeys' && (
            <div className="space-y-4">
              <h2 className="text-lg font-semibold">{t('settings.apiKeys')}</h2>
              <button
                onClick={() => createApiKeyMutation.mutate('API Key')}
                className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm"
              >
                צור מפתח חדש
              </button>
              {createApiKeyMutation.data?.data && (
                <div className="p-4 rounded-lg bg-green-50 border border-green-200">
                  <p className="text-sm font-medium text-green-800 mb-1">מפתח חדש נוצר:</p>
                  <code className="text-xs bg-white px-2 py-1 rounded" dir="ltr">
                    {(createApiKeyMutation.data.data as { key: string }).key}
                  </code>
                  <p className="text-xs text-green-600 mt-1">שמור את המפתח — לא ניתן להציגו שוב</p>
                </div>
              )}
            </div>
          )}

          {activeTab === 'appearance' && (
            <div className="space-y-6 max-w-md">
              <h2 className="text-lg font-semibold">{t('settings.appearance')}</h2>

              <div>
                <label className="block text-sm font-medium mb-2">{t('settings.language')}</label>
                <div className="flex gap-2">
                  {(['he', 'en'] as const).map((lang) => (
                    <button
                      key={lang}
                      onClick={() => {
                        setLanguage(lang);
                        i18n.changeLanguage(lang);
                      }}
                      className={`px-4 py-2 rounded-lg text-sm ${
                        language === lang
                          ? 'bg-primary text-primary-foreground'
                          : 'border border-border hover:bg-accent'
                      }`}
                    >
                      {lang === 'he' ? 'עברית' : 'English'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium mb-2">{t('settings.theme')}</label>
                <div className="flex gap-2">
                  {([
                    { value: 'light' as const, icon: Sun, label: t('settings.light') },
                    { value: 'dark' as const, icon: Moon, label: t('settings.dark') },
                    { value: 'system' as const, icon: Monitor, label: t('settings.system') },
                  ]).map(({ value, icon: Icon, label }) => (
                    <button
                      key={value}
                      onClick={() => setTheme(value)}
                      className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm ${
                        theme === value
                          ? 'bg-primary text-primary-foreground'
                          : 'border border-border hover:bg-accent'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
