const { app, BrowserWindow, ipcMain, nativeTheme, dialog, shell, screen, Menu, nativeImage, globalShortcut, protocol, net, safeStorage, session, Tray, Notification, powerMonitor, clipboard } = require('electron');
const fs = require('fs-extra');
const path = require('path');
const chokidar = require('chokidar');
const util = require('util');
const { createMainProcessLogger } = require('../modules/main/utils/mainProcessLogger');
const { createDeskpetService, DESKPET_SCHEME } = require('../modules/main/deskpet/petService');

if (protocol && typeof protocol.registerSchemesAsPrivileged === 'function') {
    protocol.registerSchemesAsPrivileged([
        {
            scheme: DESKPET_SCHEME,
            privileges: {
                standard: true,
                secure: true,
                supportFetchAPI: true,
                corsEnabled: true,
                stream: true,
            },
        },
    ]);
}

let mainProcessLogDir = null;
const PACKAGED_DATA_SEED_DIR_NAME = 'UniStudySeedData';

function isBrokenPipeError(error) {
    if (!error) {
        return false;
    }
    return error.code === 'EPIPE'
        || error.code === 'ERR_STREAM_DESTROYED'
        || /broken pipe/i.test(String(error.message || ''));
}

function resolveMainProcessLogDir() {
    if (mainProcessLogDir) {
        return mainProcessLogDir;
    }

    try {
        return path.join(app.getPath('userData'), '.tmp');
    } catch (_error) {
        return path.join(process.cwd(), '.tmp');
    }
}

function formatLogArg(arg) {
    if (typeof arg === 'string') {
        return arg;
    }
    if (arg instanceof Error) {
        return arg.stack || arg.message;
    }
    return util.inspect(arg, { depth: 5, breakLength: 160 });
}

const mainProcessLogger = createMainProcessLogger({
    resolveLogDir: resolveMainProcessLogDir,
    filename: 'main-process.log',
    rotatedFilename: 'main-process.prev.log',
});

function appendMainProcessLog(methodName, args) {
    try {
        mainProcessLogger.appendLine(
            `[${new Date().toISOString()}][${methodName}] ${args.map(formatLogArg).join(' ')}\n`
        );
    } catch (_error) {
        // Logging must never be able to break app startup.
    }
}

process.once('exit', () => {
    mainProcessLogger.flushSync();
});

function installSafeConsoleWrite() {
    const safeWrap = (methodName) => {
        const originalMethod = console[methodName];
        if (typeof originalMethod !== 'function') {
            return;
        }

        console[methodName] = (...args) => {
            appendMainProcessLog(methodName, args);
            try {
                return originalMethod.apply(console, args);
            } catch (error) {
                if (!isBrokenPipeError(error)) {
                    throw error;
                }
                return undefined;
            }
        };
    };

    [process.stdout, process.stderr].forEach((stream) => {
        if (!stream || typeof stream.on !== 'function') {
            return;
        }

        stream.on('error', (error) => {
            if (!isBrokenPipeError(error)) {
                try {
                    const logDir = resolveMainProcessLogDir();
                    fs.ensureDirSync(logDir);
                    fs.appendFileSync(
                        path.join(logDir, 'main-process-stream-errors.log'),
                        `[${new Date().toISOString()}] ${error?.stack || error}\n`
                    );
                } catch (_writeError) {
                    // Swallow secondary logging failures to avoid cascading crashes.
                }
            }
        });
    });

    safeWrap('log');
    safeWrap('info');
    safeWrap('warn');
    safeWrap('error');
}

installSafeConsoleWrite();

// Errors nobody caught still land in main-process.log, so a diagnostics export can show them.
process.on('unhandledRejection', (reason) => {
    console.error('[UniStudyMain] unhandledRejection:', reason);
});
process.on('uncaughtExceptionMonitor', (error, origin) => {
    console.error(`[UniStudyMain] uncaughtException (${origin}):`, error);
    mainProcessLogger.flushSync();
});

