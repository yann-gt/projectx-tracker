// Validates every GraphQL document the app and the import script send
// against GitHub's published public schema. Run: npm run check:graphql
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { buildSchema, parse, validate } from 'graphql';

const SCHEMA_URL =
  'https://raw.githubusercontent.com/github/docs/main/src/graphql/data/fpt/schema.docs.graphql';
const cache = new URL('./.cache/schema.docs.graphql', import.meta.url);

if (!existsSync(cache) || process.argv.includes('--refresh')) {
  const res = await fetch(SCHEMA_URL);
  if (!res.ok) throw new Error(`Could not download the schema: HTTP ${res.status}`);
  await mkdir(new URL('./.cache/', import.meta.url), { recursive: true });
  await writeFile(cache, await res.text());
}
const schema = buildSchema(await readFile(cache, 'utf8'), { assumeValidSDL: true });

const sets = {
  app: await import('../src/github/queries.ts'),
  import: await import('./lib/queries.mjs'),
};
let failed = 0;
let count = 0;
for (const [set, docs] of Object.entries(sets)) {
  for (const [name, doc] of Object.entries(docs)) {
    if (typeof doc !== 'string') continue;
    count++;
    let errors;
    try {
      errors = validate(schema, parse(doc));
    } catch (e) {
      errors = [e];
    }
    if (errors.length) {
      failed++;
      console.error(`✗ ${set}/${name}`);
      for (const e of errors) console.error(`    ${e.message}`);
    } else {
      console.log(`✓ ${set}/${name}`);
    }
  }
}
console.log(`\n${count - failed}/${count} documents valid against GitHub's schema`);
process.exit(failed ? 1 : 0);
