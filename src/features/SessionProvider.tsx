import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { DuckDBHandle } from "../core/duckdb/initDuckDB";
import {
  hasDuckDBHandle,
  initDuckDB,
  resetDuckDBHandle,
} from "../core/duckdb/initDuckDB";
import { closeDuckDB } from "../core/duckdb/closeDuckDB";
import { ingestCSV } from "../core/duckdb/ingestCSV";
import { ingestExcel } from "../core/duckdb/ingestExcel";
import { tableColumns, tableToRows } from "../core/duckdb/result";
import { runSQL } from "../core/duckdb/runSQL";
import { buildSchemaName, quoteIdent, quoteString } from "../core/duckdb/sql";
import { parseCsvToGrid } from "./spreadsheet/utils";
import { buildDatasetDigest } from "../core/profiling/buildDigest";
import {
  runPython,
  resetPythonEngine,
  subscribePythonStatus,
  preloadPythonEngine,
  type PythonExecutionResult,
  type PythonStatus,
} from "../core/python";
import { buildExtraDatasets } from "../core/python/extraDatasets";
import {
  buildLocalSuggestions,
} from "../core/agent/suggestions";
import { runAgentTurn } from "../core/agent/runAgentTurn";
import {
  generateSessionTitleFromResponse,
  generateSmartSessionTitle,
  isGenericSessionTitle,
} from "../core/agent/sessionNaming";
import type { SaveDatasetReceipt, SaveDatasetRequest } from "../core/agent/datasetTools";
import { buildTraceExport, traceExportFileName } from "../core/agent/trace";
import {
  editFigure as editFigureContent,
  type FigureChanges,
} from "../core/parsing/editFigure";
import {
  buildTranscript,
  downloadTextFile,
  transcriptFileName,
} from "../core/export/transcript";
import {
  getStoredModel,
  saveModel,
} from "../core/storage/settings";
import {
  clearSessionRegistry,
  registerSession,
  unregisterSession,
} from "../core/storage/sessions";
import {
  clearPersistedWorkspace,
  deletePersistedSession,
  loadSessionAttachedFile,
  loadSessionAttachedFiles,
  loadSessionFile,
  saveActiveSessionId,
  savePersistedSession,
  saveSessionAttachedFile,
  saveSessionFile,
} from "../core/storage/persistence";
import {
  clearAllDocumentCaches,
  evictSessionDocumentCache,
  ingestDocumentFile,
  removeSessionDocument as removeStoredSessionDocument,
} from "../core/documents/documentStore";
import { getWorkspaceScope, stickyNotesStorageKey } from "../core/storage/scope";
import {
  getPanelOpen,
  getSidebarOpen,
  savePanelOpen,
  saveSidebarOpen,
} from "../core/storage/uiPrefs";
import {
  clearWorkspaceCache,
  readWorkspaceCache,
  saveWorkspaceCache,
  type WorkspaceCache,
} from "../core/storage/workspaceCache";
import { downloadFile } from "../core/storage/fileAccess";
import { inspectWorkbookInWorker } from "../core/workers/excelClient";
import {
  ACCEPTED_EXTENSIONS,
  MAX_RESULT_ROWS,
  MAX_UPLOAD_BYTES,
} from "../core/constants";
import { recordMetric } from "../core/metrics";
import { reportDiagnostic } from "../core/diagnostics";
import { getBillingBlockReason } from "../core/deepseek/client";
import {
  canUseWorkspaceAnalysis,
  isQuotaExhausted,
  openPricingModal,
  refreshUsage,
} from "../core/supabase/usage";
import { consumePendingUploadFiles } from "../core/utils/pendingFileHandoff";
import {
  bootstrapWorkspace,
  normalizeMessages,
  normalizeSession,
  type BootstrapResult,
} from "./session/workspaceBootstrap";
import { useWorkspacePersistence } from "./session/useWorkspacePersistence";
import type {
  ChatMessage,
  DatasetDigest,
  DocumentFileKind,
  ExecutedCodeStep,
  ExecutedCodeTable,
  FileKind,
  ModelId,
  PanelTab,
  Session,
  ToolTraceEntry,
  UploadQueueItem,
  UploadState,
} from "../core/types";

/**
 * Workspace state container.
 *
 * Responsibilities:
 *  - own the DuckDB handle and rebuild every persisted session on boot,
 *  - ingest uploads and keep a live dataset digest for the agent,
 *  - run agent turns and stream deltas into the active transcript,
 *  - generate data-derived follow-up suggestions after every answer,
 *  - persist transcripts and layout so a refresh loses nothing.
 *
 * Actions are exposed through a separate context so components that only need
 * to *do* things (buttons, composer) do not re-render on every streamed token.
 */

import {
  SessionStateContext,
  SessionActionsContext,
  useSession,
  useSessionState,
  useSessionActions,
  type DocumentPreviewRequest,
  type ReplyQuote,
  type SheetPickerRequest,
  type SessionState,
  type SessionActions,
  type SessionContextValue,
} from "./session/sessionContext";
import { useAuthUser } from "./auth/useProfile";
import { addNoteToBoard, clearBoardNotes } from "./theme";
import type { SpreadsheetSource } from "./spreadsheet/types";

export {
  useSession,
  useSessionState,
  useSessionActions,
  type SheetPickerRequest,
  type SessionState,
  type SessionActions,
  type SessionContextValue,
};

const IDLE_UPLOAD: UploadState = { phase: "idle", fileName: null, message: "" };
const GENERAL_CHAT_SESSION_ID = "__general__";

function createId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function getFileKind(fileName: string): FileKind | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".csv")) return "csv";
  if (lower.endsWith(".xlsx")) return "xlsx";
  if (lower.endsWith(".pdf")) return "pdf";
  if (lower.endsWith(".docx")) return "docx";
  if (lower.endsWith(".doc")) return "doc";
  return null;
}