const settingsHandlers = require('../modules/main/ipc/settingsHandlers');
const modelServiceHandlers = require('../modules/main/ipc/modelServiceHandlers');
const fileDialogHandlers = require('../modules/main/ipc/fileDialogHandlers');
const { getAgentConfigById, ...agentHandlers } = require('../modules/main/ipc/agentHandlers');
const chatHandlers = require('../modules/main/ipc/chatHandlers');
const knowledgeBaseHandlers = require('../modules/main/ipc/knowledgeBaseHandlers');
const notesHandlers = require('../modules/main/ipc/notesHandlers');
const promptHandlers = require('../modules/main/ipc/promptHandlers');
const studyHandlers = require('../modules/main/ipc/studyHandlers');
const themeHandlers = require('../modules/main/ipc/themeHandlers');
const emoticonHandlers = require('../modules/main/ipc/emoticonHandlers');
const dshHandlers = require('../modules/main/ipc/dshHandlers');
const dshBridge = require('../modules/main/dsh/bridge');
const { ok, fail } = require('../modules/main/ipc/ipcResult');
const fileManager = require('../modules/main/fileManager');
const knowledgeBase = require('../modules/main/knowledge-base');
const modelUsageTracker = require('../modules/main/modelUsageTracker');
const SettingsManager = require('../modules/main/utils/appSettingsManager');
const { createSecretFieldCodec, createSafeStorageCipher } = require('../modules/main/utils/secretFieldCodec');
const { attachNavigationGuard } = require('../modules/main/utils/navigationGuard');
const { attachRendererRecovery, RECOVERY_DIALOG } = require('../modules/main/utils/rendererRecovery');
const { collectDiagnostics, defaultDiagnosticsFileName, DIAGNOSTICS_NOTICE } = require('../modules/main/utils/diagnosticsReport');
const { createQuitFlusher } = require('../modules/main/utils/quitFlush');
const { captureScreenRegion, singleFlight } = require('../modules/main/utils/screenSnip');
const { attachPermissionPolicy } = require('../modules/main/utils/permissionPolicy');
const AgentConfigManager = require('../modules/main/utils/agentConfigManager');
const { resolveDataRootPaths } = require('../modules/main/utils/dataRootResolver');
const { shouldSeedDefaultDataRoot } = require('../modules/main/utils/bootstrapSettings');
const { seedDefaultDataRootIfChanged } = require('../modules/main/utils/defaultDataSeeder');
const { PRELOAD_ROLES, resolveProjectPreload } = require('../modules/main/services/preloadPaths');
const appUpdater = require('../modules/main/services/appUpdater');
const {
    createStudyReminder,
    buildTrayMenuTemplate,
    loginItemOptions,
    isHiddenLaunch,
} = require('../modules/main/services/studyReminder');

const SRC_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(SRC_ROOT, '..');
const DEFAULT_DATA_SEED_ROOT = path.join(SRC_ROOT, 'seed', 'default-data-root');
let DATA_ROOT_PATHS = null;
let DATA_ROOT = null;
let AGENT_DIR = null;
let USER_DATA_DIR = null;
let SETTINGS_FILE = null;
let USER_AVATAR_FILE = null;
let AVATAR_IMAGE_DIR = null;

function ensureDataRootPaths() {
    if (DATA_ROOT_PATHS) {
        return DATA_ROOT_PATHS;
    }

    DATA_ROOT_PATHS = resolveDataRootPaths({ app, env: process.env, cwd: REPO_ROOT });
    DATA_ROOT = DATA_ROOT_PATHS.dataRoot;
    AGENT_DIR = DATA_ROOT_PATHS.agentsDir;
    USER_DATA_DIR = DATA_ROOT_PATHS.userDataDir;
    SETTINGS_FILE = DATA_ROOT_PATHS.settingsFile;
    USER_AVATAR_FILE = DATA_ROOT_PATHS.userAvatarFile;
    AVATAR_IMAGE_DIR = DATA_ROOT_PATHS.avatarImageDir;
    mainProcessLogDir = path.join(DATA_ROOT, '.tmp');
    return DATA_ROOT_PATHS;
}

function resolveDefaultDataSeedRoot() {
    const candidates = [];

    try {
        const exePath = app.getPath('exe');
        if (exePath) {
            candidates.push(path.join(path.dirname(exePath), PACKAGED_DATA_SEED_DIR_NAME));
        }
    } catch (_error) {
        // app.getPath('exe') can be unavailable in tests or early startup.
    }

    candidates.push(DEFAULT_DATA_SEED_ROOT);

    for (const candidate of candidates) {
        try {
            if (candidate && fs.existsSync(candidate)) {
                return candidate;
            }
        } catch (_error) {
            // Continue to the next candidate.
        }
    }

    return DEFAULT_DATA_SEED_ROOT;
}

let mainWindow = null;
let deskpetService = null;
const openChildWindows = [];
let settingsManager = null;
// Daily review reminder: with it on, closing the window hides to the tray.
let appTray = null;
let isQuitting = false;
let studyReminder = null;
let appliedLoginItem = null;
// A launch at login starts in the tray (only when the reminder keeps one).
let startHidden = isHiddenLaunch(process.argv);
let agentConfigManager = null;
let historyWatcher = null;
let lastInternalSaveTime = 0;
let internalSaveTimeout = null;
let isEditingInProgress = false;
const INTERNAL_SAVE_WINDOW_MS = 2000;
let windowHandlersRegistered = false;
let watcherHandlersRegistered = false;
let exportHandlerRegistered = false;
let updaterHandlersRegistered = false;
let coreServicesInitialized = false;
let coreIpcRegistered = false;
let domainIpcRegistered = false;
let deferredServicesPromise = null;

