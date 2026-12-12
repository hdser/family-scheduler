import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import vm from 'node:vm';
import { build } from 'esbuild';
import { authOrigin, host, ports, projectId } from './spark-emulators.js';

// Run the actual pasted program with Apps Script services simulated and the real Firebase emulator rules.
export async function googleScriptFixture(setup) {
  const config = {
    ...setup,
    apiKey: 'demo',
    projectId,
    address: 'fixture+kinday-123456abcdef@gmail.com',
    timezone: 'Europe/Stockholm',
    people: [],
  };
  const script = await build({
    entryPoints: [new URL('../google-sync/runner.js', import.meta.url).pathname],
    bundle: true,
    format: 'iife',
    globalName: 'SamdagRunner',
    write: false,
  });
  const now = new Date(),
    stored = new Map(),
    triggers = [];
  const message = {
    id: 'one',
    internalDate: String(+now),
    labelIds: ['SENT'],
    payload: {
      mimeType: 'text/plain',
      headers: [
        { name: 'To', value: config.address },
        { name: 'From', value: 'fixture@gmail.com' },
      ],
      body: {
        data: Buffer.from('Rowing practice on 2031-02-04 from 16:00 to 18:00 at Maple Hall.').toString(
          'base64url',
        ),
      },
    },
  };
  const context = vm.createContext({
    config,
    PropertiesService: {
      getUserProperties: () => ({
        getKeys: () => [...stored.keys()],
        getProperty: (k) => stored.get(k),
        setProperty: (k, v) => stored.set(k, v),
        deleteProperty: (k) => stored.delete(k),
      }),
    },
    LockService: { getUserLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Utilities: {
      newBlob: (s) => ({
        getBytes: () => Array.from(Buffer.from(s)),
        getDataAsString: () => Buffer.from(s).toString(),
      }),
      computeHmacSha256Signature: (value, key) =>
        Array.from(createHmac('sha256', Buffer.from(key)).update(Buffer.from(value)).digest()),
      base64EncodeWebSafe: (v) => Buffer.from(v).toString('base64url'),
      base64DecodeWebSafe: (s) => Array.from(Buffer.from(s, 'base64url')),
      formatDate: (d) => d.toISOString().slice(0, 10),
    },
    ScriptApp: {
      getProjectTriggers: () => triggers,
      newTrigger: (name) => ({
        timeBased: () => ({
          everyMinutes: (n) => ({
            create: () => triggers.push({ getHandlerFunction: () => name, minutes: n }),
          }),
        }),
      }),
      deleteTrigger: (t) => triggers.splice(triggers.indexOf(t), 1),
    },
    Gmail: {
      Users: {
        getProfile: () => ({ emailAddress: 'fixture@gmail.com' }),
        Labels: { list: () => ({ labels: [] }) },
        Messages: {
          list: () => ({ messages: [message] }),
          get: (_user, _id, options) => {
            if (
              options.format === 'metadata' &&
              options.fields !== 'id,internalDate,labelIds,payload(headers)'
            )
              throw Error('A candidate request must exclude message snippets.');
            return message;
          },
        },
      },
    },
    UrlFetchApp: {
      fetch(raw, opts) {
        const url = new URL(raw);
        let local;
        if (['identitytoolkit.googleapis.com', 'securetoken.googleapis.com'].includes(url.hostname))
          local = authOrigin + '/' + url.hostname + url.pathname + url.search;
        else if (
          url.hostname === 'firestore.googleapis.com' &&
          url.pathname.startsWith('/v1/projects/' + projectId + '/')
        )
          local = 'http://' + host + ':' + ports.firestore + url.pathname;
        else throw Error('Fixture accepts emulator endpoints only.');
        const args = [
          '--silent',
          '--show-error',
          '--max-time',
          '10',
          '--request',
          opts.method.toUpperCase(),
          '--header',
          'Content-Type: ' + opts.contentType,
          '--write-out',
          '\n%{http_code}',
          '--data-binary',
          '@-',
        ];
        if (!opts.payload) args.splice(-2);
        if (opts.headers.Authorization) args.push('--header', 'Authorization: ' + opts.headers.Authorization);
        const result = execFileSync('curl', [...args, local], { input: opts.payload, encoding: 'utf8' }),
          i = result.lastIndexOf('\n');
        return {
          getContentText: () => result.slice(0, i),
          getResponseCode: () => Number(result.slice(i + 1)),
        };
      },
    },
  });
  vm.runInContext(script.outputFiles[0].text, context);
  return {
    install: () => vm.runInContext('SamdagRunner.install(config)', context),
    sync() {
      stored.set('cursor', JSON.stringify({ from: Math.floor(+now / 1000) - 120 }));
      vm.runInContext('SamdagRunner.sync(config)', context);
    },
    stop: () => vm.runInContext('SamdagRunner.stop()', context),
    preview(id,key) { return context.SamdagRunner.previewFamily({apiKey:'demo',projectId},id,key); },
    enable(id,key) { return context.SamdagRunner.enableFamily({apiKey:'demo',projectId},id,key); },
    check(id) {
      stored.set('family.' + id + '.cursor',JSON.stringify({from:Math.floor(+now/1000)-120}));
      context.SamdagRunner.checkFamilies();
    },
    triggers,
  };
}
