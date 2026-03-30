import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
} from 'recharts';

interface Meeting {
  id: string;
  title: string;
  durationSeconds: number | null;
  participants: string[];
  createdAt: string;
  status: string;
}

interface ActionItem {
  id: string;
  status: string;
}

export default function AnalyticsPage() {
  const { t } = useTranslation();

  const { data: meetingsData } = useQuery({
    queryKey: ['meetings', 'all'],
    queryFn: () => api.get<Meeting[]>('/meetings?limit=100'),
  });

  const { data: itemsData } = useQuery({
    queryKey: ['action-items', 'all'],
    queryFn: () => api.get<ActionItem[]>('/action-items?limit=500'),
  });

  const meetings = meetingsData?.data || [];
  const items = itemsData?.data || [];

  // Meetings per week
  const weeklyData: Record<string, number> = {};
  meetings.forEach((m) => {
    const date = new Date(m.createdAt);
    const weekStart = new Date(date);
    weekStart.setDate(date.getDate() - date.getDay());
    const key = weekStart.toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit' });
    weeklyData[key] = (weeklyData[key] || 0) + 1;
  });
  const weeklyChartData = Object.entries(weeklyData)
    .slice(-8)
    .map(([week, count]) => ({ week, count }));

  // Average duration trend
  const durationData = meetings
    .filter((m) => m.durationSeconds)
    .map((m) => ({
      date: new Date(m.createdAt).toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit' }),
      duration: Math.round((m.durationSeconds || 0) / 60),
    }))
    .slice(-20);

  // Completion rate
  const doneCount = items.filter((i) => i.status === 'done').length;
  const pendingCount = items.filter((i) => i.status === 'pending').length;
  const inProgressCount = items.filter((i) => i.status === 'in_progress').length;
  const cancelledCount = items.filter((i) => i.status === 'cancelled').length;

  const pieData = [
    { name: t('actionItems.done'), value: doneCount, color: '#10b981' },
    { name: t('actionItems.pending'), value: pendingCount, color: '#f59e0b' },
    { name: t('actionItems.inProgress'), value: inProgressCount, color: '#3b82f6' },
    { name: t('actionItems.cancelled'), value: cancelledCount, color: '#6b7280' },
  ].filter((d) => d.value > 0);

  // Top participants
  const participantCount: Record<string, number> = {};
  meetings.forEach((m) => {
    ((m.participants as string[]) || []).forEach((p) => {
      participantCount[p] = (participantCount[p] || 0) + 1;
    });
  });
  const topParticipants = Object.entries(participantCount)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">{t('analytics.title')}</h1>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Meetings per week */}
        <div className="bg-card rounded-xl border border-border p-4">
          <h3 className="font-semibold mb-4">{t('analytics.meetingsPerWeek')}</h3>
          <ResponsiveContainer width="100%" height={250}>
            <BarChart data={weeklyChartData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="week" fontSize={12} />
              <YAxis fontSize={12} />
              <Tooltip />
              <Bar dataKey="count" fill="hsl(221.2, 83.2%, 53.3%)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Duration trend */}
        <div className="bg-card rounded-xl border border-border p-4">
          <h3 className="font-semibold mb-4">{t('analytics.avgDuration')} (דקות)</h3>
          <ResponsiveContainer width="100%" height={250}>
            <LineChart data={durationData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="date" fontSize={12} />
              <YAxis fontSize={12} />
              <Tooltip />
              <Line type="monotone" dataKey="duration" stroke="hsl(221.2, 83.2%, 53.3%)" strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        </div>

        {/* Completion rate */}
        <div className="bg-card rounded-xl border border-border p-4">
          <h3 className="font-semibold mb-4">{t('analytics.completionRate')}</h3>
          <ResponsiveContainer width="100%" height={250}>
            <PieChart>
              <Pie
                data={pieData}
                cx="50%"
                cy="50%"
                innerRadius={60}
                outerRadius={100}
                paddingAngle={2}
                dataKey="value"
                label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
              >
                {pieData.map((entry, idx) => (
                  <Cell key={idx} fill={entry.color} />
                ))}
              </Pie>
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
        </div>

        {/* Top participants */}
        <div className="bg-card rounded-xl border border-border p-4">
          <h3 className="font-semibold mb-4">{t('analytics.topParticipants')}</h3>
          {topParticipants.length === 0 ? (
            <p className="text-sm text-muted-foreground">אין נתונים</p>
          ) : (
            <div className="space-y-2">
              {topParticipants.map(([name, count]) => (
                <div key={name} className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-medium">
                    {name.charAt(0)}
                  </div>
                  <span className="flex-1 text-sm">{name}</span>
                  <span className="text-sm font-medium">{count}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