const fileWatcher = {
    watchFile(filePath, callback) {
        this.stopWatching();
        historyWatcher = chokidar.watch(filePath, {
            persistent: true,
            ignoreInitial: true,
            awaitWriteFinish: {
                stabilityThreshold: 300,
                pollInterval: 100,
            },
        });

        historyWatcher.on('all', (_event, changedPath) => {
            const now = Date.now();
            const withinInternalWindow = (now - lastInternalSaveTime) < INTERNAL_SAVE_WINDOW_MS;
            if (withinInternalWindow || isEditingInProgress) {
                return;
            }
            callback(changedPath);
        });

        historyWatcher.on('error', (error) => {
            console.error('[UniStudyWatcher] error:', error);
        });
    },
    stopWatching() {
        if (historyWatcher) {
            historyWatcher.close();
            historyWatcher = null;
        }
        isEditingInProgress = false;
        lastInternalSaveTime = 0;
        if (internalSaveTimeout) {
            clearTimeout(internalSaveTimeout);
            internalSaveTimeout = null;
        }
    },
    signalInternalSave() {
        lastInternalSaveTime = Date.now();
        if (internalSaveTimeout) {
            clearTimeout(internalSaveTimeout);
        }
        internalSaveTimeout = setTimeout(() => {
            internalSaveTimeout = null;
        }, INTERNAL_SAVE_WINDOW_MS + 1000);
    },
    setEditingMode(editing) {
        isEditingInProgress = Boolean(editing);
    },
};

async function bootstrapIndependentDataRoot() {
    ensureDataRootPaths();
    await fs.ensureDir(DATA_ROOT);
    const seedingEnabled = shouldSeedDefaultDataRoot(process.env);
    const seedRoot = resolveDefaultDataSeedRoot();
    const seedResult = seedingEnabled
        ? await seedDefaultDataRootIfChanged({
            dataRoot: DATA_ROOT,
            seedRoot,
            appVersion: app.getVersion(),
        })
        : {
            copiedFiles: 0,
            skippedFiles: 0,
            hydratedHistories: 0,
            chatHistoryImports: 0,
            knowledgeBaseImports: { knowledgeBases: 0, documents: 0, chunks: 0 },
            seedRootMissing: false,
        };
    console.log(`[UniStudyBootstrap] Data root: ${DATA_ROOT}`);
    if (seedingEnabled) {
        console.log(`[UniStudyBootstrap] Seed root: ${seedRoot}`);
        if (seedResult.copiedFiles > 0) {
            console.log(`[UniStudyBootstrap] Seeded ${seedResult.copiedFiles} default data file(s).`);
        }
    } else {
        console.log('[UniStudyBootstrap] Default seed skipped by UNISTUDY_SKIP_DEFAULT_SEED.');
    }
    if (DATA_ROOT_PATHS.source === 'env-override') {
        console.log('[UniStudyBootstrap] Using UNISTUDY_DATA_ROOT override.');
    } else if (DATA_ROOT_PATHS.source === 'portable-sibling') {
        console.log('[UniStudyBootstrap] Using portable sibling data root.');
    } else if (DATA_ROOT_PATHS.source === 'installed-contest-userData') {
        console.log('[UniStudyBootstrap] Using installed contest AppData root.');
    } else {
        console.log('[UniStudyBootstrap] Using Electron userData default.');
    }
}

function getSelectionListenerStatus() {
    return false;
}

function startSelectionListener() {
    return false;
}

function stopSelectionListener() {
    return false;
}

function broadcastWindowState() {
    if (!mainWindow || mainWindow.isDestroyed()) {
        return;
    }
    const channels = mainWindow.isMaximized()
        ? ['window-maximized', 'window:maximized']
        : ['window-unmaximized', 'window:unmaximized'];

    channels.forEach((channel) => {
        mainWindow.webContents.send(channel);
    });
}

function registerWindowHandlers() {
    if (windowHandlersRegistered) {
        return;
    }

    const registerWindowEvent = (channels, handler) => {
        channels.forEach((channel) => {
            ipcMain.on(channel, handler);
        });
    };

    registerWindowEvent(['minimize-window', 'window:minimize'], (event) => {
        BrowserWindow.fromWebContents(event.sender)?.minimize();
    });

    registerWindowEvent(['maximize-window', 'window:maximize'], (event) => {
        const win = BrowserWindow.fromWebContents(event.sender);
        if (!win) return;
        if (win.isMaximized()) {
            win.unmaximize();
        } else {
            win.maximize();
        }
    });

    registerWindowEvent(['unmaximize-window', 'window:unmaximize'], (event) => {
        BrowserWindow.fromWebContents(event.sender)?.unmaximize();
    });

    registerWindowEvent(['close-window', 'window:close'], (event) => {
        BrowserWindow.fromWebContents(event.sender)?.close();
    });

    registerWindowEvent(['open-dev-tools', 'window:open-dev-tools'], (event) => {
        BrowserWindow.fromWebContents(event.sender)?.webContents.openDevTools({ mode: 'detach' });
    });

    ['get-platform', 'window:get-platform'].forEach((channel) => {
        ipcMain.handle(channel, () => process.platform);
    });

    ipcMain.handle('renderer:fatal-error', (_event, payload = {}) => {
        const phase = typeof payload.phase === 'string' && payload.phase.trim()
            ? payload.phase.trim()
            : 'runtime';
        const message = typeof payload.message === 'string' && payload.message.trim()
            ? payload.message.trim()
            : 'Unknown renderer fatal error';
        const stack = typeof payload.stack === 'string' ? payload.stack.trim() : '';
        const source = typeof payload.source === 'string' ? payload.source.trim() : '';

        console.error(`[UniStudyRenderer][Fatal][${phase}] ${message}`);
        if (source) {
            console.error(`[UniStudyRenderer][Fatal][source] ${source}`);
        }
        if (stack) {
            console.error(stack);
        }

        return ok();
    });

    windowHandlersRegistered = true;
}

