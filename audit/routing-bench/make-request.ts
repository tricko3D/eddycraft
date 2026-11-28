/** Builds the real autorouter request for the Botty Fisher compact benchmark
 * with the app's own request builder. Run: npx vite-node audit/routing-bench/make-request.ts */
import fs from 'node:fs';
import path from 'node:path';
import {buildNativeRequest} from '../../src/routing/native-autorouter';
import {DEFAULT_ROUTE_SETTINGS} from '../../src/routing/routing-model';
import type {ProjectDocument} from '../../src/domain/document';
const root = path.resolve(__dirname, '../..');
const doc = JSON.parse(fs.readFileSync(path.join(root, 'benchmarks/botty-fisher/compact-unrouted.protobo'), 'utf8')) as ProjectDocument;
for (const [name, budget] of [['compact-10s', 10], ['compact-30s', 30]] as const) {
  const {request, missingContacts} = buildNativeRequest(doc, {...DEFAULT_ROUTE_SETTINGS, budgetSeconds: budget}, [], 1);
  fs.writeFileSync(path.join(__dirname, `${name}.json`), JSON.stringify(request));
  console.log(name, 'nets', request.nets.length, 'connections', request.nets.reduce((n, x) => n + x.groups.length - 1, 0), 'missing', missingContacts.length, 'settings', JSON.stringify(request.settings));
}
