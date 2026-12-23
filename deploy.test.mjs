// Runs deploy.mjs against a fake TV: checks framing, upload integrity and eval.
import net from 'node:net';
import assert from 'node:assert';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
let zip = '', installed, launched, removed;
const srv = net.createServer(s => {
    const send = o => { const j = JSON.stringify(o); s.write(Buffer.byteLength(j) + ':' + j); };
    send({ from: 'root', applicationType: 'operating-system' });
    let b = Buffer.alloc(0);
    s.on('error', () => {});
    s.on('data', d => {
        b = Buffer.concat([b, d]);
        for (let c; (c = b.indexOf(':')) > 0 && b.length >= c + 1 + Number(b.subarray(0, c));) {
            const n = Number(b.subarray(0, c)), p = JSON.parse(b.subarray(c + 1, c + 1 + n)); b = b.subarray(c + 1 + n);
            const r = { from: p.to };
            if (p.type === 'listTabs') r.webappsActor = 'apps';
            if (p.type === 'uploadPackage') r.actor = 'up';
            if (p.type === 'chunk') zip += p.chunk;
            if (p.type === 'install') { installed = p.appId; send({ from: 'apps', type: 'appInstall' }); }
            if (p.type === 'close') r.error = 'notRunning';
            if (p.type === 'uninstall') removed = p.manifestURL;
            if (p.type === 'launch') launched = p.manifestURL;
            if (p.type === 'getAppActor') r.actor = { consoleActor: 'con' };
            if (p.type === 'evaluateJS') r.result = 'è ' + p.text;
            send(r);
        }
    });
}).listen(0, '127.0.0.1', async () => {
    const run = (...a) => promisify(execFile)('node', ['deploy.mjs', '127.0.0.1', 'probe', ...a], { env: { ...process.env, TV_PORT: srv.address().port } });
    await run();
    assert.equal(installed, 'probe.dev');
    assert.equal(launched, 'app://probe.dev/manifest.webapp');
    assert.equal(zip.slice(0, 4), 'PK\x03\x04');
    assert.ok(zip.includes('PK\x05\x06') && zip.includes('manifest.webapp') && !zip.includes('./manifest.webapp'));
    assert.match((await run('--eval', '1+1')).stdout, /è 1\+1/);
    await run('--uninstall');
    assert.equal(removed, 'app://probe.dev/manifest.webapp');
    console.log('ok');
    process.exit(0);
});