function registerWatcherHandlers() {
    if (watcherHandlersRegistered) {
        return;
    }

    ipcMain.handle('watcher:start', (_event, filePath, agentId, topicId) => {
        if (typeof filePath !== 'string' || filePath.trim() === ''
            || typeof agentId !== 'string' || agentId.trim() === ''
            || typeof topicId !== 'string' || topicId.trim() === '') {
            return fail('watcher:start expects non-empty filePath, agentId, and topicId.');
        }

        fileWatcher.watchFile(filePath, (changedPath) => {
            if (mainWindow && !mainWindow.isDestroyed()) {
                const payload = { path: changedPath, agentId, topicId };
                mainWindow.webContents.send('history-file-updated', payload);
                mainWindow.webContents.send('watcher:history-updated', payload);
            }
        });
        return ok({ watching: filePath });
    });

    ipcMain.handle('watcher:stop', () => {
        fileWatcher.stopWatching();
        return ok();
    });

    watcherHandlersRegistered = true;
}

function formatTimestampForFilename(timestamp) {
    const date = new Date(timestamp);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    const seconds = String(date.getSeconds()).padStart(2, '0');
    return `${year}${month}${day}_${hours}${minutes}${seconds}`;
}

function registerExportHandler() {
    if (exportHandlerRegistered) {
        return;
    }

    ipcMain.handle('export-topic-as-markdown', async (_event, exportData) => {
        const { topicName, markdownContent } = exportData || {};
        if (!topicName || !markdownContent) {
            return fail('Missing topicName or markdownContent.');
        }

        const safeTopicName = topicName.replace(/[/\\?%*:|"<>]/g, '-');
        const defaultFileName = `${safeTopicName}-${formatTimestampForFilename(Date.now())}.md`;
        const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
            title: 'Export Topic as Markdown',
            defaultPath: defaultFileName,
            filters: [
                { name: 'Markdown Files', extensions: ['md'] },
                { name: 'All Files', extensions: ['*'] },
            ],
        });

        if (canceled || !filePath) {
            return fail('Export cancelled.');
        }

        try {
            await fs.writeFile(filePath, markdownContent, 'utf8');
            shell.showItemInFolder(filePath);
            return ok({ path: filePath });
        } catch (error) {
            console.error('[UniStudyExport] failed:', error);
            return fail(error);
        }
    });

    exportHandlerRegistered = true;
}

function registerUpdaterHandlers() {
    if (updaterHandlersRegistered) {
        return;
    }

    const invokeUpdater = async (action, task) => {
        try {
            return ok(await task());
        } catch (error) {
            console.error(`[UniStudyUpdater] ${action} failed:`, error);
            return fail(error);
        }
    };

    ipcMain.handle('app:get-update-info', () => ok(appUpdater.getInfo()));
    ipcMain.handle('app:check-for-updates', () => invokeUpdater('check for updates', appUpdater.checkForUpdates));
    ipcMain.handle('app:download-update', () => invokeUpdater('download update', appUpdater.downloadUpdate));
    ipcMain.handle('app:quit-and-install', () => {
        // The updater closes windows before quitting; do not hide them to the tray.
        isQuitting = true;
        return invokeUpdater('quit and install', appUpdater.quitAndInstall);
    });
    // "截图提问": the system snipping tool puts the region on the clipboard.
    // One snip at a time: a second click while the picker is open shares the first result.
    const captureScreenRegionOnce = singleFlight(async () => {
        try {
            const execFileAsync = util.promisify(require('child_process').execFile);
            return await captureScreenRegion({
                readClipboardPng: () => {
                    const image = clipboard.readImage();
                    return image && !image.isEmpty() ? image.toPNG() : null;
                },
                openUrl: (url) => shell.openExternal(url),
                runCommand: (file, args) => execFileAsync(file, args, { timeout: 120_000 }),
            });
        } catch (error) {
            console.error('[UniStudySnip] capture failed:', error);
            return { success: false, reason: 'failed', error: error?.message || String(error) };
        }
    });
    ipcMain.handle('app:capture-screen-region', () => captureScreenRegionOnce());
    ipcMain.handle('app:export-diagnostics', async () => {
        try {
            const notice = await dialog.showMessageBox(mainWindow || undefined, {
                type: 'info',
                ...DIAGNOSTICS_NOTICE,
                buttons: [...DIAGNOSTICS_NOTICE.buttons],
                defaultId: 0,
                cancelId: 1,
                noLink: true,
            });
            if (notice.response === 1) {
                return ok({ canceled: true });
            }
            const report = await collectDiagnostics({
                appInfo: {
                    应用版本: app.getVersion(),
                    是否打包: app.isPackaged,
                    Electron: process.versions.electron,
                    Chrome: process.versions.chrome,
                    Node: process.versions.node,
                    系统: `${process.platform} ${process.getSystemVersion?.() || ''} ${process.arch}`.trim(),
                    系统语言: app.getLocale?.(),
                    数据目录: DATA_ROOT,
                    数据目录来源: DATA_ROOT_PATHS?.source,
                },
                readSettings: () => settingsManager?.readSettings?.(),
                logDir: resolveMainProcessLogDir(),
            });
            const { canceled, filePath } = await dialog.showSaveDialog(mainWindow || undefined, {
                title: '导出诊断包',
                defaultPath: path.join(app.getPath('desktop'), defaultDiagnosticsFileName()),
                filters: [{ name: '文本文件', extensions: ['txt'] }],
            });
            if (canceled || !filePath) {
                return ok({ canceled: true });
            }
            await fs.writeFile(filePath, report, 'utf8');
            try {
                shell.showItemInFolder(filePath);
            } catch (_error) {
                // Showing the folder is a convenience only.
            }
            return ok({ path: filePath });
        } catch (error) {
            console.error('[UniStudyDiagnostics] export failed:', error);
            return fail(error);
        }
    });

    updaterHandlersRegistered = true;
}

