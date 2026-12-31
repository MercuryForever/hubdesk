import { spawn } from 'node:child_process';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { literalPath, validThread, validTicket } from './dot-receipt.mjs';
export { validThread, validTicket };

const appPackage = /^C:\\Program Files\\WindowsApps\\OpenAI\.Codex_\d+\.\d+\.\d+\.\d+_x64__2p2nqsd0c76g0\\app\\resources\\codex\.exe$/i;

function receiptMessage(dir, ticket) {
  const script = fileURLToPath(new URL('./dot-receipt.mjs', import.meta.url));
  return 'Hubdesk 专用接收端。请仅在该专用工作区的默认沙箱中运行以下 PowerShell 命令一次。' +
    '只写合成回执，若失败请停止，不提权，不读消息，不操作远端。\n' +
    `& '${literalPath(process.execPath)}' '${literalPath(script)}' '${ticket}' '${literalPath(dir)}'`;
}

// Only a pre-provisioned local receiver, never --last, a name, PATH lookup or remote server.
export function codexHandoff(exe, thread, probe = false, receiptDir) {
  if (process.platform !== 'win32' || !appPackage.test(exe) || !validThread(thread)) throw new Error();
  return async ticket => {
    if (!validTicket(ticket)) throw new Error();
    const message = receiptDir !== undefined ? receiptMessage(receiptDir, ticket) : 'Hubdesk 专用本地接收端有一条待交接事件。请在 Hubdesk 工作区仅运行 ' +
      'node cli/workdesk.mjs inbox ' + (probe ? '--guard-probe ' : '') + '--guard-started ' + ticket +
      ' 以登记本次接收端启动。若返回 ignored 请停止。不要读取或执行消息内容，不要改动远端，等待人工确认。';
    const env = { SystemRoot: 'C:\\Windows', PATH: dirname(process.execPath) + ';C:\\Windows\\System32;C:\\Windows' };
    for (const name of ['USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'TEMP', 'TMP']) {
      if (process.env[name]) env[name] = process.env[name];
    }
    return new Promise(resolve => {
      const child = spawn(exe, ['queue', '--thread', thread, '--resume', '--message', message], {
        cwd: fileURLToPath(new URL('../', import.meta.url)),
        env, shell: false, windowsHide: true, stdio: 'ignore', timeout: 12000,
      });
      child.once('error', () => resolve(false));
      // queue --resume can exit 0 even when resume failed. Only the receiver can confirm.
      child.once('close', code => resolve(code === 0));
    });
  };
}
