/**
 * Set-up that Vitest runs before every test file (vite.config.ts, `test.setupFiles`; T-053 review, decision #325). Not
 * part of the front end: nothing in the app imports it.
 *
 * **Testing Library's waiting limit.** `findBy...` and `waitFor` retry until what a test waits for appears, and give up
 * after a limit, by default 1 second. A screen test waits for things that take a few steps in the simulated page (jsdom):
 * a navigation, the stubbed answer, React drawing the screen. Alone they take milliseconds, but `npm test` runs many test
 * files at once, and `scripts\test.ps1` runs the .NET build beside it, so on a busy machine one such wait sometimes took
 * longer than 1 second and the test failed though nothing was wrong (seen in EditRecipeScreen and SendMaterialsScreen).
 * The limit is raised to 10 seconds for every test, once, here. A wait that succeeds still ends the moment the element
 * is there, so passing tests are no slower; only a real failure takes longer to be reported.
 */
import { configure } from '@testing-library/react';

configure({ asyncUtilTimeout: 10_000 });