function createWindow() {
    let initialWidth = 1480;
    let initialHeight = 880;
    try {
        const workArea = screen?.getPrimaryDisplay?.()?.workAreaSize;
        if (workArea && workArea.width > 0 && workArea.height > 0) {
            initialWidth = Math.min(1480, Math.max(960, workArea.width - 48));
            initialHeight = Math.min(880, Math.max(660, workArea.height - 32));
        }
    } catch (_error) {
        // Fallback to safe defaults if display metrics are unavailable.
    }

    mainWindow = new BrowserWindow({
        title: 'UniStudy 2.0',
        width: initialWidth,
        height: initialHeight,
        minWidth: 900,
        minHeight: 640,
        center: true,
        // Shown on ready-to-show (below) so the first paint is not a blank frame.
        show: false,
        frame: false,
        backgroundColor: '#efe7db',
        titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
        icon: path.join(SRC_ROOT, 'assets', 'icon.png'),
        webPreferences: {
            preload: resolveProjectPreload(SRC_ROOT, PRELOAD_ROLES.LITE),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
        },
    });

    mainWindow.once('ready-to-show', () => {
        if (startHidden) {
            return;
        }
        if (mainWindow && !mainWindow.isDestroyed()) {
            if (!mainWindow.isVisible()) {
                mainWindow.show();
            }
            mainWindow.focus();
        }
    });
    // If the page never reports ready (a renderer error), show the window anyway.
    const showFallbackTimer = setTimeout(() => {
        if (startHidden) {
            return;
        }
        if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
            mainWindow.show();
        }
    }, 4000);
    showFallbackTimer.unref?.();

    mainWindow.removeMenu();

    mainWindow.on('maximize', broadcastWindowState);
    mainWindow.on('unmaximize', broadcastWindowState);
    mainWindow.webContents.on('before-input-event', (event, input) => {
        if (input.type !== 'keyDown') {
            return;
        }

        const commandOrControl = process.platform === 'darwin' ? input.meta : input.control;

        if (input.key === 'F5' || (commandOrControl && input.key.toLowerCase() === 'r' && !input.shift)) {
            event.preventDefault();
            mainWindow.webContents.reload();
            return;
        }

        if (commandOrControl && input.shift && input.key.toLowerCase() === 'r') {
            event.preventDefault();
            mainWindow.webContents.reloadIgnoringCache();
            return;
        }

        if (commandOrControl && input.shift && input.key.toLowerCase() === 'i') {
            event.preventDefault();
            mainWindow.webContents.openDevTools({ mode: 'detach' });
        }
    });
    mainWindow.webContents.on('did-finish-load', () => {
        broadcastWindowState();
        themeHandlers.broadcastThemeUpdate(nativeTheme.shouldUseDarkColors ? 'dark' : 'light');
    });
    mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
        // -3 (ERR_ABORTED): a load replaced by the next one, such as the startup splash.
        if (errorCode === -3) {
            return;
        }
        console.error('[UniStudyWindow] did-fail-load:', {
            errorCode,
            errorDescription,
            validatedURL,
            isMainFrame,
        });
    });
    // A dead page reloads by itself; after repeated crashes the student is asked.
    attachRendererRecovery(mainWindow, {
        askToRecover: async () => {
            const { response } = await dialog.showMessageBox({
                type: 'warning',
                ...RECOVERY_DIALOG,
                buttons: [...RECOVERY_DIALOG.buttons],
                defaultId: 0,
                cancelId: 0,
                noLink: true,
            });
            return response === 1 ? 'quit' : 'reload';
        },
        onQuit: () => app.quit(),
    });
    mainWindow.on('unresponsive', () => {
        console.error('[UniStudyWindow] main window became unresponsive.');
    });

    mainWindow.on('close', (event) => {
        // With the reminder on, the cross hides to the tray so the reminder still fires.
        if (!isQuitting && appTray && !appTray.isDestroyed?.()) {
            event.preventDefault();
            mainWindow.hide();
        }
    });

    mainWindow.on('closed', () => {
        mainWindow = null;
        deskpetService?.dispose?.();
    });
}

