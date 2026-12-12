import { ocrAssets } from './ocr-assets.mjs';
import { federationSettings, validateFederation } from '../functions/ai-identity.js';
import { hostedProviders } from '../functions/ai-config.js';
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, writeFile, access, rm } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
function configuration() {
  if (process.env.TS_LOCAL_ONLY === '1' || process.argv.includes('--local-only'))
    return { localOnly:true, personalAi:process.env.TS_LOCAL_AI === '1', firebase:null, emulators:false, spark:false, gmailClientId:'', vapidKey:'' };
  const emulators = process.env.TS_EMULATORS === '1';
  const spark = process.argv.includes('--spark') || process.env.TS_SPARK === '1';
  const projectId = spark ? 'demo-team-sheet-spark' : 'demo-team-sheet';
  const firebase = emulators
    ? {
        apiKey: 'demo',
        projectId,
        appId: '1:123:web:demo',
        messagingSenderId: '123',
        authDomain: projectId + '.firebaseapp.com',
      }
    : process.env.FIREBASE_WEB_CONFIG
      ? JSON.parse(process.env.FIREBASE_WEB_CONFIG)
      : null;
  if (firebase && (!firebase.projectId || !firebase.apiKey || !firebase.appId))
    throw Error('FIREBASE_WEB_CONFIG must contain projectId, apiKey, and appId.');
  if (
    process.argv.includes('--release') &&
    (!firebase || emulators || !process.env.WEB_PUSH_VAPID_KEY || !process.env.ANDROID_SHA256)
  )
    throw Error('Release requires Firebase web configuration, WEB_PUSH_VAPID_KEY and ANDROID_SHA256.');
  if (spark && !firebase) throw Error('A Spark build needs FIREBASE_WEB_CONFIG or TS_EMULATORS=1.');
  const gmailClientId = process.env.GMAIL_WEB_CLIENT_ID || '';
  if (gmailClientId && !/^[a-z0-9-]+\.apps\.googleusercontent\.com$/.test(gmailClientId))
    throw Error('GMAIL_WEB_CLIENT_ID must be a public Google OAuth web client ID.');
  const gmailSyncDeployment = process.env.SAMDAG_GMAIL_DEPLOYMENT || process.env.KINDAY_GMAIL_DEPLOYMENT || '';
  if (gmailSyncDeployment && !/^[a-zA-Z0-9_-]{20,150}$/.test(gmailSyncDeployment)) throw Error('Invalid Google sync web app deployment ID.');
  const readerDeployment = process.env.SAMDAG_CLAUDE_DEPLOYMENT || '';
  if (readerDeployment && !/^[a-zA-Z0-9_-]{20,150}$/.test(readerDeployment))
    throw Error('Invalid Samdag Claude Apps Script deployment ID.');
  return { firebase, emulators, spark, gmailClientId, gmailSyncDeployment, vapidKey: process.env.WEB_PUSH_VAPID_KEY || '',
    ...(spark && (readerDeployment || process.env.SAMDAG_FUNDED_IMPORTS === '1') ? { fundedImports:true } : {}),
    ...(spark && readerDeployment ? {readerDeployment} : {}) };
}
// A bundled local installation has no identity or network providers. Omit their
// implementations (and dependent SDKs) even when esbuild sees a dynamic import.
const localProviders = {
  './calendar-connection.js': 'export {unavailable as calendarConnection};',
  './cloud.js': 'export {};',
  './private-cloud.js': 'export {unavailable as privateCloud};',
  './gmail-session.js': 'export {unavailable as loadGmailConsent}; export function gmailSession(){return {clear(){},restore(){},settings:null};}',
  './demo.js': 'export const demoKey=""; export {unavailable as readDemo,unavailable as updateDemo,unavailable as demoJSON,unavailable as demoImport,unavailable as applyDemoReview};',
};
async function tree(path) {
  const list = [];
  for (const entry of await readdir(path, { withFileTypes: true })) {
    if (entry.isDirectory()) list.push(...(await tree(join(path, entry.name))));
    else list.push(join(path, entry.name));
  }
  return list;
}
export async function buildSparkReader(projectId, dir) {
  await mkdir(dir, {recursive:true});
  await build({absWorkingDir:root, bundle:true, entryPoints:['google-reader/runner.js'], format:'iife',
    globalName:'SamdagReader',target:'es2020',legalComments:'none',
    footer:{js:'function doPost(e){return SamdagReader.post(' + JSON.stringify(projectId) + ',e);}'},
    outfile:join(dir,'Code.gs')});
  await cp(join(root,'google-reader/appsscript.json'),join(dir,'appsscript.json'));
}