function isDocumentKind(kind: FileKind): kind is DocumentFileKind {
  return kind === "pdf" || kind === "docx" || kind === "doc";
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "Something went wrong.";
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const authUser = useAuthUser();
  const workspaceScope = useMemo(
    () => getWorkspaceScope(authUser?.id ?? null),
    [authUser?.id],
  );
  const notesStorageKey = useMemo(
    () => stickyNotesStorageKey(workspaceScope),
    [workspaceScope],
  );

  // Seed the first render from the synchronous mirror so a refresh never flashes
  // the upload screen before IndexedDB and DuckDB finish restoring.
  const cached = useMemo<WorkspaceCache | null>(
    () => readWorkspaceCache(workspaceScope),
    [workspaceScope],
  );
  const cachedSessions = useMemo(
    () => (cached?.sessions ?? []).map(normalizeSession),
    [cached],
  );

  const [dbReady, setDbReady] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [sessions, setSessions] = useState<Session[]>(cachedSessions);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(
    () => cached?.activeSessionId ?? cachedSessions[0]?.id ?? null,
  );
  const [messagesBySession, setMessagesBySession] = useState<
    Record<string, ChatMessage[]>
  >(() => {
    const messages: Record<string, ChatMessage[]> = {};
    for (const session of cachedSessions) {
      messages[session.id] = normalizeMessages(
        cached?.messagesBySession?.[session.id],
      );
    }
    if (Array.isArray(cached?.messagesBySession?.[GENERAL_CHAT_SESSION_ID])) {
      messages[GENERAL_CHAT_SESSION_ID] = normalizeMessages(
        cached?.messagesBySession?.[GENERAL_CHAT_SESSION_ID],
      );
    }
    return messages;
  });
  const [tracesBySession, setTracesBySession] = useState<
    Record<string, ToolTraceEntry[]>
  >({});
  const [digestBySession, setDigestBySession] = useState<
    Record<string, DatasetDigest>
  >(() => cached?.digestBySession ?? {});
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingSessionId, setStreamingSessionId] = useState<string | null>(
    null,
  );
  const [upload, setUpload] = useState<UploadState>(IDLE_UPLOAD);
  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);

  const updateUploadProgress = useCallback(
    (queueId: string | undefined, next: UploadState) => {
      setUpload(next);
      if (!queueId) return;
      setUploadQueue((prev) =>
        prev.map((item) =>
          item.id === queueId
            ? { ...item, phase: next.phase, message: next.message }
            : item,
        ),
      );
      if (next.phase === "done") {
        window.setTimeout(() => {
          setUploadQueue((prev) => prev.filter((item) => item.id !== queueId));
        }, 2500);
      }
    },
    [],
  );

  const dismissUploadErrors = useCallback(() => {
    setUpload((current) => (current.phase === "error" ? IDLE_UPLOAD : current));
    setUploadQueue((prev) => prev.filter((item) => item.phase !== "error"));
  }, []);

  const errorSignature = useMemo(() => {
    const queueErrors = uploadQueue
      .filter((item) => item.phase === "error")
      .map((item) => `${item.id}:${item.fileName}:${item.message}`)
      .join("|");
    const singleError =
      upload.phase === "error" ? `${upload.fileName ?? ""}:${upload.message}` : "";
    return `${queueErrors}||${singleError}`;
  }, [upload.fileName, upload.message, upload.phase, uploadQueue]);

  useEffect(() => {
    const hasError =
      upload.phase === "error" || uploadQueue.some((item) => item.phase === "error");
    if (!hasError) return;
    const timer = window.setTimeout(() => {
      dismissUploadErrors();
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [dismissUploadErrors, errorSignature, upload.phase, uploadQueue]);

  useEffect(() => {
    if (upload.phase !== "done") return;
    const timer = window.setTimeout(() => {
      setUpload((current) =>
        current.phase === "done" ? IDLE_UPLOAD : current,
      );
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [upload.phase, upload.message, upload.fileName]);
  const [sheetPicker, setSheetPicker] = useState<SheetPickerRequest | null>(
    null,
  );
  const [spreadsheetSource, setSpreadsheetSource] =
    useState<SpreadsheetSource | null>(null);
  const [documentPreview, setDocumentPreview] =
    useState<DocumentPreviewRequest | null>(null);
  const openDocumentPreview = useCallback((req: DocumentPreviewRequest) => {
    setDocumentPreview(req);
  }, []);
  const closeDocumentPreview = useCallback(() => {
    setDocumentPreview(null);
  }, []);
  const [replyQuote, setReplyQuoteState] = useState<ReplyQuote | null>(null);
  const setReplyQuote = useCallback((quote: ReplyQuote | null) => {
    setReplyQuoteState(quote);
  }, []);
  const clearReplyQuote = useCallback(() => {
    setReplyQuoteState(null);
  }, []);
  const [model, setModelState] = useState<ModelId>(() => getStoredModel());
  const modelRef = useRef<ModelId>(model);
  modelRef.current = model;
  const setModel = useCallback((next: ModelId) => {
    saveModel(next);
    modelRef.current = next;
    setModelState(next);
  }, []);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [panelOpen, setPanelOpenState] = useState(() => getPanelOpen(true));
  const [panelTab, setPanelTabState] = useState<PanelTab>("notes");
  const [sidebarOpen, setSidebarOpenState] = useState(() =>
    getSidebarOpen(true),
  );
  const [pythonResult, setPythonResult] = useState<PythonExecutionResult | null>(null);
  const [pythonHistory, setPythonHistory] = useState<PythonExecutionResult[]>([]);
  const [pythonStatus, setPythonStatus] = useState<PythonStatus>('idle');
  const [clearChatConfirmOpen, setClearChatConfirmOpen] = useState(false);
  const [notesVersion, setNotesVersion] = useState(0);

  useEffect(() => {
    void refreshUsage();
    return subscribePythonStatus(setPythonStatus);
  }, []);

  const clearPythonResult = useCallback(() => {
    resetPythonEngine();
    setPythonResult(null);
    setPythonHistory([]);
  }, []);

  const dbHandleRef = useRef<DuckDBHandle | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const streamingSessionRef = useRef<string | null>(null);
  const persistReadyRef = useRef(false);
  const bootstrapRef = useRef<Promise<BootstrapResult> | null>(null);
  /** Original files kept in memory so "Open in Excel" never re-reads storage. */
  const fileCacheRef = useRef<Map<string, File>>(new Map());
  /** Prevents duplicate concurrent uploads of the exact same file from double-drop events. */
  const activeUploadKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let active = true;
    if (!bootstrapRef.current) bootstrapRef.current = bootstrapWorkspace(workspaceScope);

    bootstrapRef.current
      .then((result) => {
        if (!active) return;
        dbHandleRef.current = hasDuckDBHandle() ? result.handle : null;
        setSessions((previous) => {
          const seen = new Set(result.sessions.map((s) => s.id));
          const freshInMemory = previous.filter((s) => s.id && !seen.has(s.id));
          return [...freshInMemory, ...result.sessions];
        });
        setMessagesBySession((previous) => ({
          ...result.messagesBySession,
          ...Object.fromEntries(
            Object.entries(previous).filter(([, list]) => Array.isArray(list) && list.length > 0),
          ),
        }));
        setTracesBySession((previous) => ({
          ...result.tracesBySession,
          ...previous,
        }));
        setDigestBySession((previous) => ({
          ...result.digestBySession,
          ...previous,
        }));
        setActiveSessionId((previous) => previous ?? result.activeSessionId);
        setDbReady(true);
        setDbError(null);
        persistReadyRef.current = true;
      })
      .catch((error: unknown) => {
        if (!active) return;
        setDbError(errorMessage(error));
      });

    return () => {
      active = false;
    };
  }, [workspaceScope]);

  const activeSession = useMemo(
    () => sessions.find((session) => session.id === activeSessionId) ?? null,
    [sessions, activeSessionId],
  );
  const activeSessionRef = useRef<Session | null>(activeSession);
  activeSessionRef.current = activeSession;

  const currentChatKey = activeSessionId ?? GENERAL_CHAT_SESSION_ID;

  const messages = useMemo(
    () => messagesBySession[currentChatKey] ?? [],
    [currentChatKey, messagesBySession],
  );

  const traces = useMemo(
    () => tracesBySession[currentChatKey] ?? [],
    [currentChatKey, tracesBySession],
  );

  const digest = useMemo(
    () => (activeSessionId ? (digestBySession[activeSessionId] ?? null) : null),
    [activeSessionId, digestBySession],
  );

  const upsertTrace = useCallback(
    (sessionId: string, entry: ToolTraceEntry) => {
      setTracesBySession((previous) => {
        const list = previous[sessionId] ?? [];
        const existingIndex = list.findIndex((item) => item.id === entry.id);
        const nextList =
          existingIndex >= 0
            ? list.map((item, index) =>
                index === existingIndex ? entry : item,
              )
            : [...list, entry];
        return { ...previous, [sessionId]: nextList };
      });
    },
    [],
  );

  const patchMessage = useCallback(
    (sessionId: string, messageId: string, patch: Partial<ChatMessage>) => {
      setMessagesBySession((previous) => {
        const list = previous[sessionId];
        if (!list) return previous;
        return {
          ...previous,
          [sessionId]: list.map((message) =>
            message.id === messageId ? { ...message, ...patch } : message,
          ),
        };
      });
    },
    [],
  );

  const ensureDuckDBHandle = useCallback(async (): Promise<DuckDBHandle> => {
    if (dbHandleRef.current && hasDuckDBHandle()) {
      return dbHandleRef.current;
    }
    const handle = await initDuckDB();
    dbHandleRef.current = handle;
    setDbReady(true);
    setDbError(null);
    return handle;
  }, []);

  const ingestWithWorkerRecovery = useCallback(
    async (params: {
      kind: FileKind;
      file: File;
      sessionId: string;
      schemaName?: string;
      selectedSheets?: string[];
      existingTableNames?: string[];
    }) => {
      const runIngest = (targetHandle: DuckDBHandle) =>
        params.kind === "csv"
          ? ingestCSV({
              handle: targetHandle,
              file: params.file,
              sessionId: params.sessionId,
              schemaName: params.schemaName,
              existingTableNames: params.existingTableNames,
            })
          : ingestExcel({
              handle: targetHandle,
              file: params.file,
              sessionId: params.sessionId,
              schemaName: params.schemaName,
              selectedSheets: params.selectedSheets,
              existingTableNames: params.existingTableNames,
            });

      let handle = await ensureDuckDBHandle();
      try {
        const result = await runIngest(handle);
        return { handle, result };
      } catch (error) {
        if (!/worker is not set/i.test(errorMessage(error))) {
          throw error;
        }
        resetDuckDBHandle();
        dbHandleRef.current = null;
        handle = await ensureDuckDBHandle();
        const result = await runIngest(handle);
        return { handle, result };
      }
    },
    [ensureDuckDBHandle],
  );

  /** Builds a digest for a session and stores it for the agent and the UI. */
  const refreshDigest = useCallback(
    async (session: Session): Promise<DatasetDigest | null> => {
      const handle = await ensureDuckDBHandle().catch(() => null);
      if (!handle) return null;

      try {
        const next = await buildDatasetDigest(handle.connection, session);
        setDigestBySession((previous) => ({ ...previous, [session.id]: next }));
        return next;
      } catch {
        return null;
      }
    },
    [ensureDuckDBHandle],
  );

  /**
   * Suggestion pass. Local heuristics land immediately (0ms, 0 tokens)
   * so follow-up options are always ready without draining API credits.
   */
  const refreshSuggestions = useCallback(
    async (
      session: Session,
      messageId: string,
      currentDigest: DatasetDigest | null,
      question?: string,
      answer?: string,
    ): Promise<void> => {
      try {
        const local = buildLocalSuggestions(session, currentDigest, {
          question,
          answer,
        });
        patchMessage(session.id, messageId, {
          suggestions: local,
          suggestionsPending: false,
        });
      } catch {
        // Suggestions are optional. Never let them create an unhandled rejection.
        patchMessage(session.id, messageId, { suggestionsPending: false });
      }
    },
    [patchMessage, sessions],
  );

  const startUpload = useCallback(
    async (
      file: File,
      kind: FileKind,
      selectedSheets?: string[],
      queueId?: string,
    ) => {
      updateUploadProgress(queueId, {
        phase: "reading",
        fileName: file.name,
        message: "Reading file…",
      });
      const startedAt = performance.now();

      try {
        const currentSession = activeSessionRef.current;
        const attachToCurrentSession = Boolean(currentSession);
        const sessionId = attachToCurrentSession && currentSession ? currentSession.id : createId();
        const targetSchemaName =
          attachToCurrentSession && currentSession
            ? currentSession.schemaName
            : buildSchemaName(sessionId);

        // Branch 1: PDF / Word (.docx / .doc) documents -> parse & embed directly into IndexedDB
        if (isDocumentKind(kind)) {
          updateUploadProgress(queueId, {
            phase: "ingesting",
            fileName: file.name,
            message: "Reading your document…",
          });

          const docMeta = await ingestDocumentFile({
            sessionId,
            file,
            kind,
            scope: workspaceScope,
            onProgress: (message) =>
              updateUploadProgress(queueId, {
                phase: "ingesting",
                fileName: file.name,
                message,
              }),
          });

          const existingDocs = attachToCurrentSession && currentSession
            ? (currentSession.documents ?? [])
            : [];
          const replacedExisting = existingDocs.some((d) => d.key === docMeta.key);
          const previousDocSize = existingDocs.find((d) => d.key === docMeta.key)?.fileSize ?? 0;
          const mergedDocuments = [
            ...existingDocs.filter((d) => d.key !== docMeta.key),
            docMeta,
          ];

          const resolvedName =
            attachToCurrentSession && currentSession && !isGenericSessionTitle(currentSession.fileName)
              ? currentSession.fileName
              : file.name;

          const session: Session = {
            id: sessionId,
            fileName: resolvedName,
            fileType:
              attachToCurrentSession && currentSession && currentSession.tables.length > 0
                ? currentSession.fileType
                : kind,
            fileSize:
              attachToCurrentSession && currentSession
                ? Math.max(0, (currentSession.fileSize || 0) - previousDocSize) + file.size
                : file.size,
            uploadedAt:
              attachToCurrentSession && currentSession ? currentSession.uploadedAt : Date.now(),
            schemaName: targetSchemaName,
            tables: attachToCurrentSession && currentSession ? currentSession.tables : [],
            primaryTable:
              attachToCurrentSession && currentSession ? currentSession.primaryTable : null,
            selectedSheets:
              attachToCurrentSession && currentSession ? currentSession.selectedSheets : undefined,
            documents: mergedDocuments,
          };

          activeSessionRef.current = session;
          registerSession(session);

          const existingMsgs = attachToCurrentSession ? (messagesBySession[sessionId] ?? []) : [];
          const existingTraces = attachToCurrentSession ? (tracesBySession[sessionId] ?? []) : [];
          const existingDigest = attachToCurrentSession ? digestBySession[sessionId] : undefined;

          await Promise.all([
            savePersistedSession(
              {
                id: sessionId,
                session,
                messages: existingMsgs,
                traces: existingTraces,
                digest: existingDigest,
                updatedAt: Date.now(),
              },
              workspaceScope,
            ),
            saveActiveSessionId(sessionId, workspaceScope),
          ]);

          setSessions((previous) => {
            const nextSessions = attachToCurrentSession
              ? previous.map((s) => (s.id === sessionId ? session : s))
              : [session, ...previous];
            saveWorkspaceCache(
              {
                sessions: nextSessions,
                activeSessionId: sessionId,
                messagesBySession: attachToCurrentSession
                  ? messagesBySession
                  : { ...messagesBySession, [sessionId]: [] },
                digestBySession,
              },
              workspaceScope,
            );
            return nextSessions;
          });
          activeSessionRef.current = session;
          setActiveSessionId(sessionId);
          if (!attachToCurrentSession) {
            setMessagesBySession((previous) => ({
              ...previous,
              [sessionId]: [],
            }));
            setTracesBySession((previous) => ({ ...previous, [sessionId]: [] }));
          }
          recordMetric("lastUploadMs", performance.now() - startedAt);
          updateUploadProgress(queueId, {
            phase: "done",
            fileName: file.name,
            message: replacedExisting
              ? `Updated ${file.name} (${docMeta.pageCount}p).`
              : `Loaded ${file.name} (${docMeta.pageCount}p).`,
          });
          return;
        }

        // Branch 2: Tabular CSV / Excel -> DuckDB ingestion (with same-filename deduplication)
        updateUploadProgress(queueId, {
          phase: "ingesting",
          fileName: file.name,
          message: "Preparing your tables…",
        });

        const normalizedIncomingName = file.name.trim().toLowerCase();
        const tablesToReplace =
          attachToCurrentSession && currentSession
            ? currentSession.tables.filter(
                (t) =>
                  !t.generated &&
                  (t.sourceFile ?? currentSession.fileName).trim().toLowerCase() ===
                    normalizedIncomingName,
              )
            : [];
        const keptExistingTables =
          attachToCurrentSession && currentSession
            ? currentSession.tables.filter(
                (t) => !tablesToReplace.some((rep) => rep.name === t.name),
              )
            : [];

        if (tablesToReplace.length > 0 && dbHandleRef.current && hasDuckDBHandle()) {
          for (const oldTable of tablesToReplace) {
            try {
              await dbHandleRef.current.connection.query(
                `DROP TABLE IF EXISTS ${quoteIdent(targetSchemaName)}.${quoteIdent(oldTable.name)}`,
              );
            } catch {
              // Ignore if table was already dropped
            }
          }
        }

        const existingTableNames =
          attachToCurrentSession && currentSession
            ? keptExistingTables.map((t) => t.name)
            : undefined;
        const { result } = await ingestWithWorkerRecovery({
          kind,
          file,
          sessionId,
          schemaName: targetSchemaName,
          selectedSheets,
          existingTableNames,
        });

        if (result.tables.length === 0) {
          throw new Error("No readable tables were found in this file.");
        }

        const taggedTables = result.tables.map((t) => ({
          ...t,
          sourceFile: t.sourceFile ?? file.name,
        }));

        const mergedTables = attachToCurrentSession && currentSession
          ? [
              ...keptExistingTables.filter(
                (existing) => !taggedTables.some((added) => added.name === existing.name),
              ),
              ...taggedTables,
            ]
          : taggedTables;

        const resolvedName =
          attachToCurrentSession && currentSession && !isGenericSessionTitle(currentSession.fileName)
            ? currentSession.fileName
            : file.name;
        const session: Session = {
          id: sessionId,
          fileName: resolvedName,
          fileType: kind,
          fileSize:
            attachToCurrentSession && currentSession
              ? tablesToReplace.length > 0
                ? Math.max(file.size, currentSession.fileSize || 0)
                : (currentSession.fileSize || 0) + file.size
              : file.size,
          uploadedAt: attachToCurrentSession && currentSession ? currentSession.uploadedAt : Date.now(),
          schemaName: targetSchemaName,
          tables: mergedTables,
          primaryTable: result.primaryTable ?? currentSession?.primaryTable ?? mergedTables[0]?.name ?? null,
          selectedSheets,
          documents: attachToCurrentSession && currentSession ? (currentSession.documents ?? []) : [],
        };
        activeSessionRef.current = session;

        fileCacheRef.current.set(sessionId, file);
        registerSession(session);

        // Digest first: the welcome message and every suggestion depend on it.
        updateUploadProgress(queueId, {
          phase: "ingesting",
          fileName: file.name,
          message: "Reading columns…",
        });
        const nextDigest = await refreshDigest(session);

        const existingMsgs = attachToCurrentSession ? (messagesBySession[sessionId] ?? []) : [];
        const existingTraces = attachToCurrentSession ? (tracesBySession[sessionId] ?? []) : [];

        await Promise.all([
          saveSessionFile(sessionId, file, workspaceScope),
          saveSessionAttachedFile(sessionId, file, workspaceScope),
          savePersistedSession(
            {
              id: sessionId,
              session,
              messages: existingMsgs,
              traces: existingTraces,
              digest: nextDigest ?? undefined,
              updatedAt: Date.now(),
            },
            workspaceScope,
          ),
          saveActiveSessionId(sessionId, workspaceScope),
        ]);
        setSessions((previous) => {
          const nextSessions = attachToCurrentSession
            ? previous.map((s) => (s.id === sessionId ? session : s))
            : [session, ...previous];
          saveWorkspaceCache(
            {
              sessions: nextSessions,
              activeSessionId: sessionId,
              messagesBySession: attachToCurrentSession
                ? messagesBySession
                : { ...messagesBySession, [sessionId]: [] },
              digestBySession: nextDigest
                ? { ...digestBySession, [sessionId]: nextDigest }
                : digestBySession,
            },
            workspaceScope,
          );
          return nextSessions;
        });
        activeSessionRef.current = session;
        setActiveSessionId(sessionId);
        if (!attachToCurrentSession) {
          setMessagesBySession((previous) => ({
            ...previous,
            [sessionId]: [],
          }));
          setTracesBySession((previous) => ({ ...previous, [sessionId]: [] }));
        }
        recordMetric("lastUploadMs", performance.now() - startedAt);
        updateUploadProgress(queueId, {
          phase: "done",
          fileName: file.name,
          message: attachToCurrentSession
            ? `Attached ${file.name} to current session.`
            : `Loaded ${result.tables.length} table${result.tables.length === 1 ? "" : "s"}.`,
        });
      } catch (error) {
        reportDiagnostic(error, "upload", { fileName: file.name });
        updateUploadProgress(queueId, {
          phase: "error",
          fileName: file.name,
          message: errorMessage(error),
        });
      }
    },
    [
      activeSession,
      digestBySession,
      ingestWithWorkerRecovery,
      messagesBySession,
      refreshDigest,
      tracesBySession,
      updateUploadProgress,
      workspaceScope,
    ],
  );

  const saveGeneratedDataset = useCallback(
    async (request: SaveDatasetRequest): Promise<SaveDatasetReceipt> => {
      const file = new File([request.csvContent], request.fileName, {
        type: "text/csv;charset=utf-8",
      });
      const currentSession = activeSessionRef.current;
      const attachToActive = Boolean(currentSession);
      const targetSessionId = attachToActive && currentSession ? currentSession.id : createId();
      const targetSchemaName =
        attachToActive && currentSession
          ? currentSession.schemaName
          : buildSchemaName(targetSessionId);
      const existingTableNames =
        attachToActive && currentSession
          ? currentSession.tables.map((t) => t.name)
          : undefined;

      const { result } = await ingestWithWorkerRecovery({
        kind: "csv",
        file,
        sessionId: targetSessionId,
        schemaName: targetSchemaName,
        existingTableNames,
      });

      if (result.tables.length === 0) {
        throw new Error("Could not create a DuckDB table from the generated dataset.");
      }

      const taggedTables = result.tables.map((t) => ({
        ...t,
        sourceFile: t.sourceFile ?? file.name,
        generated: true,
      }));
      const mergedTables =
        attachToActive && currentSession
          ? [
              ...currentSession.tables.filter(
                (existing) => !taggedTables.some((added) => added.name === existing.name),
              ),
              ...taggedTables,
            ]
          : taggedTables;

      const tableName = taggedTables[0].name;
      const updatedSession: Session = attachToActive && currentSession
        ? {
            ...currentSession,
            fileSize: (currentSession.fileSize || 0) + file.size,
            tables: mergedTables,
            primaryTable: currentSession.primaryTable ?? tableName,
          }
        : {
            id: targetSessionId,
            fileName: file.name,
            fileType: "csv",
            fileSize: file.size,
            uploadedAt: Date.now(),
            schemaName: targetSchemaName,
            tables: mergedTables,
            primaryTable: tableName,
          };

      if (attachToActive && activeSessionRef.current?.id === targetSessionId) {
        activeSessionRef.current = updatedSession;
      }

      fileCacheRef.current.set(targetSessionId, file);
      registerSession(updatedSession);

      const nextDigest = await refreshDigest(updatedSession);
      await Promise.all([
        saveSessionFile(targetSessionId, file, workspaceScope),
        savePersistedSession(
          {
            id: targetSessionId,
            session: updatedSession,
            messages: attachToActive ? (messagesBySession[targetSessionId] ?? []) : [],
            traces: attachToActive ? (tracesBySession[targetSessionId] ?? []) : [],
            digest: nextDigest ?? undefined,
            updatedAt: Date.now(),
          },
          workspaceScope,
        ),
      ]);

      setSessions((previous) => {
        const nextSessions = attachToActive
          ? previous.map((s) => (s.id === targetSessionId ? updatedSession : s))
          : [updatedSession, ...previous];
        saveWorkspaceCache(
          {
            sessions: nextSessions,
            activeSessionId: activeSessionId ?? targetSessionId,
            messagesBySession,
            digestBySession: nextDigest
              ? { ...digestBySession, [targetSessionId]: nextDigest }
              : digestBySession,
          },
          workspaceScope,
        );
        return nextSessions;
      });
      if (!attachToActive) {
        setMessagesBySession((previous) => ({
          ...previous,
          [targetSessionId]: previous[targetSessionId] ?? [],
        }));
        setTracesBySession((previous) => ({
          ...previous,
          [targetSessionId]: previous[targetSessionId] ?? [],
        }));
      }

      return {
        sessionId: targetSessionId,
        fileName: file.name,
        schemaName: targetSchemaName,
        tableName,
        rowCount: taggedTables[0]?.rowCount ?? request.rowCount,
        columnCount: taggedTables[0]?.columnCount ?? request.columns.length,
      };
    },
    [
      activeSessionId,
      digestBySession,
      ingestWithWorkerRecovery,
      messagesBySession,
      refreshDigest,
      tracesBySession,
      workspaceScope,
    ],
  );

  const processQueuedFile = useCallback(
    async (file: File, queueId?: string) => {
      if (!canUseWorkspaceAnalysis()) {
        updateUploadProgress(queueId, {
          phase: "error",
          fileName: file.name,
          message:
            "Your 7-day free trial has ended. Upgrade to Lumina Tabula Pro to upload datasets.",
        });
        openPricingModal("trial-expired");
        return;
      }

      const kind = getFileKind(file.name);
      if (!kind) {
        updateUploadProgress(queueId, {
          phase: "error",
          fileName: file.name,
          message: `Unsupported file type. Upload ${ACCEPTED_EXTENSIONS.join(" or ")}.`,
        });
        return;
      }

      if (file.size > MAX_UPLOAD_BYTES) {
        updateUploadProgress(queueId, {
          phase: "error",
          fileName: file.name,
          message: "File is too large for in-browser analysis (limit: 80 MB).",
        });
        return;
      }

      if (kind === "xlsx") {
        updateUploadProgress(queueId, {
          phase: "reading",
          fileName: file.name,
          message: "Checking sheets…",
        });
        try {
          const sheets = await inspectWorkbookInWorker(
            await file.arrayBuffer(),
          );
          if (sheets.length > 25) {
            setSheetPicker({ file, fileName: file.name, sheets });
            updateUploadProgress(queueId, IDLE_UPLOAD);
            if (queueId) {
              setUploadQueue((prev) => prev.filter((item) => item.id !== queueId));
            }
            return;
          }
        } catch (error) {
          updateUploadProgress(queueId, {
            phase: "error",
            fileName: file.name,
            message: errorMessage(error),
          });
          return;
        }
      }

      await startUpload(file, kind, undefined, queueId);
    },
    [startUpload, updateUploadProgress],
  );

  const uploadFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;

      // Deduplicate within the incoming drop batch AND skip any file currently in-flight
      const seenBatch = new Set<string>();
      const uniqueFiles: Array<{ file: File; sig: string }> = [];
      for (const file of files) {
        const sig = `${file.name.trim().toLowerCase()}::${file.size}::${file.lastModified}`;
        if (seenBatch.has(sig) || activeUploadKeysRef.current.has(sig)) continue;
        seenBatch.add(sig);
        activeUploadKeysRef.current.add(sig);
        uniqueFiles.push({ file, sig });
      }
      if (uniqueFiles.length === 0) return;

      const entries = uniqueFiles.map(({ file, sig }) => ({
        id: createId(),
        file,
        sig,
      }));
      setUploadQueue((prev) => [
        ...prev.filter((item) => item.phase !== "error" && item.phase !== "done"),
        ...entries.map(({ id, file }) => ({
          id,
          fileName: file.name,
          phase: "queued" as const,
          message: "Loading…",
        })),
      ]);
      // Process files sequentially so dropping multiple files (CSV, Excel, PDF, Word)
      // attaches every file cleanly into the same active session without duplicates or race conditions.
      for (const { id, file, sig } of entries) {
        try {
          await processQueuedFile(file, id).catch(() => undefined);
        } finally {
          activeUploadKeysRef.current.delete(sig);
        }
      }
    },
    [processQueuedFile],
  );

  const uploadFile = useCallback(
    async (file: File) => {
      await uploadFiles([file]);
    },
    [uploadFiles],
  );

  // Consume any file(s) handed off from `/` (InstantDropBar / business templates) or `/sources`
  // once workspace bootstrap finishes, always starting a brand-new session for Guest, Trial, and Pro users.
  useEffect(() => {
    if (!dbReady || typeof window === "undefined") return;

    const handedOff = consumePendingUploadFiles();
    if (handedOff.length > 0) {
      activeSessionRef.current = null;
      setActiveSessionId(null);
      void uploadFiles(handedOff);
      return;
    }

    const pendingSample = sessionStorage.getItem("tabula:pending-sample");
    if (!pendingSample) return;
    sessionStorage.removeItem("tabula:pending-sample");
    const [fileUrl, fileName] = pendingSample.split("::");
    if (!fileUrl || !fileName) return;

    activeSessionRef.current = null;
    setActiveSessionId(null);

    void (async () => {
      try {
        const response = await fetch(fileUrl);
        if (!response.ok) return;
        const blob = await response.blob();
        const mime = fileName.toLowerCase().endsWith(".xlsx")
          ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          : "text/csv";
        await uploadFiles([new File([blob], fileName, { type: mime })]);
      } catch (err) {
        console.error("Failed to load pending sample:", err);
      }
    })();
  }, [dbReady, uploadFiles]);

  const confirmSheetSelection = useCallback(
    async (sheetNames: string[]) => {
      const pending = sheetPicker;
      if (!pending) return;
      setSheetPicker(null);
      const selected = sheetNames.filter((name) =>
        pending.sheets.some((sheet) => sheet.name === name),
      );
      if (selected.length === 0) {
        setUpload({
          phase: "error",
          fileName: pending.fileName,
          message: "Select at least one sheet to continue.",
        });
        return;
      }
      await startUpload(pending.file, "xlsx", selected);
    },
    [sheetPicker, startUpload],
  );

  const cancelSheetSelection = useCallback(() => {
    setSheetPicker(null);
    setUpload(IDLE_UPLOAD);
  }, []);

  const replaceActiveFile = useCallback(
    async (file: File) => {
      const session = activeSession;
      if (!session) return;

      if (!canUseWorkspaceAnalysis()) {
        setUpload({
          phase: "error",
          fileName: file.name,
          message: "Your 7-day free trial has ended. Upgrade to Lumina Tabula Pro to upload datasets.",
        });
        openPricingModal("trial-expired");
        return;
      }

      const kind = getFileKind(file.name);
      if (!kind) {
        setUpload({
          phase: "error",
          fileName: file.name,
          message: `Unsupported file type. Upload ${ACCEPTED_EXTENSIONS.join(" or ")}.`,
        });
        return;
      }

      if (file.size > MAX_UPLOAD_BYTES) {
        setUpload({
          phase: "error",
          fileName: file.name,
          message: "File is too large for in-browser analysis (limit: 80 MB).",
        });
        return;
      }

      if (isDocumentKind(kind)) {
        await startUpload(file, kind);
        return;
      }

      setUpload({
        phase: "reading",
        fileName: file.name,
        message: "Reading file…",
      });
      const startedAt = performance.now();

      try {
        setUpload({
          phase: "ingesting",
          fileName: file.name,
          message: "Preparing your tables…",
        });

        // Ingest into a temporary schema first, so a failed replacement leaves
        // the existing dataset untouched.
        const temporaryId = createId();
        const { handle, result } = await ingestWithWorkerRecovery({
          kind,
          file,
          sessionId: temporaryId,
        });

        if (result.tables.length === 0) {
          throw new Error("No readable tables were found in this file.");
        }

        try {
          await handle.connection.query(
            `DROP SCHEMA IF EXISTS ${quoteIdent(session.schemaName)} CASCADE`,
          );
        } catch {
          // The old schema may already be gone.
        }

        const updated: Session = {
          ...session,
          fileName: file.name,
          fileType: kind,
          fileSize: file.size,
          uploadedAt: Date.now(),
          schemaName: buildSchemaName(temporaryId),
          tables: result.tables,
          primaryTable: result.primaryTable,
        };

        fileCacheRef.current.set(session.id, file);
        unregisterSession(session.id);
        registerSession(updated);
        setSessions((previous) =>
          previous.map((entry) => (entry.id === session.id ? updated : entry)),
        );
        setMessagesBySession((previous) => ({ ...previous, [session.id]: [] }));
        setTracesBySession((previous) => ({ ...previous, [session.id]: [] }));
        setDigestBySession((previous) => {
          const next = { ...previous };
          delete next[session.id];
          return next;
        });

        setUpload({
          phase: "ingesting",
          fileName: file.name,
          message: "Reading columns…",
        });
        const nextDigest = await refreshDigest(updated);
        setMessagesBySession((previous) => ({
          ...previous,
          [session.id]: [],
        }));
        recordMetric("lastUploadMs", performance.now() - startedAt);
        setUpload({
          phase: "done",
          fileName: file.name,
          message: `Replaced with ${result.tables.length} table${result.tables.length === 1 ? "" : "s"}.`,
        });

        await saveSessionFile(session.id, file, workspaceScope);
        void savePersistedSession(
          {
            id: session.id,
            session: updated,
            messages: [],
            traces: [],
            digest: nextDigest ?? undefined,
            updatedAt: Date.now(),
          },
          workspaceScope,
        ).catch(() => undefined);
      } catch (error) {
        setUpload({
          phase: "error",
          fileName: file.name,
          message: errorMessage(error),
        });
      }
    },
    [activeSession, ingestWithWorkerRecovery, refreshDigest, refreshSuggestions, workspaceScope],
  );

  const newChat = useCallback(() => {
    clearPythonResult();
    setActiveSessionId(null);
    void saveActiveSessionId(null, workspaceScope).catch(() => undefined);
  }, [clearPythonResult, workspaceScope]);

  const attachSessionFile = useCallback(
    async (sourceSessionId: string) => {
      if (!sourceSessionId || sourceSessionId === activeSessionId) return;
      const source = sessions.find((s) => s.id === sourceSessionId);
      if (!source || source.fileType === "chat") return;
      const cachedFile =
        fileCacheRef.current.get(sourceSessionId) ??
        (await loadSessionFile(sourceSessionId, workspaceScope));
      if (!cachedFile) return;
      await startUpload(cachedFile, source.fileType, source.selectedSheets);
    },
    [activeSessionId, sessions, startUpload, workspaceScope],
  );

  const selectSession = useCallback(
    (sessionId: string) => {
      if (sessionId !== activeSessionId) {
        clearPythonResult();
      }
      setActiveSessionId(sessionId);
      void saveActiveSessionId(sessionId, workspaceScope).catch(() => undefined);

      // Lazily hydrate older tabular file sessions into DuckDB on selection so startup
      // stays instant even with thousands of stored sessions.
      const target = sessions.find((s) => s.id === sessionId);
      if (
        target &&
        target.fileType !== "chat" &&
        target.tables.length > 0 &&
        !fileCacheRef.current.has(sessionId)
      ) {
        void (async () => {
          const attached = await loadSessionAttachedFiles(sessionId, workspaceScope);
          const tabularFiles = attached.filter((f) => {
            const lower = f.name.toLowerCase();
            return lower.endsWith(".csv") || lower.endsWith(".xlsx");
          });
          if (tabularFiles.length === 0) {
            const legacy = await loadSessionFile(sessionId, workspaceScope);
            if (legacy) {
              const lower = legacy.name.toLowerCase();
              if (lower.endsWith(".csv") || lower.endsWith(".xlsx")) {
                tabularFiles.push(legacy);
              }
            }
          }
          if (tabularFiles.length === 0) return;
          fileCacheRef.current.set(sessionId, tabularFiles[0]);
          try {
            const existingNames: string[] = [];
            for (const file of tabularFiles) {
              const kind: FileKind = file.name.toLowerCase().endsWith(".csv") ? "csv" : "xlsx";
              const { result } = await ingestWithWorkerRecovery({
                kind,
                file,
                sessionId: target.id,
                schemaName: target.schemaName,
                selectedSheets: target.selectedSheets,
                existingTableNames: existingNames.length > 0 ? existingNames : undefined,
              });
              for (const t of result.tables) existingNames.push(t.name);
            }
            await refreshDigest(target);
          } catch {
            // Keep transcript accessible even if file cannot be re-ingested.
          }
        })();
      }
    },
    [
      activeSessionId,
      clearPythonResult,
      ingestWithWorkerRecovery,
      refreshDigest,
      sessions,
      workspaceScope,
    ],
  );

  const deleteSession = useCallback(
    async (sessionId: string) => {
      if (sessionId === activeSessionId || sessions.length <= 1) {
        clearPythonResult();
        clearBoardNotes(notesStorageKey);
        setNotesVersion((v) => v + 1);
      }
      if (streamingSessionRef.current === sessionId) {
        abortRef.current?.abort();
        abortRef.current = null;
      }

      const target =
        sessions.find((session) => session.id === sessionId) ?? null;
      const remaining = sessions.filter((session) => session.id !== sessionId);

      unregisterSession(sessionId);
      fileCacheRef.current.delete(sessionId);
      evictSessionDocumentCache(sessionId);
      await deletePersistedSession(sessionId, workspaceScope).catch(() => undefined);

      const nextMessages = { ...messagesBySession };
      delete nextMessages[sessionId];
      const nextDigests = { ...digestBySession };
      delete nextDigests[sessionId];

      setMessagesBySession(nextMessages);
      setTracesBySession((previous) => {
        const next = { ...previous };
        delete next[sessionId];
        return next;
      });
      setDigestBySession(nextDigests);

      if (target && dbHandleRef.current) {
        try {
          await dbHandleRef.current.connection.query(
            `DROP SCHEMA IF EXISTS ${quoteIdent(target.schemaName)} CASCADE`,
          );
        } catch {
          // The schema may already be gone, or the DB may be shutting down.
        }
      }

      if (remaining.length === 0) {
        clearSessionRegistry();
        setSessions([]);
        setActiveSessionId(null);
        setMessagesBySession({});
        setTracesBySession({});
        setDigestBySession({});
        setIsStreaming(false);
        setStreamingSessionId(null);
        streamingSessionRef.current = null;
        dbHandleRef.current = null;
        setDbReady(false);
        clearWorkspaceCache(workspaceScope);
        await clearPersistedWorkspace(workspaceScope).catch(() => undefined);
        await closeDuckDB();
        return;
      }

      const nextActiveId =
        activeSessionId === sessionId ? remaining[0].id : activeSessionId;
      saveWorkspaceCache(
        {
          sessions: remaining,
          activeSessionId: nextActiveId,
          messagesBySession: nextMessages,
          digestBySession: nextDigests,
        },
        workspaceScope,
      );
      setSessions(remaining);
      setActiveSessionId(nextActiveId);
      if (nextActiveId) {
        await saveActiveSessionId(nextActiveId, workspaceScope).catch(() => undefined);
      }
    },
    [
      activeSessionId,
      clearPythonResult,
      digestBySession,
      messagesBySession,
      notesStorageKey,
      sessions,
      workspaceScope,
    ],
  );

  const removeSessionTable = useCallback(
    async (sessionId: string, tableName: string) => {
      const target = sessions.find((s) => s.id === sessionId);
      if (!target) return;

      const remainingTables = target.tables.filter((t) => t.name !== tableName);
      if (remainingTables.length === target.tables.length) return;

      if (dbHandleRef.current && hasDuckDBHandle()) {
        try {
          await dbHandleRef.current.connection.query(
            `DROP TABLE IF EXISTS ${quoteIdent(target.schemaName)}.${quoteIdent(tableName)}`,
          );
        } catch (err) {
          reportDiagnostic(err, "workspace", { fileName: tableName });
        }
      }

      const nextPrimary =
        target.primaryTable === tableName
          ? (remainingTables[0]?.name ?? null)
          : target.primaryTable;
      const hasUserTables = remainingTables.some((t) => !t.generated);
      const updatedSession: Session = {
        ...target,
        tables: remainingTables,
        primaryTable: nextPrimary,
        fileType: hasUserTables ? target.fileType : "chat",
      };

      if (activeSessionRef.current?.id === sessionId) {
        activeSessionRef.current = updatedSession;
      }
      unregisterSession(sessionId);
      registerSession(updatedSession);

      const nextDigest =
        remainingTables.length > 0 ? await refreshDigest(updatedSession) : null;
      if (remainingTables.length === 0) {
        setDigestBySession((prev) => {
          const next = { ...prev };
          delete next[sessionId];
          return next;
        });
      }

      setSessions((previous) => {
        const nextSessions = previous.map((s) =>
          s.id === sessionId ? updatedSession : s,
        );
        saveWorkspaceCache(
          {
            sessions: nextSessions,
            activeSessionId,
            messagesBySession,
            digestBySession: nextDigest
              ? { ...digestBySession, [sessionId]: nextDigest }
              : digestBySession,
          },
          workspaceScope,
        );
        return nextSessions;
      });

      await savePersistedSession(
        {
          id: sessionId,
          session: updatedSession,
          messages: messagesBySession[sessionId] ?? [],
          traces: tracesBySession[sessionId] ?? [],
          digest: nextDigest ?? undefined,
          updatedAt: Date.now(),
        },
        workspaceScope,
      ).catch(() => undefined);
    },
    [
      activeSessionId,
      digestBySession,
      messagesBySession,
      refreshDigest,
      sessions,
      tracesBySession,
      workspaceScope,
    ],
  );

  const removeSessionDocument = useCallback(
    async (sessionId: string, fileName: string) => {
      const target = sessions.find((s) => s.id === sessionId);
      if (!target) return;

      const needle = fileName.trim().toLowerCase();
      const existingDocs = target.documents ?? [];
      const removedDoc = existingDocs.find(
        (d) => d.key === needle || d.fileName.toLowerCase() === needle,
      );
      if (!removedDoc) return;

      const remainingDocs = existingDocs.filter((d) => d.key !== removedDoc.key);
      await removeStoredSessionDocument(sessionId, removedDoc.fileName, workspaceScope).catch(
        () => undefined,
      );

      const hasUserTables = target.tables.some((t) => !t.generated);
      const nextFileType: FileKind = hasUserTables
        ? target.fileType
        : remainingDocs.length > 0
          ? remainingDocs[0].fileType
          : "chat";

      const updatedSession: Session = {
        ...target,
        documents: remainingDocs,
        fileSize: Math.max(0, (target.fileSize || 0) - (removedDoc.fileSize || 0)),
        fileType: nextFileType,
      };

      if (activeSessionRef.current?.id === sessionId) {
        activeSessionRef.current = updatedSession;
      }
      unregisterSession(sessionId);
      registerSession(updatedSession);

      setSessions((previous) => {
        const nextSessions = previous.map((s) =>
          s.id === sessionId ? updatedSession : s,
        );
        saveWorkspaceCache(
          {
            sessions: nextSessions,
            activeSessionId,
            messagesBySession,
            digestBySession,
          },
          workspaceScope,
        );
        return nextSessions;
      });

      await savePersistedSession(
        {
          id: sessionId,
          session: updatedSession,
          messages: messagesBySession[sessionId] ?? [],
          traces: tracesBySession[sessionId] ?? [],
          digest: digestBySession[sessionId],
          updatedAt: Date.now(),
        },
        workspaceScope,
      ).catch(() => undefined);
    },
    [
      activeSessionId,
      digestBySession,
      messagesBySession,
      sessions,
      tracesBySession,
      workspaceScope,
    ],
  );

  const downloadSessionDocument = useCallback(
    async (sessionId: string, fileName: string) => {
      const stored = await loadSessionAttachedFile(sessionId, fileName, workspaceScope);
      if (stored) {
        downloadFile(stored);
      }
    },
    [workspaceScope],
  );

  const clearAllLocalData = useCallback(async () => {
    abortRef.current?.abort();
    abortRef.current = null;
    clearPythonResult();
    clearBoardNotes(notesStorageKey);
    setNotesVersion((v) => v + 1);
    clearSessionRegistry();
    fileCacheRef.current.clear();
    clearAllDocumentCaches();
    setSessions([]);
    setActiveSessionId(null);
    setMessagesBySession({});
    setTracesBySession({});
    setDigestBySession({});
    setIsStreaming(false);
    setStreamingSessionId(null);
    streamingSessionRef.current = null;
    dbHandleRef.current = null;
    setDbReady(false);
    clearWorkspaceCache(workspaceScope);
    await clearPersistedWorkspace(workspaceScope).catch(() => undefined);
    await closeDuckDB();
  }, [clearPythonResult, notesStorageKey, workspaceScope]);

  const sendMessage = useCallback(
    async (rawText: string, options?: { hiddenContext?: string }) => {
      const text = rawText.trim();
      if (text.length === 0) return;

      if (!canUseWorkspaceAnalysis()) {
        openPricingModal("trial-expired");
        return;
      }

      if (isQuotaExhausted()) {
        openPricingModal("quota-exceeded");
        return;
      }

      if (isStreaming) return;

      // Auto-create a ChatGPT-style persisted session with smart naming on first message,
      // or upgrade a generic greeting title ("New Conversation") on the next real topic.
      let session = activeSession;
      if (!session) {
        const newId = createId();
        const smartTitle = generateSmartSessionTitle(text);
        session = {
          id: newId,
          fileName: smartTitle,
          fileType: "chat",
          fileSize: 0,
          uploadedAt: Date.now(),
          schemaName: buildSchemaName(newId),
          tables: [],
          primaryTable: null,
        };
        registerSession(session);
        const createdSession = session;
        setSessions((previous) => [createdSession, ...previous]);
        setActiveSessionId(newId);
        void Promise.all([
          savePersistedSession(
            {
              id: newId,
              session: createdSession,
              messages: [],
              traces: [],
              updatedAt: Date.now(),
            },
            workspaceScope,
          ),
          saveActiveSessionId(newId, workspaceScope),
        ]).catch(() => undefined);
      } else if (session.fileType === "chat" && isGenericSessionTitle(session.fileName)) {
        const upgraded = generateSmartSessionTitle(text);
        if (!isGenericSessionTitle(upgraded)) {
          const renamed = { ...session, fileName: upgraded };
          session = renamed;
          setSessions((previous) =>
            previous.map((s) => (s.id === renamed.id ? renamed : s)),
          );
        }
      }

      const hasUploadedData = Boolean(session && session.tables.length > 0);
      if (hasUploadedData && !dbHandleRef.current) {
        await ensureDuckDBHandle().catch(() => null);
      }

      const sessionId = session.id;
      const history = messagesBySession[sessionId] ?? [];
      const userMessage: ChatMessage = {
        id: createId(),
        role: "user",
        content: text,
        createdAt: Date.now(),
      };
      const currentModel = modelRef.current;
      const assistantId = createId();
      const assistantMessage: ChatMessage = {
        id: assistantId,
        role: "assistant",
        content: "",
        model: currentModel,
        createdAt: Date.now(),
      };

      setMessagesBySession((previous) => ({
        ...previous,
        [sessionId]: [
          ...(previous[sessionId] ?? []),
          userMessage,
          assistantMessage,
        ],
      }));
      setIsStreaming(true);
      setStreamingSessionId(sessionId);
      streamingSessionRef.current = sessionId;

      const controller = new AbortController();
      abortRef.current = controller;

      // Token deltas arrive many times per second. Coalescing them into one
      // render per animation frame keeps the stream smooth without dropping the
      // first characters on slower machines.
      let pendingDelta = "";
      let deltaFrame: number | null = null;

      const flushPendingDelta = () => {
        if (deltaFrame !== null) {
          window.cancelAnimationFrame(deltaFrame);
          deltaFrame = null;
        }
        if (pendingDelta.length === 0) return;

        const delta = pendingDelta;
        pendingDelta = "";
        setMessagesBySession((previous) => {
          const list = previous[sessionId] ?? [];
          return {
            ...previous,
            [sessionId]: list.map((message) =>
              message.id === assistantId
                ? { ...message, content: `${message.content}${delta}` }
                : message,
            ),
          };
        });
      };

      const scheduleDelta = (delta: string) => {
        pendingDelta += delta;
        if (deltaFrame !== null) return;
        deltaFrame = window.requestAnimationFrame(() => {
          deltaFrame = null;
          flushPendingDelta();
        });
      };

      const turnImages: string[] = [];
      const turnCodeSteps: ExecutedCodeStep[] = [];

      try {
        const result = await runAgentTurn({
          model: currentModel,
          session,
          digest: digestBySession[sessionId] ?? null,
          workspaceScope,
          history,
          userText: text,
          hiddenContext: options?.hiddenContext,
          signal: controller.signal,
          onDelta: scheduleDelta,
          onTrace: (entry) => upsertTrace(sessionId, entry),
          onSaveDataset: saveGeneratedDataset,
          onCodeStep: (step) => {
            const existingIdx = turnCodeSteps.findIndex(
              (s) =>
                s.id === step.id ||
                (s.id === 'live-stream-step' && s.language === step.language) ||
                (s.language === step.language && s.code.trim() === step.code.trim()),
            );
            if (existingIdx >= 0) {
              const prev = turnCodeSteps[existingIdx];
              turnCodeSteps[existingIdx] = {
                ...step,
                anchorOffset: prev.anchorOffset ?? step.anchorOffset,
              };
            } else {
              turnCodeSteps.push(step);
            }
            setMessagesBySession((previous) => {
              const list = previous[sessionId];
              if (!list) return previous;
              return {
                ...previous,
                [sessionId]: list.map((message) => {
                  if (message.id !== assistantId) return message;
                  return {
                    ...message,
                    codeSteps: [...turnCodeSteps],
                  };
                }),
              };
            });
          },
          onPythonResult: (pyResult) => {
            if (pyResult.error) return;
            setPythonResult(pyResult);
            setPythonHistory((prev) => {
              if (prev.length > 0 && prev[0]?.code?.trim() === pyResult.code?.trim()) {
                return [pyResult, ...prev.slice(1)];
              }
              return [pyResult, ...prev.slice(0, 4)];
            });
            if (Array.isArray(pyResult.images) && pyResult.images.length > 0) {
              for (const img of pyResult.images) {
                if (typeof img === 'string' && !turnImages.includes(img)) {
                  turnImages.push(img);
                }
              }
            }
          },
        });

        // Drain the last buffered characters before replacing with the
        // authoritative final text.
        flushPendingDelta();
        patchMessage(sessionId, assistantId, {
          content: result.text,
          usage: result.usage,
          ...(turnImages.length > 0 ? { images: turnImages } : {}),
          ...(turnCodeSteps.length > 0 ? { codeSteps: [...turnCodeSteps] } : {}),
        });

        // If the session opened with a greeting or single word (e.g. "Hello"),
        // name it cleanly in 3-5 words from the agent's response.
        const latestSession = activeSessionRef.current?.id === sessionId
          ? activeSessionRef.current
          : session;
        if (latestSession && isGenericSessionTitle(latestSession.fileName)) {
          const responseTitle = generateSessionTitleFromResponse(result.text, text);
          const renamedSession: Session = {
            ...latestSession,
            fileName: responseTitle,
          };
          session = renamedSession;
          if (activeSessionRef.current?.id === sessionId) {
            activeSessionRef.current = renamedSession;
          }
          unregisterSession(sessionId);
          registerSession(renamedSession);
          setSessions((previous) =>
            previous.map((item) => (item.id === sessionId ? renamedSession : item)),
          );
          void savePersistedSession(
            {
              id: sessionId,
              session: renamedSession,
              messages: [
                ...history,
                userMessage,
                {
                  ...assistantMessage,
                  content: result.text,
                  usage: result.usage,
                  ...(turnImages.length > 0 ? { images: turnImages } : {}),
                  ...(turnCodeSteps.length > 0 ? { codeSteps: [...turnCodeSteps] } : {}),
                },
              ],
              traces: tracesBySession[sessionId] ?? [],
              digest: digestBySession[sessionId],
              updatedAt: Date.now(),
            },
            workspaceScope,
          ).catch(() => undefined);
        }

        // Follow-ups are derived from the question, the answer, and the data.
        if (hasUploadedData) {
          void refreshSuggestions(
            session,
            assistantId,
            digestBySession[sessionId] ?? null,
            text,
            result.text,
          ).catch(() => undefined);
        }
      } catch (error) {
        flushPendingDelta();
        if (controller.signal.aborted) {
          setMessagesBySession((previous) => {
            const list = previous[sessionId] ?? [];
            return {
              ...previous,
              [sessionId]: list.map((message) =>
                message.id === assistantId
                  ? {
                      ...message,
                      suggestionsPending: false,
                      content:
                        message.content.trim().length > 0
                          ? `${message.content}\n\n_Stopped._`
                          : "_Generation stopped._",
                    }
                  : message,
              ),
            };
          });
        } else {
          reportDiagnostic(error, "chat", { fileName: session.fileName });
          const message = errorMessage(error);
          const inferredReason =
            getBillingBlockReason(error) ??
            (/too many requests/i.test(message) && isQuotaExhausted()
              ? 'quota-exceeded'
              : /403|guest.?limit|out of token/i.test(message)
                ? 'guest-limit'
                : null);
          if (inferredReason) {
            openPricingModal(inferredReason);
            const upgradeNotice =
              inferredReason === 'trial-expired'
                ? 'Your 7-day free trial has ended. Upgrade to Lumina Tabula Pro to continue.'
                : 'You have used all trial tokens. Upgrade to Lumina Tabula Pro to continue.';

            setMessagesBySession((previous) => {
              const list = previous[sessionId] ?? [];
              return {
                ...previous,
                [sessionId]: list.map((item) => {
                  if (item.id !== assistantId) return item;
                  return {
                    ...item,
                    error: true,
                    suggestionsPending: false,
                    upgradeReason: inferredReason,
                    content:
                      item.content.trim().length > 0
                        ? `${item.content}\n\n${upgradeNotice}`
                        : upgradeNotice,
                  };
                }),
              };
            });
          } else {
            const cleanMessage = /too many requests/i.test(message)
              ? 'Too many requests right now. Please wait a moment and try again.'
              : /unauthorized|missing or invalid authorization|401/i.test(message)
                ? 'Please sign in to continue analyzing your spreadsheet.'
                : /failed to fetch|networkerror|could not connect/i.test(message)
                  ? 'Could not connect right now. Please check your connection and try again.'
                  : message || 'Something went wrong. Please try again.'
            setMessagesBySession((previous) => {
              const list = previous[sessionId] ?? [];
              return {
                ...previous,
                [sessionId]: list.map((item) =>
                  item.id === assistantId
                    ? {
                        ...item,
                        error: true,
                        suggestionsPending: false,
                        content:
                          item.content.trim().length > 0
                            ? `${item.content}\n\n${cleanMessage}`
                            : cleanMessage,
                      }
                    : item,
                ),
              };
            });
          }
        }
      } finally {
        setIsStreaming(false);
        setStreamingSessionId(null);
        streamingSessionRef.current = null;
        abortRef.current = null;
        void refreshUsage();
      }
    },
    [
      activeSession,
      digestBySession,
      isStreaming,
      messagesBySession,
      model,
      patchMessage,
      refreshSuggestions,
      upsertTrace,
    ],
  );

  const stopStreaming = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const openSettings = useCallback(() => setSettingsOpen(true), []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const openReport = useCallback(() => setReportOpen(true), []);
  const closeReport = useCallback(() => setReportOpen(false), []);

  const openPanel = useCallback((tab: PanelTab = "notes") => {
    setPanelTabState(tab);
    setPanelOpenState(true);
    savePanelOpen(true);
    if (tab === 'python') preloadPythonEngine();
  }, []);

  const saveToNotes = useCallback(
    (text: string) => {
      addNoteToBoard(text, 'butter', notesStorageKey);
      setPanelTabState("notes");
      setPanelOpenState(true);
      savePanelOpen(true);
    },
    [notesStorageKey],
  );

  const clearChat = useCallback(async () => {
    const sessionId = activeSession?.id ?? GENERAL_CHAT_SESSION_ID;
    abortRef.current?.abort();
    abortRef.current = null;
    setMessagesBySession((previous) => ({
      ...previous,
      [sessionId]: [],
    }));
    setTracesBySession((previous) => ({
      ...previous,
      [sessionId]: [],
    }));
    clearPythonResult();
    clearBoardNotes(notesStorageKey);
    setNotesVersion((v) => v + 1);
    if (activeSession) {
      void savePersistedSession(
        {
          id: sessionId,
          session: activeSession,
          messages: [],
          traces: [],
          digest: digestBySession[sessionId] ?? undefined,
          updatedAt: Date.now(),
        },
        workspaceScope,
      ).catch(() => undefined);
    }
  }, [activeSession, clearPythonResult, digestBySession, notesStorageKey, workspaceScope]);

  const requestClearChat = useCallback(() => {
    setClearChatConfirmOpen(true);
  }, []);

  const cancelClearChat = useCallback(() => {
    setClearChatConfirmOpen(false);
  }, []);

  const confirmClearChat = useCallback(async () => {
    setClearChatConfirmOpen(false);
    await clearChat();
  }, [clearChat]);

  const closePanel = useCallback((persist = true) => {
    setPanelOpenState(false);
    if (persist) savePanelOpen(false);
  }, []);

  const setPanelTab = useCallback((tab: PanelTab) => {
    setPanelTabState(tab);
    setPanelOpenState(true);
    savePanelOpen(true);
    if (tab === 'python') preloadPythonEngine();
  }, []);

  const setSidebarOpen = useCallback((open: boolean, persist = true) => {
    setSidebarOpenState(open);
    if (persist) saveSidebarOpen(open);
  }, []);

  const toggleSidebar = useCallback(() => {
    setSidebarOpenState((previous) => {
      saveSidebarOpen(!previous);
      return !previous;
    });
  }, []);

  const exportTrace = useCallback(() => {
    const session = activeSession;
    if (!session) return;
    const sessionTraces = tracesBySession[session.id] ?? [];
    const blob = new Blob([buildTraceExport(session, sessionTraces)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = traceExportFileName(session);
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }, [activeSession, tracesBySession]);

  const exportTranscript = useCallback(() => {
    const session = activeSession;
    if (!session) return;
    const sessionMessages = messagesBySession[session.id] ?? [];
    downloadTextFile(
      transcriptFileName(session),
      buildTranscript(session, sessionMessages),
    );
  }, [activeSession, messagesBySession]);

  const editFigure = useCallback(
    (messageId: string, figureIndex: number, changes: FigureChanges) => {
      const session = activeSession;
      if (!session) return;
      setMessagesBySession((previous) => {
        const list = previous[session.id];
        if (!list) return previous;
        return {
          ...previous,
          [session.id]: list.map((message) =>
            message.id === messageId
              ? {
                  ...message,
                  content: editFigureContent(
                    message.content,
                    figureIndex,
                    changes,
                  ),
                }
              : message,
          ),
        };
      });
    },
    [activeSession],
  );

  const renameSession = useCallback(
    (sessionId: string, fileName: string) => {
      const trimmed = fileName.trim();
      if (!trimmed) return;
      const target = sessions.find((session) => session.id === sessionId);
      if (!target) return;

      const updated: Session = { ...target, fileName: trimmed };
      unregisterSession(sessionId);
      registerSession(updated);
      setSessions((previous) =>
        previous.map((session) =>
          session.id === sessionId ? updated : session,
        ),
      );
      void savePersistedSession(
        {
          id: sessionId,
          session: updated,
          messages: messagesBySession[sessionId] ?? [],
          traces: tracesBySession[sessionId] ?? [],
          digest: digestBySession[sessionId],
          updatedAt: Date.now(),
        },
        workspaceScope,
      );
    },
    [digestBySession, messagesBySession, sessions, tracesBySession, workspaceScope],
  );

  /**
   * Hands the original file back to the OS.
   *
   * A browser cannot spawn Excel, but it can download the exact bytes it was
   * given; the OS then opens the file with the registered spreadsheet app.
   */
  const openActiveFile = useCallback(async () => {
    const session = activeSession;
    if (!session) return;

    const cached = fileCacheRef.current.get(session.id);
    if (cached) {
      downloadFile(cached);
      return;
    }

    const stored = await loadSessionFile(session.id, workspaceScope);
    if (!stored) return;
    fileCacheRef.current.set(session.id, stored);
    downloadFile(stored);
  }, [activeSession, workspaceScope]);

  const spreadsheetReqRef = useRef(0);

  const closeSpreadsheet = useCallback(() => {
    spreadsheetReqRef.current += 1;
    setSpreadsheetSource(null);
  }, []);

  const openSpreadsheet = useCallback(
    (source: SpreadsheetSource) => {
      const reqId = ++spreadsheetReqRef.current;
      let nextSource = source;

      if (source.kind === 'static' && source.sheets.length === 1) {
        const baseSheet = source.sheets[0];
        if (pythonResult?.dfCsv) {
          const parsed = parseCsvToGrid(pythonResult.dfCsv);
          if (parsed.headers.length > 0 && parsed.rows.length > baseSheet.rows.length) {
            const baseSet = new Set(baseSheet.headers.map((h) => h.trim().toLowerCase()));
            const overlap = parsed.headers.filter((h) => baseSet.has(h.trim().toLowerCase())).length;
            if (overlap >= Math.ceil(baseSheet.headers.length / 2)) {
              nextSource = {
                ...source,
                sheets: [{ name: baseSheet.name, headers: parsed.headers, rows: parsed.rows }],
              };
            } else {
              nextSource = {
                ...source,
                sheets: [
                  baseSheet,
                  { name: 'Full Merged Data', headers: parsed.headers, rows: parsed.rows },
                ],
              };
            }
          }
        }
      }

      setSpreadsheetSource(nextSource);

      if (
        nextSource.kind === 'static' &&
        nextSource.sheets[0] &&
        nextSource.sheets[0].rows.length <= 50 &&
        dbHandleRef.current?.connection &&
        activeSession
      ) {
        const baseSheet = nextSource.sheets[0];
        const sessionTraces = tracesBySession[activeSession.id] ?? [];
        const lastSqlTrace = [...sessionTraces]
          .reverse()
          .find(
            (t) =>
              t.toolName === 'run_sql' &&
              t.status === 'success' &&
              typeof t.args?.sql === 'string' &&
              t.args.sql.trim().length > 0,
          );
        const rawSql = typeof lastSqlTrace?.args?.sql === 'string' ? lastSqlTrace.args.sql.trim() : '';
        if (rawSql && /^\s*(SELECT|WITH|FROM|VALUES|TABLE|PIVOT|UNPIVOT)\b/i.test(rawSql)) {
          const stripped = rawSql.replace(/;\s*$/, '');
          const expandedSql = /\blimit\s+\d+(?:\s+offset\s+\d+)?\s*$/i.test(stripped)
            ? stripped.replace(/\blimit\s+\d+(?:\s+offset\s+\d+)?\s*$/i, 'LIMIT 25000')
            : `${stripped} LIMIT 25000`;

          const conn = dbHandleRef.current.connection;
          const schemaName = activeSession.schemaName;
          void (async () => {
            try {
              await conn.query(`SET search_path = ${quoteString(schemaName)}`);
              const arrow = await conn.query(expandedSql);
              if (spreadsheetReqRef.current !== reqId) return;
              const cols = tableColumns(arrow);
              const rawRows = tableToRows(arrow);
              if (cols.length === 0 || rawRows.length <= baseSheet.rows.length) return;
              const baseSet = new Set(baseSheet.headers.map((h) => h.trim().toLowerCase()));
              const overlap = cols.filter((c) => baseSet.has(c.trim().toLowerCase())).length;
              if (overlap < Math.ceil(baseSheet.headers.length / 2)) return;
              const rows = rawRows.map((r) =>
                cols.map((col) => {
                  const v = r[col];
                  return v === null || v === undefined ? '' : String(v);
                }),
              );
              setSpreadsheetSource((current) => {
                if (!current || spreadsheetReqRef.current !== reqId || current.kind !== 'static') {
                  return current;
                }
                return {
                  ...current,
                  sheets: [{ name: baseSheet.name, headers: cols, rows }],
                };
              });
            } catch {
              // Keep initial preview sheet if full query cannot re-run
            }
          })();
        }
      }
    },
    [activeSession, pythonResult?.dfCsv, tracesBySession],
  );

  const runPythonCode = useCallback(
    async (code: string, _options?: { openPanel?: boolean }): Promise<PythonExecutionResult> => {
      const session = activeSession;
      const primaryTable = session?.primaryTable ?? session?.tables?.[0]?.name;
      const extraDatasets = buildExtraDatasets(
        session ? [session] : [],
        session?.schemaName,
        session?.tables?.map((t) => t.name),
      );

      try {
        const result = await runPython(code, {
          connection: dbHandleRef.current?.connection ?? null,
          schemaName: session?.schemaName,
          tableName: primaryTable,
          extraDatasets: extraDatasets.length > 0 ? extraDatasets : undefined,
        });
        setPythonResult(result);
        setPythonHistory((prev) => {
          // If previous top run is the exact same code, replace it instead of accumulating Run 1, 2, 3...
          if (prev.length > 0 && prev[0]?.code?.trim() === code.trim()) {
            return [result, ...prev.slice(1)];
          }
          return [result, ...prev.slice(0, 4)];
        });
        return result;
      } catch (error) {
        const failedResult: PythonExecutionResult = {
          code,
          stdout: '',
          stderr: '',
          images: [],
          elapsedMs: 0,
          error: error instanceof Error ? error.message : 'Execution failed.',
          executedAt: Date.now(),
        };
        setPythonResult(failedResult);
        setPythonHistory((prev) => {
          if (prev.length > 0 && prev[0]?.code?.trim() === code.trim()) {
            return [failedResult, ...prev.slice(1)];
          }
          return [failedResult, ...prev.slice(0, 4)];
        });
        return failedResult;
      }
    },
    [activeSession, sessions],
  );

  const runSqlCode = useCallback(
    async (
      sql: string,
    ): Promise<{ table?: ExecutedCodeTable; elapsedMs: number; error?: string }> => {
      try {
        const handle = await ensureDuckDBHandle();
        const res = await runSQL({
          handle,
          sql,
          schemaName: activeSession?.schemaName,
          maxRows: MAX_RESULT_ROWS,
          readOnly: true,
        });
        const rows = res.rows.map((r) =>
          res.columns.map((c) => {
            const v = r[c];
            return v === null || v === undefined ? '' : String(v);
          }),
        );
        return {
          elapsedMs: res.elapsedMs,
          table: {
            headers: res.columns,
            rows,
            totalRows: res.rowCount,
            totalCols: res.columns.length,
          },
        };
      } catch (error) {
        return {
          elapsedMs: 0,
          error: error instanceof Error ? error.message : 'SQL execution failed.',
        };
      }
    },
    [activeSession?.schemaName, ensureDuckDBHandle],
  );

  const removePythonRun = useCallback((index: number) => {
    setPythonHistory((prev) => {
      const next = prev.filter((_, i) => i !== index);
      if (next.length === 0) {
        setPythonResult(null);
      } else {
        setPythonResult(next[0]);
      }
      return next;
    });
  }, []);

  useWorkspacePersistence({
    ready: persistReadyRef,
    scope: workspaceScope,
    sessions,
    activeSessionId,
    messagesBySession,
    tracesBySession,
    digestBySession,
    isStreaming,
  });

  const state = useMemo<SessionState>(
    () => ({
      dbReady,
      dbError,
      sessions,
      activeSession,
      messages,
      traces,
      digest,
      isStreaming,
      streamingSessionId,
      upload,
      uploadQueue,
      model,
      settingsOpen,
      reportOpen,
      panelOpen,
      panelTab,
      sidebarOpen,
      sheetPicker,
      pythonResult,
      pythonHistory,
      pythonStatus,
      clearChatConfirmOpen,
      notesVersion,
      spreadsheetSource,
      documentPreview,
      replyQuote,
    }),
    [
      activeSession,
      clearChatConfirmOpen,
      dbError,
      dbReady,
      digest,
      isStreaming,
      messages,
      model,
      notesVersion,
      panelOpen,
      panelTab,
      pythonResult,
      pythonHistory,
      pythonStatus,
      reportOpen,
      sessions,
      settingsOpen,
      sheetPicker,
      sidebarOpen,
      spreadsheetSource,
      documentPreview,
      replyQuote,
      streamingSessionId,
      traces,
      upload,
      uploadQueue,
    ],
  );

  // Stable for the lifetime of the provider: action-only consumers never re-render.
  const actions = useMemo<SessionActions>(
    () => ({
      uploadFile,
      uploadFiles,
      dismissUploadErrors,
      attachSessionFile,
      newChat,
      selectSession,
      deleteSession,
      removeSessionTable,
      removeSessionDocument,
      downloadSessionDocument,
      clearAllLocalData,
      sendMessage,
      stopStreaming,
      openSettings,
      closeSettings,
      openReport,
      closeReport,
      setModel,
      openPanel,
      closePanel,
      setPanelTab,
      setSidebarOpen,
      toggleSidebar,
      exportTrace,
      exportTranscript,
      renameSession,
      replaceActiveFile,
      editFigure,
      confirmSheetSelection,
      cancelSheetSelection,
      openActiveFile,
      runPythonCode,
      runSqlCode,
      clearPythonResult,
      removePythonRun,
      saveToNotes,
      requestClearChat,
      cancelClearChat,
      confirmClearChat,
      clearChat,
      openSpreadsheet,
      closeSpreadsheet,
      openDocumentPreview,
      closeDocumentPreview,
      setReplyQuote,
      clearReplyQuote,
    }),
    [
      cancelClearChat,
      cancelSheetSelection,
      clearChat,
      clearAllLocalData,
      clearPythonResult,
      closeSpreadsheet,
      confirmClearChat,
      removePythonRun,
      closePanel,
      closeReport,
      closeSettings,
      confirmSheetSelection,
      deleteSession,
      removeSessionTable,
      removeSessionDocument,
      downloadSessionDocument,
      editFigure,
      exportTrace,
      exportTranscript,
      attachSessionFile,
      newChat,
      renameSession,
      replaceActiveFile,
      openActiveFile,
      openPanel,
      openReport,
      openSettings,
      openSpreadsheet,
      openDocumentPreview,
      closeDocumentPreview,
      setReplyQuote,
      clearReplyQuote,
      requestClearChat,
      runPythonCode,
      runSqlCode,
      saveToNotes,
      selectSession,
      sendMessage,
      setModel,
      setPanelTab,
      setSidebarOpen,
      stopStreaming,
      toggleSidebar,
      uploadFile,
      uploadFiles,
      dismissUploadErrors,
    ],
  );

  return (
    <SessionActionsContext.Provider value={actions}>
      <SessionStateContext.Provider value={state}>
        {children}
      </SessionStateContext.Provider>
    </SessionActionsContext.Provider>
  );
}
