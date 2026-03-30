import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, Link } from 'react-router-dom';
import { api } from '../api/client';
import { formatDate, formatDuration } from '../lib/utils';
import { Mic, Clock, ListTodo, Calendar, Plus } from 'lucide-react';

interface Meeting {
  id: string;
  title: string;
  status: string;
  durationSeconds: number | null;
  createdAt: string;
}

interface ActionItem {
  id: string;
  task: string;
  owner: string | null;
  deadline: string | null;
  meetingId: string;
}

export default function DashboardPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const { data: meetingsData } = useQuery({
    queryKey: ['meetings', 'recent'],
    queryFn: () => api.get<Meeting[]>('/meetings?limit=5'),
  });

  const { data: itemsData } = useQuery({
    queryKey: ['action-items', 'pending'],
    queryFn: () => api.get<ActionItem[]>('/action-items?status=pending&limit=5'),
  });

  const meetings = meetingsData?.data || [];
  const items = itemsData?.data || [];
  const totalMeetings = (meetingsData?.meta as Record<string, number>)?.total || 0;

  const totalHours = meetings.reduce((sum, m) => sum + (m.durationSeconds || 0), 0) / 3600;
  const pendingCount = items.length;
  const thisWeek = meetings.filter(
    (m) => new Date(m.createdAt) > new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
  ).length;

  const statusColors: Record<string, string> = {
    pending: 'bg-yellow-100 text-yellow-800',
    processing: 'bg-blue-100 text-blue-800',
    completed: 'bg-green-100 text-green-800',
    failed: 'bg-red-100 text-red-800',
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">{t('dashboard.title')}</h1>

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: t('dashboard.totalMeetings'), value: totalMeetings, icon: Mic, color: 'text-blue-600' },
          { label: t('dashboard.hoursRecorded'), value: totalHours.toFixed(1), icon: Clock, color: 'text-green-600' },
          { label: t('dashboard.pendingItems'), value: pendingCount, icon: ListTodo, color: 'text-orange-600' },
          { label: t('dashboard.thisWeek'), value: thisWeek, icon: Calendar, color: 'text-purple-600' },
        ].map(({ label, value, icon: Icon, color }) => (
          <div key={label} className="bg-card rounded-xl border border-border p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm text-muted-foreground">{label}</span>
              <Icon className={`w-5 h-5 ${color}`} />
            </div>
            <p className="text-2xl font-bold">{value}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent meetings */}
        <div className="bg-card rounded-xl border border-border">
          <div className="p-4 border-b border-border flex items-center justify-between">
            <h2 className="font-semibold">{t('dashboard.recentMeetings')}</h2>
            <Link to="/meetings" className="text-sm text-primary hover:underline">
              {t('common.export')}
            </Link>
          </div>
          <div className="divide-y divide-border">
            {meetings.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">{t('meetings.noMeetings')}</p>
            ) : (
              meetings.map((meeting) => (
                <Link
                  key={meeting.id}
                  to={`/meetings/${meeting.id}`}
                  className="flex items-center justify-between p-4 hover:bg-accent/50 transition-colors"
                >
                  <div>
                    <p className="font-medium text-sm">{meeting.title}</p>
                    <p className="text-xs text-muted-foreground">{formatDate(meeting.createdAt)}</p>
                  </div>
                  <span className={`text-xs px-2 py-1 rounded-full ${statusColors[meeting.status] || ''}`}>
                    {t(`meetings.status.${meeting.status}`)}
                  </span>
                </Link>
              ))
            )}
          </div>
        </div>

        {/* Pending action items */}
        <div className="bg-card rounded-xl border border-border">
          <div className="p-4 border-b border-border flex items-center justify-between">
            <h2 className="font-semibold">{t('dashboard.pendingActions')}</h2>
            <Link to="/action-items" className="text-sm text-primary hover:underline">
              {t('common.export')}
            </Link>
          </div>
          <div className="divide-y divide-border">
            {items.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">{t('actionItems.noItems')}</p>
            ) : (
              items.map((item) => (
                <div key={item.id} className="p-4">
                  <p className="font-medium text-sm">{item.task}</p>
                  <div className="flex items-center gap-3 mt-1">
                    {item.owner && (
                      <span className="text-xs text-muted-foreground">{item.owner}</span>
                    )}
                    {item.deadline && (
                      <span className={`text-xs ${new Date(item.deadline) < new Date() ? 'text-destructive font-medium' : 'text-muted-foreground'}`}>
                        {formatDate(item.deadline)}
                      </span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* FAB - Quick Record */}
      <button
        onClick={() => navigate('/record')}
        className="fixed bottom-6 start-6 w-14 h-14 rounded-full bg-primary text-primary-foreground shadow-lg hover:bg-primary/90 flex items-center justify-center"
      >
        <Plus className="w-6 h-6" />
      </button>
    </div>
  );
}
