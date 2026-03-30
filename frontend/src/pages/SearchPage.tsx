import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { formatTime, formatDate } from '../lib/utils';
import { Search } from 'lucide-react';

interface SearchResult {
  meetingId: string;
  meetingTitle: string;
  meetingDate: string;
  chunkText: string;
  startTime: number;
  endTime: number;
  similarity: number;
}

export default function SearchPage() {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');

  const searchMutation = useMutation({
    mutationFn: (q: string) => api.get<SearchResult[]>(`/search?q=${encodeURIComponent(q)}&limit=20`),
  });

  const results = searchMutation.data?.data || [];

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) searchMutation.mutate(query);
  };

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      <h1 className="text-2xl font-bold">{t('search.title')}</h1>

      <form onSubmit={handleSearch} className="flex gap-2">
        <div className="flex-1 relative">
          <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('search.placeholder')}
            dir="auto"
            className="w-full ps-10 pe-3 py-2.5 rounded-lg border border-input bg-background text-sm"
          />
        </div>
        <button
          type="submit"
          disabled={searchMutation.isPending}
          className="px-6 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50"
        >
          {t('search.title')}
        </button>
      </form>

      {searchMutation.isPending && (
        <p className="text-center text-muted-foreground">{t('common.loading')}</p>
      )}

      {results.length > 0 && (
        <div className="space-y-3">
          {results.map((result, i) => (
            <Link
              key={i}
              to={`/meetings/${result.meetingId}?t=${result.startTime}`}
              className="block p-4 rounded-xl border border-border bg-card hover:bg-accent/50 transition-colors"
            >
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-medium text-sm">{result.meetingTitle}</h3>
                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span>{formatDate(result.meetingDate)}</span>
                  <span className="font-mono">{formatTime(result.startTime)}</span>
                  <span className="px-2 py-0.5 bg-primary/10 text-primary rounded">
                    {Math.round(result.similarity * 100)}%
                  </span>
                </div>
              </div>
              <p className="text-sm text-muted-foreground leading-relaxed" dir="auto">
                {result.chunkText}
              </p>
            </Link>
          ))}
        </div>
      )}

      {searchMutation.isSuccess && results.length === 0 && (
        <p className="text-center text-muted-foreground">{t('search.noResults')}</p>
      )}
    </div>
  );
}
