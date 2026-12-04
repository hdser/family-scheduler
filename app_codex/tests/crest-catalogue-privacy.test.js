import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, copyFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('only the reviewed public crest bytes at the catalogue path are exempt from private-name matches', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'kinday-crest-privacy-'));
  try {
    for (const dir of ['scripts','private','app_codex/web']) await mkdir(join(temp, dir), {recursive:true});
    const script = join(temp, 'scripts/check_private.py');
    await copyFile(new URL('../../scripts/check_private.py', import.meta.url), script);
    const data = await readFile(new URL('../web/club-crests.json', import.meta.url), 'utf8');
    const publicName = JSON.parse(data)[0].names[0];
    const catalogue = join(temp, 'app_codex/web/club-crests.json');
    await writeFile(catalogue, data);
    execFileSync('git', ['init','--quiet'], {cwd:temp});
    await writeFile(join(temp,'.gitignore'), 'private/\n');
    await writeFile(join(temp,'private/family.json'), JSON.stringify({private_terms:[publicName]}));
    const check = () => execFileSync('python3', [script], {cwd:temp, encoding:'utf8', stdio:'pipe'});
    assert.match(check(), /check_private: OK/);
    await writeFile(join(temp,'other.json'), JSON.stringify([publicName]));
    assert.throws(check, e => e.status === 1 && e.stdout.includes('other.json:'));
    await rm(join(temp,'other.json'));
    await writeFile(catalogue, data + '\n');
    assert.throws(check, e => e.status === 1 && e.stdout.includes('app_codex/web/club-crests.json:'));
  } finally { await rm(temp, {recursive:true, force:true}); }
});
