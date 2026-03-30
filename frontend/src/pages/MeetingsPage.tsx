import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { formatDate, formatDuration } from '../lib/utils';
import { Plus, ChevronLeft, ChevronRight } from 'lucide-react';

interface Meeting {
  id: string;
  title: string;
  status: string;
  language: string;
  durationSeconds: number | null;
  participants: string[];
  createdAt: string;
}

export default function MeetingsPage() {
  const { t } = useTranslation();
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['meetings', page, statusFilter],
    queryFn: () =>
      api.get<Meeting[]>(
        `/meetings?page=${page}&limit=20${statusFilter ? `&status=${statusFilter}` : ''}`
      ),
  });

  const meetings = data?.data || [];
  const meta = data?.meta as { total: number; totalPages: number } | undefined;

  const statusColors: Record<string, string> = {
    pending: 'bg-yellow-100 text-yellow-800',
    processing: 'bg-blue-100 text-blue-800',
    completed: 'bg-green-100 text-green-800',
    failed: 'bg-red-100 text-red-800',
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t('meetings.title')}</h1>
        <Link
          to="/record"
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90"
        >
          <Plus className="w-4 h-4" />
          {t('meetings.new')}
        </Link>
      </div>

      {/* Filters */}
      <div className="flex gap-2">
        {['', 'pending', 'processing', 'completed', 'failed'].map((status) => (
          <button
            key={status}
            onClick={() => { setStatusFilter(status); setPage(1); }}
            className={`px-3 py-1.5 rounded-lg text-sm ${
              statusFilter === status
                ? 'bg-primary text-primary-foreground'
                : 'bg-card border border-border hover:bg-accent'
            }`}
          >
            {status ? t(`meetings.status.${status}`) : 'הכל'}
          </button>
        ))}
      </div>

      {/* Table */}
      <div className="bg-card rounded-xl border border-border overflow-hidden">
        <table className="w-full">
          <thead>
            <tr className="border-b border-border text-sm text-muted-foreground">
              <th className="text-start p-3 font-medium">{t('meetings.fields.title')}</th>
              <th className="text-start p-3 font-medium">{t('meetings.fields.date')}</th>
              <th className="text-start p-3 font-medium">{t('meetings.fields.duration')}</th>
              <th className="text-start p-3 font-medium">{t('meetings.fields.language')}</th>
              <th className="text-start p-3 font-medium">סטטוס</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {isLoading ? (
              <tr>
                <td colSpan={5} className="p-8 text-center text-muted-foreground">
                  {t('common.loading')}
                </td>
              </tr>
            ) : meetings.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-8 text-center text-muted-foreground">
                  {t('meetings.noMeetings')}
                </td>
              </tr>
            ) : (
              meetings.map((meeting) => (
                <tr key={meeting.id} className="hover:bg-accent/50">
                  <td className="p-3">
                    <Link to={`/meetings/${meeting.id}`} className="font-medium text-sm hover:text-primary">
                      {meeting.title}
                    </Link>
                  </td>
                  <td className="p-3 text-sm text-muted-foreground">{formatDate(meeting.createdAt)}</td>
                  <td className="p-3 text-sm text-muted-foreground">
                    {meeting.durationSeconds ? formatDuration(meeting.durationSeconds) : '—'}
                  </td>
                  <td className="p-3 text-sm">{meeting.language === 'he' ? 'עברית' : 'English'}</td>
                  <td className="p-3">
                    <span className={`text-xs px-2 py-1 rounded-full ${statusColors[meeting.status] || ''}`}>
                      {t(`meetings.status.${meeting.status}`)}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {meta && meta.totalPages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <button
            onClick={() => setPage(Math.max(1, page - 1))}
            disabled={page === 1}
            className="p-2 rounded-lg hover:bg-accent disabled:opacity-50"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <span className="text-sm">
            {page} / {meta.totalPages}
          </span>
          <button
            onClick={() => setPage(Math.min(meta.totalPages, page + 1))}
            disabled={page === meta.totalPages}
            className="p-2 rounded-lg hover:bg-accent disabled:opacity-50"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
