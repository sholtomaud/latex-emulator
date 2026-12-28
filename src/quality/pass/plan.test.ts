import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AREA_IDS,
  EVERYTHING,
  PLAN_SYSTEM,
  describePlan,
  parsePlan,
  planMessage,
  sectionNames,
  sectionsFor,
} from './plan.ts';
import { parse } from '../../latex/parser/parser.ts';
import { documentSections } from '../../latex/sections.ts';

const SOURCE = `\\begin{document}
Front matter text.
\\section{Introduction}
One.
\\section*{Thanks}
Two.
\\section{Method}
Three.
\\end{document}`;
const NAMES = sectionNames(
  SOURCE,
  documentSections(parse(SOURCE).root, SOURCE)
);
const at = (name: RegExp) => NAMES.findIndex((n) => name.test(n));

describe('the plan of a pass', () => {
  test('sections are numbered as the author sees them', () => {
    assert.deepEqual(NAMES.slice(-3), [
      'section 1, “Introduction”',
      '“Thanks”',
      'section 2, “Method”',
    ]);
  });

  test('the model gets the instruction and the section titles, no text', () => {
    const m = planMessage(`  Clean up section 2 ${'x'.repeat(2000)}`, NAMES);
    assert.match(m, /^<instruction>\nClean up section 2/);
    assert.ok(m.includes(`id ${at(/Method/)}: section 2, “Method”`));
    assert.ok(m.length < 1300);
    assert.ok(!m.includes('Three.'));
    for (const id of AREA_IDS) assert.ok(PLAN_SYSTEM.includes(`- ${id}: `));
  });

  test('an answer chooses only from what there is', () => {
    assert.deepEqual(
      parsePlan(
        '```json\n{"areas":["references","rm -rf","grammar"],"sections":[2,1,1,99,-1,"3",1.5]}\n```',
        4
      ),
      { areas: ['grammar', 'references'], sections: [1, 2] }
    );
    assert.deepEqual(parsePlan('I would rather not.', 4), EVERYTHING);
    assert.deepEqual(parsePlan('{"areas":"all","sections":null}', 4), {
      areas: AREA_IDS,
      sections: null,
    });
  });

  test('says how it was understood, and keeps to it', () => {
    const sections = [at(/Method/)];
    assert.equal(
      describePlan(EVERYTHING, NAMES),
      'Every area, in the whole document.'
    );
    const all = { areas: AREA_IDS, sections };
    assert.equal(
      describePlan(all, NAMES),
      'Every area. Grammar and tense only in section 2, “Method”, the rest in the whole document.'
    );
    assert.deepEqual(sectionsFor('grammar', all), sections);
    assert.equal(sectionsFor('argument', all), null);
    const some = parsePlan(
      JSON.stringify({ areas: ['argument', 'grammar'], sections }),
      9
    );
    assert.equal(
      describePlan(some, NAMES),
      'Grammar and tense, Claims and argument, only in section 2, “Method”.'
    );
    assert.deepEqual(sectionsFor('argument', some), sections);
    // A section's references can't be checked apart from the others'.
    assert.equal(
      describePlan({ areas: ['references'], sections }, NAMES),
      'References, in the whole document.'
    );
  });
});
