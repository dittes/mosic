import { newTake, reroll, withPalette } from './composer.js';
const JOBS = { newTake: a => newTake(a.project, a.seed), reroll: a => reroll(a.project, a.track, a), palette: a => withPalette(a.project, a.palette, a.seed) };
onmessage = ({ data: { id, job, args } }) => { try { postMessage({ id, result: JOBS[job](args) }); } catch (e) { postMessage({ id, error: String(e) }); } };
