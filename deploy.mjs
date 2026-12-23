// Installs and launches an app folder on a Firefox OS TV, or evaluates JS in it (remote debugging protocol, port 52222).
// node deploy.mjs <ip> <folder>            install + launch
// node deploy.mjs <ip> <folder> --eval JS  evaluate JS in the running app, repeated every second while it gives null
// node deploy.mjs <ip> <name> --uninstall  remove an app installed from a folder with that name
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const [host, folder, flag, expr] = process.argv.slice(2);
if (!net.isIP(host || '') || !folder || (flag && flag !== '--uninstall' && (flag !== '--eval' || !expr))) {
    console.error('uso: node deploy.mjs <ip-tv> <cartella> [--eval "js" | --uninstall]');
    process.exit(1);
}
const dir = path.resolve(folder);
const appId = path.basename(dir).toLowerCase().replace(/[^a-z0-9-]/g, '-') + '.dev';
const manifestURL = `app://${appId}/manifest.webapp`;
const waiting = new Map(); // actor -> pending requests, answered in order
let buf = Buffer.alloc(0);

const sock = net.connect(Number(process.env.TV_PORT) || 52222, host, () => console.log('connesso: premi OK sul televisore'));
const die = msg => { console.error('ERRORE: ' + msg); process.exit(1); };
sock.on('error', e => die(e.message));
sock.on('close', () => die('connessione chiusa dal televisore'));

const expect = actor => new Promise((resolve, reject) => {
    if (!waiting.has(actor)) waiting.set(actor, []);
    waiting.get(actor).push({ resolve, reject });
});
const greeting = expect('root');
function request(to, type, extra) {
    const json = JSON.stringify({ to, type, ...extra });
    const reply = expect(to);
    sock.write(Buffer.byteLength(json) + ':' + json);
    return reply;
}
sock.on('data', data => {
    buf = Buffer.concat([buf, data]);
    for (;;) {
        const colon = buf.indexOf(':');
        if (colon < 0) return;
        const len = Number(buf.subarray(0, colon));
        if (!Number.isInteger(len)) die('risposta non riconosciuta');
        if (buf.length < colon + 1 + len) return;
        const p = JSON.parse(buf.subarray(colon + 1, colon + 1 + len).toString());
        buf = buf.subarray(colon + 1 + len);
        if (p.type && !p.error) continue; // unsolicited event, not a reply
        const w = (waiting.get(p.from) || []).shift();
        if (w) p.error ? w.reject(new Error(p.error + ': ' + (p.message || ''))) : w.resolve(p);
    }
});

setTimeout(() => die('nessuna risposta entro ' + (flag === '--eval' ? 110 : 60) + ' secondi'), flag === '--eval' ? 110000 : 60000).unref();
try {
    await greeting;
    const { webappsActor: apps } = await request('root', 'listTabs');
    if (!apps) throw new Error('il televisore non espone la gestione delle app');
    if (flag === '--uninstall') {
        await request(apps, 'uninstall', { manifestURL });
        console.log('disinstallata: ' + manifestURL);
    } else if (flag) {
        const { actor } = await request(apps, 'getAppActor', { manifestURL });
        let r;
        do {
            if (r) await new Promise(next => setTimeout(next, 1000));
            r = await request(actor.consoleActor, 'evaluateJS', { text: expr });
        } while (r.result && r.result.type === 'null');
        if (r.exception || r.exceptionMessage) throw new Error(r.exceptionMessage || JSON.stringify(r.exception));
        let out = r.result;
        if (out && out.type === 'longString') out = (await request(out.actor, 'substring', { start: 0, end: out.length })).substring;
        console.log(typeof out === 'string' ? out : JSON.stringify(out));
    } else {
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'viera-'));
        const zip = path.join(tmp, 'application.zip');
        execFileSync('C:/Windows/System32/tar.exe', ['-a', '-cf', zip, '-C', dir, ...fs.readdirSync(dir)]);
        const bin = fs.readFileSync(zip).toString('latin1');
        fs.rmSync(tmp, { recursive: true });
        const { actor: upload } = await request(apps, 'uploadPackage');
        for (let i = 0; i < bin.length; i += 20480) await request(upload, 'chunk', { chunk: bin.slice(i, i + 20480) });
        await request(upload, 'done');
        await request(apps, 'install', { appId, upload });
        await request(apps, 'close', { manifestURL }).catch(() => {}); // not running: fine
        await request(apps, 'launch', { manifestURL });
        console.log('installata e avviata: ' + manifestURL);
    }
    process.exit(0);
} catch (e) { die(e.message); }