function getMainWindow() {
    return mainWindow;
}

function showMainWindow() {
    startHidden = false;
    if (!mainWindow || mainWindow.isDestroyed()) {
        createWindow();
        void loadMainWindow();
        return;
    }
    if (mainWindow.isMinimized()) {
        mainWindow.restore();
    }
    mainWindow.show();
    mainWindow.focus();
}

async function getDueReviewCount() {
    const runtime = dshBridge.getRuntime?.();
    if (!runtime?.memory?.getFsrsDashboard) {
        return null;
    }
    const dashboard = await runtime.memory.getFsrsDashboard();
    const due = Number(dashboard?.summary?.dueCount);
    return Number.isFinite(due) ? due : null;
}

function refreshTrayMenu(dueCount = 0) {
    if (!appTray || appTray.isDestroyed?.()) {
        return;
    }
    appTray.setContextMenu(Menu.buildFromTemplate(buildTrayMenuTemplate({
        dueCount,
        onOpen: showMainWindow,
        onQuit: () => app.quit(),
    })));
}

function syncStudyReminderShell({ enabled, launchAtLogin }) {
    if (enabled && !appTray) {
        try {
            appTray = new Tray(nativeImage.createFromPath(path.join(SRC_ROOT, 'assets', 'icon.png')).resize({ width: 16, height: 16 }));
            appTray.setToolTip('UniStudy');
            appTray.on('click', showMainWindow);
            refreshTrayMenu(0);
            void getDueReviewCount().then((due) => refreshTrayMenu(due || 0)).catch(() => {});
        } catch (error) {
            console.warn('[UniStudyReminder] tray icon failed:', error?.message || error);
            appTray = null;
        }
    } else if (!enabled && appTray) {
        appTray.destroy();
        appTray = null;
    }
    // A hidden start with no tray to come back from would be invisible.
    if (startHidden && !appTray) {
        showMainWindow();
    }
    const wantLogin = launchAtLogin === true;
    if (appliedLoginItem !== wantLogin && app.isPackaged) {
        try {
            app.setLoginItemSettings(loginItemOptions(wantLogin));
            appliedLoginItem = wantLogin;
        } catch (error) {
            console.warn('[UniStudyReminder] launch at login failed:', error?.message || error);
        }
    }
}

function startStudyReminder() {
    if (studyReminder) {
        return;
    }
    studyReminder = createStudyReminder({
        getSettings: () => settingsManager?.readSettings?.(),
        getDueCount: async () => {
            const due = await getDueReviewCount();
            if (due !== null) {
                refreshTrayMenu(due);
            }
            return due;
        },
        onSettings: syncStudyReminderShell,
        notify: ({ title, body }) => {
            if (!Notification.isSupported()) {
                return;
            }
            const note = new Notification({ title, body, icon: path.join(SRC_ROOT, 'assets', 'icon.png') });
            note.on('click', showMainWindow);
            note.show();
        },
    });
    studyReminder.start();
}

function getOpenChildWindows() {
    return openChildWindows;
}

async function initializeCoreServices() {
    if (coreServicesInitialized) {
        return;
    }

    ensureDataRootPaths();
    await bootstrapIndependentDataRoot();
    await fs.ensureDir(AGENT_DIR);
    await fs.ensureDir(USER_DATA_DIR);

    settingsManager = new SettingsManager(SETTINGS_FILE, {
        // API keys are stored encrypted with the OS keychain (DPAPI on Windows).
        secretCodec: createSecretFieldCodec(createSafeStorageCipher(safeStorage)),
    });
    settingsManager.startCleanupTimer();
    settingsManager.startAutoBackup(USER_DATA_DIR);

    agentConfigManager = new AgentConfigManager(AGENT_DIR);
    agentConfigManager.startCleanupTimer();

    fileManager.initializeFileManager(USER_DATA_DIR, AGENT_DIR);
    modelUsageTracker.initializeModelUsageTracker({ dataRoot: DATA_ROOT });

    coreServicesInitialized = true;
}

function registerCoreIpc() {
    if (coreIpcRegistered) {
        return;
    }

    registerWindowHandlers();
    registerWatcherHandlers();
    registerExportHandler();
    appUpdater.initialize({ app, getMainWindow });
    registerUpdaterHandlers();

    coreIpcRegistered = true;
}

