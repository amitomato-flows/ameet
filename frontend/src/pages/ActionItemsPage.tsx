import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { formatDate } from '../lib/utils';
import { Plus, Download } from 'lucide-react';

interface ActionItem {
  id: string;
  task: string;
  owner: string | null;
  status: string;
  deadline: string | null;
  meetingId: string;
  confidence: number | null;
}

const columns = ['pending', 'in_progress', 'done', 'cancelled'] as const;

export default function ActionItemsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [showAdd, setShowAdd] = useState(false);
  const [newTask, setNewTask] = useState('');
  const [newOwner, setNewOwner] = useState('');

  const { data } = useQuery({
    queryKey: ['action-items'],
    queryFn: () => api.get<ActionItem[]>('/action-items?limit=100'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      api.patch(`/action-items/${id}`, { status }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['action-items'] }),
  });

  const createMutation = useMutation({
    mutationFn: (body: { task: string; owner?: string }) =>
      api.post('/action-items', body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['action-items'] });
      setShowAdd(false);
      setNewTask('');
      setNewOwner('');
    },
  });

  const items = data?.data || [];

  const columnLabels: Record<string, string> = {
    pending: t('actionItems.pending'),
    in_progress: t('actionItems.inProgress'),
    done: t('actionItems.done'),
    cancelled: t('actionItems.cancelled'),
  };

  const columnColors: Record<string, string> = {
    pending: 'border-t-yellow-400',
    in_progress: 'border-t-blue-400',
    done: 'border-t-green-400',
    cancelled: 'border-t-gray-400',
  };

  const exportCsv = () => {
    const headers = ['משימה', 'אחראי', 'סטטוס', 'דדליין'];
    const rows = items.map((item) => [
      item.task,
      item.owner || '',
      columnLabels[item.status] || item.status,
      item.deadline || '',
    ]);
    const csv = [headers, ...rows].map((r) => r.join(',')).join('\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'action-items.csv';
    link.click();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t('actionItems.title')}</h1>
        <div className="flex gap-2">
          <button
            onClick={() => setShowAdd(true)}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium"
          >
            <Plus className="w-4 h-4" />
            {t('actionItems.addTask')}
          </button>
          <button
            onClick={exportCsv}
            className="flex items-center gap-2 px-4 py-2 rounded-lg border border-border text-sm hover:bg-accent"
          >
            <Download className="w-4 h-4" />
            {t('actionItems.exportCsv')}
          </button>
        </div>
      </div>

      {/* Add task form */}
      {showAdd && (
        <div className="bg-card rounded-xl border border-border p-4 space-y-3">
          <input
            type="text"
            value={newTask}
            onChange={(e) => setNewTask(e.target.value)}
            placeholder="תיאור המשימה"
            dir="auto"
            className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm"
          />
          <div className="flex gap-3">
            <input
              type="text"
              value={newOwner}
              onChange={(e) => setNewOwner(e.target.value)}
              placeholder="אחראי"
              dir="auto"
              className="flex-1 px-3 py-2 rounded-lg border border-input bg-background text-sm"
            />
            <button
              onClick={() => createMutation.mutate({ task: newTask, owner: newOwner || undefined })}
              disabled={!newTask}
              className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm disabled:opacity-50"
            >
              {t('common.save')}
            </button>
            <button
              onClick={() => setShowAdd(false)}
              className="px-4 py-2 rounded-lg border border-border text-sm"
            >
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}

      {/* Kanban board — RTL: flows right-to-left */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4" dir="rtl">
        {columns.map((col) => {
          const colItems = items.filter((item) => item.status === col);
          return (
            <div key={col} className={`bg-card rounded-xl border border-border border-t-4 ${columnColors[col]} kanban-column`}>
              <div className="p-3 border-b border-border flex items-center justify-between">
                <h3 className="font-medium text-sm">{columnLabels[col]}</h3>
                <span className="text-xs text-muted-foreground bg-muted px-2 py-0.5 rounded-full">
                  {colItems.length}
                </span>
              </div>
              <div className="p-2 space-y-2">
                {colItems.map((item) => (
                  <div key={item.id} className="p-3 rounded-lg border border-border bg-background">
                    <p className="text-sm font-medium mb-2">{item.task}</p>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        {item.owner && (
                          <span className="text-xs bg-accent px-2 py-0.5 rounded">{item.owner}</span>
                        )}
                        {item.deadline && (
                          <span className={`text-xs ${new Date(item.deadline) < new Date() ? 'text-destructive font-medium' : 'text-muted-foreground'}`}>
                            {formatDate(item.deadline)}
                          </span>
                        )}
                      </div>
                      <select
                        value={item.status}
                        onChange={(e) => updateMutation.mutate({ id: item.id, status: e.target.value })}
                        className="text-xs bg-background border border-input rounded px-1 py-0.5"
                      >
                        {columns.map((c) => (
                          <option key={c} value={c}>{columnLabels[c]}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