export async function buildApp({ server = true, output, preview = false, emulatorDir } = {}) {
  const config = configuration();
  const buildRoot = join(root, config.emulators
    ? emulatorDir || (config.spark ? 'build/spark-emulator' : 'build/emulator')
    : config.localOnly ? 'build/local-only' : config.spark ? 'build/spark' : 'build');
  if (config.spark || config.localOnly) server = false;
  const publicDir = output || join(buildRoot, 'public');
  await mkdir(publicDir, { recursive: true });
  // Only rebuild the generated client. Credentials and private legacy data live outside this tree.
  const chunksDir = join(publicDir, 'chunks');
  await rm(chunksDir, { recursive: true, force: true });
  const options = {
    absWorkingDir: root,
    bundle: true,
    format: 'esm',
    target: 'es2022',
    logLevel: 'silent',
    minify: true,
    legalComments: 'none',
  };
  await build({
    ...options,
    entryPoints: ['web/main.js'],
    outdir: publicDir,
    splitting: true,
    chunkNames: 'chunks/[name]-[hash]',
    plugins: [
      {
        name: 'public-config',
        setup(b) {
          if (config.localOnly) {
            b.onResolve({ filter:/^\.\/(cloud|private-cloud|gmail-session|calendar-connection|demo)\.js$/ }, args =>
              ({ path:args.path, namespace:'local-installation' }));
            b.onLoad({filter:/.*/, namespace:'local-installation'}, args => ({
              contents:'function unavailable(){throw Error("This feature requires a shared installation.");}' + localProviders[args.path],
            }));
          }
          b.onLoad({ filter: /firebase-config\.js$/ }, () => ({
            contents: 'export const runtime=' + JSON.stringify(config),
          }));
        },
      },
    ],
  });
  await rm(join(publicDir, 'icons'), { recursive: true, force: true });
  for (const file of ['index.html', 'style.css', 'appearance.js', 'manifest.webmanifest', 'icons']) {
    await cp(join(root, 'web', file), join(publicDir, file), { recursive: true });
  }
  const ocrDir = join(publicDir, 'ocr');
  await rm(ocrDir, { recursive: true, force: true });
  await mkdir(ocrDir, { recursive: true });
  await Promise.all(Object.entries(ocrAssets).map(([name, path]) =>
    cp(join(root, 'node_modules', path), join(ocrDir, name))));
  if (config.spark) {
    await cp(join(root, 'web/spark/test-email.html'), join(publicDir, 'test-email.html'));
    const dir = join(buildRoot, 'google-sync');
    await mkdir(dir, {recursive:true});
    const license = await readFile(join(root,'node_modules/@noble/ciphers/LICENSE'),'utf8');
    const approval = await readFile(join(root,'google-sync/approval.html'),'utf8');
    const project = JSON.stringify({projectId:config.firebase.projectId,apiKey:config.firebase.apiKey});
    await build({...options, entryPoints:['google-sync/runner.js'], format:'iife', globalName:'SamdagRunner', target:'es2020',
      banner:{js:'/* ' + license + ' */'}, footer:{js:[
        'function doGet(){return HtmlService.createHtmlOutput(' + JSON.stringify(approval) + ').setTitle("Samdag Gmail sync").addMetaTag("viewport","width=device-width, initial-scale=1");}',
        'function previewFamilyMail(family,key){return SamdagRunner.previewFamily(' + project + ',family,key);}',
        'function enableFamilyMail(family,key){return SamdagRunner.enableFamily(' + project + ',family,key);}',
        'function checkFamilyMail(){SamdagRunner.checkFamilies();}'
      ].join('\n')}, outfile:join(dir,'Code.gs')});
    await buildSparkReader(config.firebase.projectId,join(buildRoot,'google-reader'));
    await cp(join(root,'google-sync/appsscript.json'),join(dir,'appsscript.json'));
    await rm(join(publicDir,'google-sync'), {recursive:true,force:true});
  }
  const contact = config.localOnly ? '' : process.env.PRIVACY_CONTACT || '';
  if (contact && !/^[^<>\s@]+@[a-z\d.-]+\.[a-z]+$/i.test(contact))
    throw Error('PRIVACY_CONTACT must be a contact email.');
  const policyDir = join(root, config.localOnly ? 'web/local-only' : config.spark ? 'web/spark' : 'web');
  await cp(join(policyDir, 'delete-account.html'), join(publicDir, 'delete-account.html'));
  const privacy = await readFile(join(policyDir, config.personalAi ? 'privacy-ai.html' : 'privacy.html'), 'utf8');
  await writeFile(
    join(publicDir, 'privacy.html'),
    privacy.replace('__PRIVACY_CONTACT__', contact ? 'Privacy contact: ' + contact : ''),
  );
  await mkdir(join(publicDir, '.well-known'), { recursive: true });
  const fingerprints = (config.localOnly ? '' : process.env.ANDROID_SHA256 || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (fingerprints.some((s) => !/^([\dA-F]{2}:){31}[\dA-F]{2}$/i.test(s)))
    throw Error('ANDROID_SHA256 must contain colon-delimited SHA-256 fingerprints.');
  await writeFile(
    join(publicDir, '.well-known/assetlinks.json'),
    JSON.stringify(
      fingerprints.length
        ? [
            {
              relation: ['delegate_permission/common.handle_all_urls'],
              target: {
                namespace: 'android_app',
                package_name: 'app.family.teamsheet',
                sha256_cert_fingerprints: fingerprints,
              },
            },
          ]
        : [],
    ),
  );
  const assets = (await tree(publicDir))
    .filter((f) => !f.endsWith('/sw.js') && !f.includes('/.well-known/'))
    .sort();
  const hash = createHash('sha256');
  for (const path of [...assets, join(root, 'web/sw.js'), join(root, 'web/local.js'), join(root, 'web/email-share.js')])
    hash.update(await readFile(path));
  const sw = (await readFile(join(root, 'web/sw.js'), 'utf8')).replace(
    '__BUILD_ID__',
    hash.digest('hex').slice(0, 16),
  );
  await build({
    ...options,
    stdin: { contents: sw, resolveDir: join(root, 'web'), sourcefile: 'sw.js' },
    outfile: join(publicDir, 'sw.js'),
    define: {
      __PRECACHE_ASSETS__: JSON.stringify(assets.map((f) => f.slice(publicDir.length))),
      __PREVIEW__: JSON.stringify(preview),
    },
  });
  if (server) {
    const target = join(buildRoot, 'server');
    const functions = join(root, 'functions');
    await access(join(functions, 'package.json'));
    await mkdir(target, { recursive: true });
    await cp(functions, join(target, 'functions'), {
      recursive: true,
      filter: (f) =>
        !f.split('/').some((s) => s === 'node_modules' || s.startsWith('.env') || s.startsWith('.secret')),
    });
    await cp(join(root, 'shared'), join(target, 'shared'), { recursive: true });
    const manifest = JSON.parse(await readFile(join(functions, 'package.json')));
    await writeFile(
      join(target, 'package.json'),
      JSON.stringify({ ...manifest, main: 'functions/' + (manifest.main || 'index.js') }, null, 2),
    );
    try {
      await cp(join(functions, 'package-lock.json'), join(target, 'package-lock.json'));
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    if (process.argv.includes('--release')) {
      validateFederation(hostedProviders());
      const envNames = ['APP_ORIGIN', 'FORWARD_DOMAIN',
        ...[...federationSettings, 'SAMDAG_AI_PROVIDERS','KINDAY_AI_PROVIDERS','ANTHROPIC_MODEL','OPENAI_MODEL'].filter(name => process.env[name])];
      for (const name of envNames)
        if (!process.env[name] || /[\r\n]/.test(process.env[name]))
          throw Error('Missing or invalid production environment variable ' + name);
      if (!/^https:\/\//.test(process.env.APP_ORIGIN))
        throw Error('APP_ORIGIN must be the production HTTPS origin.');
      for (const file of ['.env.local', '.secret.local']) await rm(join(target, file), { force: true });
      const projectId = config.firebase.projectId;
      if (!/^[a-z][a-z0-9-]+$/.test(projectId)) throw Error('Invalid production project ID.');
      await writeFile(
        join(target, '.env.' + projectId),
        envNames.map((name) => name + '=' + process.env[name]).join('\n') + '\n',
      );
    }
  }
  if (config.emulators && server) {
    const emulatorConfig = JSON.parse(await readFile(join(root, 'firebase.json'), 'utf8'));
    emulatorConfig.hosting.public = 'public';
    emulatorConfig.functions.source = 'server';
    await writeFile(join(buildRoot, 'firebase.json'), JSON.stringify(emulatorConfig, null, 2));
    for (const name of ['firestore.rules', 'storage.rules'])
      await cp(join(root, name), join(buildRoot, name));
  }
  return config;
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const config = await buildApp({ server: !process.argv.includes('--web-only') });
  console.log(
    'Built Samdag (' +
      (config.localOnly ? 'local only' : config.emulators ? 'emulators' : config.spark ? 'Firebase Spark' : config.firebase ? 'Firebase' : 'fictional demo') +
      ').',
  );
}