async function registerDomainIpc() {
    if (domainIpcRegistered) {
        return;
    }

    ensureDataRootPaths();
    await emoticonHandlers.initialize({
        SETTINGS_FILE,
        DATA_ROOT,
        PROJECT_ROOT: REPO_ROOT,
    });
    emoticonHandlers.setupEmoticonHandlers();

    settingsHandlers.initialize({
        SETTINGS_FILE,
        USER_AVATAR_FILE,
        AGENT_DIR,
        DATA_ROOT,
        PROJECT_ROOT: REPO_ROOT,
        settingsManager,
        agentConfigManager,
    });
    modelServiceHandlers.initialize({ settingsManager });

    fileDialogHandlers.initialize(getMainWindow, {
        getMainWindow,
        getSelectionListenerStatus,
        stopSelectionListener,
        startSelectionListener,
        openChildWindows,
        getOpenChildWindows,
    });

    agentHandlers.initialize({
        AGENT_DIR,
        USER_DATA_DIR,
        DATA_ROOT,
        AVATAR_IMAGE_DIR,
        SETTINGS_FILE,
        USER_AVATAR_FILE,
        settingsManager,
        agentConfigManager,
        getSelectionListenerStatus,
        stopSelectionListener,
        startSelectionListener,
    });

    deskpetService = createDeskpetService({
        electron: {
            BrowserWindow,
            Menu,
            nativeImage,
            screen,
            globalShortcut,
            protocol,
            net,
            dialog,
        },
        srcRoot: SRC_ROOT,
        dataRoot: DATA_ROOT,
        getMainWindow,
        resolvePreload: () => resolveProjectPreload(SRC_ROOT, PRELOAD_ROLES.DESKPET),
    });

    await deskpetService.initialize({ ipcMain });

    chatHandlers.initialize(getMainWindow, {
        getMainWindow,
        AGENT_DIR,
        USER_DATA_DIR,
        DATA_ROOT,
        PROJECT_ROOT: REPO_ROOT,
        fileWatcher,
        settingsManager,
        agentConfigManager,
        dshBridge,
        onChatStreamEvent: (payload, streamContext) => {
            deskpetService?.handleChatStreamEvent?.(payload, streamContext);
        },
        getSelectionListenerStatus,
        stopSelectionListener,
        startSelectionListener,
    });

    dshHandlers.initialize({
        dshBridge,
        getMainWindow: () => mainWindow,
    });

    void dshBridge.initialize({
        dataRoot: DATA_ROOT,
        settingsManager,
        agentConfigManager,
        knowledgeBase,
        studyServices: chatHandlers.getStudyServices(),
    }).catch((error) => {
        console.warn('[UniStudyBootstrap] DeepSeek Harness runtime fallback active:', error?.message || error);
    });

    knowledgeBaseHandlers.initialize({
        agentConfigManager,
        ensureKnowledgeBaseReady,
    });

    notesHandlers.initialize({
        DATA_ROOT,
        agentConfigManager,
    });

    studyHandlers.initialize({
        DATA_ROOT,
        AGENT_DIR,
        USER_DATA_DIR,
        settingsManager,
        studyServices: chatHandlers.getStudyServices(),
    });

    promptHandlers.initialize({
        AGENT_DIR,
        DATA_ROOT,
    });

    themeHandlers.initialize({
        getMainWindow,
        getOpenChildWindows,
        projectRoot: REPO_ROOT,
        APP_DATA_ROOT_IN_PROJECT: DATA_ROOT,
        settingsManager,
    });

    domainIpcRegistered = true;
}

function startDeferredServices() {
    if (deferredServicesPromise) {
        return deferredServicesPromise;
    }

    ensureDataRootPaths();
    deferredServicesPromise = (async () => {
        try {
            await knowledgeBase.initializeKnowledgeBase({
                dataRoot: DATA_ROOT,
                settingsManager,
                agentConfigManager,
                agentDir: AGENT_DIR,
            });
        } catch (error) {
            deferredServicesPromise = null;
            throw error;
        }
    })();

    deferredServicesPromise.catch((error) => {
        console.error('[UniStudyBootstrap] Deferred services failed to start:', error);
    });

    return deferredServicesPromise;
}

async function ensureKnowledgeBaseReady() {
    return startDeferredServices();
}

async function bootstrap() {
    await initializeCoreServices();
    registerCoreIpc();
    await registerDomainIpc();
}

// The loading screen shows while the main process starts its services, so the
// window appears at once instead of after bootstrap (it used to stay hidden,
// then blank, until every service was ready). loadMainWindow replaces it.
let splashLoadPromise = null;

function showStartupSplash() {
    const win = getMainWindow();
    if (!win || win.isDestroyed()) {
        return;
    }
    splashLoadPromise = win.loadFile(path.join(SRC_ROOT, 'renderer', 'splash.html')).catch(() => {
        // Replaced by the main page before it finished loading: nothing to do.
    });
}

