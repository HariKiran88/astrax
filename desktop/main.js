const { app, BrowserWindow, dialog, shell } = require("electron");
const { autoUpdater } = require("electron-updater");
const { spawn } = require("node:child_process");
const http = require("node:http");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");

const APP_NAME = "Astrax";
const isWindows = process.platform === "win32";

// Packaged: resources ship next to the app. From source: the repository root.
const sourceRoot = path.resolve(__dirname, "..");
const resources = app.isPackaged ? process.resourcesPath : sourceRoot;
const serverCommand = app.isPackaged
  ? { file: path.join(resources, "server", isWindows ? "astrax-server.exe" : "astrax-server"), args: [] }
  : {
      file: path.join(sourceRoot, ".venv", isWindows ? "Scripts\\python.exe" : "bin/python"),
      args: [path.join(sourceRoot, "backend", "server.py")],
    };

let server;
let mainWindow;
let studioUrl;

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

function waitForStudio(url, attempts = 90) {
  return new Promise((resolve, reject) => {
    const check = () => {
      const request = http.get(`${url}/api/health`, (response) => {
        response.resume();
        if (response.statusCode === 200) return resolve();
        retry();
      });
      request.on("error", retry);
      request.setTimeout(1000, () => request.destroy());
    };
    const retry = () => {
      if (attempts-- <= 0) return reject(new Error(`${APP_NAME} did not start within 90 seconds.`));
      setTimeout(check, 1000);
    };
    check();
  });
}

function startServer(port) {
  server = spawn(serverCommand.file, [...serverCommand.args, "--port", String(port)], {
    cwd: resources,
    env: {
      ...process.env,
      PYTHONUNBUFFERED: "1",
      ASTRAX_RESOURCES: resources,
      ASTRAX_DATA: app.getPath("userData"),
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  const log = fs.createWriteStream(path.join(app.getPath("userData"), "server.log"), { flags: "a" });
  server.stdout.pipe(log, { end: false });
  server.stderr.pipe(log, { end: false });
  server.on("error", (error) => {
    dialog.showErrorBox(`Could not start ${APP_NAME}`, error.message);
    app.quit();
  });
}

function checkForUpdates() {
  if (!app.isPackaged) return;
  autoUpdater.autoDownload = true;
  autoUpdater.on("update-downloaded", async (info) => {
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: "info",
      buttons: ["Restart and update", "Later"],
      defaultId: 0,
      title: "Update ready",
      message: `${APP_NAME} ${info.version} has been downloaded.`,
      detail: "Restart now to install it. Your projects and API keys are kept.",
    });
    if (response === 0) autoUpdater.quitAndInstall();
  });
  autoUpdater.on("error", (error) => fs.appendFileSync(path.join(app.getPath("userData"), "update.log"), `${new Date().toISOString()} ${error.message}\n`));
  autoUpdater.checkForUpdates().catch(() => {});
}

async function createWindow() {
  const port = await freePort();
  studioUrl = `http://127.0.0.1:${port}`;
  startServer(port);
  try {
    await waitForStudio(studioUrl);
  } catch (error) {
    dialog.showErrorBox(`${APP_NAME} failed to start`, error.message);
    app.quit();
    return;
  }

  mainWindow = new BrowserWindow({
    width: 1480,
    height: 960,
    minWidth: 980,
    minHeight: 700,
    title: APP_NAME,
    autoHideMenuBar: true,
    // Video export records in real time, so frames must keep drawing while the window is minimized.
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://") || url.startsWith("http://")) shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(studioUrl)) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });
  await mainWindow.loadURL(studioUrl);
  checkForUpdates();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  app.whenReady().then(createWindow);
}

app.on("window-all-closed", () => app.quit());
app.on("before-quit", () => {
  if (server && server.exitCode === null) server.kill();
});
