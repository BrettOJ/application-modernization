'use strict';

// Run only against an explicitly selected catalog on a private runner workspace.
// Clones are shallow. No package installs, builds, test hooks or submodules.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {execFileSync} = require('node:child_process');
const {servicePath, inspect} = require('../lib/inspect.cjs');
const {appPattern} = require('../lib/assess.cjs');
const {json,check} = require('../lib/release.cjs');

function inventory(list, checkout) {
  check(Array.isArray(list) && list.length >= 1 && list.length <= 100, 'Select 1 to 100 services per inventory run.');
  const seen = new Set();
  return list.map(row => {
    const {id,repository,directory = '.'} = row;
    check(typeof id === 'string' && appPattern.test(id) && !seen.has(id),'Use distinct, DNS-safe service IDs.');
    seen.add(id);
    check(typeof repository === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9-]*\/[a-zA-Z0-9_][a-zA-Z0-9._-]*$/.test(repository),'Set repository to owner/name.');
    check(typeof directory === 'string','Invalid directory');
    try {
      return checkout(repository,(root,commit) => {
        const result = inspect(servicePath(root,directory));
        return {id,repository,commit,...result.report};
      });
    } catch {
      return {id,repository,status:'unavailable',runtime:'unknown',blockers:['Check repository access, build context, file size and timeouts.'],notes:[]};
    }
  });
}

function clone(repository,read) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'inventory-'));
  try {
    const opts = {stdio:'pipe',timeout:120000,env:{...process.env,GIT_TERMINAL_PROMPT:'0',GIT_LFS_SKIP_SMUDGE:'1'}};
    execFileSync('git',['clone','--no-tags','--depth=1','--single-branch','https://github.com/' + repository + '.git',root],opts);
    const sha = execFileSync('git',['-C',root,'rev-parse','HEAD'],opts).toString().trim();
    return read(root,sha);
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
}

if (require.main === module) {
  const rows = inventory(JSON.parse(fs.readFileSync(process.argv[2],'utf8')),clone);
  const report = ['## Portfolio assessment','',
    '| Service | Repository | Runtime | Status | First action |',
    '| --- | --- | --- | --- | --- |',
    ...rows.map(r => '| ' + [r.id,r.repository,r.runtime,r.status,r.blockers[0] || r.notes[0] || 'Confirm smoke tests'].join(' | ') + ' |'),
    ''].join('\n');
  fs.mkdirSync('reports',{recursive:true});
  fs.writeFileSync('reports/portfolio.json',json(rows));
  fs.writeFileSync('reports/portfolio.md',report);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,report);
  if (rows.some(r => r.status === 'unavailable')) process.exitCode = 1;
}
module.exports = {inventory};
