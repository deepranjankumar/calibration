import React, { useState, useRef, useEffect } from 'react';
import type { Examination, PatientCalibration, Point3D, PointAnalysis, PainPathAnalysis, StructuredClinicalReport } from '../../types/examination';
import { calibratePatientMesh, getStructuredReport } from '../../services/api';
import {
  AlertTriangle,
  CheckCircle2,
  Activity,
  Video,
  Upload,
  Play,
  ShieldAlert,
  Send,
  User,
  RotateCw,
  FileText,
  Volume2,
  VolumeX,
  Radio,
  Sparkles,
  Camera,
  UserCheck,
  RefreshCw,
  Target,
  Mic,
  MicOff,
  History,
  Brain,
  Edit3,
  ChevronDown,
  ChevronUp,
  Trash2,
  AlertCircle,
  CheckCircle,
  HelpCircle,
  Pill,
  X,
  Zap,
  Dumbbell,
  ExternalLink,
} from 'lucide-react';
import {
  getHindiQuestion,
  speakWithMithi,
  speakInIndianHindi,
  speakInIndianEnglish,
  stopSpeaking,
  MITHI_FEMALE_VOICES,
  type MithiFemaleVoice,
} from '../../utils/hindiTranslations';
import {
  startPatientVoiceRecognition,
  parsePatientSpokenIntent,
  getConsultationHistorySummary,
  type SpeechRecognizerSession,
} from '../../utils/speechRecognition';
import {
  type DoctorExamDirective,
  DOCTOR_DIRECTIVE_CONFIGS,
} from '../../utils/doctorExamKinematics';
import { QualityControlPanel } from '../ClinicalWorkflow/QualityControlPanel';
import { OperatorValidationPanel } from '../ClinicalWorkflow/OperatorValidationPanel';
import { AssessmentDecisionPanel } from '../ClinicalWorkflow/AssessmentDecisionPanel';
import { PractitionerVerificationPanel } from '../ClinicalWorkflow/PractitionerVerificationPanel';
import { FollowUpPanel } from '../ClinicalWorkflow/FollowUpPanel';

interface AIWorkflowPanelProps {
  examination: Examination | null;
  patientCalibration?: PatientCalibration | null;
  onCalibratePatient?: (calibration: PatientCalibration) => void;
  onResetCalibration?: () => void;
  activeDoctorDirective?: DoctorExamDirective;
  onSelectDoctorDirective?: (dir: DoctorExamDirective) => void;
  onStartExam: (data: {
    patient_id: string;
    patient_name: string;
    patient_age: number;
    patient_gender: string;
    selected_region: string;
    affected_side: 'RIGHT' | 'LEFT';
    selected_point?: Point3D | null;
    selected_points?: Point3D[] | null;
    point_analysis?: PointAnalysis | null;
    pain_path_analysis?: PainPathAnalysis | null;
  }) => void;
  onSubmitStep: (payload: {
    response_boolean?: boolean;
    response_choice?: string;
    response_text?: string;
    response_numeric?: number;
    use_synthetic_kinematic_demo?: boolean;
    videoFile?: File | null;
  }) => Promise<void>;
  onOpenReport: () => void;
  isSubmitting: boolean;
  selectedRegion: string;
  affectedSide: 'RIGHT' | 'LEFT';
  onSelectRegion?: (region: string, side: 'RIGHT' | 'LEFT') => void;
  selectedPoint?: Point3D | null;
  selectedPoints?: Point3D[];
  selectionMode?: 'POINT' | 'LINE';
  onChangeSelectionMode?: (mode: 'POINT' | 'LINE') => void;
  pointAnalysis?: PointAnalysis | null;
  painPathAnalysis?: PainPathAnalysis | null;
  onClearPoint?: () => void;
  onClearPoints?: () => void;
  onValidateMeasurement?: (
    decision: 'ACCEPT' | 'CORRECT' | 'REJECT' | 'UNCERTAIN',
    reason: string,
    corrections?: Record<string, any>
  ) => Promise<void>;
  onEvaluateAssessment?: (forceDecision?: 'RELIABLE' | 'CONFLICTING' | 'UNSAFE') => Promise<void>;
  onPractitionerVerify?: (payload: {
    clinician_name: string;
    clinician_license: string;
    diagnostic_impression: string;
    recommended_plan: string;
    approved: boolean;
  }) => Promise<void>;
  onScheduleFollowUp?: (days: number, notes: string) => Promise<void>;
  languageMode?: 'hi' | 'en';
  onChangeLanguageMode?: (mode: 'hi' | 'en') => void;
}

