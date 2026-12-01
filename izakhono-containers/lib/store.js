const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const DATA_DIR = process.env.IZ_DATA_DIR || path.join(__dirname, "..", "data");
const STATE_FILE = process.env.IZ_STATE_FILE || path.join(DATA_DIR, "state.json");

function ensureDir() {
  const dir = path.dirname(STATE_FILE);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(dir);
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error("state_directory_must_be_real_directory");
  try { fs.chmodSync(dir, 0o700); } catch {}
}

function openStateFile(flags) {
  let before;
  try {
    before = fs.lstatSync(STATE_FILE);
    if (before.isSymbolicLink() || !before.isFile()) throw new Error("state_file_must_be_regular_file");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const fd = fs.openSync(STATE_FILE, flags | (fs.constants.O_NOFOLLOW || 0));
  try {
    const after = fs.fstatSync(fd);
    if (!after.isFile()) throw new Error("state_file_must_be_regular_file");
    if (before && (before.dev !== after.dev || before.ino !== after.ino)) throw new Error("state_file_changed_during_open");
    return fd;
  } catch (error) {
    fs.closeSync(fd);
    throw error;
  }
}

function loadState(seed) {
  ensureDir();
  let fd;
  try {
    fd = openStateFile(fs.constants.O_RDONLY);
  } catch (error) {
    if (error.code === "ENOENT") {
      saveState(seed);
      return seed;
    }
    throw error;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(fd, "utf8"));
    return { ...seed, ...parsed };
  } catch (error) {
    console.error("IZAKHONO state load failed:", error.message);
    return seed;
  } finally {
    fs.closeSync(fd);
  }
}

function saveState(state) {
  ensureDir();
  try {
    const existing = fs.lstatSync(STATE_FILE);
    if (existing.isSymbolicLink() || !existing.isFile()) throw new Error("state_file_must_be_regular_file");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const tmp = STATE_FILE + "." + crypto.randomBytes(12).toString("hex") + ".tmp";
  let fd;
  try {
    fd = fs.openSync(tmp, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW || 0), 0o600);
    fs.writeFileSync(fd, JSON.stringify(state, null, 2), "utf8");
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(tmp, STATE_FILE);
    try {
      const dirFd = fs.openSync(path.dirname(STATE_FILE), fs.constants.O_RDONLY);
      try { fs.fsyncSync(dirFd); } finally { fs.closeSync(dirFd); }
    } catch {}
  } catch (error) {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
    try { fs.unlinkSync(tmp); } catch {}
    throw error;
  }
}

module.exports = { loadState, saveState, STATE_FILE };
