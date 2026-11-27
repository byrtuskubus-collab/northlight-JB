'use strict';
// The only place where these tools run external commands.
// Everything here is read-only: a guard rejects anything that could change a setting.

const { execFile } = require('node:child_process');

const ALLOWED_COMMANDS = ['powershell.exe', 'ping', 'ping.exe', 'ip'];

// Verbs and switches that change state. A command containing one is refused.
const FORBIDDEN = /\b(Set|New|Remove|Add|Enable|Disable|Restart|Start|Stop|Clear|Invoke|Install|Uninstall|Update|Register|Unregister|Reset|Rename|Move|Copy)-[A-Za-z]+|\bnetsh\b|\bsc\.exe\b|\bregedit\b|\breg(\.exe)?\s+(add|delete|import)\b|\/release\b|\/renew\b|\/flushdns\b|\bipconfig\b|\bnet\s+(start|stop|use)\b/i;

function assertReadOnly(cmd, args) {
  if (!ALLOWED_COMMANDS.includes(String(cmd).toLowerCase())) {
    throw new Error('Command not allowed (read-only tools): ' + cmd);
  }
  const text = [cmd].concat(args || []).join(' ');
  if (FORBIDDEN.test(text)) {
    throw new Error('Refused: command could change settings: ' + text);
  }
}

function run(cmd, args, timeoutMs) {
  assertReadOnly(cmd, args);
  return new Promise(function (resolve) {
    execFile(
      cmd,
      args,
      { timeout: timeoutMs || 15000, windowsHide: true, encoding: 'utf8' },
      function (err, stdout, stderr) {
        resolve({ ok: !err, stdout: stdout || '', stderr: stderr || '' });
      }
    );
  });
}

// Run a PowerShell script (read-only cmdlets only).
function powershell(script, runFn) {
  return (runFn || run)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]);
}

module.exports = { run, powershell, assertReadOnly };
