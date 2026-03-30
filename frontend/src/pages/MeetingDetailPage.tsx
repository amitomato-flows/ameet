import { useState, useRef, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { formatDate, formatDuration, formatTime } from '../lib/utils';
import {
  ArrowRight,
  Play,
  Pause,
  RefreshCw,
  Copy,
  Download,
  Calendar,
  MessageCircle,
  Receipt,
} from 'lucide-react';

interface Segment {
  speaker: string;
  start: number;
  end: number;
  text: string;
  confidence: number;
}

interface Topic {
  title: string;
  startTime: number;
  endTime: number;
  briefSummary: string;
}

interface FollowUp {
  type: 'calendar_event' | 'whatsapp_message' | 'invoice_trigger';
  title: string;
  description: string;
  suggestedDate?: string;
  message?: string;
  clientName?: string;
}

interface MeetingDetail {
  id: string;
  title: string;
  description: string | null;
  language: string;
  status: string;
  durationSeconds: number | null;
  participants: string[];
  createdAt: string;
  transcript: {
    rawText: string;
    segments: Segment[];
  } | null;
  summary: {
    executiveSummary: string;
    decisions: string[];
    openQuestions: string[];
    topics: Topic[];
    followUpSuggestions: FollowUp[];
  } | null;
  actionItems: Array<{
    id: string;
    task: string;
    owner: string | null;
    status: string;
    deadline: string | null;
    confidence: number | null;
    originalQuote: string | null;
  }>;
}

const tabs = ['summary', 'transcript', 'actionItems', 'topics', 'followUps'] as const;

const speakerColors = ['speaker-1', 'speaker-2', 'speaker-3', 'speaker-4'];

export default function MeetingDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<typeof tabs[number]>('summary');
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const audioRef = useRef<HTMLAudioElement>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['meeting', id],
    queryFn: () => api.get<MeetingDetail>(`/meetings/${id}`),
    enabled: !!id,
  });

  const reprocessMutation = useMutation({
    mutationFn: () => api.post(`/meetings/${id}/reprocess`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['meeting', id] }),
  });

  const meeting = data?.data;
  if (isLoading) return <p className="text-center p-8">{t('common.loading')}</p>;
  if (!meeting) return <p className="text-center p-8">{t('meetings.noMeetings')}</p>;

  const segments = meeting.transcript?.segments || [];
  const topics = meeting.summary?.topics || [];
  const followUps = meeting.summary?.followUpSuggestions || [];

  const seekTo = (time: number) => {
    if (audioRef.current) {
      audioRef.current.currentTime = time;
      audioRef.current.play();
      setIsPlaying(true);
    }
  };

  const getSpeakerColor = (speaker: string) => {
    const idx = parseInt(speaker.replace(/\D/g, '')) - 1;
    return speakerColors[idx % speakerColors.length];
  };

  const copyTranscript = () => {
    const text = segments.map((s) => `[${formatTime(s.start)}] ${s.speaker}: ${s.text}`).join('\n');
    navigator.clipboard.writeText(text);
  };

  const followUpIcons = {
    calendar_event: Calendar,
    whatsapp_message: MessageCircle,
    invoice_trigger: Receipt,
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start gap-4">
        <Link to="/meetings" className="p-2 rounded-lg hover:bg-accent mt-1">
          <ArrowRight className="w-5 h-5" />
        </Link>
        <div className="flex-1">
          <h1 className="text-2xl font-bold">{meeting.title}</h1>
          <div className="flex items-center gap-4 text-sm text-muted-foreground mt-1">
            <span>{formatDate(meeting.createdAt)}</span>
            {meeting.durationSeconds && <span>{formatDuration(meeting.durationSeconds)}</span>}
            <span>{meeting.language === 'he' ? 'עברית' : 'English'}</span>
            {(meeting.participants as string[])?.map((p) => (
              <span key={p} className="px-2 py-0.5 bg-accent rounded text-xs">{p}</span>
            ))}
          </div>
        </div>
        <button
          onClick={() => reprocessMutation.mutate()}
          disabled={reprocessMutation.isPending}
          className="flex items-center gap-2 px-3 py-2 rounded-lg border border-border text-sm hover:bg-accent"
        >
          <RefreshCw className={`w-4 h-4 ${reprocessMutation.isPending ? 'animate-spin' : ''}`} />
          עיבוד מחדש
        </button>
      </div>

      {/* Audio player stub */}
      <div className="bg-card rounded-xl border border-border p-4">
        <audio
          ref={audioRef}
          src={`/api/v1/meetings/${id}/audio`}
          onTimeUpdate={() => setCurrentTime(audioRef.current?.currentTime || 0)}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
        />
        <div className="flex items-center gap-4">
          <button
            onClick={() => {
              if (isPlaying) audioRef.current?.pause();
              else audioRef.current?.play();
            }}
            className="p-2 rounded-full bg-primary text-primary-foreground"
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </button>
          <span className="text-sm font-mono tabular-nums">{formatTime(currentTime)}</span>
          <div className="flex-1 h-2 bg-muted rounded-full">
            <div
              className="h-full bg-primary rounded-full transition-all"
              style={{ width: `${meeting.durationSeconds ? (currentTime / meeting.durationSeconds) * 100 : 0}%` }}
            />
          </div>
          <span className="text-sm font-mono tabular-nums">
            {meeting.durationSeconds ? formatTime(meeting.durationSeconds) : '00:00'}
          </span>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-border">
        {tabs.map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
              activeTab === tab
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {t(`meetings.detail.${tab}`)}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div className="bg-card rounded-xl border border-border p-6">
        {activeTab === 'summary' && meeting.summary && (
          <div className="space-y-6">
            <div>
              <h3 className="font-semibold mb-2">סיכום</h3>
              <p className="text-sm leading-relaxed">{meeting.summary.executiveSummary}</p>
            </div>
            {(meeting.summary.decisions as string[])?.length > 0 && (
              <div>
                <h3 className="font-semibold mb-2">החלטות</h3>
                <ul className="space-y-1">
                  {(meeting.summary.decisions as string[]).map((d, i) => (
                    <li key={i} className="text-sm flex gap-2">
                      <span className="text-green-600">✓</span> {d}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {(meeting.summary.openQuestions as string[])?.length > 0 && (
              <div>
                <h3 className="font-semibold mb-2">שאלות פתוחות</h3>
                <ul className="space-y-1">
                  {(meeting.summary.openQuestions as string[]).map((q, i) => (
                    <li key={i} className="text-sm flex gap-2">
                      <span className="text-orange-500">?</span> {q}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {activeTab === 'transcript' && (
          <div className="space-y-4">
            <div className="flex gap-2">
              <button onClick={copyTranscript} className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border text-sm hover:bg-accent">
                <Copy className="w-3.5 h-3.5" /> {t('common.copy')}
              </button>
              <a href={`/api/v1/meetings/${id}/export?format=txt`} className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border text-sm hover:bg-accent">
                <Download className="w-3.5 h-3.5" /> {t('common.download')}
              </a>
            </div>
            <div className="space-y-2 max-h-[600px] overflow-auto">
              {segments.map((seg, i) => (
                <div
                  key={i}
                  onClick={() => seekTo(seg.start)}
                  className="transcript-segment p-2 flex gap-3"
                  dir="auto"
                >
                  <span className="text-xs text-muted-foreground font-mono shrink-0 mt-0.5">
                    {formatTime(seg.start)}
                  </span>
                  <span className={`text-xs font-medium shrink-0 mt-0.5 ${getSpeakerColor(seg.speaker)}`}>
                    {seg.speaker}
                  </span>
                  <span className="text-sm">{seg.text}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'actionItems' && (
          <div className="space-y-3">
            {meeting.actionItems.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('actionItems.noItems')}</p>
            ) : (
              meeting.actionItems.map((item) => (
                <div key={item.id} className="p-3 rounded-lg border border-border">
                  <p className="text-sm font-medium">{item.task}</p>
                  <div className="flex items-center gap-3 mt-2 text-xs text-muted-foreground">
                    {item.owner && <span>👤 {item.owner}</span>}
                    {item.deadline && <span>📅 {formatDate(item.deadline)}</span>}
                    {item.confidence && <span>🎯 {Math.round(item.confidence * 100)}%</span>}
                  </div>
                  {item.originalQuote && (
                    <p className="text-xs text-muted-foreground mt-1 italic border-s-2 border-border ps-2">
                      {item.originalQuote}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'topics' && (
          <div className="space-y-3">
            {topics.map((topic, i) => (
              <div
                key={i}
                onClick={() => seekTo(topic.startTime)}
                className="p-3 rounded-lg border border-border cursor-pointer hover:bg-accent/50"
              >
                <div className="flex items-center justify-between">
                  <h4 className="font-medium text-sm">{topic.title}</h4>
                  <span className="text-xs text-muted-foreground font-mono">
                    {formatTime(topic.startTime)} – {formatTime(topic.endTime)}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground mt-1">{topic.briefSummary}</p>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'followUps' && (
          <div className="space-y-3">
            {followUps.map((fu, i) => {
              const Icon = followUpIcons[fu.type] || Calendar;
              return (
                <div key={i} className="p-3 rounded-lg border border-border flex gap-3">
                  <Icon className="w-5 h-5 shrink-0 text-primary mt-0.5" />
                  <div>
                    <p className="text-sm font-medium">{fu.title}</p>
                    <p className="text-sm text-muted-foreground">{fu.description}</p>
                    {fu.suggestedDate && (
                      <span className="text-xs text-muted-foreground">📅 {fu.suggestedDate}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