async function loadMainWindow() {
    const win = getMainWindow();
    if (!win || win.isDestroyed()) {
        return;
    }

    if (splashLoadPromise) {
        let timerId = null;
        try {
            await Promise.race([
                splashLoadPromise,
                new Promise((resolve) => {
                    timerId = setTimeout(resolve, 600);
                }),
            ]);
        } finally {
            if (timerId !== null) {
                clearTimeout(timerId);
            }
            splashLoadPromise = null;
        }
        if (win.isDestroyed()) {
            return;
        }
    }

    const indexPath = path.join(SRC_ROOT, 'renderer', 'index.html');
    try {
        await win.loadFile(indexPath);
    } catch (error) {
        const isSplashAbort = (error?.errno === -3 || error?.code === 'ERR_ABORTED')
            && String(error?.message || '').includes('splash.html');
        if (isSplashAbort && !win.isDestroyed()) {
            await win.loadFile(indexPath);
            return;
        }
        console.error('[UniStudyWindow] Failed to load main renderer:', {
            indexPath,
            error: error?.stack || error,
        });
        throw error;
    }
}

// The installed app runs one copy; a second launch (say, while hidden in the
// tray) shows the first. Dev and test runs may still start several.
// Windows only shows toasts for an app with an AppUserModelID; it must match build.appId.
if (process.platform === 'win32') {
    app.setAppUserModelId('com.unistudy.desktop');
}
const hasInstanceLock = app.isPackaged ? app.requestSingleInstanceLock() : true;
if (!hasInstanceLock) {
    app.quit();
} else {
    app.on('second-instance', () => showMainWindow());
}

// Links clicked inside app pages open in the system browser, never in-app.
app.on('web-contents-created', (_event, contents) => {
    attachNavigationGuard(contents, { openExternal: (url) => shell.openExternal(url) });
});

app.whenReady().then(async () => {
    if (!hasInstanceLock) {
        return;
    }
    try {
        // Deny camera, location, notifications etc.; the mic only for voice input.
        attachPermissionPolicy(session.defaultSession, {
            isMainWindowContents: (contents) => Boolean(contents && mainWindow && !mainWindow.isDestroyed() && contents === mainWindow.webContents),
        });
        const startedAt = Date.now();
        createWindow();
        showStartupSplash();
        await bootstrap();
        const bootstrapMs = Date.now() - startedAt;
        const windowLoadPromise = loadMainWindow();
        startDeferredServices();
        await windowLoadPromise;
        startStudyReminder();
        powerMonitor?.on?.('shutdown', flushForSystemShutdown);
        console.log(`[UniStudyBootstrap] Window ready: services ${bootstrapMs} ms, page ${Date.now() - startedAt - bootstrapMs} ms.`);
    } catch (error) {
        console.error('[UniStudyBootstrap] Startup failed:', error);
        const win = getMainWindow();
        if (win && !win.isDestroyed()) {
            const message = String(error?.stack || error || 'Unknown startup error')
                .replace(/[&<>]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[char]));
            await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent([
                '<!doctype html>',
                '<html><head><meta charset="utf-8"><title>UniStudy startup error</title>',
                '<style>body{font-family:system-ui,Segoe UI,sans-serif;background:#efe7db;color:#271f18;margin:48px;line-height:1.55}pre{white-space:pre-wrap;background:rgba(255,255,255,.72);padding:16px;border-radius:8px}</style>',
                '</head><body><h1>UniStudy 启动失败</h1>',
                '<p>请查看数据目录中的 <code>.tmp/main-process.log</code> 获取详细错误信息。</p>',
                `<pre>${message}</pre>`,
                '</body></html>',
            ].join(''))}`);
        }
    }

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
            void loadMainWindow();
        }
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

// Learning progress being written when the student quits gets up to 3 s to finish.
const quitFlusher = createQuitFlusher({
    flushAsync: () => dshBridge.flush?.(),
    timeoutMs: 3000,
});

// Windows shutdown or sign-out may end the app without before-quit finishing.
function flushForSystemShutdown() {
    try {
        dshBridge.flushSync?.();
    } finally {
        mainProcessLogger.flushSync();
    }
}
app.on('session-end', flushForSystemShutdown);

app.on('before-quit', (event) => {
    isQuitting = true;
    if (!quitFlusher.shouldProceed(event, () => app.quit())) {
        return;
    }
    studyReminder?.stop();
    if (appTray && !appTray.isDestroyed?.()) {
        appTray.destroy();
    }
    appTray = null;
    deskpetService?.dispose?.();
    fileWatcher.stopWatching();
    settingsManager?.dispose?.();
    agentConfigManager?.dispose?.();
    dshBridge.flushSync?.();
    void dshBridge.dispose?.().catch((error) => {
        console.warn('[UniStudyBootstrap] Failed to shutdown DeepSeek Harness runtime cleanly:', error?.message || error);
    });
    void chatHandlers.shutdown?.().catch((error) => {
        console.warn('[UniStudyBootstrap] Failed to shutdown chat history cleanly:', error?.message || error);
    });
    void knowledgeBase.shutdownKnowledgeBase().catch((error) => {
        console.warn('[UniStudyBootstrap] Failed to shutdown knowledge base cleanly:', error?.message || error);
    });
    mainProcessLogger.flushSync();
});
