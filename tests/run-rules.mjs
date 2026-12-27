// Sobe o emulador do Firestore (só local, projeto "demo-*": nunca toca a produção) e roda tests/rules.test.mjs.
// Requer Java 11+ no PATH (o emulador do Firestore é um .jar). Uso: npm run test:rules
import { spawnSync } from 'node:child_process';

const comando = 'npx --yes firebase-tools@latest emulators:exec --only firestore --project demo-inventariolog "node --test --test-reporter=spec tests/rules.test.mjs"';
const r = spawnSync(comando, { stdio: 'inherit', shell: true });
process.exit(r.status ?? 1);