export const AIWorkflowPanel: React.FC<AIWorkflowPanelProps> = ({
  examination,
  patientCalibration,
  onCalibratePatient,
  onResetCalibration,
  onStartExam,
  onSubmitStep,
  onOpenReport,
  isSubmitting,
  activeDoctorDirective,
  onSelectDoctorDirective,
  selectedRegion,
  affectedSide,
  onSelectRegion,
  selectedPoint,
  selectedPoints = [],
  selectionMode: _selectionMode = 'LINE',
  onChangeSelectionMode: _onChangeSelectionMode,
  pointAnalysis,
  painPathAnalysis,
  onClearPoint,
  onClearPoints,
  onValidateMeasurement,
  onEvaluateAssessment,
  onPractitionerVerify,
  onScheduleFollowUp,
  languageMode: controlledLanguageMode,
  onChangeLanguageMode,
}) => {
  // Pre-exam form state
  const [patientId, setPatientId] = useState('PT-4821');
  const [patientName, setPatientName] = useState('John Doe');
  const [patientAge, setPatientAge] = useState(48);
  const [patientGender, setPatientGender] = useState('Male');
  const [showDemographics, setShowDemographics] = useState(false);
  const [showManualRegions, setShowManualRegions] = useState(false);

  // Step response state
  const [selectedChoice, setSelectedChoice] = useState<string>('');
  const [booleanResponse, setBooleanResponse] = useState<boolean | null>(null);
  const [numericScore, setNumericScore] = useState<number>(5);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [useSyntheticDemo, setUseSyntheticDemo] = useState<boolean>(false);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);

  // Single-Language Mode (Hindi OR English) & Mithi v2 Flash Indian Female Voice State
  const [internalLanguageMode, setInternalLanguageMode] = useState<'hi' | 'en'>('hi');
  const languageMode = controlledLanguageMode ?? internalLanguageMode;
  const setLanguageMode = (mode: 'hi' | 'en') => {
    setInternalLanguageMode(mode);
    onChangeLanguageMode?.(mode);
  };
  const [mithiVoice, setMithiVoice] = useState<MithiFemaleVoice>('ahana');
  const [autoSpeakEnabled, setAutoSpeakEnabled] = useState<boolean>(true);
  const [isSpeaking, setIsSpeaking] = useState<boolean>(false);
  const selectedVoiceObj = MITHI_FEMALE_VOICES.find((v) => v.id === mithiVoice) || MITHI_FEMALE_VOICES[0];
  const detectedVoiceLabel = `Mithi v2 Flash • ${selectedVoiceObj.id.charAt(0).toUpperCase() + selectedVoiceObj.id.slice(1)}`;

  // Patient Speech-to-Text & Live Editable Transcript State
  const [isListeningPatient, setIsListeningPatient] = useState<boolean>(false);
  const [patientTranscript, setPatientTranscript] = useState<string>('');
  const [autoDetectedPill, setAutoDetectedPill] = useState<string | null>(null);
  const [showHistoryPanel, setShowHistoryPanel] = useState<boolean>(false);
  const activeSpeechSessionRef = useRef<SpeechRecognizerSession | null>(null);

  // Live webcam recording state
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);

  // Completed examination report state (for instant inline prescription & exercises display)
  const [completedReport, setCompletedReport] = useState<StructuredClinicalReport | null>(null);
  const [loadingCompletedReport, setLoadingCompletedReport] = useState<boolean>(false);

  useEffect(() => {
    if (examination?.id && (examination.status === 'COMPLETED' || examination.urgent_referral)) {
      setLoadingCompletedReport(true);
      getStructuredReport(examination.id)
        .then((data) => setCompletedReport(data))
        .catch((err) => console.warn('Could not load completed report for workflow panel:', err))
        .finally(() => setLoadingCompletedReport(false));
    }
  }, [examination?.id, examination?.status, examination?.urgent_referral]);
  const videoElemRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  // Automatically scroll to top when step changes or when examination completes
  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [examination?.current_step_index, examination?.status]);

  // Photo intake & 3D mesh calibration state
  const [isCalibratingPhoto, setIsCalibratingPhoto] = useState<boolean>(false);
  const [isPhotoCameraOpen, setIsPhotoCameraOpen] = useState<boolean>(false);
  const [calibrationError, setCalibrationError] = useState<string | null>(null);
  const photoVideoRef = useRef<HTMLVideoElement | null>(null);
  const photoStreamRef = useRef<MediaStream | null>(null);
  const photoCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const handleStartPhotoCamera = async () => {
    setCalibrationError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      photoStreamRef.current = stream;
      setIsPhotoCameraOpen(true);
      setTimeout(() => {
        if (photoVideoRef.current) {
          photoVideoRef.current.srcObject = stream;
        }
      }, 100);
    } catch (err: any) {
      setCalibrationError('Could not access camera for patient photo. You can upload an image file or use Instant Biometric Calibration.');
    }
  };

  const handleStopPhotoCamera = () => {
    if (photoStreamRef.current) {
      photoStreamRef.current.getTracks().forEach((track) => track.stop());
      photoStreamRef.current = null;
    }
    setIsPhotoCameraOpen(false);
  };

  const handleCapturePhoto = async () => {
    if (!photoVideoRef.current) return;
    setIsCalibratingPhoto(true);
    setCalibrationError(null);

    try {
      const video = photoVideoRef.current;
      const canvas = photoCanvasRef.current || document.createElement('canvas');
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      handleStopPhotoCamera();

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92)
      );
      if (!blob) throw new Error('Failed to capture photo frame');

      const file = new File([blob], `patient_${Date.now()}.jpg`, { type: 'image/jpeg' });
      const calibration = await calibratePatientMesh(file, false);
      if (onCalibratePatient) {
        onCalibratePatient(calibration);
      }
    } catch (err: any) {
      setCalibrationError(err.message || 'Failed to calibrate patient mesh from photo.');
    } finally {
      setIsCalibratingPhoto(false);
    }
  };

  const handleUploadPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || !e.target.files[0]) return;
    const file = e.target.files[0];
    setIsCalibratingPhoto(true);
    setCalibrationError(null);

    try {
      const calibration = await calibratePatientMesh(file, false);
      if (onCalibratePatient) {
        onCalibratePatient(calibration);
      }
    } catch (err: any) {
      setCalibrationError(err.message || 'Failed to calibrate patient mesh from uploaded photo.');
    } finally {
      setIsCalibratingPhoto(false);
      e.target.value = '';
    }
  };

  const handleInstantDemoCalibration = async () => {
    setIsCalibratingPhoto(true);
    setCalibrationError(null);
    try {
      const calibration = await calibratePatientMesh(null, true);
      if (onCalibratePatient) {
        onCalibratePatient(calibration);
      }
    } catch (err: any) {
      setCalibrationError(err.message || 'Instant biometric calibration failed.');
    } finally {
      setIsCalibratingPhoto(false);
    }
  };

  const currentStep = examination?.current_step;

  // Reset local state when active step changes
  React.useEffect(() => {
    setSelectedChoice('');
    setBooleanResponse(null);
    setNumericScore(5);
    setVideoFile(null);
    setUseSyntheticDemo(false);
    setVideoPreviewUrl(null);
    setPatientTranscript('');
    setAutoDetectedPill(null);

    // Stop listening session if step changes
    if (activeSpeechSessionRef.current) {
      activeSpeechSessionRef.current.stop();
      activeSpeechSessionRef.current = null;
    }
    setIsListeningPatient(false);
  }, [currentStep?.id]);

  const handleStartWebcam = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      streamRef.current = stream;
      if (videoElemRef.current) {
        videoElemRef.current.srcObject = stream;
      }
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      const chunks: Blob[] = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      mediaRecorder.onstop = () => {
        const blob = new Blob(chunks, { type: 'video/mp4' });
        const file = new File([blob], `recorded_${Date.now()}.mp4`, { type: 'video/mp4' });
        setVideoFile(file);
        setVideoPreviewUrl(URL.createObjectURL(blob));
        // Stop stream tracks
        stream.getTracks().forEach((track) => track.stop());
      };

      mediaRecorder.start();
      setIsRecording(true);
    } catch (err) {
      alert('Could not access webcam. You can use the "Run Simulated Patient Kinematics" option or upload a file.');
    }
  };

  const handleStopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setVideoFile(file);
      setVideoPreviewUrl(URL.createObjectURL(file));
      setUseSyntheticDemo(false);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentStep) return;

    // Stop listening before submitting
    if (activeSpeechSessionRef.current) {
      activeSpeechSessionRef.current.stop();
      activeSpeechSessionRef.current = null;
    }
    setIsListeningPatient(false);

    await onSubmitStep({
      response_boolean: booleanResponse ?? undefined,
      response_choice: selectedChoice || undefined,
      response_text: patientTranscript.trim() || undefined,
      response_numeric: currentStep.action_type === 'PALPATION_SCORE' ? numericScore : undefined,
      use_synthetic_kinematic_demo: useSyntheticDemo,
      videoFile: videoFile,
    });
  };

  const applySmartIntent = (parsed: ReturnType<typeof parsePatientSpokenIntent>) => {
    if (!currentStep) return;

    if (currentStep.action_type === 'QUESTION_BOOLEAN' && parsed.detectedBoolean !== undefined) {
      setBooleanResponse(parsed.detectedBoolean);
      setAutoDetectedPill(parsed.confidenceReason || (parsed.detectedBoolean ? 'हाँ / Yes' : 'नहीं / No'));
    } else if (currentStep.action_type === 'QUESTION_CHOICE' && parsed.detectedChoice) {
      setSelectedChoice(parsed.detectedChoice);
      setAutoDetectedPill(parsed.confidenceReason || parsed.detectedChoice);
    } else if (currentStep.action_type === 'PALPATION_SCORE' && parsed.detectedNumeric !== undefined) {
      setNumericScore(parsed.detectedNumeric);
      setAutoDetectedPill(parsed.confidenceReason || `${parsed.detectedNumeric}/10 NRS`);
    }
  };

  const handleToggleListenPatient = () => {
    if (isListeningPatient) {
      if (activeSpeechSessionRef.current) {
        activeSpeechSessionRef.current.stop();
        activeSpeechSessionRef.current = null;
      }
      setIsListeningPatient(false);
      return;
    }

    // Stop any active AI speech output
    stopSpeaking();
    setIsSpeaking(false);
    setAutoDetectedPill(null);

    const langCode = languageMode === 'en' ? 'en-IN' : 'hi-IN';
    const session = startPatientVoiceRecognition({
      lang: langCode,
      onStart: () => {
        setIsListeningPatient(true);
      },
      onInterimResult: (interimText) => {
        setPatientTranscript(interimText);
        if (currentStep) {
          const parsed = parsePatientSpokenIntent(interimText, currentStep);
          applySmartIntent(parsed);
        }
      },
      onFinalResult: (finalText) => {
        setPatientTranscript(finalText);
        if (currentStep) {
          const parsed = parsePatientSpokenIntent(finalText, currentStep);
          applySmartIntent(parsed);
        }
      },
      onEnd: () => {
        setIsListeningPatient(false);
        activeSpeechSessionRef.current = null;
      },
      onError: (err) => {
        console.warn('[SpeechRecognition] error:', err);
        setIsListeningPatient(false);
        activeSpeechSessionRef.current = null;
      },
    });

    if (session) {
      activeSpeechSessionRef.current = session;
    } else {
      alert('Speech recognition is not supported in this browser. Please use Google Chrome, Microsoft Edge, or Safari.');
    }
  };

  const handleClearTranscript = () => {
    setPatientTranscript('');
    setAutoDetectedPill(null);
  };

  // Cleanup active speech on unmount
  React.useEffect(() => {
    return () => {
      stopSpeaking();
    };
  }, []);

  const playQuestionAudio = (mode?: 'hi' | 'en') => {
    if (!currentStep) return;
    const targetMode = mode || languageMode;
    const hindiText = getHindiQuestion(currentStep.step_id, currentStep.patient_question_hi);
    const englishText = currentStep.patient_question || '';

    const callbacks = {
      onStart: () => setIsSpeaking(true),
      onEnd: () => setIsSpeaking(false),
      onError: () => setIsSpeaking(false),
    };

    if (targetMode === 'hi') {
      void speakWithMithi({
        text: englishText,
        textHi: hindiText || englishText,
        lang: 'hi',
        voice: mithiVoice,
        ...callbacks,
      });
    } else {
      void speakInIndianEnglish(englishText || hindiText, callbacks, mithiVoice);
    }
  };

  const handleStopAudio = () => {
    stopSpeaking();
    setIsSpeaking(false);
  };

  const playCustomHindiAudio = (textHi: string, textEn?: string) => {
    if (isSpeaking) {
      stopSpeaking();
      setIsSpeaking(false);
      return;
    }
    const callbacks = {
      onStart: () => setIsSpeaking(true),
      onEnd: () => setIsSpeaking(false),
      onError: () => setIsSpeaking(false),
    };
    if (languageMode === 'en' && textEn) {
      void speakInIndianEnglish(textEn, callbacks, mithiVoice);
    } else {
      void speakInIndianHindi(textHi || textEn || '', callbacks, mithiVoice);
    }
  };

  // Auto-speak question using Mithi v2 Flash Indian female voice when moving to next step
  React.useEffect(() => {
    if (currentStep?.patient_question && autoSpeakEnabled) {
      const timer = setTimeout(() => {
        playQuestionAudio(languageMode);
      }, 400);
      return () => clearTimeout(timer);
    }
  }, [currentStep?.step_id, autoSpeakEnabled, languageMode, mithiVoice]);

  const consultationHistory = examination
    ? getConsultationHistorySummary(examination)
    : { completedStepsCount: 0, totalStepsCount: 0, historyItems: [], contextSummaryHi: '', contextSummaryEn: '' };

  return (
    <div className="flex flex-col h-full bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl">
      {/* --- PANEL HEADER --- */}
      <div className="bg-slate-950 px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-cyan-950/80 border border-cyan-500/40 rounded-xl text-cyan-400">
            <Activity className="w-5 h-5 animate-pulse" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-white tracking-wide uppercase flex items-center gap-2">
              AI Physical Examination Controller
              <span className="text-[10px] bg-cyan-950 text-cyan-400 border border-cyan-800/80 px-2 py-0.5 rounded-full font-mono">
                v1.0 AAOS PROTOCOL
              </span>
            </h1>
            <p className="text-xs text-slate-400">
              Validated clinical state machine • Operator follows AI directives
            </p>
          </div>
        </div>

        {/* --- Language Mode (Hindi OR English) & Mithi v2 Flash Indian Female Voice Controls --- */}
        <div className="flex items-center gap-2 flex-wrap justify-end">
          {/* Language Toggle: Hindi OR English */}
          <div className="flex items-center bg-slate-900 border border-slate-700/80 rounded-xl p-1 shadow-inner">
            <button
              type="button"
              onClick={() => {
                setLanguageMode('hi');
                playQuestionAudio('hi');
              }}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                languageMode === 'hi'
                  ? 'bg-amber-500/25 text-amber-300 border border-amber-500/60 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="केवल हिंदी (Mithi v2 Flash Hindi)"
            >
              <span>🇮🇳</span>
              <span>हिंदी</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setLanguageMode('en');
                playQuestionAudio('en');
              }}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                languageMode === 'en'
                  ? 'bg-cyan-500/25 text-cyan-300 border border-cyan-500/60 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="English Only (Mithi v2 Flash Indian English)"
            >
              <span>EN</span>
            </button>
          </div>

          {/* Indian Female Voice Selector (Mithi v2 Flash) */}
          <select
            value={mithiVoice}
            onChange={(e) => setMithiVoice(e.target.value as MithiFemaleVoice)}
            className="bg-slate-900 border border-slate-700 rounded-xl px-2 py-1 text-[11px] text-amber-200 font-semibold cursor-pointer"
            title="Mithi v2 Flash Indian Female Voice"
          >
            {MITHI_FEMALE_VOICES.map((v) => (
              <option key={v.id} value={v.id}>
                👩 {v.id.charAt(0).toUpperCase() + v.id.slice(1)}
              </option>
            ))}
          </select>

          {/* Auto-Voice Announcement Toggle */}
          <button
            type="button"
            onClick={() => setAutoSpeakEnabled(!autoSpeakEnabled)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
              autoSpeakEnabled
                ? 'bg-emerald-950/80 border-emerald-500/50 text-emerald-300 shadow-sm'
                : 'bg-slate-900 border-slate-800 text-slate-500 hover:text-slate-400'
            }`}
            title={autoSpeakEnabled ? 'आवाज़ स्वतः चालू है (Auto-Voice ON)' : 'आवाज़ बंद है (Auto-Voice OFF)'}
          >
            <Radio className={`w-3.5 h-3.5 ${autoSpeakEnabled ? 'animate-pulse text-emerald-400' : ''}`} />
            <span className="hidden sm:inline">Auto-Voice</span>
          </button>

          {examination && (
            <button
              onClick={onOpenReport}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg border border-slate-600/80 transition-colors shadow-sm"
            >
              <FileText className="w-3.5 h-3.5 text-cyan-400" />
              Report
            </button>
          )}
        </div>
      </div>

      {/* --- BODY SCROLL AREA --- */}
      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto p-5 space-y-4">
        {/* === SCREEN 1: PRE-EXAM REGION & PATIENT INTAKE === */}
        {!examination && (
          <div className="space-y-4">
            {/* --- PHASE 0: PATIENT PHOTO INTAKE & 3D MESH CALIBRATION --- */}
            <div className="bg-slate-950/95 border border-cyan-500/50 rounded-2xl p-4 shadow-xl space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-400 font-mono bg-cyan-950/80 px-2.5 py-0.5 rounded-full border border-cyan-800/60 flex items-center gap-1.5">
                  <Camera className="w-3 h-3 text-cyan-400" />
                  Step 1: Patient Photo Intake
                </span>
                <span className="text-[10px] text-slate-400 font-mono">
                  {patientCalibration ? 'Calibrated ✓' : 'Required for 3D Mesh'}
                </span>
              </div>

              {!patientCalibration ? (
                <>
                  <div>
                    <h2 className="text-sm font-bold text-white mb-1 flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-cyan-400" />
                      Take Photo to Reconstruct Exact Patient 3D Body Mesh
                    </h2>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      Capture or upload a photo of the patient. Python MediaPipe 3D Pose extracts 33 anatomical landmarks to reconstruct an exact 3D wireframe mesh body matching their specific height, limb lengths, and proportions.
                    </p>
                  </div>

                  {/* Camera Viewfinder when Live Camera is Open */}
                  {isPhotoCameraOpen && (
                    <div className="space-y-2 bg-slate-900 p-3 rounded-xl border border-cyan-500/60">
                      <div className="relative aspect-video bg-black rounded-lg overflow-hidden flex items-center justify-center border border-slate-800">
                        <video
                          ref={photoVideoRef}
                          autoPlay
                          playsInline
                          className="w-full h-full object-cover"
                        />
                        {/* Anatomical Alignment Outline Box */}
                        <div className="absolute inset-4 border-2 border-dashed border-cyan-400/70 rounded-xl pointer-events-none flex items-center justify-center">
                          <span className="bg-black/70 text-[10px] font-mono text-cyan-300 px-2 py-0.5 rounded backdrop-blur">
                            Align Patient in View (Standing or Seated)
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleCapturePhoto}
                          disabled={isCalibratingPhoto}
                          className="flex-1 py-2.5 bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-white font-bold text-xs rounded-xl shadow transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          Snap Photo & Reconstruct Exact 3D Mesh
                        </button>
                        <button
                          type="button"
                          onClick={handleStopPhotoCamera}
                          className="px-3 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs rounded-xl transition-colors cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Action Buttons to Capture, Upload, or Instant Demo */}
                  {!isPhotoCameraOpen && (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={handleStartPhotoCamera}
                          disabled={isCalibratingPhoto}
                          className="btn-webcam py-2.5 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                        >
                          <Camera className="w-4 h-4 text-white" />
                          <span>Live Webcam Photo</span>
                        </button>

                        <label className="btn-upload py-2.5 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer shadow-md">
                          <Upload className="w-4 h-4 text-cyan-400" />
                          <span>Upload Photo File</span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={handleUploadPhoto}
                            disabled={isCalibratingPhoto}
                            style={{ display: 'none' }}
                          />
                        </label>
                      </div>

                      {/* Instant Clinical Biometric Calibration Option */}
                      <button
                        type="button"
                        onClick={handleInstantDemoCalibration}
                        disabled={isCalibratingPhoto}
                        className="btn-fasttrack w-full py-2.5 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Sparkles className="w-4 h-4 text-amber-400" />
                        <span>Instant Clinical Biometric Calibration (Fast-Track)</span>
                      </button>
                    </div>
                  )}

                  {/* Calibrating Loading Banner */}
                  {isCalibratingPhoto && (
                    <div className="p-3 bg-cyan-950/80 border border-cyan-500/60 rounded-xl text-xs text-cyan-200 flex items-center gap-3 animate-pulse">
                      <RefreshCw className="w-4 h-4 animate-spin text-cyan-400" />
                      <div>
                        <div className="font-bold">MediaPipe 3D Landmark Extraction in Progress...</div>
                        <div className="text-[10px] text-cyan-400">
                          Extracting 33 biometric landmarks & building patient-specific 3D wireframe mesh
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Calibration Error */}
                  {calibrationError && (
                    <div className="p-3 bg-red-950/80 border border-red-500/60 rounded-xl text-xs text-red-200 flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-red-400 flex-shrink-0" />
                      <span>{calibrationError}</span>
                    </div>
                  )}
                </>
              ) : (
                /* Patient Mesh Calibrated Status Card */
                <div className="space-y-3">
                  {/* Step 1: AI Detected Body Part Banner */}
                  {patientCalibration.detected_body_part && (
                    <div className="bg-gradient-to-r from-cyan-950/95 to-slate-900/95 border-2 border-cyan-400/90 rounded-xl p-3 shadow-xl flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="p-2 bg-cyan-900/60 rounded-lg border border-cyan-500/40">
                          <Target className="w-5 h-5 text-cyan-300 animate-pulse" />
                        </div>
                        <div>
                          <div className="text-[10px] uppercase tracking-wider font-mono text-cyan-400 font-bold flex items-center gap-1.5">
                            <span>Step 1: AI Detected Body Part</span>
                            <span className="text-[9px] bg-cyan-900 text-cyan-200 px-1.5 py-0.2 rounded border border-cyan-700">
                              {(patientCalibration.detected_body_part.confidence * 100).toFixed(0)}% Conf
                            </span>
                          </div>
                          <div className="text-xs font-bold text-white">
                            🎯 {patientCalibration.detected_body_part.display_name}
                          </div>
                          <div className="text-[10px] text-cyan-300 font-mono">
                            Posture: {patientCalibration.detected_body_part.posture} • Exact 3D mesh reconstructed & focused
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 px-3 py-1.5 bg-cyan-950/80 text-cyan-300 border border-cyan-500/50 text-[11px] font-bold rounded-lg">
                        <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                        <span>Mesh Ready</span>
                      </div>
                    </div>
                  )}

                  <div className="bg-emerald-950/70 border border-emerald-500/50 rounded-xl p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-xs font-bold text-emerald-300">
                        <UserCheck className="w-4 h-4 text-emerald-400" />
                        Exact Patient 3D Body Mesh Calibrated
                      </div>
                      <span className="text-[10px] bg-emerald-900/90 text-emerald-300 px-2 py-0.5 rounded font-mono border border-emerald-600/60">
                        33 3D Spatial Landmarks
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5 pt-1 text-center font-mono">
                      <div className="bg-slate-900/90 p-1.5 rounded border border-slate-800">
                        <div className="text-[9px] text-slate-400 uppercase">Height</div>
                        <div className="text-xs font-bold text-cyan-300">
                          {patientCalibration.body_proportions.estimated_height_cm}cm
                        </div>
                      </div>
                      <div className="bg-slate-900/90 p-1.5 rounded border border-slate-800">
                        <div className="text-[9px] text-slate-400 uppercase">Shoulders</div>
                        <div className="text-xs font-bold text-cyan-300">
                          {(patientCalibration.body_proportions.shoulder_width_m * 100).toFixed(0)}cm
                        </div>
                      </div>
                      <div className="bg-slate-900/90 p-1.5 rounded border border-slate-800">
                        <div className="text-[9px] text-slate-400 uppercase">Pelvis</div>
                        <div className="text-xs font-bold text-cyan-300">
                          {(patientCalibration.body_proportions.hip_width_m * 100).toFixed(0)}cm
                        </div>
                      </div>
                      <div className="bg-slate-900/90 p-1.5 rounded border border-slate-800">
                        <div className="text-[9px] text-slate-400 uppercase">Torso</div>
                        <div className="text-xs font-bold text-cyan-300">
                          {(patientCalibration.body_proportions.torso_height_m * 100).toFixed(0)}cm
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[11px] text-slate-400">
                      Wireframe rendered in 3D viewer matching patient biometrics
                    </span>
                    {onResetCalibration && (
                      <button
                        type="button"
                        onClick={onResetCalibration}
                        className="text-[11px] text-cyan-400 hover:text-cyan-300 flex items-center gap-1 cursor-pointer underline"
                      >
                        <RotateCw className="w-3 h-3" />
                        Retake / Recalibrate Photo
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* --- PHASE 1: INTERACTIVE PAIN LOCALIZATION ON 3D MESH --- */}
            <div className="bg-slate-950/90 border border-cyan-500/40 rounded-2xl p-4 shadow-xl">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-400 font-mono bg-cyan-950/80 px-2.5 py-0.5 rounded-full border border-cyan-800/60 flex items-center gap-1.5">
                  <Sparkles className="w-3 h-3 text-cyan-400" />
                  Step 2: Interactive Pain Localization
                </span>
                <span className="text-[10px] text-slate-400 font-mono">
                  {selectedPoint ? '3D Point Selected ✓' : 'Raycast Surface Pointing'}
                </span>
              </div>
              <h2 className="text-sm font-bold text-white mb-1.5 flex items-center gap-2">
                Point to Any Location on the Patient's Body
              </h2>
              <div className="bg-cyan-950/60 border border-cyan-600/40 rounded-xl p-3 text-xs text-cyan-200/95 leading-relaxed">
                <strong>Operator Directive:</strong> You can click <strong>any point on the patient's body</strong> (muscles, ribs, spine, shins, abdomen, thigh, arms, or joints). The AI automatically recognizes the exact tissue, rules out red flags, decides what questions and tests to perform, and devises an evidence-based treatment plan.
              </div>
            </div>

            {/* If Radiation Line or Multiple Points are Marked: Show Comprehensive Doctor Exam Protocol Ready Card */}
            {painPathAnalysis && selectedPoints && selectedPoints.length > 0 && (
              <div className="bg-gradient-to-b from-slate-900 via-slate-950 to-slate-900 border-2 border-amber-400/90 rounded-2xl p-4 shadow-2xl space-y-3.5 animate-in fade-in zoom-in-95 duration-200">
                <div className="flex items-center justify-between border-b border-amber-500/30 pb-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 bg-amber-500/20 rounded-xl border border-amber-400 text-amber-300">
                      <Zap className="w-5 h-5 text-amber-400 animate-pulse" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-amber-300 bg-amber-950 px-2 py-0.5 rounded border border-amber-700">
                          {painPathAnalysis.is_radiation_line ? 'Pain Radiation Trajectory' : 'Multi-Point Tender Zones'}
                        </span>
                        <span className="text-[10px] text-cyan-300 font-mono">
                          {painPathAnalysis.total_points} Points Marked
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-white mt-0.5">
                        {languageMode === 'hi'
                          ? (painPathAnalysis.pattern_title_hi || painPathAnalysis.pattern_title_en)
                          : painPathAnalysis.pattern_title_en}
                      </h3>
                    </div>
                  </div>
                  {onClearPoints && (
                    <button
                      type="button"
                      onClick={onClearPoints}
                      className="p-1 text-slate-400 hover:text-red-400 rounded transition-colors text-xs flex items-center gap-1 cursor-pointer"
                      title="Clear Marked Points"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span className="text-[10px]">Clear</span>
                    </button>
                  )}
                </div>

                {/* Path Summary */}
                <div className="bg-slate-950/80 p-3 rounded-xl border border-slate-800 text-xs space-y-1">
                  <div className="text-[10px] text-amber-400 font-mono uppercase font-bold">
                    Radiation Summary & Biomechanics
                  </div>
                  <div className="text-slate-200 font-medium leading-relaxed">
                    {languageMode === 'hi'
                      ? (painPathAnalysis.path_summary_hi || painPathAnalysis.path_summary_en)
                      : painPathAnalysis.path_summary_en}
                  </div>
                </div>

                {/* Suspected Diagnoses */}
                {painPathAnalysis.differential_diagnosis && painPathAnalysis.differential_diagnosis.length > 0 && (
                  <div className="bg-cyan-950/40 p-2.5 rounded-xl border border-cyan-500/30 text-xs space-y-1.5">
                    <div className="text-[10px] text-cyan-300 font-mono uppercase font-bold flex items-center justify-between">
                      <span className="flex items-center gap-1">
                        <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                        Suspected Differential Diagnoses
                      </span>
                      <span className="text-[9px] bg-cyan-900/80 text-cyan-200 px-1.5 py-0.2 rounded font-mono">
                        Pattern AI Match
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {painPathAnalysis.differential_diagnosis.map((diff: string, i: number) => (
                        <span
                          key={i}
                          className="text-[11px] bg-slate-900 text-cyan-200 border border-cyan-700/60 px-2 py-0.5 rounded-md font-medium"
                        >
                          {diff}
                        </span>
                      ))}
                    </div>
                    {painPathAnalysis.clinical_pearl && (
                      <div className="text-[11px] text-amber-200/90 bg-amber-950/40 border border-amber-600/30 p-2 rounded-lg mt-1 leading-snug">
                        <span className="font-bold text-amber-300">💡 Clinical Pearl: </span>
                        {painPathAnalysis.clinical_pearl}
                      </div>
                    )}
                  </div>
                )}

                {/* AI Doctor Consultation Protocol Flow Preview */}
                <div className="bg-blue-950/40 border border-blue-500/40 rounded-xl p-3 text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-blue-300 uppercase font-mono flex items-center gap-1.5">
                      👨‍⚕️ Real AI Doctor Examination Protocol:
                    </span>
                    <span className="text-[9px] bg-blue-900/80 text-blue-200 px-1.5 py-0.5 rounded font-mono">
                      4-Phase Clinical Workflow
                    </span>
                  </div>
                  <div className="space-y-1.5 text-[11px] text-slate-300">
                    <div className="flex items-center gap-2">
                      <span className="text-cyan-400 font-bold">1. 👨‍⚕️</span>
                      <span><strong>Dynamic Consultation:</strong> AI-generated questions tailored to the marked 3D point(s) and your answers.</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-red-400 font-bold">2. 🛡️</span>
                      <span><strong>Dynamic Safety Screen:</strong> Region-specific red-flag screening for {painPathAnalysis.primary_region.replace(/_/g, ' ')}.</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-amber-400 font-bold">3. 🏃</span>
                      <span><strong>Real Physical Movement:</strong> MediaPipe live camera kinematics tracking joint range of motion.</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-emerald-400 font-bold">4. 🩺</span>
                      <span><strong>Targeted Tests & Rx:</strong> Dynamic follow-ups, focal palpation, and structured prescription.</span>
                    </div>
                  </div>
                </div>

                {/* Primary Button to Start AI Doctor Exam */}
                <button
                  type="button"
                  onClick={() =>
                    onStartExam({
                      patient_id: patientId,
                      patient_name: patientName,
                      patient_age: patientAge,
                      patient_gender: patientGender,
                      selected_region: painPathAnalysis.primary_region || selectedRegion || 'LUMBAR_SPINE',
                      affected_side: (painPathAnalysis.affected_side as any) || affectedSide,
                      selected_point: selectedPoint,
                      selected_points: selectedPoints,
                      point_analysis: pointAnalysis,
                      pain_path_analysis: painPathAnalysis,
                    })
                  }
                  className="w-full py-3.5 bg-gradient-to-r from-emerald-600 via-cyan-600 to-blue-600 hover:from-emerald-500 hover:via-cyan-500 hover:to-blue-500 text-white font-extrabold text-xs rounded-xl shadow-xl shadow-cyan-950 flex items-center justify-center gap-2.5 transition-all cursor-pointer transform hover:scale-[1.01]"
                >
                  <span className="text-base">🩺</span>
                  <span>{languageMode === 'hi' ? 'डॉक्टर जांच शुरू करें →' : 'Start AI Doctor Examination →'}</span>
                </button>
              </div>
            )}

            {/* If Single 3D Point is Selected (and no radiation path): Show Detailed AI Decision & Treatment Strategy Card */}
            {(!painPathAnalysis || !selectedPoints || selectedPoints.length < 2) && pointAnalysis && selectedPoint && (
              <div className="bg-gradient-to-b from-slate-900 to-slate-950 border-2 border-cyan-400 rounded-2xl p-4 shadow-2xl space-y-3 animate-in fade-in zoom-in-95 duration-200">
                <div className="flex items-center justify-between border-b border-cyan-500/30 pb-2">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 bg-cyan-500/20 rounded-lg border border-cyan-400 text-cyan-300">
                      <Target className="w-4 h-4 animate-pulse" />
                    </div>
                    <div>
                      <span className="text-[9px] font-mono text-cyan-400 font-bold uppercase tracking-wider block">
                        Pinpointed 3D Coordinates [{selectedPoint.x.toFixed(2)}, {selectedPoint.y.toFixed(2)}, {selectedPoint.z.toFixed(2)}]
                      </span>
                      <h3 className="text-xs font-bold text-white">
                        {pointAnalysis.display_name}
                      </h3>
                    </div>
                  </div>
                  {onClearPoint && (
                    <button
                      type="button"
                      onClick={onClearPoint}
                      className="p-1 text-slate-400 hover:text-red-400 rounded transition-colors text-xs flex items-center gap-1"
                      title="Clear Pin"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span className="text-[10px]">Clear</span>
                    </button>
                  )}
                </div>

                {/* Structure and Tissue */}
                {pointAnalysis.anatomical_structures && (
                  <div className="bg-slate-950/80 p-2.5 rounded-xl border border-slate-800 text-xs space-y-0.5">
                    <div className="text-[10px] text-cyan-400 font-mono uppercase font-bold">Identified Tissue & Innervation</div>
                    <div className="text-white font-semibold">{pointAnalysis.anatomical_structures.primary_muscle}</div>
                    <div className="text-[11px] text-slate-400">
                      {pointAnalysis.anatomical_structures.innervation} • {pointAnalysis.anatomical_structures.functional_role}
                    </div>
                  </div>
                )}

                {/* Differential Diagnosis & Clinical Pearl */}
                {(() => {
                  const diffs = pointAnalysis.cloud_ai_insights?.differential_diagnosis || pointAnalysis.clinical_decisions?.differential_diagnosis || [];
                  const pearl = pointAnalysis.cloud_ai_insights?.clinical_pearl || pointAnalysis.clinical_decisions?.clinical_pearl;
                  const modelName = pointAnalysis.cloud_ai_insights?.model_used || 'Clinical Knowledge Engine';

                  if (diffs.length === 0 && !pearl) return null;

                  return (
                    <div className="bg-cyan-950/40 p-2.5 rounded-xl border border-cyan-500/30 text-xs space-y-1.5">
                      <div className="text-[10px] text-cyan-300 font-mono uppercase font-bold flex items-center justify-between">
                        <span className="flex items-center gap-1">
                          <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                          Differential Diagnosis
                        </span>
                        <span className="text-[9px] bg-cyan-900/80 text-cyan-200 px-1.5 py-0.2 rounded font-mono">
                          {modelName}
                        </span>
                      </div>
                      {diffs.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {diffs.map((diff: string, i: number) => (
                            <span key={i} className="text-[11px] bg-slate-900 text-cyan-200 border border-cyan-700/50 px-2 py-0.5 rounded-md">
                              {diff}
                            </span>
                          ))}
                        </div>
                      )}
                      {pearl && (
                        <div className="text-[11px] text-amber-200/90 bg-amber-950/40 border border-amber-600/30 p-2 rounded-lg mt-1 leading-snug">
                          <span className="font-bold text-amber-300">💡 Clinical Pearl: </span>
                          {pearl}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Red Flag Screen */}
                {pointAnalysis.clinical_decisions?.red_flags?.question_en && (
                <div className="bg-red-950/70 border border-red-500/60 rounded-xl p-2.5 text-xs space-y-1.5">
                  <div className="flex items-center justify-between">
                    <div className="text-[10px] font-bold text-red-300 uppercase font-mono flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 text-red-400" />
                      Safety Stop: {pointAnalysis.clinical_decisions.red_flags.condition}
                    </div>
                    <button
                      type="button"
                      onClick={() => playCustomHindiAudio(
                        pointAnalysis.clinical_decisions!.red_flags!.question_hi || pointAnalysis.clinical_decisions!.red_flags!.question_en,
                        pointAnalysis.clinical_decisions!.red_flags!.question_en
                      )}
                      className="p-1 bg-red-900/80 hover:bg-red-800 text-red-200 rounded text-[10px] flex items-center gap-1 transition-colors cursor-pointer"
                      title="Listen with Mithi v2 Flash"
                    >
                      <Volume2 className="w-3 h-3 text-red-300" />
                      <span>{languageMode === 'hi' ? 'सुनें' : 'Listen'}</span>
                    </button>
                  </div>
                  <div className="text-white font-medium text-[11px] leading-snug">
                    "{languageMode === 'hi'
                      ? (pointAnalysis.clinical_decisions.red_flags.question_hi || pointAnalysis.clinical_decisions.red_flags.question_en)
                      : pointAnalysis.clinical_decisions.red_flags.question_en}"
                  </div>
                </div>
                )}

                {/* Diagnostic Interview Questions */}
                {pointAnalysis.clinical_decisions?.diagnostic_questions && pointAnalysis.clinical_decisions.diagnostic_questions.length > 0 && (
                  <div className="bg-slate-950/80 p-2.5 rounded-xl border border-slate-800 text-xs space-y-1.5">
                    <div className="text-[10px] text-cyan-400 font-mono uppercase font-bold flex items-center gap-1">
                      <HelpCircle className="w-3.5 h-3.5 text-cyan-400" />
                      What to Ask the Patient Next:
                    </div>
                    <div className="space-y-1.5">
                      {pointAnalysis.clinical_decisions.diagnostic_questions.map((q, i) => (
                        <div key={i} className="border-l-2 border-cyan-500/40 pl-2 space-y-0.5">
                          <div className="text-[11px] text-slate-200 font-medium">
                            {languageMode === 'hi' ? (q.prompt_hi || q.prompt_en) : q.prompt_en}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Recommended Tests */}
                {pointAnalysis.clinical_decisions?.recommended_tests && pointAnalysis.clinical_decisions.recommended_tests.length > 0 && (
                  <div className="bg-slate-950/80 p-2.5 rounded-xl border border-slate-800 text-xs space-y-1.5">
                    <div className="text-[10px] text-amber-400 font-mono uppercase font-bold flex items-center gap-1">
                      <Activity className="w-3.5 h-3.5 text-amber-400" />
                      Recommended Physical Tests to Perform:
                    </div>
                    <div className="space-y-1">
                      {pointAnalysis.clinical_decisions.recommended_tests.map((t, i) => (
                        <div key={i} className="text-[11px] bg-slate-900/80 p-1.5 rounded-lg border border-slate-800 flex items-start gap-1.5">
                          <span className="text-cyan-400 font-bold">•</span>
                          <div>
                            <span className="text-white font-semibold">{t.title}</span>
                            <p className="text-[10px] text-slate-400 leading-tight mt-0.5">
                              {languageMode === 'hi' ? (t.instruction_hi || t.instruction_en) : t.instruction_en}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Targeted Treatment Plan */}
                {pointAnalysis.clinical_decisions?.treatment_plan && (
                  <div className="bg-emerald-950/50 p-2.5 rounded-xl border border-emerald-500/40 text-xs space-y-1.5">
                    <div className="text-[10px] text-emerald-300 font-mono uppercase font-bold flex items-center gap-1">
                      <CheckCircle className="w-3.5 h-3.5 text-emerald-400" />
                      Tailored Treatment & Rehabilitation Protocol:
                    </div>
                    <div className="text-[11px] space-y-1 text-slate-200">
                      <div>
                        <span className="text-emerald-300 font-semibold">Phase 1 (Immediate Care):</span>{' '}
                        {pointAnalysis.clinical_decisions.treatment_plan.phase1_acute}
                      </div>
                      <div>
                        <span className="text-emerald-300 font-semibold">Phase 2 (Rehab Exercises):</span>{' '}
                        {Array.isArray(pointAnalysis.clinical_decisions.treatment_plan.phase2_rehab)
                          ? pointAnalysis.clinical_decisions.treatment_plan.phase2_rehab.join(' • ')
                          : pointAnalysis.clinical_decisions.treatment_plan.phase2_rehab}
                      </div>
                      {pointAnalysis.clinical_decisions.treatment_plan.phase3_medical && (
                        <div>
                          <span className="text-emerald-300 font-semibold">Phase 3 (Medical Guidance):</span>{' '}
                          {pointAnalysis.clinical_decisions.treatment_plan.phase3_medical}
                        </div>
                      )}
                      {pointAnalysis.clinical_decisions.treatment_plan.recovery_timeline && (
                        <div className="text-[10px] text-emerald-400 font-mono">
                          Expected Recovery Window: {pointAnalysis.clinical_decisions.treatment_plan.recovery_timeline}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Direct Launch Button for this Point */}
                <button
                  type="button"
                  onClick={() =>
                    onStartExam({
                      patient_id: patientId,
                      patient_name: patientName,
                      patient_age: patientAge,
                      patient_gender: patientGender,
                      selected_region: pointAnalysis.region_id,
                      affected_side: pointAnalysis.side === 'BILATERAL' ? 'RIGHT' : pointAnalysis.side,
                      selected_point: selectedPoint,
                      point_analysis: pointAnalysis,
                    })
                  }
                  className="w-full py-3 bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-bold text-xs rounded-xl shadow-lg shadow-cyan-950 flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Launch AI Protocol for {pointAnalysis.display_name} →
                </button>
              </div>
            )}

            {/* Waiting Prompt & Optional Manual Region Override (Only shown when no 3D point is selected yet) */}
            {(!pointAnalysis || !selectedPoint) && (!selectedPoints || selectedPoints.length === 0) && (
              <div className="bg-slate-950/90 border border-amber-500/40 rounded-2xl p-4 shadow-lg space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
                    <Target className="w-3.5 h-3.5 text-amber-400" />
                    Awaiting 3D Point Selection
                  </span>
                  <span className="text-[10px] font-mono text-slate-400 bg-slate-900 px-2 py-0.5 rounded border border-slate-800">
                    No Point Pinned
                  </span>
                </div>

                <div className="text-xs text-slate-200 leading-relaxed bg-slate-900/90 border border-slate-800 rounded-xl p-3">
                  Click any painful spot or draw a radiation line on the <strong>3D body mesh</strong> on the right. Diagnostic questions and movement protocols will start automatically based on the selected point(s).
                </div>

                <button
                  type="button"
                  onClick={() => setShowManualRegions(!showManualRegions)}
                  className="w-full py-2 px-3 bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-slate-200 border border-slate-800 rounded-lg text-[11px] font-mono flex items-center justify-between cursor-pointer"
                >
                  <span>Manual Region Override (Optional)</span>
                  {showManualRegions ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              </div>
            )}

            {/* Quick 1-Click Anatomical Target Grid (Optional collapsed override) */}
            {showManualRegions && (
            <div className="space-y-2">
              <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center justify-between">
                <span>Manual Anatomical Region Launch:</span>
                <span className="text-[10px] text-cyan-400 font-mono">1-Click Override</span>
              </div>

              <div className="grid grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                {[
                  { id: 'RIGHT_KNEE', label: 'Right Knee Joint', side: 'RIGHT' as const, sub: 'Ottawa Knee Protocol' },
                  { id: 'LEFT_KNEE', label: 'Left Knee Joint', side: 'LEFT' as const, sub: 'Ottawa Knee Protocol' },
                  { id: 'RIGHT_SHOULDER', label: 'Right Shoulder', side: 'RIGHT' as const, sub: 'Rotator Cuff Protocol' },
                  { id: 'LEFT_SHOULDER', label: 'Left Shoulder', side: 'LEFT' as const, sub: 'Rotator Cuff Protocol' },
                  { id: 'RIGHT_ELBOW', label: 'Right Elbow Joint', side: 'RIGHT' as const, sub: 'Epicondyle Protocol' },
                  { id: 'LEFT_ELBOW', label: 'Left Elbow Joint', side: 'LEFT' as const, sub: 'Epicondyle Protocol' },
                  { id: 'RIGHT_WRIST', label: 'Right Wrist & Hand', side: 'RIGHT' as const, sub: 'Carpal Tunnel Protocol' },
                  { id: 'LEFT_WRIST', label: 'Left Wrist & Hand', side: 'LEFT' as const, sub: 'Carpal Tunnel Protocol' },
                  { id: 'RIGHT_HIP', label: 'Right Hip & Pelvis', side: 'RIGHT' as const, sub: 'Trendelenburg Protocol' },
                  { id: 'LEFT_HIP', label: 'Left Hip & Pelvis', side: 'LEFT' as const, sub: 'Trendelenburg Protocol' },
                  { id: 'RIGHT_ANKLE', label: 'Right Ankle & Foot', side: 'RIGHT' as const, sub: 'Ottawa Ankle Protocol' },
                  { id: 'LEFT_ANKLE', label: 'Left Ankle & Foot', side: 'LEFT' as const, sub: 'Ottawa Ankle Protocol' },
                  { id: 'LUMBAR_SPINE', label: 'Lumbar Spine (Low Back)', side: 'RIGHT' as const, sub: 'Sciatica Protocol' },
                  { id: 'CERVICAL_SPINE', label: 'Cervical Spine (Neck)', side: 'RIGHT' as const, sub: 'Radiculopathy Protocol' },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (onSelectRegion) {
                        onSelectRegion(item.id, item.side);
                      }
                      onStartExam({
                        patient_id: patientId,
                        patient_name: patientName,
                        patient_age: patientAge,
                        patient_gender: patientGender,
                        selected_region: item.id,
                        affected_side: item.side,
                      });
                    }}
                    className={`text-left p-2.5 rounded-xl border text-xs transition-all cursor-pointer ${
                      selectedRegion === item.id
                        ? 'bg-cyan-950/90 border-cyan-400 text-cyan-200 shadow-md shadow-cyan-950'
                        : 'bg-slate-900/90 border-slate-800 text-slate-300 hover:border-cyan-500/60 hover:text-white'
                    }`}
                  >
                    <div className="font-bold">{item.label}</div>
                    <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                      {item.sub}
                    </div>
                  </button>
                ))}
              </div>
            </div>
            )}

            {/* Non-blocking Patient Demographics (Collapsible) */}
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
              <button
                type="button"
                onClick={() => setShowDemographics(!showDemographics)}
                className="w-full flex items-center justify-between text-xs text-slate-300 hover:text-white cursor-pointer"
              >
                <span className="flex items-center gap-1.5 font-semibold">
                  <User className="w-3.5 h-3.5 text-cyan-400" />
                  Patient: <span className="text-white font-mono">{patientId}</span> • {patientName} ({patientAge}y, {patientGender})
                </span>
                <span className="text-[10px] text-cyan-400 underline font-mono">
                  {showDemographics ? 'Hide Details' : 'Edit Demographics'}
                </span>
              </button>

              {showDemographics && (
                <div className="grid grid-cols-2 gap-2.5 pt-3 mt-3 border-t border-slate-800/80">
                  <div>
                    <label className="text-[10px] font-semibold text-slate-400 uppercase block mb-1">
                      Patient ID
                    </label>
                    <input
                      type="text"
                      value={patientId}
                      onChange={(e) => setPatientId(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-semibold text-slate-400 uppercase block mb-1">
                      Patient Name
                    </label>
                    <input
                      type="text"
                      value={patientName}
                      onChange={(e) => setPatientName(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-semibold text-slate-400 uppercase block mb-1">
                      Age
                    </label>
                    <input
                      type="number"
                      value={patientAge}
                      onChange={(e) => setPatientAge(Number(e.target.value))}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-semibold text-slate-400 uppercase block mb-1">
                      Gender
                    </label>
                    <select
                      value={patientGender}
                      onChange={(e) => setPatientGender(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-white"
                    >
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* === SCREEN 2: ACTIVE EXAMINATION CONTROLLER === */}
        {examination && (
          <div className="space-y-4">
            {/* --- ANATOMICAL REGION IDENTIFIED HERO BANNER --- */}
            <div className="identified-hero-banner">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-3 h-3 rounded-full bg-emerald-400 animate-pulse" />
                  <div>
                    <div className="text-[10px] uppercase font-bold text-cyan-400 font-mono tracking-wider">
                      ✓ Anatomical Region Identified & Engaged
                    </div>
                    <div className="text-sm font-extrabold text-white">
                      {examination.affected_side} {examination.selected_region.replace('_', ' ')}
                    </div>
                  </div>
                </div>
                <span className="text-[10px] bg-cyan-950 text-cyan-300 border border-cyan-700/60 px-2.5 py-1 rounded-full font-mono font-bold">
                  {examination.protocol_name}
                </span>
              </div>
            </div>

            {/* Examination Progress Header */}
            <div className="bg-slate-950 rounded-xl p-3 border border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-300">
                  Step {examination.current_step_index} of {examination.total_steps}
                </span>
                <span className="text-[11px] font-mono font-bold text-cyan-400 uppercase bg-cyan-950/60 px-2 py-0.5 rounded border border-cyan-800/40">
                  Phase: {currentStep?.phase || 'COMPLETE'}
                </span>
              </div>
              {examination.workflow_state?.state_display && (
                <div className="flex items-center justify-between text-[10px] bg-slate-900/90 border border-slate-800 rounded-lg px-2.5 py-1">
                  <span className="text-emerald-300 font-bold font-mono">
                    Pipeline: {examination.workflow_state.state_display.title}
                  </span>
                  <span className="text-slate-400 font-mono">
                    Loop {examination.workflow_state.loop_count}/{examination.workflow_state.max_loops}
                  </span>
                </div>
              )}
              <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden">
                <div
                  className="bg-gradient-to-r from-cyan-500 to-blue-500 h-full transition-all duration-500"
                  style={{
                    width: `${(examination.current_step_index / examination.total_steps) * 100}%`,
                  }}
                />
              </div>
            </div>

            {/* --- EMERGENCY SAFETY ALERT BANNER (IF RED FLAG TRIGGERED) --- */}
            {examination.urgent_referral && (
              <div className="bg-red-950/90 border-2 border-red-500 rounded-xl p-4 shadow-2xl animate-pulse">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="w-6 h-6 text-red-400 flex-shrink-0 mt-0.5" />
                  <div className="space-y-2">
                    <h3 className="text-sm font-bold text-red-200 uppercase tracking-wide">
                      CRITICAL SAFETY STOP: Urgent Clinician Referral Triggered
                    </h3>
                    <p className="text-xs text-red-300 leading-relaxed">
                      {examination.urgent_referral_reason}
                    </p>
                    <div className="bg-red-900/60 border border-red-700/60 p-2.5 rounded-lg text-xs text-red-200">
                      <strong>AI Directive to Operator:</strong> Cease all provocative active range of motion and weight-bearing testing immediately to prevent physical harm. Expedite immediate clinician evaluation.
                    </div>
                    <button
                      onClick={onOpenReport}
                      className="mt-2 px-3 py-1.5 bg-red-600 hover:bg-red-500 text-white font-bold text-xs rounded-lg shadow transition-colors flex items-center gap-1.5"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      View Emergency Referral Documentation
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* --- COMPLETED BANNER & INSTANT INLINE PRESCRIPTION & EXERCISES --- */}
            {examination.status === 'COMPLETED' && !examination.urgent_referral && (
              <div className="bg-gradient-to-b from-slate-900 via-slate-950 to-slate-900 border-2 border-emerald-500 rounded-2xl p-4 space-y-4 shadow-2xl animate-in fade-in zoom-in-95">
                {/* Header Status */}
                <div className="flex items-center justify-between border-b border-emerald-500/30 pb-2.5">
                  <div className="flex items-center gap-2 text-emerald-300 font-bold text-sm">
                    <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                    <span>Physical Examination Protocol Completed!</span>
                  </div>
                  <span className="text-[10px] bg-emerald-900/90 text-emerald-200 px-2.5 py-0.5 rounded-full font-mono font-bold border border-emerald-600">
                    Rx Ready
                  </span>
                </div>

                {/* Primary Diagnosis Callout */}
                <div className="bg-emerald-950/70 border border-emerald-500/60 rounded-xl p-3 space-y-1">
                  <span className="text-[10px] uppercase font-bold text-emerald-400 font-mono tracking-wider block">
                    🎯 AI Synthesized Clinical Diagnosis (अंतिम रोग निदान)
                  </span>
                  <h3 className="text-sm font-extrabold text-white leading-snug">
                    {completedReport?.prescription?.clinical_diagnosis || `${examination.affected_side} ${examination.selected_region.replace('_', ' ')} Strain & Mechanical Overload`}
                  </h3>
                </div>

                {/* Action CTA: Open Full Report */}
                <button
                  type="button"
                  onClick={onOpenReport}
                  className="w-full py-3 bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 hover:from-emerald-500 hover:via-teal-500 hover:to-cyan-500 text-white font-extrabold text-xs uppercase tracking-wider rounded-xl shadow-lg shadow-emerald-950/60 flex items-center justify-center gap-2 transition-all cursor-pointer transform hover:scale-[1.01]"
                >
                  <FileText className="w-4 h-4" />
                  <span>📄 Open Full Screen Report & Print (पूरी पर्ची देखें व प्रिंट करें) →</span>
                </button>

                {/* Section 1: Prescribed Medications Instant Preview */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs border-b border-slate-800 pb-1.5">
                    <span className="font-bold text-emerald-300 flex items-center gap-1.5 uppercase font-mono text-[11px]">
                      <Pill className="w-3.5 h-3.5 text-emerald-400" />
                      1. Prescribed Medications (निर्धारित दवाइयां)
                    </span>
                    <span className="text-[10px] bg-emerald-950 text-emerald-300 border border-emerald-800 px-2 py-0.5 rounded font-mono">
                      {completedReport?.prescription?.medications?.length || 0} Meds
                    </span>
                  </div>

                  {loadingCompletedReport ? (
                    <div className="p-3 text-center text-xs text-slate-400 italic">
                      Loading pharmacological prescription...
                    </div>
                  ) : completedReport?.prescription?.medications && completedReport.prescription.medications.length > 0 ? (
                    <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                      {completedReport.prescription.medications.map((med, idx) => (
                        <div key={idx} className="bg-slate-900/90 border border-slate-800 rounded-xl p-2.5 text-xs space-y-1.5">
                          <div className="flex items-start justify-between gap-1">
                            <div className="font-bold text-white flex items-center gap-1.5">
                              <span className="w-4 h-4 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-600 text-[10px] flex items-center justify-center flex-shrink-0">
                                {idx + 1}
                              </span>
                              <span>{med.name}</span>
                            </div>
                            <span className="text-[10px] bg-slate-800 text-emerald-300 px-1.5 py-0.5 rounded font-mono font-bold flex-shrink-0">
                              {med.duration}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-cyan-300 bg-slate-950 px-2 py-1 rounded">
                            <span>मात्रा: {med.dosage}</span>
                            <span className="font-semibold text-amber-300">{med.frequency}</span>
                          </div>
                          {med.how_to_use && (
                            <p className="text-[11px] text-slate-300 font-hindi leading-snug pt-0.5">
                              {med.how_to_use}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-3 text-center text-xs text-slate-400 italic">
                      Click the button above to view full prescription.
                    </div>
                  )}
                </div>

                {/* Section 2: Prescribed Physiotherapy Exercises Instant Preview */}
                <div className="space-y-2 pt-1 border-t border-slate-800">
                  <div className="flex items-center justify-between text-xs border-b border-slate-800 pb-1.5">
                    <span className="font-bold text-cyan-300 flex items-center gap-1.5 uppercase font-mono text-[11px]">
                      <Dumbbell className="w-3.5 h-3.5 text-cyan-400" />
                      2. Prescribed Exercises (कसरत व व्यायाम)
                    </span>
                    <span className="text-[10px] bg-cyan-950 text-cyan-300 border border-cyan-800 px-2 py-0.5 rounded font-mono">
                      {completedReport?.prescription?.exercises?.length || 0} Exercises
                    </span>
                  </div>

                  {loadingCompletedReport ? (
                    <div className="p-3 text-center text-xs text-slate-400 italic">
                      Loading exercise protocol...
                    </div>
                  ) : completedReport?.prescription?.exercises && completedReport.prescription.exercises.length > 0 ? (
                    <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                      {completedReport.prescription.exercises.map((ex, idx) => (
                        <div key={idx} className="bg-slate-900/90 border border-slate-800 rounded-xl p-2.5 text-xs space-y-1.5">
                          <div className="flex items-start justify-between gap-1">
                            <div className="font-bold text-white flex items-center gap-1.5">
                              <span className="w-4 h-4 rounded-full bg-cyan-950 text-cyan-300 border border-cyan-600 text-[10px] flex items-center justify-center flex-shrink-0">
                                {idx + 1}
                              </span>
                              <span>{ex.name}</span>
                            </div>
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-amber-300 bg-slate-950 px-2 py-1 rounded font-mono">
                            <span>{ex.sets_reps}</span>
                            <span className="text-cyan-300">{ex.frequency}</span>
                          </div>
                          {ex.how_to_perform && (
                            <p className="text-[11px] text-slate-300 font-hindi leading-snug pt-0.5">
                              {ex.how_to_perform}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-3 text-center text-xs text-slate-400 italic">
                      Click the button above to view full exercise guidelines.
                    </div>
                  )}
                </div>

                {/* Secondary CTA Button at bottom */}
                <button
                  type="button"
                  onClick={onOpenReport}
                  className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-700/60 font-bold text-xs rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Printable Prescription Window (प्रिंट विंडो खोलें)</span>
                </button>

                {/* Practitioner Verification & Follow-Up Assessment */}
                {onPractitionerVerify && (
                  <PractitionerVerificationPanel
                    defaultImpression={
                      completedReport?.prescription?.clinical_diagnosis ||
                      `${examination.affected_side} ${examination.selected_region.replace('_', ' ')}`
                    }
                    defaultPlan={
                      completedReport?.prescription?.follow_up_advice ||
                      'Continue prescribed medications and targeted rehabilitation exercises.'
                    }
                    existingVerification={examination.practitioner_verification}
                    onVerify={onPractitionerVerify}
                    isSubmitting={isSubmitting}
                  />
                )}

                {onScheduleFollowUp && (
                  <FollowUpPanel
                    followUpPlan={examination.follow_up_plan}
                    onSchedule={onScheduleFollowUp}
                    isSubmitting={isSubmitting}
                  />
                )}
              </div>
            )}

            {/* --- QUALITY CONTROL, OPERATOR VALIDATION & ASSESSMENT DECISION --- */}
            {examination.measurements && examination.measurements.length > 0 && (
              <div className="space-y-3">
                <QualityControlPanel
                  measurement={examination.measurements[examination.measurements.length - 1]}
                  qualityScore={examination.workflow_state?.quality_scores?.slice(-1)[0]}
                />
                {onValidateMeasurement && (
                  <OperatorValidationPanel
                    measurement={examination.measurements[examination.measurements.length - 1]}
                    existingValidation={examination.operator_validation}
                    onValidate={onValidateMeasurement}
                    isSubmitting={isSubmitting}
                  />
                )}
              </div>
            )}

            {((examination.measurements && examination.measurements.length > 0) ||
              examination.status === 'COMPLETED') &&
              onEvaluateAssessment && (
                <AssessmentDecisionPanel
                  decision={examination.assessment_decision}
                  onEvaluate={onEvaluateAssessment}
                  onOpenReport={onOpenReport}
                  isSubmitting={isSubmitting}
                />
              )}

            {/* --- 🧠 CONSULTATION CLINICAL MEMORY & PREVIOUS KNOWLEDGE PANEL --- */}
            {examination && (
              <div className="bg-slate-950/95 border border-indigo-500/40 rounded-xl p-3.5 shadow-xl space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 bg-indigo-950 border border-indigo-500/40 rounded-xl text-indigo-400">
                      <Brain className="w-4 h-4 animate-pulse" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-white flex items-center gap-2">
                        <span>{languageMode === 'hi' ? 'AI क्लिनिकल मेमोरी व पूर्व ज्ञान' : 'AI Clinical Memory & History'}</span>
                        <span className="text-[10px] bg-indigo-950 text-indigo-300 border border-indigo-800/80 px-2 py-0.5 rounded-full font-mono">
                          {consultationHistory.completedStepsCount} / {consultationHistory.totalStepsCount} Steps Logged
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-snug mt-0.5">
                        {languageMode === 'hi'
                          ? consultationHistory.contextSummaryHi
                          : consultationHistory.contextSummaryEn}
                      </p>
                    </div>
                  </div>

                  {consultationHistory.completedStepsCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowHistoryPanel(!showHistoryPanel)}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-semibold border border-slate-700 transition-colors flex-shrink-0"
                      title="पिछली सभी बातचीत और मरीज के जवाब देखें"
                    >
                      <History className="w-3.5 h-3.5 text-indigo-400" />
                      <span>{showHistoryPanel ? 'इतिहास छिपाएं' : 'पिछला इतिहास'}</span>
                      {showHistoryPanel ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    </button>
                  )}
                </div>

                {/* Expandable Consultation History Timeline */}
                {showHistoryPanel && consultationHistory.historyItems.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-slate-800 space-y-2 max-h-56 overflow-y-auto pr-1">
                    {consultationHistory.historyItems.map((item) => (
                      <div
                        key={item.stepIndex}
                        className="bg-slate-900/90 border border-slate-800 rounded-lg p-2.5 text-xs space-y-1.5"
                      >
                        <div className="flex items-center justify-between text-[10px] text-indigo-300 font-mono">
                          <span className="font-bold">कदम {item.stepIndex}: {item.title}</span>
                          <span className="bg-slate-800 px-1.5 py-0.5 rounded text-slate-400">{item.phase}</span>
                        </div>
                        <div className="text-slate-200 font-medium text-[11px] leading-relaxed">
                          Q: "{item.questionHi || item.questionEn}"
                        </div>
                        <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-800/60">
                          <span className="text-emerald-400 font-bold flex items-center gap-1 text-[11px]">
                            <CheckCircle2 className="w-3 h-3" />
                            {item.answerSummary}
                          </span>
                          {item.spokenTranscript && (
                            <span className="text-[11px] text-amber-300/90 italic truncate max-w-[220px]" title={item.spokenTranscript}>
                              🗣️ "{item.spokenTranscript}"
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* --- ACTIVE STEP CARD (AI DIRECTIVE & QUESTION) --- */}
            {examination.status === 'ACTIVE' && currentStep && (
              <form onSubmit={handleFormSubmit} className="space-y-4">
                {/* 0. Optional Banner: Switch Exam if operator marked a new area on the 3D mesh */}
                {selectedPoints && selectedPoints.length > 0 && painPathAnalysis && painPathAnalysis.primary_region && painPathAnalysis.primary_region !== examination.selected_region && (
                  <div className="bg-amber-950/90 border-2 border-amber-500 rounded-xl p-3 shadow-xl flex items-center justify-between gap-3 animate-in fade-in">
                    <div>
                      <div className="text-xs font-bold text-white flex items-center gap-1.5">
                        <span className="text-amber-400">⚡</span>
                        <span>New Area Marked: {painPathAnalysis.pattern_title_en || painPathAnalysis.primary_region.replace('_', ' ')}</span>
                      </div>
                      <div className="text-[10px] text-amber-300/80 mt-0.5">
                        Current exam is on {examination.selected_region.replace('_', ' ')}. Switch AI Doctor exam to this new area?
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onStartExam({
                          patient_id: examination.patient_id,
                          patient_name: examination.patient_name || patientName,
                          patient_age: examination.patient_age || patientAge,
                          patient_gender: examination.patient_gender || patientGender,
                          selected_region: painPathAnalysis.primary_region || 'LUMBAR_SPINE',
                          affected_side: (painPathAnalysis.affected_side as any) || affectedSide,
                          selected_point: selectedPoint,
                          selected_points: selectedPoints,
                          point_analysis: pointAnalysis,
                          pain_path_analysis: painPathAnalysis,
                        })
                      }
                      className="px-3 py-1.5 bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 text-white font-bold text-xs rounded-lg transition-all flex items-center gap-1.5 cursor-pointer flex-shrink-0 shadow"
                    >
                      <span>Switch Area →</span>
                    </button>
                  </div>
                )}
                {/* 1. Step Title & Operator Directive */}
                <div className="bg-slate-950/90 border border-cyan-500/40 rounded-xl p-4 shadow-lg space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-400 font-mono">
                      Step {currentStep.step_index}: {currentStep.phase}
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono">
                      Action: {currentStep.action_type}
                    </span>
                  </div>

                  {/* Doctor Consultation Persona Banner (Real Doctor Demeanor) */}
                  {(currentStep.step_id.includes('DOCTOR_CONSULTATION') ||
                    currentStep.title.toLowerCase().includes('consultation') ||
                    currentStep.phase === 'LOCALIZATION') && (
                    <div className="bg-gradient-to-r from-blue-950 via-slate-900 to-cyan-950 border-2 border-cyan-400 rounded-xl p-3 shadow-lg flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-cyan-500/20 border border-cyan-400 flex items-center justify-center text-xl shadow-inner flex-shrink-0">
                        👨‍⚕️
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between">
                          <span className="text-[9px] font-mono font-bold uppercase tracking-wider text-cyan-300 bg-cyan-950 px-2 py-0.5 rounded border border-cyan-800">
                            AI Doctor Consultation • डॉक्टर परामर्श
                          </span>
                          <span className="text-[10px] text-emerald-400 font-bold flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                            Doctor Speaking
                          </span>
                        </div>
                        <h4 className="text-xs font-bold text-white mt-0.5">
                          Dr. AI Orthopedic Consultant (वरिष्ठ अस्थिरोग विशेषज्ञ)
                        </h4>
                      </div>
                    </div>
                  )}

                  {/* Real Physical Movement Kinematics Banner */}
                  {(currentStep.action_type === 'VIDEO_MOVEMENT' ||
                    currentStep.title.toLowerCase().includes('movement') ||
                    currentStep.title.toLowerCase().includes('arom')) && (
                    <div className="bg-gradient-to-r from-amber-950/80 via-slate-900 to-amber-950/60 border-2 border-amber-500/80 rounded-xl p-3 shadow-lg flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-400 flex items-center justify-center text-xl shadow-inner flex-shrink-0">
                        🏃
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between">
                          <span className="text-[9px] font-mono font-bold uppercase tracking-wider text-amber-300 bg-amber-950 px-2 py-0.5 rounded border border-amber-800">
                            Physical Movement Test • शारीरिक हलचल परीक्षण
                          </span>
                          <span className="text-[10px] text-cyan-400 font-bold flex items-center gap-1">
                            <Activity className="w-3 h-3 text-cyan-400 animate-pulse" />
                            MediaPipe Active
                          </span>
                        </div>
                        <h4 className="text-xs font-bold text-white mt-0.5">
                          Real-time Joint Motion Tracking & ROM Analysis
                        </h4>
                      </div>
                    </div>
                  )}

                  <h3 className="text-sm font-bold text-white">
                    {currentStep.title}
                  </h3>

                  {/* Context Continuity Notice (Shows AI knowledge of prior question/answer) */}
                  {consultationHistory.completedStepsCount > 0 && (
                    <div className="bg-indigo-950/40 border border-indigo-500/30 rounded-lg px-3 py-1.5 text-[11px] text-indigo-300 flex items-center gap-2">
                      <Brain className="w-3.5 h-3.5 text-indigo-400 flex-shrink-0" />
                      <span>
                        <strong>पूर्व संदर्भ (Prior Context):</strong>{' '}
                        {consultationHistory.historyItems[consultationHistory.historyItems.length - 1]?.answerSummary}
                      </span>
                    </div>
                  )}

                  {/* Operator Directive */}
                  <div className="bg-blue-950/40 border border-blue-600/30 rounded-lg p-3">
                    <div className="text-[11px] font-bold text-blue-400 uppercase tracking-wide mb-1 flex items-center gap-1">
                      <ShieldAlert className="w-3.5 h-3.5" />
                      AI Directive for Operator (ऑपरेटर निर्देश):
                    </div>
                    <p className="text-xs text-blue-200/90 leading-relaxed">
                      {currentStep.operator_instruction}
                    </p>
                  </div>

                  {/* Patient Question (Hindi OR English with Mithi v2 Flash Indian Female Voice) */}
                  {currentStep.patient_question && (
                    <div className="bg-slate-900/95 border-2 border-amber-500/40 rounded-xl p-3.5 shadow-lg space-y-2.5">
                      <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 pb-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-bold text-amber-400 uppercase tracking-wide flex items-center gap-1.5">
                            <span className="inline-block w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                            {languageMode === 'hi' ? 'मरीज से पूछें:' : 'Ask Patient:'}
                          </span>
                          <span className="text-[10px] bg-amber-950/80 text-amber-300 border border-amber-800/80 px-2 py-0.5 rounded-full font-mono flex items-center gap-1">
                            <span>🇮🇳</span> {detectedVoiceLabel}
                          </span>
                        </div>

                        {/* Mithi v2 Flash Audio Control (Active Language: Hindi OR English) */}
                        <div className="flex items-center gap-1.5">
                          {isSpeaking ? (
                            <button
                              type="button"
                              onClick={handleStopAudio}
                              className="flex items-center gap-1.5 px-3 py-1 bg-red-950 hover:bg-red-900 text-red-300 border border-red-700/80 rounded-lg text-xs font-semibold shadow transition-all animate-pulse cursor-pointer"
                              title={languageMode === 'hi' ? 'आवाज़ रोकें' : 'Stop Speaking'}
                            >
                              <VolumeX className="w-3.5 h-3.5 text-red-400" />
                              <span>{languageMode === 'hi' ? 'रोकें' : 'Stop'}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => playQuestionAudio(languageMode)}
                              className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-bold shadow-md transition-all active:scale-95 cursor-pointer ${
                                languageMode === 'hi'
                                  ? 'bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 text-white border border-amber-400/50'
                                  : 'bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white border border-cyan-400/50'
                              }`}
                              title="Listen in Mithi v2 Flash Indian Female Voice"
                            >
                              <Volume2 className="w-3.5 h-3.5" />
                              <span>{languageMode === 'hi' ? '🇮🇳 हिंदी में सुनें' : '🔊 Listen (EN)'}</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Display Question strictly in the selected language (Hindi OR English) */}
                      {(() => {
                        const hindiText = getHindiQuestion(currentStep.step_id, currentStep.patient_question_hi);
                        if (languageMode === 'hi') {
                          return (
                            <blockquote className="text-sm font-medium text-amber-200 border-l-4 border-amber-400 pl-3 py-1.5 leading-relaxed bg-amber-950/20 rounded-r-lg">
                              "{hindiText || currentStep.patient_question}"
                            </blockquote>
                          );
                        }
                        return (
                          <div className="text-[13px] font-medium text-slate-100 pl-3 py-1.5 border-l-4 border-cyan-500/70 bg-cyan-950/20 rounded-r-lg">
                            "{currentStep.patient_question}"
                          </div>
                        );
                      })()}

                      {/* --- Patient Voice Answer & Real-time Editable Transcript --- */}
                      <div className="bg-slate-950/95 border border-cyan-500/30 rounded-xl p-3 space-y-2 mt-3 pt-3 border-t border-slate-800">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-cyan-300 flex items-center gap-1.5">
                            <Mic className="w-3.5 h-3.5 text-cyan-400" />
                            <span>{languageMode === 'hi' ? 'मरीज की आवाज़ सुनें' : 'Patient Voice Answer'}</span>
                          </span>

                          <div className="flex items-center gap-2">
                            {isListeningPatient ? (
                              <button
                                type="button"
                                onClick={handleToggleListenPatient}
                                className="flex items-center gap-1.5 px-3 py-1 bg-red-600 hover:bg-red-500 text-white rounded-lg text-xs font-bold animate-pulse shadow-md transition-all"
                                title="सुनना समाप्त करें (Stop Listening)"
                              >
                                <span className="w-2 h-2 rounded-full bg-white animate-ping" />
                                <MicOff className="w-3.5 h-3.5" />
                                <span>⏹ बोलना समाप्त (Done)</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={handleToggleListenPatient}
                                className="flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white rounded-lg text-xs font-bold shadow-md transition-all active:scale-95"
                                title="मरीज के उत्तर को आवाज़ से सुनें और टाइप करें"
                              >
                                <Mic className="w-3.5 h-3.5" />
                                <span>🎤 मरीज की आवाज़ सुनें (Listen)</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Listening Radar / Pulse Bar */}
                        {isListeningPatient && (
                          <div className="flex items-center gap-2 px-2.5 py-1.5 bg-cyan-950/70 border border-cyan-500/40 rounded-lg text-xs text-cyan-200 animate-pulse">
                            <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping" />
                            <span>
                              {languageMode === 'hi'
                                ? '🔴 माइक चालू है: मरीज हिंदी में अपना जवाब बोलें...'
                                : '🔴 Microphone listening: Patient speaking...'}
                            </span>
                          </div>
                        )}

                        {/* Auto-detected intent banner */}
                        {autoDetectedPill && (
                          <div className="flex items-center gap-1.5 px-2.5 py-1 bg-emerald-950/80 border border-emerald-500/40 rounded-lg text-[11px] text-emerald-300">
                            <Sparkles className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
                            <span><strong>AI Auto-Recognized:</strong> {autoDetectedPill}</span>
                          </div>
                        )}

                        {/* Editable Live Transcript Area */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[10px] text-slate-400">
                            <span className="flex items-center gap-1 text-slate-300">
                              <Edit3 className="w-3 h-3 text-amber-400" />
                              मरीज का बोला गया जवाब (Editable Transcript):
                            </span>
                            {patientTranscript && (
                              <button
                                type="button"
                                onClick={handleClearTranscript}
                                className="text-red-400 hover:text-red-300 flex items-center gap-0.5 text-[10px]"
                                title="ट्रांसक्रिप्ट हटाएं"
                              >
                                <Trash2 className="w-2.5 h-2.5" />
                                साफ़ करें (Clear)
                              </button>
                            )}
                          </div>

                          <textarea
                            value={patientTranscript}
                            onChange={(e) => {
                              const val = e.target.value;
                              setPatientTranscript(val);
                              if (currentStep) {
                                const parsed = parsePatientSpokenIntent(val, currentStep);
                                applySmartIntent(parsed);
                              }
                            }}
                            rows={2}
                            placeholder={
                              languageMode === 'hi'
                                ? 'मरीज के बोलने पर शब्द यहाँ स्वतः टाइप होंगे... (यदि कोई गलती हो तो आप यहाँ क्लिक करके सुधार सकते हैं)'
                                : 'Spoken words appear here in real-time... (Click to edit or correct any mistake)'
                            }
                            className="w-full bg-slate-900 border border-slate-700 focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 rounded-lg p-2.5 text-xs text-slate-100 placeholder-slate-500 resize-none transition-all leading-relaxed"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* 2. Operator Response Controls */}
                <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-4 space-y-4">
                  <div className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                    {languageMode === 'hi' ? 'मरीज का उत्तर चुनें:' : 'Operator Input Response:'}
                  </div>

                  {/* Case A: QUESTION_BOOLEAN */}
                  {currentStep.action_type === 'QUESTION_BOOLEAN' && (
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setBooleanResponse(false)}
                        className={`p-3 rounded-xl border text-xs font-bold transition-all flex flex-col items-center justify-center gap-1 cursor-pointer ${
                          booleanResponse === false
                            ? 'bg-emerald-950 border-emerald-500 text-emerald-200 shadow-lg'
                            : 'bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-600'
                        }`}
                      >
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        <span>{languageMode === 'hi' ? 'नहीं / सामान्य' : 'NO / NEGATIVE'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setBooleanResponse(true)}
                        className={`p-3 rounded-xl border text-xs font-bold transition-all flex flex-col items-center justify-center gap-1 cursor-pointer ${
                          booleanResponse === true
                            ? 'bg-red-950 border-red-500 text-red-200 shadow-lg'
                            : 'bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-600'
                        }`}
                      >
                        <AlertTriangle className="w-4 h-4 text-red-400" />
                        <span>{languageMode === 'hi' ? 'हाँ / सकारात्मक' : 'YES / POSITIVE'}</span>
                      </button>
                    </div>
                  )}

                  {/* Case B: QUESTION_CHOICE (Hindi OR English) */}
                  {currentStep.action_type === 'QUESTION_CHOICE' && currentStep.input_config?.choices && (
                    <div className="space-y-2">
                      {currentStep.input_config.choices.map((choice) => (
                        <button
                          key={choice.value}
                          type="button"
                          onClick={() => setSelectedChoice(choice.value)}
                          className={`w-full text-left p-3 rounded-lg border text-xs transition-all cursor-pointer ${
                            selectedChoice === choice.value
                              ? 'bg-cyan-950/80 border-cyan-400 text-cyan-200 shadow-md'
                              : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                          }`}
                        >
                          <div className="font-semibold">
                            {languageMode === 'hi' ? (choice.label_hi || choice.label) : choice.label}
                          </div>
                          {choice.zone && (
                            <div className="text-[10px] text-cyan-400/80 font-mono mt-0.5">
                              Mesh Zone: {choice.zone}
                            </div>
                          )}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Case C: VIDEO_MOVEMENT (MediaPipe Active ROM) */}
                  {currentStep.action_type === 'VIDEO_MOVEMENT' && (
                    <div className="space-y-3">
                      <div className="bg-slate-900 border border-slate-700/80 rounded-lg p-3 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
                            <Video className="w-4 h-4 text-cyan-400" />
                            Motion Capture & Landmark Tracking
                          </span>
                          <span className="text-[10px] font-mono text-slate-400">
                            Required: {currentStep.input_config?.target_duration_sec || 8}s {currentStep.input_config?.plane || 'SAGITTAL'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400">
                          {currentStep.input_config?.camera_guidance || 'Position camera at 90 degrees to patient.'}
                        </p>
                      </div>

                      {/* Video capture / test buttons */}
                      <div className="grid grid-cols-2 gap-2">
                        {!isRecording ? (
                          <button
                            type="button"
                            onClick={handleStartWebcam}
                            className="py-2.5 px-3 bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-lg text-xs font-semibold text-slate-200 flex items-center justify-center gap-1.5"
                          >
                            <Video className="w-3.5 h-3.5 text-cyan-400" />
                            Record with Webcam
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={handleStopRecording}
                            className="py-2.5 px-3 bg-red-600 hover:bg-red-500 rounded-lg text-xs font-bold text-white flex items-center justify-center gap-1.5 animate-pulse"
                          >
                            <div className="w-2.5 h-2.5 rounded-sm bg-white" />
                            Stop Recording
                          </button>
                        )}

                        <label className="btn-upload py-2.5 px-3 rounded-lg text-xs font-bold text-cyan-300 flex items-center justify-center gap-1.5 cursor-pointer">
                          <Upload className="w-3.5 h-3.5 text-cyan-400" />
                          <span>Upload Video File</span>
                          <input
                            type="file"
                            accept="video/*"
                            onChange={handleFileChange}
                            style={{ display: 'none' }}
                          />
                        </label>
                      </div>

                      {/* Doctor Physical Examination Directive Selector */}
                      <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-cyan-300 flex items-center gap-1.5 uppercase font-mono text-[10px]">
                            🩺 Doctor Physical Examination Presets (शारीरिक हलचल मोड):
                          </span>
                          <span className="text-[9px] bg-cyan-950 text-cyan-400 border border-cyan-800 px-1.5 py-0.2 rounded font-mono">
                            3D Mesh Articulated
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              if (onSelectDoctorDirective) onSelectDoctorDirective('BED_SLR');
                              setUseSyntheticDemo(true);
                              speakInIndianHindi(DOCTOR_DIRECTIVE_CONFIGS.BED_SLR.doctorVoicePromptHi);
                            }}
                            className={`p-2 rounded-lg border text-left transition-all flex items-center gap-1.5 ${
                              activeDoctorDirective === 'BED_SLR'
                                ? 'bg-amber-950 border-amber-500 text-amber-200 shadow-md'
                                : 'bg-slate-900 border-slate-700/80 text-slate-300 hover:border-amber-500/50'
                            }`}
                          >
                            <span className="text-sm">🛏️</span>
                            <div className="min-w-0">
                              <div className="font-bold truncate text-[11px]">1. Lay on Bed & Lift Leg</div>
                              <div className="text-[10px] text-amber-300 font-hindi truncate">बिस्तर पर लेटें (SLR)</div>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              if (onSelectDoctorDirective) onSelectDoctorDirective('MOVE_FORWARD');
                              setUseSyntheticDemo(true);
                              speakInIndianHindi(DOCTOR_DIRECTIVE_CONFIGS.MOVE_FORWARD.doctorVoicePromptHi);
                            }}
                            className={`p-2 rounded-lg border text-left transition-all flex items-center gap-1.5 ${
                              activeDoctorDirective === 'MOVE_FORWARD'
                                ? 'bg-emerald-950 border-emerald-500 text-emerald-200 shadow-md'
                                : 'bg-slate-900 border-slate-700/80 text-slate-300 hover:border-emerald-500/50'
                            }`}
                          >
                            <span className="text-sm">🚶</span>
                            <div className="min-w-0">
                              <div className="font-bold truncate text-[11px]">2. Move Forward & Stop</div>
                              <div className="text-[10px] text-emerald-300 font-hindi truncate">आगे चलें व रुकें</div>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              if (onSelectDoctorDirective) onSelectDoctorDirective('SPREAD_LEGS');
                              setUseSyntheticDemo(true);
                              speakInIndianHindi(DOCTOR_DIRECTIVE_CONFIGS.SPREAD_LEGS.doctorVoicePromptHi);
                            }}
                            className={`p-2 rounded-lg border text-left transition-all flex items-center gap-1.5 ${
                              activeDoctorDirective === 'SPREAD_LEGS'
                                ? 'bg-indigo-950 border-indigo-500 text-indigo-200 shadow-md'
                                : 'bg-slate-900 border-slate-700/80 text-slate-300 hover:border-indigo-500/50'
                            }`}
                          >
                            <span className="text-sm">🦵</span>
                            <div className="min-w-0">
                              <div className="font-bold truncate text-[11px]">3. Spread Legs (Stance)</div>
                              <div className="text-[10px] text-indigo-300 font-hindi truncate">पैर फैलाएं व झुकें</div>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              if (onSelectDoctorDirective) onSelectDoctorDirective('LEG_UP_DOWN');
                              setUseSyntheticDemo(true);
                              speakInIndianHindi(DOCTOR_DIRECTIVE_CONFIGS.LEG_UP_DOWN.doctorVoicePromptHi);
                            }}
                            className={`p-2 rounded-lg border text-left transition-all flex items-center gap-1.5 ${
                              activeDoctorDirective === 'LEG_UP_DOWN'
                                ? 'bg-cyan-950 border-cyan-500 text-cyan-200 shadow-md'
                                : 'bg-slate-900 border-slate-700/80 text-slate-300 hover:border-cyan-500/50'
                            }`}
                          >
                            <span className="text-sm">🔄</span>
                            <div className="min-w-0">
                              <div className="font-bold truncate text-[11px]">4. Leg Up & Down</div>
                              <div className="text-[10px] text-cyan-300 font-hindi truncate">पैर ऊपर-नीचे करें</div>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              if (onSelectDoctorDirective) onSelectDoctorDirective('NECK_ROTATION');
                              setUseSyntheticDemo(true);
                              speakInIndianHindi(DOCTOR_DIRECTIVE_CONFIGS.NECK_ROTATION.doctorVoicePromptHi);
                            }}
                            className={`p-2 rounded-lg border text-left transition-all flex items-center gap-1.5 ${
                              activeDoctorDirective === 'NECK_ROTATION'
                                ? 'bg-teal-950 border-teal-500 text-teal-200 shadow-md'
                                : 'bg-slate-900 border-slate-700/80 text-slate-300 hover:border-teal-500/50'
                            }`}
                          >
                            <span className="text-sm">🗣️</span>
                            <div className="min-w-0">
                              <div className="font-bold truncate text-[11px]">5. Turn Neck Around</div>
                              <div className="text-[10px] text-teal-300 font-hindi truncate">गर्दन घुमाएं (Cervical)</div>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              if (onSelectDoctorDirective) onSelectDoctorDirective('SHOULDER_ABDUCTION');
                              setUseSyntheticDemo(true);
                              speakInIndianHindi(DOCTOR_DIRECTIVE_CONFIGS.SHOULDER_ABDUCTION.doctorVoicePromptHi);
                            }}
                            className={`p-2 rounded-lg border text-left transition-all flex items-center gap-1.5 ${
                              activeDoctorDirective === 'SHOULDER_ABDUCTION'
                                ? 'bg-blue-950 border-blue-500 text-blue-200 shadow-md'
                                : 'bg-slate-900 border-slate-700/80 text-slate-300 hover:border-blue-500/50'
                            }`}
                          >
                            <span className="text-sm">🙆</span>
                            <div className="min-w-0">
                              <div className="font-bold truncate text-[11px]">6. Raise Arms Overhead</div>
                              <div className="text-[10px] text-blue-300 font-hindi truncate">हाथ ऊपर उठाएं (कंधा)</div>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              if (onSelectDoctorDirective) onSelectDoctorDirective('LUMBAR_FLEXION');
                              setUseSyntheticDemo(true);
                              speakInIndianHindi(DOCTOR_DIRECTIVE_CONFIGS.LUMBAR_FLEXION.doctorVoicePromptHi);
                            }}
                            className={`p-2 rounded-lg border text-left transition-all flex items-center gap-1.5 ${
                              activeDoctorDirective === 'LUMBAR_FLEXION'
                                ? 'bg-orange-950 border-orange-500 text-orange-200 shadow-md'
                                : 'bg-slate-900 border-slate-700/80 text-slate-300 hover:border-orange-500/50'
                            }`}
                          >
                            <span className="text-sm">🙇</span>
                            <div className="min-w-0">
                              <div className="font-bold truncate text-[11px]">7. Bend Forward Spine</div>
                              <div className="text-[10px] text-orange-300 font-hindi truncate">आगे झुकें (कमर/रीढ़)</div>
                            </div>
                          </button>
                        </div>
                      </div>

                      {/* Quick Simulated Live Patient Kinematics button */}
                      <button
                        type="button"
                        onClick={() => {
                          setUseSyntheticDemo(true);
                          setVideoFile(null);
                          setVideoPreviewUrl(null);
                        }}
                        className={`w-full py-2.5 px-3 rounded-lg border text-xs font-bold flex items-center justify-center gap-2 transition-all ${
                          useSyntheticDemo
                            ? 'bg-amber-950 border-amber-500 text-amber-200'
                            : 'bg-slate-900 border-dashed border-amber-500/50 text-amber-400 hover:bg-amber-950/40'
                        }`}
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        {useSyntheticDemo
                          ? '✓ Synthetic Patient Kinematics Ready (Click Send)'
                          : '⚡ Run Live Simulated Patient Kinematics (Instant Demo)'}
                      </button>

                      {/* Video Preview or Live Webcam View */}
                      {isRecording && (
                        <div className="relative rounded-lg overflow-hidden border border-red-500 bg-black aspect-video flex items-center justify-center">
                          <video ref={videoElemRef} autoPlay playsInline muted className="w-full h-full object-cover" />
                          <div className="absolute top-2 left-2 bg-red-600 text-white text-[10px] px-2 py-0.5 rounded font-mono font-bold animate-pulse">
                            REC ●
                          </div>
                        </div>
                      )}

                      {videoPreviewUrl && !isRecording && (
                        <div className="rounded-lg overflow-hidden border border-cyan-500/40 bg-black aspect-video flex items-center justify-center">
                          <video src={videoPreviewUrl} controls className="w-full h-full object-contain" />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Case D: PALPATION_SCORE */}
                  {currentStep.action_type === 'PALPATION_SCORE' && (
                    <div className="space-y-3">
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-slate-400">Pain Provocation Severity:</span>
                        <span className={`font-mono font-bold text-sm px-2.5 py-0.5 rounded ${
                          numericScore >= 7
                            ? 'bg-red-950 text-red-400 border border-red-600/50'
                            : numericScore >= 4
                            ? 'bg-amber-950 text-amber-400 border border-amber-600/50'
                            : 'bg-emerald-950 text-emerald-400 border border-emerald-600/50'
                        }`}>
                          {numericScore.toFixed(0)} / 10 NRS
                        </span>
                      </div>

                      <input
                        type="range"
                        min="0"
                        max="10"
                        step="1"
                        value={numericScore}
                        onChange={(e) => setNumericScore(Number(e.target.value))}
                        className="w-full accent-cyan-400 cursor-pointer"
                      />

                      <div className="flex justify-between text-[10px] text-slate-500 font-mono">
                        <span>0 (No Pain / कोई दर्द नहीं)</span>
                        <span>5 (Moderate / मध्यम)</span>
                        <span>10 (Worst / असहनीय)</span>
                      </div>
                    </div>
                  )}

                  {/* Submit Button */}
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full py-3.5 bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 disabled:opacity-50 text-white font-bold text-xs uppercase tracking-wider rounded-xl shadow-lg shadow-cyan-900/40 flex items-center justify-center gap-2 transition-all"
                  >
                    {isSubmitting ? (
                      <>
                        <RotateCw className="w-4 h-4 animate-spin" />
                        {currentStep.action_type === 'VIDEO_MOVEMENT'
                          ? 'Analyzing Kinematics (वीडियो विश्लेषण जारी)...'
                          : 'Submitting Response (उत्तर भेजा जा रहा है)...'}
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" />
                        Send Submission to AI (आगे बढ़ें / भेजें)
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
