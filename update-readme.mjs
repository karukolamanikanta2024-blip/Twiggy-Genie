// Run once from the project folder: node update-readme.mjs
import { readFileSync, writeFileSync } from 'node:fs';
let s = readFileSync('README.md', 'utf8').replace(/\r\n/g, '\n');
const total = s.match(/Intents run: (\d+) of 40/)?.[1];
if (total) s = s.replace(/\| M6 Evals \|.*\|/, `| M6 Evals | Done, see section 14 (one run, ${total} of 40 intents) |`);
s = s.replaceAll('cd twiggy/', 'cd Twiggy-Genie/');
s = s.replace(/^\d+\. \[Publishing to GitHub\].*\n/m, '');
s = s.replace(/## 16\. Publishing to GitHub[\s\S]*?(?=## 17\.)/, '');
s = s.replace('## 17. Known limitations', '## 16. Known limitations').replace(/17\. \[Known limitations\]\(#17-/, '16. [Known limitations](#16-');
const note = 'After this run, the reader for price limits typed in chat was corrected. It reads the 40 sample requests the same way, so the run was not repeated.';
if (total && !s.includes(note)) s = s.replace('<!-- EVAL_RESULTS_END -->', `<!-- EVAL_RESULTS_END -->\n\n${note}`);
writeFileSync('README.md', s);
console.log('README updated. Intents in results:', total);
