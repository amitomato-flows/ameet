import { useState, useRef, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { api } from '../api/client';
import { Mic, Square, Upload, CheckCircle2, Loader2 } from 'lucide-react';

type Step = 'idle' | 'recording' | 'upload' | 'transcribe' | 'analyze' | 'complete';

export default function RecordPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>('idle');
  const [title, setTitle] = useState('');
  const [participants, setParticipants] = useState('');
  const [language, setLanguage] = useState('he');
  const [recordingTime, setRecordingTime] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval>>();

  const uploadMutation = useMutation({
    mutationFn: async (audioBlob: Blob) => {
      const formData = new FormData();
      formData.append('audio', audioBlob, 'recording.webm');
      formData.append('title', title || 'פגישה חדשה');
      formData.append('language', language);
      if (participants) formData.append('participants', JSON.stringify(participants.split(',').map((p) => p.trim())));
      return api.upload<{ id: string }>('/meetings', formData);
    },
    onSuccess: (res) => {
      setStep('complete');
      setTimeout(() => {
        if (res.data?.id) navigate(`/meetings/${res.data.id}`);
      }, 1500);
    },
  });

  const startRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus' });
      mediaRecorderRef.current = mediaRecorder;
      chunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      mediaRecorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        setStep('upload');
        uploadMutation.mutate(blob);
      };

      mediaRecorder.start(1000);
      setStep('recording');
      setRecordingTime(0);
      timerRef.current = setInterval(() => {
        setRecordingTime((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      alert('לא ניתן לגשת למיקרופון');
    }
  }, [title, participants, language]);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current?.state === 'recording') {
      mediaRecorderRef.current.stop();
      clearInterval(timerRef.current);
    }
  }, []);

  const handleFileUpload = useCallback(
    async (file: File) => {
      const formData = new FormData();
      formData.append('audio', file);
      formData.append('title', title || file.name.replace(/\.[^.]+$/, ''));
      formData.append('language', language);
      if (participants) formData.append('participants', JSON.stringify(participants.split(',').map((p) => p.trim())));
      setStep('upload');
      uploadMutation.mutate(file as unknown as Blob);
    },
    [title, participants, language]
  );

  const formatTimer = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const steps = ['upload', 'transcribe', 'analyze', 'complete'] as const;
  const currentStepIdx = steps.indexOf(step as typeof steps[number]);

  return (
    <div className="max-w-2xl mx-auto space-y-8">
      <h1 className="text-2xl font-bold">{t('record.title')}</h1>

      {/* Pre-meeting fields */}
      <div className="bg-card rounded-xl border border-border p-6 space-y-4">
        <div>
          <label className="block text-sm font-medium mb-1">{t('meetings.fields.title')}</label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="פגישת לקוח – נושא"
            dir="auto"
            className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1">{t('meetings.fields.participants')}</label>
          <input
            type="text"
            value={participants}
            onChange={(e) => setParticipants(e.target.value)}
            placeholder="אמית, דנה, יוסי"
            dir="auto"
            className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1">{t('meetings.fields.language')}</label>
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm"
          >
            <option value="he">עברית</option>
            <option value="en">English</option>
          </select>
        </div>
      </div>

      {/* Recording interface */}
      <div className="bg-card rounded-xl border border-border p-8 flex flex-col items-center space-y-6">
        {step === 'recording' && (
          <p className="text-4xl font-mono tabular-nums">{formatTimer(recordingTime)}</p>
        )}

        {step === 'idle' ? (
          <div className="flex gap-4">
            <button
              onClick={startRecording}
              className="flex items-center gap-2 px-6 py-3 rounded-xl bg-red-500 text-white font-medium hover:bg-red-600"
            >
              <Mic className="w-5 h-5" />
              {t('record.startRecording')}
            </button>
            <label className="flex items-center gap-2 px-6 py-3 rounded-xl border border-border cursor-pointer hover:bg-accent">
              <Upload className="w-5 h-5" />
              {t('meetings.upload')}
              <input
                type="file"
                accept=".mp3,.mp4,.wav,.m4a,.webm"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFileUpload(file);
                }}
              />
            </label>
          </div>
        ) : step === 'recording' ? (
          <button
            onClick={stopRecording}
            className="flex items-center gap-2 px-6 py-3 rounded-xl bg-gray-800 text-white font-medium hover:bg-gray-900"
          >
            <Square className="w-5 h-5" />
            {t('record.stopRecording')}
          </button>
        ) : (
          /* Processing stepper */
          <div className="w-full space-y-4">
            <div className="flex items-center justify-between">
              {steps.map((s, i) => (
                <div key={s} className="flex items-center gap-2">
                  {i < currentStepIdx ? (
                    <CheckCircle2 className="w-6 h-6 text-green-500" />
                  ) : i === currentStepIdx ? (
                    <Loader2 className="w-6 h-6 text-primary animate-spin" />
                  ) : (
                    <div className="w-6 h-6 rounded-full border-2 border-muted" />
                  )}
                  <span className={`text-sm ${i <= currentStepIdx ? 'text-foreground font-medium' : 'text-muted-foreground'}`}>
                    {t(`record.steps.${s}`)}
                  </span>
                  {i < steps.length - 1 && <div className="w-8 h-px bg-border mx-2" />}
                </div>
              ))}
            </div>
            {step === 'complete' && (
              <p className="text-center text-green-600 font-medium">הפגישה נשמרה בהצלחה!</p>
            )}
          </div>
        )}

        {/* Drop zone */}
        {step === 'idle' && (
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const file = e.dataTransfer.files[0];
              if (file) handleFileUpload(file);
            }}
            className="w-full border-2 border-dashed border-border rounded-xl p-8 text-center text-muted-foreground"
          >
            {t('record.uploadFile')}
          </div>
        )}
      </div>
    </div>
  );
}
